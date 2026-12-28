// When Autopilot has not been watching the market for a while (app closed, screen off, computer asleep),
// its open buy and its market exits wait for the person instead of acting on an outdated plan.
// Pure decisions; App.vue applies them.

/** A break longer than this asks before trading again. Short app switches stay below it. */
export const AUTOPILOT_STALE_AFTER_MS = 3 * 60_000;

export interface AutopilotWatch {
  runId: string;
  /** Last time Autopilot was visibly running. */
  seenAt: number;
  /** Set while waiting for the person's answer: when the break started. */
  heldSince: number | null;
}

export function observeAutopilot(previous: AutopilotWatch | null, runId: string, fallbackSeenAt: number, now: number): AutopilotWatch {
  const watch = previous?.runId === runId ? previous : { runId, seenAt: fallbackSeenAt, heldSince: null };
  if (watch.heldSince !== null) return watch;
  if (now - watch.seenAt > AUTOPILOT_STALE_AFTER_MS) return { ...watch, heldSince: watch.seenAt };
  return { ...watch, seenAt: now };
}

/** While held, only the original sell target may still trade: it can only fill at or above the planned price. */
export function autopilotHoldBlocksOrder(side: 'buy' | 'sell', phase: string | undefined): boolean {
  return !(side === 'sell' && phase === 'selling');
}

// --- Manual limit orders and spot grids ---------------------------------------------------------------

export interface TradingWatch {
  /** Last time orders and grids were visibly being checked. */
  seenAt: number;
  /** Orders and grids that existed across a break and have not been cleared to trade yet. */
  held: string[];
}

export function observeTrading(watch: TradingWatch, activeIds: readonly string[], now: number): TradingWatch {
  if (now - watch.seenAt <= AUTOPILOT_STALE_AFTER_MS) return { ...watch, seenAt: now };
  return { seenAt: now, held: [...new Set([...watch.held, ...activeIds])] };
}

/** Resume asks first only when the failure is older than a normal break, or its time is unknown. */
export function resumeNeedsAsk(failedAt: number | undefined, now: number): boolean {
  return failedAt === undefined || now - failedAt > AUTOPILOT_STALE_AFTER_MS;
}

/**
 * The "last price" a recalculated grid should compare against. Normally today's price, so levels passed during the
 * break are not traded. A lot whose sell level is already below the market can still sell, at that level or better.
 */
export function rebaseGridReference(market: bigint, holdingSellLevels: readonly bigint[]): bigint {
  const passed = holdingSellLevels.filter((level) => level <= market);
  return passed.length === 0 ? market : passed.reduce((low, level) => (level < low ? level : low)) - 1n;
}
