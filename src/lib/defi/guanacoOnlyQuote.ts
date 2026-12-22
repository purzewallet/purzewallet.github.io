import type { SwapQuote } from './cauldronSwap';
import { LIMIT_PRICE_SCALE } from './limitOrderMath';
import { poolSpotPriceScaled, type GuanacoPool } from './guanaco';
import { quoteGuanacoBuy, quoteGuanacoSell, type GuanacoSwapQuote } from './guanacoMath';

/**
 * Quotes for tokens that have Guanaco pools but no Cauldron pool. It returns the same shape the swap sheet already
 * understands (a SwapQuote), so the sheet only has to call this one function in place of the Cauldron quote.
 * Pure and read-only: it never signs or sends anything, and nothing in the Cauldron code uses it.
 */

export type GuanacoOnlyQuoteResult =
  | { kind: 'ok'; quote: SwapQuote; pool: GuanacoPool }
  | { kind: 'unavailable'; message: string };

/** A pool thinner than this is treated as not tradable here. */
export const GUANACO_ONLY_MIN_DEPTH_SATS = 20_000n;

type Direction = 'buy' | 'sell';

function bestPool(pools: readonly GuanacoPool[], direction: Direction, supplyRaw: bigint): { pool: GuanacoPool; quote: GuanacoSwapQuote } | null {
  let best: { pool: GuanacoPool; quote: GuanacoSwapQuote } | null = null;
  for (const pool of pools) {
    const state = { bchSats: pool.bchSats, tokenRaw: pool.tokenRaw };
    const quote = direction === 'buy' ? quoteGuanacoBuy(state, pool.fee!, supplyRaw) : quoteGuanacoSell(state, pool.fee!, supplyRaw);
    if (quote && (best === null || quote.demandRaw > best.quote.demandRaw)) best = { pool, quote };
  }
  return best;
}

/** BCH per whole token, scaled like the Cauldron quote's prices. */
function averagePriceScaled(direction: Direction, supplyRaw: bigint, demandRaw: bigint, decimals: number): bigint {
  const bchSats = direction === 'buy' ? supplyRaw : demandRaw;
  const tokenRaw = direction === 'buy' ? demandRaw : supplyRaw;
  if (tokenRaw <= 0n) return 0n;
  const numerator = bchSats * 10n ** BigInt(decimals) * LIMIT_PRICE_SCALE;
  const denominator = tokenRaw * 100_000_000n;
  return (numerator + denominator / 2n) / denominator;
}

export function quoteGuanacoOnly(args: {
  pools: readonly GuanacoPool[];
  category: string;
  decimals: number;
  direction: Direction;
  edited: 'pay' | 'receive';
  amountRaw: bigint;
}): GuanacoOnlyQuoteResult {
  const { direction, edited, amountRaw, decimals } = args;
  const category = args.category.toLowerCase();
  const usable = args.pools.filter((pool) => pool.category === category && pool.verified && pool.fee !== null && pool.bchSats >= GUANACO_ONLY_MIN_DEPTH_SATS);
  if (usable.length === 0) return { kind: 'unavailable', message: 'No active Guanaco pool for this token' };
  if (amountRaw <= 0n) return { kind: 'unavailable', message: 'Enter an amount' };

  let chosen: { pool: GuanacoPool; quote: GuanacoSwapQuote } | null = null;
  if (edited === 'pay') {
    chosen = bestPool(usable, direction, amountRaw);
    if (!chosen) return { kind: 'unavailable', message: 'This amount is too small or too large for the Guanaco pool' };
  } else {
    // Exact amount to receive: find the smallest payment that delivers it. Output grows with the payment, so search for it.
    let high = 1n;
    let found = bestPool(usable, direction, high);
    while ((!found || found.quote.demandRaw < amountRaw) && high < 1n << 120n) {
      high *= 2n;
      found = bestPool(usable, direction, high);
    }
    if (!found || found.quote.demandRaw < amountRaw) return { kind: 'unavailable', message: 'The Guanaco pool cannot deliver that much' };
    let low = high / 2n;
    while (low + 1n < high) {
      const mid = (low + high) / 2n;
      const attempt = bestPool(usable, direction, mid);
      if (attempt && attempt.quote.demandRaw >= amountRaw) {
        high = mid;
        found = attempt;
      } else {
        low = mid;
      }
    }
    chosen = found;
  }

  const { pool, quote } = chosen;
  const deepest = usable.reduce((best, item) => (item.bchSats > best.bchSats ? item : best));
  const spot = poolSpotPriceScaled(deepest, decimals);
  const average = averagePriceScaled(direction, quote.supplyRaw, quote.demandRaw, decimals);
  let impactBps = 0n;
  if (spot !== null && spot > 0n) {
    const gap = direction === 'buy' ? average - spot : spot - average;
    impactBps = gap > 0n ? (gap * 10_000n) / spot : 0n;
  }
  return {
    kind: 'ok',
    pool,
    quote: {
      supplyRaw: quote.supplyRaw,
      demandRaw: quote.demandRaw,
      averagePriceBchScaled: average,
      spotPriceBchScaled: spot,
      impactBps,
      poolCount: usable.length,
    },
  };
}
