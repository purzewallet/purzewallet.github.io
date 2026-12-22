export type LimitOrderSide = 'buy' | 'sell';
export type LimitOrderStatus = 'active' | 'executing' | 'filled' | 'failed' | 'partial' | 'cancelled' | 'interrupted';

export interface LimitOrder {
  id: string;
  walletName: string;
  category: string;
  displayName: string;
  symbol?: string;
  decimals: number;
  side: LimitOrderSide;
  amountRaw: string;
  amountText: string;
  limitPriceBch: string;
  status: LimitOrderStatus;
  createdAt: number;
  updatedAt: number;
  /** Optional client-side expiration for manual orders. */
  expiresAt?: number;
  lastPrice?: string;
  message?: string;
  transactionIds: string[];
  /** Set when the order fills: the token amount (smallest units) and BCH (sats) that actually changed hands. */
  filledTokenRaw?: string;
  filledBchSats?: string;
  /** Total miner fee of the transaction chain, when the fill was built by Purze. */
  feeSats?: string;
  /** Set on orders placed by Autopilot, so they can be told apart in the order list. */
  autopilotRunId?: string;
}

/** 18 decimals so BCH-per-token prices of ultra-low-priced tokens (e.g. ~1e-13 BCH) keep several significant digits. */
export const LIMIT_PRICE_DECIMALS = 18;
export const LIMIT_PRICE_SCALE = 10n ** BigInt(LIMIT_PRICE_DECIMALS);
export const SATOSHIS_PER_BCH = 100_000_000n;

type DecimalRatio = { numerator: bigint; denominator: bigint };

function powerOfTen(decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error('Decimal precision must be between 0 and 18');
  }
  return 10n ** BigInt(decimals);
}

function parseDecimalRatio(value: string | number): DecimalRatio {
  const text = String(value).trim();
  if (text.length > 100) throw new Error('Price is too long');
  const match = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new Error(`Invalid positive decimal: ${text}`);

  const exponent = match[3] === undefined ? 0 : Number(match[3]);
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 30 || (match[2]?.length ?? 0) > 60) {
    throw new Error('Decimal exponent is out of range');
  }
  const fraction = match[2] ?? '';
  let numerator = BigInt(`${match[1]}${fraction}`);
  const scale = fraction.length - exponent;
  let denominator = 1n;
  if (scale > 0) denominator = 10n ** BigInt(scale);
  if (scale < 0) numerator *= 10n ** BigInt(-scale);
  if (numerator <= 0n) throw new Error('Price must be greater than zero');
  return { numerator, denominator };
}

export function parseFixedDecimal(value: string, decimals: number): bigint {
  powerOfTen(decimals);
  const text = value.trim();
  const match = /^(\d+)(?:\.(\d*))?$/.exec(text);
  if (!match) throw new Error('Enter a positive decimal amount');
  const fraction = match[2] ?? '';
  if (fraction.length > decimals) {
    throw new Error(`Use no more than ${decimals} decimal places`);
  }
  const result = BigInt(match[1]) * powerOfTen(decimals)
    + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (result <= 0n) throw new Error('Amount must be greater than zero');
  return result;
}

export function formatFixedDecimal(value: bigint, decimals: number): string {
  const scale = powerOfTen(decimals);
  const whole = value / scale;
  if (decimals === 0) return whole.toString();
  const fraction = (value % scale).toString().padStart(decimals, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

export function maxSpendAtLimitSats(amountRaw: bigint, limitPriceBchScaled: bigint, tokenDecimals: number): bigint {
  if (amountRaw <= 0n || limitPriceBchScaled <= 0n) throw new Error('Amount and limit price must be positive');
  const numerator = amountRaw * limitPriceBchScaled * SATOSHIS_PER_BCH;
  const denominator = powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE;
  return (numerator + denominator - 1n) / denominator;
}

export function marketPriceBchScaledFromSatsPerUnit(
  marketPriceSatsPerUnit: string | number,
  tokenDecimals: number,
): bigint {
  const market = parseDecimalRatio(marketPriceSatsPerUnit);
  const numerator = market.numerator * powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE;
  const denominator = market.denominator * SATOSHIS_PER_BCH;
  const scaledPrice = (numerator + denominator / 2n) / denominator;
  if (scaledPrice <= 0n) throw new Error('Market price is below the supported BCH-per-token precision');
  return scaledPrice;
}

/** The indexer returns BCH sats per smallest token unit; the order price is BCH per whole token. */
export function isLimitPriceTriggered(
  side: LimitOrderSide,
  marketPriceSatsPerUnit: string | number,
  limitPriceBchScaled: bigint,
  tokenDecimals: number,
): boolean {
  if (limitPriceBchScaled <= 0n) return false;
  const market = parseDecimalRatio(marketPriceSatsPerUnit);
  const marketAtLimitScale = market.numerator * LIMIT_PRICE_SCALE * powerOfTen(tokenDecimals);
  const targetAtMarketScale = limitPriceBchScaled * SATOSHIS_PER_BCH * market.denominator;
  return side === 'buy'
    ? marketAtLimitScale <= targetAtMarketScale
    : marketAtLimitScale >= targetAtMarketScale;
}

/** Checks a fresh Cauldron trade quote in integer arithmetic before signing or broadcasting. */
export function isTradeWithinLimit(
  side: LimitOrderSide,
  supply: bigint,
  demand: bigint,
  limitPriceBchScaled: bigint,
  tokenDecimals: number,
): boolean {
  if (supply <= 0n || demand <= 0n || limitPriceBchScaled <= 0n) return false;
  const tokenScale = powerOfTen(tokenDecimals);
  return side === 'buy'
    ? supply * tokenScale * LIMIT_PRICE_SCALE <= limitPriceBchScaled * SATOSHIS_PER_BCH * demand
    : demand * tokenScale * LIMIT_PRICE_SCALE >= limitPriceBchScaled * SATOSHIS_PER_BCH * supply;
}

export interface LimitMarketRelation {
  /** True when the order would execute right away because the market is already at or past the limit. */
  immediate: boolean;
  /** Limit price minus market price, in basis points of the market price (negative = limit below market). */
  diffBps: bigint;
}

/** Compares a limit with the market price using the same direction rules as isLimitPriceTriggered. */
export function limitOrderMarketRelation(
  side: LimitOrderSide,
  marketPriceBchScaled: bigint,
  limitPriceBchScaled: bigint,
): LimitMarketRelation {
  if (marketPriceBchScaled <= 0n || limitPriceBchScaled <= 0n) throw new Error('Prices must be positive');
  const diffBps = ((limitPriceBchScaled - marketPriceBchScaled) * 10_000n) / marketPriceBchScaled;
  const immediate = side === 'buy'
    ? limitPriceBchScaled >= marketPriceBchScaled
    : limitPriceBchScaled <= marketPriceBchScaled;
  return { immediate, diffBps };
}

/** Market price moved by a signed offset in basis points (e.g. -500n = 5% below market). */
export function limitPriceFromMarketOffset(marketPriceBchScaled: bigint, offsetBps: bigint): bigint {
  if (marketPriceBchScaled <= 0n) throw new Error('Market price must be positive');
  const price = (marketPriceBchScaled * (10_000n + offsetBps)) / 10_000n;
  if (price <= 0n) throw new Error('Offset would make the price zero or negative');
  return price;
}

/** Average BCH-per-whole-token price of a quoted trade (price impact included), at limit-price scale. */
export function tradeAveragePriceBchScaled(
  side: LimitOrderSide,
  supply: bigint,
  demand: bigint,
  tokenDecimals: number,
): bigint {
  if (supply <= 0n || demand <= 0n) throw new Error('Trade amounts must be positive');
  const bchSats = side === 'buy' ? supply : demand;
  const tokenUnits = side === 'buy' ? demand : supply;
  return (bchSats * powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE) / (tokenUnits * SATOSHIS_PER_BCH);
}

export interface DemandSearchResult<T> {
  demand: bigint;
  value: T;
}

/**
 * Finds the supply reduction whose demand is the largest one that does not exceed `targetDemand`.
 * `evaluate(reduction)` must give a demand that never increases as the reduction grows. For very cheap tokens
 * a single satoshi buys many token units, so the exact target is often unreachable; this returns the closest
 * amount below it (an exact hit wins). Returns null only when even a zero reduction is above the target
 * and no larger reduction gets back under it.
 */
export function findClosestDemandAtOrBelow<T>(
  totalSupply: bigint,
  targetDemand: bigint,
  evaluate: (reduction: bigint) => DemandSearchResult<T>,
): DemandSearchResult<T> | null {
  let low = 0n;
  let high = totalSupply;
  let best: DemandSearchResult<T> | null = null;
  while (low <= high) {
    const reduction = (low + high) / 2n;
    const candidate = evaluate(reduction);
    if (candidate.demand === targetDemand) return candidate;
    if (candidate.demand > targetDemand) {
      low = reduction + 1n;
    } else {
      if (best === null || candidate.demand > best.demand) best = candidate;
      if (reduction === 0n) break;
      high = reduction - 1n;
    }
  }
  return best;
}

/** A buy may land slightly below the requested amount (price step of one satoshi) but never far below it. */
export const BUY_MIN_FILL_PERCENT = 95n;

export function isBuyFillCloseEnough(filledDemand: bigint, requestedDemand: bigint): boolean {
  return filledDemand > 0n && filledDemand <= requestedDemand && filledDemand * 100n >= requestedDemand * BUY_MIN_FILL_PERCENT;
}

/**
 * A sell may land a unit or two below the requested amount when the pools cannot split it exactly, but it
 * never sells more than requested and never far less. The few tokens left over stay in the wallet.
 */
export const SELL_MIN_FILL_PERCENT = 95n;

export function isSellFillCloseEnough(filledSupply: bigint, requestedSupply: bigint): boolean {
  return filledSupply > 0n && filledSupply <= requestedSupply && filledSupply * 100n >= requestedSupply * SELL_MIN_FILL_PERCENT;
}

/**
 * Largest amount in [1, maxAmount - 1] that passes, for splitting a sell that moves the price too far in one trade.
 * A sell's average price only gets worse as it grows, so a binary search finds the boundary. Returns 0n when none passes.
 */
export function findLargestPassingAmount(maxAmount: bigint, passes: (amount: bigint) => boolean): bigint {
  let low = 1n;
  let high = maxAmount - 1n;
  let best = 0n;
  while (low <= high) {
    const amount = (low + high) / 2n;
    if (passes(amount)) {
      best = amount;
      low = amount + 1n;
    } else {
      high = amount - 1n;
    }
  }
  return best;
}

/** Cauldron safe maximum: a trade's average price (pool fee included) may be at most 5% worse than the pool price. */
export const MAX_PRICE_IMPACT_BPS = 500n;

/** How much worse than the pool price the average is, in basis points, rounded up. Negative when it is better. */
export function priceImpactBps(
  side: LimitOrderSide,
  supply: bigint,
  demand: bigint,
  poolSats: bigint,
  poolTokens: bigint,
): bigint {
  if (supply <= 0n || demand <= 0n || poolSats <= 0n || poolTokens <= 0n) throw new Error('Trade and pool amounts must be positive');
  const sats = side === 'buy' ? supply : demand;
  const tokens = side === 'buy' ? demand : supply;
  const atSpot = tokens * poolSats;
  const actual = sats * poolTokens;
  const worseBy = side === 'buy' ? actual - atSpot : atSpot - actual;
  const scaled = worseBy * 10_000n;
  return scaled > 0n ? (scaled + atSpot - 1n) / atSpot : scaled / atSpot;
}
