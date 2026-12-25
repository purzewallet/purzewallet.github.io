// Display only: folds rapid repeat failures into one Trade history entry. Stored trades are never changed.
import type { AutoSpotGridTrade } from './defi/autoSpotGrid';

export type HistoryEntry =
  | { kind: 'trade'; id: string; at: number; trade: AutoSpotGridTrade }
  | { kind: 'failed'; id: string; at: number; from: number; attempts: AutoSpotGridTrade[] };

/** Failures of the same side and amount join a group when each is within this gap of the one before it. */
export const FAILED_GROUP_GAP_MS = 60_000;

const timeOf = (trade: AutoSpotGridTrade) => trade.updatedAt ?? trade.createdAt ?? 0;

/** Returns entries newest first. */
export function groupTradeHistory(trades: readonly AutoSpotGridTrade[]): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  const open = new Map<string, Extract<HistoryEntry, { kind: 'failed' }>>();
  for (const trade of [...trades].sort((a, b) => timeOf(b) - timeOf(a))) {
    const at = timeOf(trade);
    if (trade.status !== 'failed') {
      entries.push({ kind: 'trade', id: trade.id, at, trade });
      continue;
    }
    const key = `${trade.side}:${trade.amountRaw}`;
    const group = open.get(key);
    if (group && group.from - at <= FAILED_GROUP_GAP_MS) {
      group.attempts.push(trade);
      group.from = at;
    } else {
      const next = { kind: 'failed' as const, id: `failed-${trade.id}`, at, from: at, attempts: [trade] };
      open.set(key, next);
      entries.push(next);
    }
  }
  return entries;
}
