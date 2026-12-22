/**
 * Which trading feature holds how much of a balance. Display only: spending rules keep using the existing
 * locked-funds totals, and these figures are built from the same open orders, grids and Autopilot reservations.
 */

export type LockSource = 'limit' | 'grid' | 'autopilot';
export type LockParts = Record<LockSource, bigint>;

export interface LockBreakdown {
  bch: LockParts;
  tokens: Record<string, LockParts>;
}

export function emptyLockParts(): LockParts {
  return { limit: 0n, grid: 0n, autopilot: 0n };
}

export function emptyLockBreakdown(): LockBreakdown {
  return { bch: emptyLockParts(), tokens: {} };
}

export function addTokenLock(breakdown: LockBreakdown, category: string, source: LockSource, amount: bigint): void {
  if (amount <= 0n) return;
  const key = category.toLowerCase();
  breakdown.tokens[key] ??= emptyLockParts();
  breakdown.tokens[key][source] += amount;
}

export function lockTotal(parts: LockParts): bigint {
  return parts.limit + parts.grid + parts.autopilot;
}

/** Sources that hold something, largest first. */
export function lockSources(parts: LockParts | undefined): Array<{ source: LockSource; amount: bigint }> {
  if (!parts) return [];
  return (['limit', 'grid', 'autopilot'] as const)
    .map((source) => ({ source, amount: parts[source] }))
    .filter((entry) => entry.amount > 0n)
    .sort((a, b) => (a.amount > b.amount ? -1 : a.amount < b.amount ? 1 : 0));
}

export const LOCK_SOURCE_NAMES: Record<LockSource, string> = {
  limit: 'limit orders',
  grid: 'Spot Grids',
  autopilot: 'Autopilot',
};

/** "limit orders and Autopilot": the sources named for a tooltip or screen reader. */
export function describeLockSources(parts: LockParts | undefined): string {
  const names = lockSources(parts).map((entry) => LOCK_SOURCE_NAMES[entry.source]);
  if (names.length === 0) return 'trading';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export interface BalanceSplit {
  locked: bigint;
  free: bigint;
}

/** Splits a held amount into locked and free, never letting the locked part exceed what is held. */
export function splitBalance(held: bigint, locked: bigint): BalanceSplit {
  const cappedLocked = locked < 0n ? 0n : locked > held ? held : locked;
  return { locked: cappedLocked, free: held - cappedLocked };
}
