import { LIMIT_PRICE_SCALE } from './limitOrderMath';
import { verifyGuanacoPool } from './guanacoScript';
import { feeFromBps, feeFromLevel, feeFromPercentText, quoteGuanacoBuy, quoteGuanacoSell, type GuanacoFee } from './guanacoMath';

/**
 * Read-only view of Guanaco (guanaco.fi) pools, used to show an indicative price next to Cauldron's.
 * Nothing here signs or sends anything. The pool list comes from Guanaco's public indexer, so it is
 * treated as untrusted display data: it never decides what a swap pays or where funds go.
 *
 * The indexer's field names are not formally documented, so the reader accepts the likely spellings
 * and quietly drops anything it cannot read as whole numbers. Unreadable data means "no Guanaco row",
 * never a wrong price.
 */

export const GUANACO_API_BASE = 'https://api.guanaco.fi/v1';

const PAGE_SIZE = 1000;
const MAX_PAGES = 5;
const CACHE_MS = 60_000;
const FAILURE_COOLDOWN_MS = 30_000;
const REQUEST_TIMEOUT_MS = 8_000;
/** Spot prices further apart than this factor are treated as a data problem, not a real gap. */
const IMPLAUSIBLE_RATIO = 10n;

export interface GuanacoPool {
  category: string;
  bchSats: bigint;
  tokenRaw: bigint;
  /** Fee tier as the indexer words it (for example "1%"), or ''. */
  feeLabel: string;
  /** The pool's fee fraction: from the indexer until the pool is verified, then from its own script. */
  fee: GuanacoFee | null;
  /** The pool creator's withdrawal key hash (20 bytes, hex), as the indexer lists it. */
  owner: string | null;
  /** The pool's P2SH32 locking bytecode (hex), as the indexer lists it. */
  lockingBytecode: string | null;
  txid: string | null;
  vout: number | null;
  /**
   * True only when the script rebuilt from `owner` and a known fee tier hashes to `lockingBytecode`.
   * Quotes use verified pools only, so a wrong or tampered indexer entry cannot produce a price.
   */
  verified: boolean;
}

export interface GuanacoComparison {
  /** BCH per whole token, scaled like the swap quote's spot price. */
  priceBchScaled: bigint;
  /** Guanaco's price versus Cauldron's, in basis points: negative means Guanaco is lower. */
  diffBps: number;
  poolCount: number;
  /** BCH side of all this token's Guanaco pools, in satoshis. */
  depthSats: bigint;
  feeLabel: string;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pick(source: Json, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null) return source[key];
  }
  return undefined;
}

/** Whole non-negative numbers only: no exponents, no fractions, no negatives. */
function wholeNumber(value: unknown): bigint | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null;
  if (typeof value === 'string' && /^\d{1,30}$/.test(value.trim())) return BigInt(value.trim());
  return null;
}

/** A BCH amount written with decimals (for example "1.5"), as satoshis. */
function bchDecimalToSats(value: unknown): bigint | null {
  const text = typeof value === 'number' && Number.isFinite(value) ? value.toFixed(8) : typeof value === 'string' ? value.trim() : '';
  const match = /^(\d{1,15})\.(\d{1,8})$/.exec(text);
  if (!match) return null;
  return BigInt(match[1]) * 100_000_000n + BigInt(match[2].padEnd(8, '0'));
}

const SATS_KEYS = ['bchReserveSats', 'bch_reserve_sats', 'bchSats', 'bch_sats', 'satoshis', 'sats', 'reserveSats'] as const;
const BCH_DECIMAL_KEYS = ['bchReserve', 'bch_reserve', 'reserveBch', 'bch'] as const;
const TOKEN_KEYS = ['tokenReserveRaw', 'token_reserve_raw', 'tokenReserve', 'token_reserve', 'tokenAmount', 'token_amount', 'tokens', 'tokenBalance', 'token_balance'] as const;
const CATEGORY_KEYS = ['category', 'tokenCategory', 'token_category', 'categoryId', 'category_id'] as const;
const FEE_KEYS = ['feeTier', 'fee_tier', 'feeLabel', 'fee'] as const;
const FEE_LEVEL_KEYS = ['feeLevel', 'fee_level', 'level', 'feeTier', 'fee_tier'] as const;
const FEE_BPS_KEYS = ['feeBps', 'fee_bps'] as const;

function readCategory(pool: Json): string | null {
  const direct = pick(pool, CATEGORY_KEYS);
  const nested = isRecord(pool.token) ? pick(pool.token, ['category', 'id']) : undefined;
  const value = direct ?? nested;
  return typeof value === 'string' && /^[0-9a-fA-F]{64}$/.test(value) ? value.toLowerCase() : null;
}

function readBchSats(pool: Json): bigint | null {
  const sats = wholeNumber(pick(pool, SATS_KEYS));
  if (sats !== null) return sats;
  const loose = pick(pool, BCH_DECIMAL_KEYS);
  return bchDecimalToSats(loose);
}

function readFeeLabel(pool: Json): string {
  const value = pick(pool, FEE_KEYS);
  if (typeof value === 'string') return value.trim().slice(0, 16);
  if (typeof value === 'number' && Number.isFinite(value)) return `${value}`.slice(0, 16);
  return '';
}

/**
 * The pool's fee fraction. Percent text ("0.3%") and basis points are unambiguous; a bare small
 * number under a tier or level key is read as a Guanaco fee level (0 to 5 are known). Anything else is unknown.
 */
function readFee(pool: Json): GuanacoFee | null {
  for (const key of FEE_KEYS) {
    const value = pool[key];
    if (typeof value === 'string') {
      const fromText = feeFromPercentText(value);
      if (fromText) return fromText;
    }
  }
  const bps = pick(pool, FEE_BPS_KEYS);
  if (typeof bps === 'number' || typeof bps === 'string') {
    const fromBps = feeFromBps(Number(bps));
    if (fromBps) return fromBps;
  }
  const level = pick(pool, FEE_LEVEL_KEYS);
  if (typeof level === 'number' || (typeof level === 'string' && /^\d+$/.test(level))) return feeFromLevel(Number(level));
  return null;
}

function poolList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return [];
  for (const key of ['pools', 'data', 'items', 'results']) {
    const inner = payload[key];
    if (Array.isArray(inner)) return inner;
  }
  return [];
}

/** Turns one indexer response into pools. Anything unreadable is skipped. */
export function parseGuanacoPools(payload: unknown): GuanacoPool[] {
  const pools: GuanacoPool[] = [];
  for (const entry of poolList(payload)) {
    if (!isRecord(entry)) continue;
    if (entry.state !== undefined && entry.state !== 'live') continue;
    if (entry.version !== undefined && entry.version !== 'v1') continue;
    if (entry.protocol !== undefined && entry.protocol !== 'guanaco') continue;
    const category = readCategory(entry);
    const bchSats = readBchSats(entry);
    const tokenRaw = wholeNumber(pick(entry, TOKEN_KEYS));
    if (!category || bchSats === null || tokenRaw === null || bchSats <= 0n || tokenRaw <= 0n) continue;
    const owner = typeof entry.owner === 'string' && /^[0-9a-fA-F]{40}$/.test(entry.owner) ? entry.owner.toLowerCase() : null;
    const lockingBytecode = typeof entry.lockingBytecode === 'string' && /^[0-9a-fA-F]+$/.test(entry.lockingBytecode) ? entry.lockingBytecode.toLowerCase() : null;
    const txid = typeof entry.txid === 'string' && /^[0-9a-fA-F]{64}$/.test(entry.txid) ? entry.txid.toLowerCase() : null;
    const vout = typeof entry.vout === 'number' && Number.isSafeInteger(entry.vout) && entry.vout >= 0 ? entry.vout : null;
    pools.push({ category, bchSats, tokenRaw, feeLabel: readFeeLabel(entry), fee: readFee(entry), owner, lockingBytecode, txid, vout, verified: false });
  }
  return pools;
}

/**
 * Checks each pool against its own on-chain address: the script rebuilt from its owner and a known fee
 * tier must hash to its locking bytecode. Pools that pass are marked verified and carry the fee that the
 * script proves. Pools that claim an owner and address but fail are dropped. Pools without that data are
 * kept unverified, which keeps them out of every quote.
 */
export async function verifyGuanacoPools(pools: readonly GuanacoPool[]): Promise<GuanacoPool[]> {
  const checked = await Promise.all(
    pools.map(async (pool): Promise<GuanacoPool | null> => {
      if (!pool.owner || !pool.lockingBytecode) return pool;
      try {
        const proven = await verifyGuanacoPool(pool.owner, pool.lockingBytecode);
        return proven ? { ...pool, fee: proven.fee, feeLabel: proven.label, verified: true } : null;
      } catch {
        return null;
      }
    }),
  );
  return checked.filter((pool): pool is GuanacoPool => pool !== null);
}

/** Marginal price of one pool, in BCH per whole token, scaled by LIMIT_PRICE_SCALE. */
export function poolSpotPriceScaled(pool: Pick<GuanacoPool, 'bchSats' | 'tokenRaw'>, tokenDecimals: number): bigint | null {
  if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18 || pool.tokenRaw <= 0n) return null;
  const numerator = pool.bchSats * 10n ** BigInt(tokenDecimals) * LIMIT_PRICE_SCALE;
  const denominator = pool.tokenRaw * 100_000_000n;
  const scaled = (numerator + denominator / 2n) / denominator;
  return scaled > 0n ? scaled : null;
}

/**
 * Compares Guanaco's price for a token with the Cauldron spot price. Uses the deepest Guanaco pool as
 * the reference, since that is where a trade would go. Returns null when there is no pool or the two
 * prices are so far apart that the data is more likely wrong than real.
 */
export function compareGuanacoSpot(
  pools: readonly GuanacoPool[],
  category: string,
  tokenDecimals: number,
  cauldronSpotScaled: bigint,
): GuanacoComparison | null {
  const wanted = category.toLowerCase();
  const mine = pools.filter((pool) => pool.category === wanted && pool.verified);
  if (mine.length === 0 || cauldronSpotScaled <= 0n) return null;
  const deepest = mine.reduce((best, pool) => (pool.bchSats > best.bchSats ? pool : best));
  const price = poolSpotPriceScaled(deepest, tokenDecimals);
  if (price === null) return null;
  if (price > cauldronSpotScaled * IMPLAUSIBLE_RATIO || price * IMPLAUSIBLE_RATIO < cauldronSpotScaled) return null;
  const diffBps = Number(((price - cauldronSpotScaled) * 10_000n) / cauldronSpotScaled);
  return {
    priceBchScaled: price,
    diffBps,
    poolCount: mine.length,
    depthSats: mine.reduce((sum, pool) => sum + pool.bchSats, 0n),
    feeLabel: deepest.feeLabel,
  };
}

export interface GuanacoRouteQuote {
  /** What you would receive from Guanaco for the same amount you supply, before network fees. */
  demandRaw: bigint;
  feeLabel: string;
  poolCount: number;
  /** The pool that gives this result. */
  pool: GuanacoPool;
}

/**
 * The best Guanaco result for the same amount Cauldron was quoted: across this token's pools with a
 * known fee, whichever pays out most. `direction` is the swap direction ('buy' pays BCH for tokens).
 */
export function bestGuanacoQuote(
  pools: readonly GuanacoPool[],
  category: string,
  direction: 'buy' | 'sell',
  supplyRaw: bigint,
): GuanacoRouteQuote | null {
  const wanted = category.toLowerCase();
  const usable = pools.filter((pool) => pool.category === wanted && pool.verified && pool.fee !== null);
  let best: GuanacoRouteQuote | null = null;
  for (const pool of usable) {
    const state = { bchSats: pool.bchSats, tokenRaw: pool.tokenRaw };
    const result = direction === 'buy' ? quoteGuanacoBuy(state, pool.fee!, supplyRaw) : quoteGuanacoSell(state, pool.fee!, supplyRaw);
    if (result && (best === null || result.demandRaw > best.demandRaw)) {
      best = { demandRaw: result.demandRaw, feeLabel: pool.feeLabel, poolCount: usable.length, pool };
    }
  }
  return best;
}

type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;

let cache: { at: number; pools: GuanacoPool[] } | null = null;
let inflight: Promise<GuanacoPool[]> | null = null;
let recentFailure: { until: number; error: Error } | null = null;

/** All live Guanaco pools that pass verification, cached for a minute. Failed requests cool down briefly. */
export function fetchGuanacoPools(fetchImpl: FetchLike = fetch as unknown as FetchLike, now: () => number = Date.now): Promise<GuanacoPool[]> {
  if (cache && now() - cache.at < CACHE_MS) return Promise.resolve(cache.pools);
  if (inflight) return inflight;
  if (recentFailure && now() < recentFailure.until) return Promise.reject(recentFailure.error);
  recentFailure = null;
  inflight = (async () => {
    try {
      const pools: GuanacoPool[] = [];
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
          const response = await fetchImpl(`${GUANACO_API_BASE}/pools?protocol=guanaco&limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`, { signal: controller.signal });
          if (!response.ok) throw new Error(`Guanaco pools request failed${response.status ? ` (HTTP ${response.status})` : ''}`);
          const payload = await response.json();
          pools.push(...parseGuanacoPools(payload));
          if (poolList(payload).length < PAGE_SIZE) break;
        } finally {
          clearTimeout(timer);
        }
      }
      const verified = await verifyGuanacoPools(pools);
      cache = { at: now(), pools: verified };
      recentFailure = null;
      return verified;
    } catch (error) {
      const failure = error instanceof Error ? error : new Error('Guanaco pool request failed');
      recentFailure = { until: now() + FAILURE_COOLDOWN_MS, error: failure };
      throw failure;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Test helper. */
export function resetGuanacoCache(): void {
  cache = null;
  inflight = null;
  recentFailure = null;
}
