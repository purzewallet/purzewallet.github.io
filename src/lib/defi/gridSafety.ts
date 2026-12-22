// Safety rules for the Auto spot grid. Pure decisions; App.vue applies them.
export const GRID_DROP_SETTLE_MS = 60_000;
/** A further fall of more than this (basis points) restarts the wait. */
export const GRID_DROP_FURTHER_BPS = 50n;
export const GRID_TRADE_SPACING_MS = 10_000;
export const GRID_MONITOR_GAP_MS = 3 * 60_000;

export interface GridDropGuard {
  /** Price before the drop: levels between it and the market are still to be bought. */
  from: bigint;
  low: bigint;
  since: number;
  released: boolean;
}

/**
 * Holds grid buys while the price is falling through two or more levels at once, until it has not made a
 * meaningfully lower low for GRID_DROP_SETTLE_MS. Returns null when there is nothing left to guard.
 */
export function gridDropGuard(
  guard: GridDropGuard | undefined,
  previous: bigint,
  market: bigint,
  unheldLevels: readonly bigint[],
  now: number,
): GridDropGuard | null {
  const from = guard && guard.from > previous ? guard.from : previous;
  const crossed = unheldLevels.filter((level) => from > level && market <= level).length;
  if (crossed === 0 || (!guard && crossed < 2)) return null;
  if (!guard || market * 10_000n < guard.low * (10_000n - GRID_DROP_FURTHER_BPS)) {
    return { from, low: market, since: now, released: false };
  }
  return { ...guard, from, released: guard.released || now - guard.since >= GRID_DROP_SETTLE_MS };
}

/** True when the price is more than the stop-loss percentage below the lowest grid level. */
export function gridBelowFloor(market: bigint, storedLowestLevel: string, stopLossHundredths: bigint): boolean {
  // Saved levels are already scaled integers (same scale as the market price): never re-parse them as decimals.
  const lowest = BigInt(storedLowestLevel);
  return stopLossHundredths > 0n && market > 0n && market * 10_000n <= lowest * (10_000n - stopLossHundredths);
}
