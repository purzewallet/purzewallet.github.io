// Autopilot history: totals, per-token results, an AI-ready export, and settings tuned from past runs.
// Read-only. Nothing here places an order or starts a run; a suggestion only changes form text that the user
// still sees, and that parseAutopilotSettings still validates.
import {
  AUTOPILOT_MAX_BUY_TIMEOUT_MINUTES,
  AUTOPILOT_MAX_LOSS_CAP_HUNDREDTHS,
  AUTOPILOT_MAX_PATIENCE_HOURS,
  AUTOPILOT_ROUND_FEE_SATS,
  parseAutopilotSettings,
  type AutopilotSettingsInput,
} from './defi/autopilot';
import { recommendedMinTvlSats } from './defi/autopilotAssist';
import { formatFixedDecimal, parseFixedDecimal } from './defi/limitOrderMath';
import { insights, roundStats, type ReportRound, type RunReport } from './runReport';

export const AUTOPILOT_EXPORT_SCHEMA = 'purze-autopilot-report/1';
/** Finished runs used for tuning suggestions. */
export const TUNING_RUN_WINDOW = 8;
/** Closed rounds with a price path needed before a profit-per-round change is suggested. */
export const TUNING_MIN_ROUNDS = 5;

const FEE_SATS = Number(AUTOPILOT_ROUND_FEE_SATS);

export const finishedAutopilotReports = (reports: readonly RunReport[]): RunReport[] =>
  reports.filter((report) => report.kind === 'autopilot' && report.endedAt !== undefined).sort((a, b) => b.startedAt - a.startedAt);

// --- Reading a report's saved settings ---------------------------------------------------------------

export interface ReportSettingsNumbers {
  fundBch?: number;
  targetPercent?: number;
  maxLossPercent?: number;
  minLiquidityBch?: number;
  roundGainPercent?: number;
  roundStopPercent?: number;
  patienceHours?: number;
  buyTimeoutMinutes?: number;
}

const num = (value: string | undefined): number | undefined => {
  const parsed = Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : undefined;
};

export function settingsNumbers(report: RunReport): ReportSettingsNumbers {
  const s = report.settings;
  return {
    fundBch: num(s.Fund),
    targetPercent: num(s['Target gain']),
    maxLossPercent: num(s['Total loss cap']),
    minLiquidityBch: num(s['Min. liquidity']),
    roundGainPercent: num(s['Profit per round']),
    roundStopPercent: num(s['Exit loss per round']),
    patienceHours: num(s.Patience),
    buyTimeoutMinutes: num(s['Buy timeout']),
  };
}

// --- Totals ------------------------------------------------------------------------------------------

export interface HistoryTotals {
  runs: number;
  /** Runs with a known result (not ended while tokens were still held). */
  knownRuns: number;
  netSats: number;
  profitableRuns: number;
  losingRuns: number;
  roundsClosed: number;
  roundsWon: number;
  /** 0 to 100, or null with no closed rounds. */
  winRate: number | null;
  noFill: number;
  /** Average minutes a closed round took, or null. */
  avgRoundMinutes: number | null;
  bestRunSats: number | null;
  worstRunSats: number | null;
}

export function historyTotals(reports: readonly RunReport[]): HistoryTotals {
  const known = reports.filter((report) => report.pnlSats !== undefined);
  const rounds = reports.flatMap((report) => report.rounds);
  const stats = roundStats(rounds);
  const timed = rounds.filter((round) => round.profitSats !== undefined && round.endedAt !== undefined);
  const pnl = known.map((report) => report.pnlSats!);
  return {
    runs: reports.length,
    knownRuns: known.length,
    netSats: pnl.reduce((sum, value) => sum + value, 0),
    profitableRuns: pnl.filter((value) => value > 0).length,
    losingRuns: pnl.filter((value) => value < 0).length,
    roundsClosed: stats.closed,
    roundsWon: stats.wins,
    winRate: stats.closed ? (stats.wins / stats.closed) * 100 : null,
    noFill: stats.noFill,
    avgRoundMinutes: timed.length ? timed.reduce((sum, round) => sum + (round.endedAt! - round.startedAt), 0) / timed.length / 60_000 : null,
    bestRunSats: pnl.length ? Math.max(...pnl) : null,
    worstRunSats: pnl.length ? Math.min(...pnl) : null,
  };
}

export interface TokenResult { token: string; rounds: number; wins: number; netSats: number }

/** Per-token results over closed rounds, best first. */
export function tokenBreakdown(reports: readonly RunReport[]): TokenResult[] {
  const map = new Map<string, TokenResult>();
  for (const round of reports.flatMap((report) => report.rounds)) {
    if (round.profitSats === undefined) continue;
    const entry = map.get(round.token) ?? { token: round.token, rounds: 0, wins: 0, netSats: 0 };
    entry.rounds++;
    if (round.profitSats > 0) entry.wins++;
    entry.netSats += round.profitSats;
    map.set(round.token, entry);
  }
  return [...map.values()].sort((a, b) => b.netSats - a.netSats);
}

/** How the closed rounds ended, e.g. { target: 4, 'stop-loss': 2 }. */
export function exitBreakdown(reports: readonly RunReport[]): Record<string, number> {
  return roundStats(reports.flatMap((report) => report.rounds)).outcomes;
}

// --- Export for an AI --------------------------------------------------------------------------------

const toBch = (sats: number | undefined) => (sats === undefined ? undefined : Number((sats / 1e8).toFixed(8)));
const round2 = (value: number | undefined) => (value === undefined ? undefined : Number(value.toFixed(2)));
const drop = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

function exportRound(round: ReportRound) {
  return drop({
    n: round.n,
    token: round.token,
    outcome: round.outcome ?? 'open',
    profitBch: toBch(round.profitSats),
    costBch: toBch(round.costSats),
    profitPercentOfCost: round.profitSats !== undefined && round.costSats ? round2((round.profitSats / round.costSats) * 100) : undefined,
    heldMinutes: round.endedAt ? Math.round((round.endedAt - round.startedAt) / 60_000) : undefined,
    bestMovePercent: round2(round.maxUpPct),
    worstMovePercent: round2(round.maxDownPct),
    pickScore: round.score,
    change24hPercent: round2(round.change24h),
    trend7dPercent: round2(round.trendPct),
    range7dPercent: round2(round.rangePct),
    poolTvlBch: toBch(round.tvlSats),
  });
}

export interface ExportOptions {
  /** Add the last timeline lines of each run. */
  includeTimeline?: boolean;
  /** Per run, cap on rounds listed (newest kept). */
  maxRoundsPerRun?: number;
  now?: number;
}

/** A compact, wallet-free description of runs. No wallet name, no addresses, no transaction ids. */
export function exportRuns(reports: readonly RunReport[], options: ExportOptions = {}) {
  const maxRounds = options.maxRoundsPerRun ?? 40;
  return {
    schema: AUTOPILOT_EXPORT_SCHEMA,
    generatedAt: new Date(options.now ?? Date.now()).toISOString(),
    note: 'Profit and loss figures are in BCH and include miner fees. Percent fields are percent, not fractions.',
    runs: reports.map((report) => {
      const stats = roundStats(report.rounds);
      const settings = settingsNumbers(report);
      const fund = settings.fundBch;
      const gain = settings.roundGainPercent ?? 0;
      const stop = settings.roundStopPercent ?? 0;
      const feePercent = fund ? (FEE_SATS / 1e8 / fund) * 100 : undefined;
      return drop({
        startedAt: new Date(report.startedAt).toISOString(),
        durationMinutes: report.endedAt ? Math.round((report.endedAt - report.startedAt) / 60_000) : undefined,
        status: report.status,
        endedBecause: report.endReason || undefined,
        settings: drop({
          fundBch: settings.fundBch,
          targetGainPercent: settings.targetPercent,
          totalLossCapPercent: settings.maxLossPercent,
          minLiquidityBch: settings.minLiquidityBch,
          profitPerRoundPercent: settings.roundGainPercent,
          exitLossPerRoundPercent: settings.roundStopPercent,
          patienceHours: settings.patienceHours,
          buyTimeoutMinutes: settings.buyTimeoutMinutes,
        }),
        result: drop({
          netBch: toBch(report.pnlSats),
          netPercentOfFund: report.pnlSats !== undefined && fund ? round2((report.pnlSats / 1e8 / fund) * 100) : undefined,
          stillHoldingTokens: report.pnlSats === undefined ? true : undefined,
          roundsWon: stats.wins,
          roundsLost: stats.losses,
          buysNeverFilled: stats.noFill,
          averageWinBch: toBch(stats.avgWin),
          averageLossBch: toBch(stats.avgLoss),
          exits: stats.outcomes,
          breakEvenWinRatePercent: gain && stop ? round2((stop / (stop + gain)) * 100) : undefined,
          estimatedFeePercentOfFundPerRound: round2(feePercent),
        }),
        scans: report.scans.total ? { total: report.scans.total, withAPick: report.scans.picked, noPickReasons: report.scans.empty } : undefined,
        rounds: report.rounds.slice(-maxRounds).map(exportRound),
        observationsFromPurze: insights(report),
        timeline: options.includeTimeline ? report.events.slice(-30).map((event) => `${new Date(event.at).toISOString()} ${event.text}`) : undefined,
      });
    }),
  };
}

export const AI_RESPONSE_KEY = 'purzeAutopilotSettings';

/** The ranges Purze enforces, so an AI can stay inside them. */
export function settingLimitsText(): string {
  return [
    'fund: at least 0.01 BCH (not part of your answer; the user chooses it)',
    'targetPercent: 1 to 100 (percent of the fund)',
    `maxLossPercent: 0 to ${Number(AUTOPILOT_MAX_LOSS_CAP_HUNDREDTHS) / 100}`,
    'minLiquidityBch: any amount; below 5 BCH pools are thin',
    'profitPerRoundPercent: 1 to 50',
    'exitLossPerRoundPercent: 1 to 30',
    `patienceHours: 1 to ${AUTOPILOT_MAX_PATIENCE_HOURS} (whole number)`,
    `buyTimeoutMinutes: 5 to ${AUTOPILOT_MAX_BUY_TIMEOUT_MINUTES} (whole number)`,
  ].join('\n');
}

/** The full message to paste into an AI chat. Plain text, no wallet details. */
export function buildAnalysisPrompt(reports: readonly RunReport[], options: ExportOptions = {}): string {
  const data = JSON.stringify(exportRuns(reports, options));
  const many = reports.length > 1;
  return [
    `I use "Purze Autopilot", an experimental feature in a Bitcoin Cash (BCH) wallet. It trades CashTokens on the Cauldron DEX in repeated rounds with limit orders. Please review ${many ? `my last ${reports.length} runs` : 'my run'} and tell me how to improve my settings. I know trading can lose money; I want a careful, honest analysis, not hype.`,
    '',
    'HOW IT WORKS',
    '- I set a fund (BCH) and a target gain. Autopilot repeats rounds until the fund has grown by that gain.',
    '- Each round: pick a token with enough pool liquidity (min. liquidity), buy with a limit order about 0.6% above market, then place a sell limit order at the buy price plus "profit per round" plus estimated miner fees (about 4,000 sats per round).',
    '- A round is closed at market (up to 5% below market) when the price falls "exit loss per round" below the entry, when the sell has not filled after "patience" hours, or when the "total loss cap" of the whole fund is reached.',
    '- A buy that does not fill within "buy timeout" minutes is cancelled and another token is picked.',
    '- Pool fee is about 0.3% per swap. On thin pools my own trade moves the price.',
    '',
    'ALLOWED RANGES',
    settingLimitsText(),
    '',
    'MY DATA (JSON)',
    data,
    '',
    'WHAT I WANT',
    '1. Summarize how the runs went in plain words: wins, losses, and why rounds ended the way they did.',
    '2. Point out which settings most likely helped or hurt, using the numbers (win rate versus break-even win rate, fee drag, near-misses that rose partway to the target, patience exits, buys that never filled, pool size versus my fund size).',
    '3. Say how sure you are. With few rounds, say so, and do not overfit.',
    '4. Suggest specific new values for the settings above, with one line of reasoning each, and note the main risk of each change.',
    '5. End your answer with ONE JSON block in exactly this shape, using only numbers, inside the allowed ranges, and nothing else in the block:',
    '```json',
    `{"${AI_RESPONSE_KEY}": {"targetPercent": 0, "maxLossPercent": 0, "minLiquidityBch": 0, "profitPerRoundPercent": 0, "exitLossPerRoundPercent": 0, "patienceHours": 0, "buyTimeoutMinutes": 0}}`,
    '```',
  ].join('\n');
}

// --- Taking an AI's answer back ----------------------------------------------------------------------

const REPLY_FIELDS: [keyof typeof FIELD_MAP, keyof AutopilotSettingsInput, string][] = [
  ['targetPercent', 'targetValue', 'Target gain'],
  ['maxLossPercent', 'maxLossPercent', 'Total loss cap'],
  ['minLiquidityBch', 'minTvlBch', 'Min. liquidity'],
  ['profitPerRoundPercent', 'roundGainPercent', 'Profit / round'],
  ['exitLossPerRoundPercent', 'roundStopPercent', 'Exit loss / round'],
  ['patienceHours', 'patienceHours', 'Patience'],
  ['buyTimeoutMinutes', 'buyTimeoutMinutes', 'Buy timeout'],
];
const FIELD_MAP = {
  targetPercent: true, maxLossPercent: true, minLiquidityBch: true, profitPerRoundPercent: true,
  exitLossPerRoundPercent: true, patienceHours: true, buyTimeoutMinutes: true,
};
const NUMBER_TEXT = /^\d{1,6}(\.\d{1,8})?$/;

/** Every top-level JSON object in a piece of text (an AI answer usually wraps one in a code fence). */
export function extractJsonObjects(text: string): unknown[] {
  const found: unknown[] = [];
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i++) {
      const char = text[i];
      if (inString) {
        if (char === '\\') i++;
        else if (char === '"') inString = false;
      } else if (char === '"') inString = true;
      else if (char === '{') depth++;
      else if (char === '}' && --depth === 0) {
        try {
          found.push(JSON.parse(text.slice(start, i + 1)));
        } catch { /* not JSON: keep looking */ }
        break;
      }
    }
  }
  return found;
}

export type AiReplyResult =
  | { ok: true; input: AutopilotSettingsInput; changes: string[]; warnings: string[] }
  | { ok: false; error: string };

/**
 * Reads the JSON block from an AI answer, checks every value with the same rules as the form, and returns the
 * form text to fill in. The fund and target type are never taken from the answer.
 */
export function parseAiReply(text: string, current: AutopilotSettingsInput): AiReplyResult {
  const candidates = extractJsonObjects(text) as Record<string, unknown>[];
  const block = candidates.find((item) => item && typeof item === 'object' && AI_RESPONSE_KEY in item)?.[AI_RESPONSE_KEY]
    ?? candidates.find((item) => item && typeof item === 'object' && REPLY_FIELDS.filter(([key]) => key in item).length >= 3);
  if (!block || typeof block !== 'object') return { ok: false, error: `No settings block found. The answer should end with a JSON block that starts with "${AI_RESPONSE_KEY}".` };
  const values = block as Record<string, unknown>;

  const next: AutopilotSettingsInput = { ...current, targetKind: 'percent' };
  const changes: string[] = [];
  let used = 0;
  for (const [key, field, label] of REPLY_FIELDS) {
    const raw = values[key];
    if (raw === undefined || raw === null) continue;
    const textValue = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : typeof raw === 'string' ? raw.trim() : '';
    if (!NUMBER_TEXT.test(textValue)) return { ok: false, error: `${label}: "${String(raw).slice(0, 20)}" is not a plain number.` };
    used++;
    const before = current[field] as string;
    (next as unknown as Record<string, string>)[field] = textValue;
    if (normalizeNumber(before) !== normalizeNumber(textValue) || (field === 'targetValue' && current.targetKind !== 'percent')) {
      changes.push(`${label}: ${before.trim() || '—'} → ${textValue}`);
    }
  }
  if (used === 0) return { ok: false, error: 'The settings block has none of the expected values.' };
  try {
    const parsed = parseAutopilotSettings({ ...next, fundBch: next.fundBch.trim() || '0.01' });
    return { ok: true, input: next, changes, warnings: parsed.warnings };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

function normalizeNumber(value: string): string {
  const trimmed = value.trim();
  return /^\d*\.?\d*$/.test(trimmed) && trimmed !== '' ? String(Number(trimmed)) : trimmed;
}

// --- Tuning from past runs ---------------------------------------------------------------------------

export interface TuningSuggestion {
  id: string;
  title: string;
  reason: string;
  patch: Partial<AutopilotSettingsInput>;
}

/** What the rounds that have a price path would have made at a given profit per round (percent), in sats. */
export function replayProfitPerRound(rounds: readonly ReportRound[], gainPercent: number, currentGainPercent: number): number | null {
  let total = 0;
  let used = 0;
  for (const round of rounds) {
    if (round.profitSats === undefined || !round.costSats || round.maxUpPct === undefined) continue;
    used++;
    // A round that sold at the target did reach at least the current gain, even if the samples missed it.
    const reached = round.outcome === 'target' ? Math.max(round.maxUpPct, currentGainPercent) : round.maxUpPct;
    if (reached >= gainPercent) total += Math.round((round.costSats * gainPercent) / 100) - FEE_SATS;
    else total += round.profitSats;
  }
  return used >= TUNING_MIN_ROUNDS ? total : null;
}

const stripZeros = (text: string) => text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

export function tuningSuggestions(
  reports: readonly RunReport[],
  current: AutopilotSettingsInput,
): TuningSuggestion[] {
  const recent = finishedAutopilotReports(reports).filter((report) => !report.partialData).slice(0, TUNING_RUN_WINDOW);
  if (recent.length === 0) return [];
  const rounds = recent.flatMap((report) => report.rounds);
  const stats = roundStats(rounds);
  const out: TuningSuggestion[] = [];
  const currentGain = Number.parseFloat(current.roundGainPercent);
  const currentStop = Number.parseFloat(current.roundStopPercent);
  const label = `your last ${recent.length} run${recent.length === 1 ? '' : 's'}`;

  // 1. A lower profit per round, if the same rounds would have made more with it.
  if (currentGain > 1) {
    const actual = replayProfitPerRound(rounds, currentGain, currentGain);
    if (actual !== null) {
      let best = { gain: currentGain, total: actual };
      for (let gain = Math.ceil(currentGain * 2) / 2 - 0.5; gain >= 1; gain -= 0.5) {
        const total = replayProfitPerRound(rounds, gain, currentGain);
        if (total !== null && total > best.total) best = { gain, total };
      }
      const improvement = best.total - actual;
      if (best.gain < currentGain && improvement >= Math.max(FEE_SATS, Math.abs(actual) * 0.1)) {
        out.push({
          id: 'lower-gain',
          title: `Profit per round ${stripZeros(best.gain.toFixed(2))}%`,
          reason: `In ${label}, rounds often rose part of the way to ${currentGain}% and then fell back. Replaying them at ${stripZeros(best.gain.toFixed(2))}% would have made about ${(improvement / 1e8).toFixed(8)} BCH more. Price samples can miss short spikes, so treat this as an estimate.`,
          patch: { roundGainPercent: stripZeros(best.gain.toFixed(2)) },
        });
      }
    }
  }

  // 2. Buys that never fill.
  if (stats.noFill >= 2 && stats.noFill >= rounds.length * 0.25) {
    const timeout = Number.parseInt(current.buyTimeoutMinutes, 10);
    const next = Math.min(Math.round((timeout || 30) * 1.5), AUTOPILOT_MAX_BUY_TIMEOUT_MINUTES);
    if (next > timeout) {
      out.push({
        id: 'longer-buy-timeout',
        title: `Buy timeout ${next} min`,
        reason: `${stats.noFill} of ${rounds.length} rounds in ${label} never filled their buy. A longer timeout gives the order more time before another token is picked. If it keeps happening, raise the minimum liquidity instead.`,
        patch: { buyTimeoutMinutes: String(next) },
      });
    }
  }

  // 3. Patience exits.
  const patienceExits = stats.outcomes.patience ?? 0;
  if (stats.closed >= 3 && patienceExits > stats.closed / 3) {
    const patience = Number.parseInt(current.patienceHours, 10);
    const next = Math.min(Math.round((patience || 12) * 1.5), AUTOPILOT_MAX_PATIENCE_HOURS);
    if (next > patience) {
      out.push({
        id: 'more-patience',
        title: `Patience ${next} h`,
        reason: `${patienceExits} of ${stats.closed} closed rounds ended at the patience limit, usually at a small loss or gain, before the target was reached. More time lets slow rounds finish, but keeps money in one token for longer.`,
        patch: { patienceHours: String(next) },
      });
    }
  }

  // 4. Many scans with no pick.
  const scans = recent.reduce((acc, report) => ({ total: acc.total + report.scans.total, picked: acc.picked + report.scans.picked }), { total: 0, picked: 0 });
  if (scans.total >= 5 && scans.picked / scans.total < 0.2) {
    try {
      const fund = parseFixedDecimal(current.fundBch.trim() || '0.01', 8);
      const gainBps = parseFixedDecimal(current.roundGainPercent, 2);
      const floor = recommendedMinTvlSats(fund, gainBps);
      const now = parseFixedDecimal(current.minTvlBch, 8);
      const half = now / 2n;
      // Never suggest a pool smaller than the one where this fund's own trades stay cheap.
      if (half >= floor) {
        out.push({
          id: 'lower-liquidity',
          title: `Min. liquidity ${stripZeros(formatFixedDecimal(half, 8))} BCH`,
          reason: `Only ${scans.picked} of ${scans.total} scans in ${label} found a token to trade. A smaller pool minimum widens the choice, and this fund is still small next to those pools.`,
          patch: { minTvlBch: stripZeros(formatFixedDecimal(half, 8)) },
        });
      }
    } catch { /* unreadable form values: no suggestion */ }
  }

  // 5. Losses much larger than wins, with a stop far from the gain.
  if (stats.closed >= TUNING_MIN_ROUNDS && stats.avgLoss < 0 && Math.abs(stats.avgLoss) > stats.avgWin * 1.5 && currentStop > currentGain * 1.2 && currentGain > 0) {
    const next = Math.max(1, Math.round(currentGain * 1.2 * 2) / 2);
    out.push({
      id: 'tighter-exit',
      title: `Exit loss ${stripZeros(next.toFixed(2))}%`,
      reason: `Your average loss was ${(Math.abs(stats.avgLoss) / 1e8).toFixed(8)} BCH against an average win of ${(stats.avgWin / 1e8).toFixed(8)} BCH. A tighter exit loss shrinks the losing rounds, at the price of more of them.`,
      patch: { roundStopPercent: stripZeros(next.toFixed(2)) },
    });
  }

  // Only offer what the form accepts and what changes something.
  return out.filter((suggestion) => {
    const changed = Object.entries(suggestion.patch).some(([key, value]) => normalizeNumber(String(current[key as keyof AutopilotSettingsInput])) !== normalizeNumber(String(value)));
    if (!changed) return false;
    try {
      parseAutopilotSettings({ ...current, ...suggestion.patch, fundBch: current.fundBch.trim() || '0.01' });
      return true;
    } catch {
      return false;
    }
  });
}

/** A short file name for a downloaded report. */
export function exportFileName(report: RunReport, extension: string): string {
  const day = new Date(report.startedAt).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  return `purze-autopilot-${day}.${extension}`;
}
