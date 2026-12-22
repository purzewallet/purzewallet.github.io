/**
 * Guanaco V1 pool rules, written from Guanaco's public contract specification
 * (github.com/guanaco-fi/docs, contract/GuanacoV1.cash and GuanacoV1-CashAssembly.md).
 *
 * For every trade the covenant:
 *  - takes the absolute change of the pool's BCH balance as the trade size;
 *  - charges totalFee = trade size * feeNumerator / feeDenominator (integer division);
 *  - requires an allocation output of at least totalFee / 10 to the fixed buyback address;
 *  - keeps the other 90% of the fee in the pool and requires
 *      (newPoolBch - lpFee) * newPoolTokens >= oldPoolBch * oldPoolTokens.
 *
 * These helpers only quote and check. They build and sign nothing.
 */

/** Smallest BCH value a standard P2PKH output may carry; the allocation output is topped up to it. */
export const GUANACO_ALLOCATION_DUST_SATS = 546n;
/** Keeps a pool output comfortably above relay dust; a limit of transaction policy, not of the covenant. */
export const GUANACO_POOL_MIN_BCH_SATS = 1_000n;

export interface GuanacoFee {
  numerator: bigint;
  denominator: bigint;
}

/** Fee options named in the contract docs and the 1.1.0 release notes. */
export const GUANACO_FEE_TIERS: ReadonlyArray<GuanacoFee & { label: string }> = [
  { label: '0.01%', numerator: 1n, denominator: 10_000n },
  { label: '0.05%', numerator: 5n, denominator: 10_000n },
  { label: '0.1%', numerator: 1n, denominator: 1_000n },
  { label: '0.2%', numerator: 2n, denominator: 1_000n },
  { label: '0.3%', numerator: 3n, denominator: 1_000n },
  { label: '0.5%', numerator: 5n, denominator: 1_000n },
  { label: '1%', numerator: 1n, denominator: 100n },
];

/**
 * Fee level numbers, in the order the indexer uses. Levels 0 to 3 are in Guanaco's contract docs. Levels 4 and 5 were
 * confirmed from live pools: every pool listed at those levels rebuilt to its own address at 0.1% and 0.2%.
 * Level 6 (probably 0.5%) has not been seen yet, so it is left out rather than guessed.
 */
const KNOWN_LEVELS: ReadonlyArray<string> = ['0.01%', '0.05%', '0.3%', '1%', '0.1%', '0.2%'];

function tierByLabel(label: string): GuanacoFee | null {
  const found = GUANACO_FEE_TIERS.find((tier) => tier.label === label);
  return found ? { numerator: found.numerator, denominator: found.denominator } : null;
}

export function feeFromLevel(level: number): GuanacoFee | null {
  return Number.isInteger(level) && level >= 0 && level < KNOWN_LEVELS.length ? tierByLabel(KNOWN_LEVELS[level]) : null;
}

/** "0.3%", "0.30 %" and the like; only the tiers Guanaco offers are accepted. */
export function feeFromPercentText(text: string): GuanacoFee | null {
  const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(text);
  if (!match) return null;
  const canonical = `${Number(match[1])}%`;
  return tierByLabel(canonical);
}

export function feeFromBps(bps: number): GuanacoFee | null {
  if (!Number.isFinite(bps) || bps <= 0) return null;
  return tierByLabel(`${bps / 100}%`);
}

export function totalFee(tradeSats: bigint, fee: GuanacoFee): bigint {
  return (tradeSats * fee.numerator) / fee.denominator;
}

/** The BCH value the allocation output must carry in practice: at least a tenth of the fee, and not dust. */
export function allocationOutputSats(feeSats: bigint): bigint {
  const nominal = feeSats / 10n;
  return nominal > GUANACO_ALLOCATION_DUST_SATS ? nominal : GUANACO_ALLOCATION_DUST_SATS;
}

export interface PoolState {
  bchSats: bigint;
  tokenRaw: bigint;
}

/** The covenant's trade rules for one pool input and its successor output. */
export function covenantAccepts(before: PoolState, after: PoolState, fee: GuanacoFee, allocationValueSats: bigint): boolean {
  const delta = before.bchSats > after.bchSats ? before.bchSats - after.bchSats : after.bchSats - before.bchSats;
  const feeSats = totalFee(delta, fee);
  const nominal = feeSats / 10n;
  if (allocationValueSats < nominal) return false;
  const lpFee = feeSats - nominal;
  return (after.bchSats - lpFee) * after.tokenRaw >= before.bchSats * before.tokenRaw;
}

export interface GuanacoSwapQuote {
  /** What leaves the wallet toward the trade (BCH sats when buying, token units when selling). */
  supplyRaw: bigint;
  /** What the wallet receives, before network fees (token units when buying, BCH sats when selling). */
  demandRaw: bigint;
  poolBchAfterSats: bigint;
  poolTokensAfterRaw: bigint;
  feeSats: bigint;
  allocationSats: bigint;
}

function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/**
 * Buy tokens with up to `payBchSats` of BCH. The payment covers the BCH sent into the pool and the
 * allocation output; the largest pool deposit that fits is used.
 */
export function quoteGuanacoBuy(pool: PoolState, fee: GuanacoFee, payBchSats: bigint): GuanacoSwapQuote | null {
  if (pool.bchSats <= 0n || pool.tokenRaw <= 1n || payBchSats <= GUANACO_ALLOCATION_DUST_SATS) return null;
  const outlay = (deposit: bigint) => deposit + allocationOutputSats(totalFee(deposit, fee));
  let low = 0n;
  let high = payBchSats;
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    if (outlay(mid) <= payBchSats) low = mid;
    else high = mid - 1n;
  }
  if (low <= 0n) return null;
  const feeSats = totalFee(low, fee);
  const lpFee = feeSats - feeSats / 10n;
  const effective = pool.bchSats + low - lpFee;
  if (effective <= 0n) return null;
  const tokensKept = ceilDiv(pool.bchSats * pool.tokenRaw, effective);
  const tokensOut = pool.tokenRaw - tokensKept;
  if (tokensOut <= 0n || tokensKept <= 0n) return null;
  return {
    supplyRaw: outlay(low),
    demandRaw: tokensOut,
    poolBchAfterSats: pool.bchSats + low,
    poolTokensAfterRaw: tokensKept,
    feeSats,
    allocationSats: allocationOutputSats(feeSats),
  };
}

/**
 * Sell `tokensIn` token units. The pool releases BCH; the allocation output is paid out of that BCH,
 * so the wallet receives the rest.
 */
export function quoteGuanacoSell(pool: PoolState, fee: GuanacoFee, tokensIn: bigint): GuanacoSwapQuote | null {
  if (pool.bchSats <= GUANACO_POOL_MIN_BCH_SATS || pool.tokenRaw <= 0n || tokensIn <= 0n) return null;
  const k = pool.bchSats * pool.tokenRaw;
  const newTokens = pool.tokenRaw + tokensIn;
  const holds = (released: bigint) => {
    const feeSats = totalFee(released, fee);
    const lpFee = feeSats - feeSats / 10n;
    const remaining = pool.bchSats - released;
    return remaining >= GUANACO_POOL_MIN_BCH_SATS && (remaining - lpFee) * newTokens >= k;
  };
  let low = 0n;
  let high = pool.bchSats - GUANACO_POOL_MIN_BCH_SATS;
  while (low < high) {
    const mid = (low + high + 1n) / 2n;
    if (holds(mid)) low = mid;
    else high = mid - 1n;
  }
  if (low <= 0n) return null;
  const feeSats = totalFee(low, fee);
  const allocationSats = allocationOutputSats(feeSats);
  const net = low - allocationSats;
  if (net <= 0n) return null;
  return {
    supplyRaw: tokensIn,
    demandRaw: net,
    poolBchAfterSats: pool.bchSats - low,
    poolTokensAfterRaw: newTokens,
    feeSats,
    allocationSats,
  };
}
