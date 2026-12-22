// End-of-run reports for Autopilot, Auto spot grid and manual limit orders.
// Read-only: it watches the saved run state and never changes a trade.
// Prices are BCH per whole token; money is sats.
export type RunKind = 'autopilot' | 'grid' | 'limit';

export interface ReportRound {
  key: string; n: number; token: string; startedAt: number; endedAt?: number; outcome?: string;
  score?: number; change24h?: number; rangePct?: number; trendPct?: number;
  entry?: number; maxUpPct?: number; maxDownPct?: number; costSats?: number; profitSats?: number;
  /** Pool liquidity (TVL, sats) of the token when it was picked. */
  tvlSats?: number;
}
export interface PriceStats { first: number; last: number; min: number; max: number; samples: number; below: number; above: number }
export interface RunReport {
  id: string; kind: RunKind; title: string; wallet: string; startedAt: number; endedAt?: number;
  status: string; endReason: string;
  settings: Record<string, string>;
  events: { at: number; text: string }[];
  rounds: ReportRound[];
  price?: PriceStats;
  lastSampleAt?: number;
  longestGapMs?: number;
  /** Result figures, ready to print. */
  result: Record<string, string>;
  pnlSats?: number;
  scans: { total: number; picked: number; empty: Record<string, number> };
  /** True when the run had already ended before recording began, so there is no price path or timeline. */
  partialData: boolean;
}

const MAX_EVENTS = 250;
export const MAX_REPORTS = 40;
/** Autopilot runs are what the history screen and AI review are for, so they get their own, larger allowance. */
export const MAX_AUTOPILOT_REPORTS = 60;
/** Older finished runs keep only this many timeline lines, to protect the browser's storage quota. */
export const COMPACT_EVENTS_KEEP = 60;
export const FULL_EVENTS_RUNS = 10;

export function newReport(id: string, kind: RunKind, title: string, wallet: string, startedAt: number): RunReport {
  return { id, kind, title, wallet, startedAt, status: 'running', endReason: '', settings: {}, events: [], rounds: [], result: {}, scans: { total: 0, picked: 0, empty: {} }, partialData: false };
}

export function addEvent(report: RunReport, text: string, at = Date.now()) {
  if (!text || report.events[report.events.length - 1]?.text === text) return;
  report.events.push({ at, text });
  // Keep the start of the run and the most recent events.
  if (report.events.length > MAX_EVENTS) report.events.splice(20, report.events.length - MAX_EVENTS);
}

export function setSettings(report: RunReport, next: Record<string, string>) {
  for (const [key, value] of Object.entries(next)) {
    const before = report.settings[key];
    if (before !== undefined && before !== value) addEvent(report, `Setting changed: ${key} ${before} → ${value}`);
  }
  report.settings = next;
}

export function samplePrice(report: RunReport, price: number, low?: number, high?: number) {
  if (!(price > 0) || !Number.isFinite(price)) return;
  const stats = report.price ?? { first: price, last: price, min: price, max: price, samples: 0, below: 0, above: 0 };
  stats.last = price;
  stats.min = Math.min(stats.min, price);
  stats.max = Math.max(stats.max, price);
  stats.samples++;
  if (low !== undefined && price < low) stats.below++;
  if (high !== undefined && price > high) stats.above++;
  report.price = stats;
}

export const bch = (sats: number) => `${sats > 0 ? '+' : ''}${(sats / 1e8).toFixed(8)} BCH`;
const pct = (value: number) => `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const price = (value: number) => value.toPrecision(5);

export interface RoundStats { closed: number; wins: number; losses: number; noFill: number; net: number; avgWin: number; avgLoss: number; outcomes: Record<string, number> }

export function roundStats(rounds: ReportRound[]): RoundStats {
  const closed = rounds.filter((round) => round.profitSats !== undefined);
  const wins = closed.filter((round) => round.profitSats! > 0);
  const losses = closed.filter((round) => round.profitSats! <= 0);
  const sum = (list: ReportRound[]) => list.reduce((total, round) => total + round.profitSats!, 0);
  const outcomes: Record<string, number> = {};
  for (const round of rounds) if (round.outcome) outcomes[round.outcome] = (outcomes[round.outcome] ?? 0) + 1;
  return {
    closed: closed.length, wins: wins.length, losses: losses.length, noFill: outcomes['no-fill'] ?? 0, net: sum(closed),
    avgWin: wins.length ? sum(wins) / wins.length : 0, avgLoss: losses.length ? sum(losses) / losses.length : 0, outcomes,
  };
}

/** Rule-based observations. Suggestions only: nothing is applied to any run. */
export function insights(report: RunReport): string[] {
  const out: string[] = [];
  const set = (key: string) => Number.parseFloat(report.settings[key] ?? '');
  if (report.kind === 'autopilot') {
    const stats = roundStats(report.rounds);
    const gain = set('Profit per round');
    const stop = set('Exit loss per round');
    if (gain > 0 && stop > 0) {
      const needed = (stop / (stop + gain)) * 100;
      out.push(`With +${gain}% / −${stop}% per round you need over ${needed.toFixed(0)}% winning rounds to break even, before fees and slippage.`);
      if (stats.closed >= 3 && (stats.wins / stats.closed) * 100 < needed) out.push('This run won less often than that. Consider stricter token filters or a smaller exit loss.');
    }
    const lost = report.rounds.filter((round) => (round.profitSats ?? 0) < 0);
    const nearMiss = lost.filter((round) => gain > 0 && (round.maxUpPct ?? 0) >= gain * 0.6).length;
    if (nearMiss) out.push(`${nearMiss} losing round(s) first rose at least 60% of the way to the target. A lower profit per round may have closed them as wins.`);
    if ((stats.outcomes.patience ?? 0) > stats.closed / 3 && stats.closed >= 2) out.push('Many rounds hit the patience limit: the target may be too far for these tokens.');
    if (stats.noFill >= 2) out.push(`${stats.noFill} buys never filled. Check pool depth against your fund size, or allow a longer buy timeout.`);
    const downtrend = lost.filter((round) => (round.trendPct ?? 0) < 0).length;
    if (downtrend >= 2) out.push(`${downtrend} losing rounds were bought in a falling 7-day trend. A tighter trend filter is worth testing.`);
    if (report.scans.total >= 5 && report.scans.picked / report.scans.total < 0.2) out.push('Most scans found no token. Minimum liquidity or the history checks may be too strict for this market.');
  }
  if (report.kind === 'grid' && report.price) {
    const stats = report.price;
    if (stats.samples >= 10 && stats.below / stats.samples > 0.3) out.push(`Price was below the grid ${Math.round((stats.below / stats.samples) * 100)}% of the time: the range was set too high or the token was trending down.`);
    if (stats.samples >= 10 && stats.above / stats.samples > 0.3) out.push(`Price was above the grid ${Math.round((stats.above / stats.samples) * 100)}% of the time: a higher or wider range would have kept trading.`);
    if (Number(report.result['Grid sells'] ?? 0) === 0) out.push('No grid level sold. Fewer, closer levels or a narrower range may trade more often.');
  }
  if (report.kind === 'grid' && report.result['Exit type'] === 'stop-loss' && report.pnlSats !== undefined) {
    const lost = (-report.pnlSats / (set('Investment') * 1e8)) * 100;
    const stop = set('Stop loss');
    if (stop > 0 && lost > stop * 1.5) out.push(`Stop loss was ${stop}% but the run lost ${lost.toFixed(1)}%: the price fell past the stop before the sale, or Purze was not checking at the time.`);
  }
  if (report.kind === 'limit' && report.status === 'cancelled' && report.price) {
    const limit = set('Limit price');
    const best = report.settings.Side === 'buy' ? report.price.min : report.price.max;
    if (limit > 0) out.push(`Closest the market came to your limit: ${pct(((best - limit) / limit) * 100)}.`);
  }
  if (report.partialData) out.push('This run ended before reporting was added, so price path and timeline are missing.');
  if (report.kind === 'autopilot' && roundStats(report.rounds).closed < 10) out.push('Small sample: compare several runs before changing settings.');
  return out;
}

export function summaryLines(report: RunReport): [string, string][] {
  const minutes = Math.round(((report.endedAt ?? Date.now()) - report.startedAt) / 60_000);
  const lines: [string, string][] = [
    ['Status', report.status], ['Ended because', report.endReason || '—'],
    ['Duration', minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`],
    ...Object.entries(report.result),
  ];
  if (report.kind === 'autopilot') {
    const stats = roundStats(report.rounds);
    lines.push(
      ['Rounds (won / lost / unfilled)', `${stats.wins} / ${stats.losses} / ${stats.noFill}`],
      ['Net from closed rounds', bch(stats.net)],
      ['Average win / loss', `${bch(stats.avgWin)} / ${bch(stats.avgLoss)}`],
      ['Scans (with a pick)', `${report.scans.total} (${report.scans.picked})`],
    );
  }
  if (report.price) {
    const { first, last, min, max } = report.price;
    lines.push(['Price first → last', `${price(first)} → ${price(last)} (${pct(((last - first) / first) * 100)})`], ['Price low / high', `${price(min)} / ${price(max)}`]);
  }
  return lines;
}

export function roundLine(round: ReportRound): string {
  const parts = [`#${round.n} ${round.token}: ${round.outcome ?? 'open'}`];
  if (round.profitSats !== undefined) parts.push(bch(round.profitSats));
  if (round.score !== undefined) parts.push(`score ${round.score}`);
  if (round.change24h !== undefined) parts.push(`24h ${pct(round.change24h)}`);
  if (round.trendPct !== undefined) parts.push(`7d trend ${pct(round.trendPct)}`);
  if (round.rangePct !== undefined) parts.push(`range ${round.rangePct.toFixed(1)}%`);
  if (round.maxUpPct !== undefined) parts.push(`best ${pct(round.maxUpPct)}, worst ${pct(round.maxDownPct ?? 0)}`);
  if (round.endedAt) parts.push(`${Math.round((round.endedAt - round.startedAt) / 60_000)} min`);
  return parts.join(' · ');
}

/** Plain text for pasting into a chat or note. The wallet name is left out on purpose. */
export function reportText(report: RunReport): string {
  const block = (title: string, lines: string[]) => (lines.length ? ['', title, ...lines] : []);
  return [
    `Purze ${report.title} — ${new Date(report.startedAt).toLocaleString()}`,
    ...summaryLines(report).map(([key, value]) => `${key}: ${value}`),
    ...block('SETTINGS', Object.entries(report.settings).map(([key, value]) => `${key}: ${value}`)),
    ...block('ROUNDS', report.rounds.map(roundLine)),
    ...block('NO-PICK SCAN REASONS', Object.entries(report.scans.empty).map(([why, count]) => `${count}× ${why}`)),
    ...block('OBSERVATIONS', insights(report).map((line) => `- ${line}`)),
    ...block('TIMELINE', report.events.map((event) => `${new Date(event.at).toLocaleTimeString()} ${event.text}`)),
  ].join('\n');
}
