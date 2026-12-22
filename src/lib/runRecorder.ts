// Turns the live Autopilot / grid / limit-order state into saved reports. It only reads that state.
import { ref } from 'vue';
import type { AutopilotRun } from './defi/autopilot';
import type { AutoSpotGrid } from './defi/autoSpotGrid';
import { LIMIT_PRICE_DECIMALS, marketPriceBchScaledFromSatsPerUnit, type LimitOrder } from './defi/limitOrderMath';
import { COMPACT_EVENTS_KEEP, FULL_EVENTS_RUNS, MAX_AUTOPILOT_REPORTS, MAX_REPORTS, addEvent, bch, newReport, samplePrice, setSettings, type ReportRound, type RunReport } from './runReport';

const STORAGE_KEY = 'purze.runReports.v1';
type Saved = { reports: RunReport[]; dismissed: string[] };

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Saved | null;
    if (saved && Array.isArray(saved.reports) && Array.isArray(saved.dismissed)) return saved;
  } catch { /* unreadable reports are dropped; trading state is elsewhere */ }
  return { reports: [], dismissed: [] };
}

const saved = load();
export const runReports = ref<RunReport[]>(saved.reports);
let dismissed = saved.dismissed;

export function saveReports() {
  const sorted = [...runReports.value].sort((a, b) => b.startedAt - a.startedAt);
  // Each kind keeps its own newest reports, so a busy grid never pushes Autopilot history out.
  // Never drop a run that is still going.
  const seen: Record<string, number> = {};
  runReports.value = sorted.filter((report) => {
    const index = seen[report.kind] = (seen[report.kind] ?? -1) + 1;
    if (!report.endedAt) return true;
    // Older finished Autopilot runs lose most of their timeline; rounds and results stay in full.
    if (report.kind === 'autopilot' && index >= FULL_EVENTS_RUNS && report.events.length > COMPACT_EVENTS_KEEP) {
      report.events = [...report.events.slice(0, 10), ...report.events.slice(-(COMPACT_EVENTS_KEEP - 10))];
    }
    return index < (report.kind === 'autopilot' ? MAX_AUTOPILOT_REPORTS : MAX_REPORTS);
  });
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ reports: runReports.value, dismissed: dismissed.slice(-300) }));
  } catch { /* storage full: reports stay in memory */ }
}

export function deleteReport(id: string) {
  dismissed.push(id);
  runReports.value = runReports.value.filter((report) => report.id !== id);
  saveReports();
}

function open(id: string, make: () => RunReport, ended: boolean): RunReport | null {
  if (dismissed.includes(id)) return null;
  let report = runReports.value.find((item) => item.id === id);
  if (!report) {
    report = make();
    report.partialData = ended;
    runReports.value.push(report);
    report = runReports.value[runReports.value.length - 1];
  }
  return report;
}

function close(report: RunReport, ended: boolean, at: number, reason: string) {
  report.endedAt = ended ? (report.endedAt ?? at) : undefined;
  report.endReason = ended ? reason : '';
}

const toBch = (scaled: bigint | string) => Number(scaled) / 10 ** LIMIT_PRICE_DECIMALS;
const percent = (value: string) => `${Number(value) / 100}%`;
const amount = (sats: string | number) => bch(Number(sats)).replace('+', '');

export interface PickInfo { category: string; name: string; symbol?: string; score: number; change24h?: number; rangePct?: number; trendPct?: number; tvlSats?: number }
const picks = new Map<string, PickInfo>();
let lastScanAt: number | null = null;

export function notePick(runId: string, pick: PickInfo) {
  picks.set(runId, pick);
}

export function recordAutopilot(run: AutopilotRun, marketScaled: bigint | null, scan: { finishedAt: number | null; note: string }) {
  const ended = run.status !== 'running' && run.status !== 'stopping';
  const report = open(run.id, () => newReport(run.id, 'autopilot', 'Autopilot run', run.walletName, run.startedAt), ended);
  if (!report) return;
  const config = run.config;
  setSettings(report, {
    Fund: amount(config.fundSats), 'Target gain': percent(config.targetHundredths), 'Total loss cap': percent(config.maxLossHundredths),
    'Min. liquidity': amount(config.minTvlSats), 'Profit per round': percent(config.roundGainBps), 'Exit loss per round': percent(config.roundStopBps),
    Patience: `${config.patienceMs / 3_600_000} h`, 'Buy timeout': `${config.buyTimeoutMs / 60_000} min`,
  });
  if (!ended && scan.finishedAt && scan.finishedAt !== lastScanAt && scan.finishedAt >= report.startedAt) {
    lastScanAt = scan.finishedAt;
    report.scans.total++;
    if (scan.note) report.scans.empty[scan.note] = (report.scans.empty[scan.note] ?? 0) + 1;
    else report.scans.picked++;
  }
  // Settled rounds first: the run keeps only the latest 30, the report keeps all.
  for (const record of [...run.history].reverse()) {
    let round = report.rounds.find((item) => item.n === record.n && item.outcome === undefined);
    if (!round) {
      if (report.rounds.some((item) => item.n === record.n && item.profitSats !== undefined)) continue;
      round = { key: `${record.n}-${record.endedAt}`, n: record.n, token: record.symbol ?? record.name, startedAt: record.endedAt };
      report.rounds.push(round);
    }
    Object.assign(round, { outcome: record.outcome, endedAt: record.endedAt, costSats: Number(record.costSats), profitSats: Number(record.profitSats) });
  }
  const live = run.round;
  // A round that vanished without being settled: the buy never filled, or the tokens were kept.
  for (const round of report.rounds) {
    if (round.outcome === undefined && round.key !== String(live?.startedAt)) {
      round.outcome = round.entry === undefined ? 'no-fill' : 'kept-or-open';
      round.endedAt = Date.now();
    }
  }
  if (live) {
    const key = String(live.startedAt);
    let round: ReportRound | undefined = report.rounds.find((item) => item.key === key);
    if (!round) {
      const pick = picks.get(run.id);
      report.rounds.push({
        key, n: live.n, token: live.symbol ?? live.name, startedAt: live.startedAt,
        ...(pick?.category === live.category ? { score: pick.score, change24h: pick.change24h, rangePct: pick.rangePct, trendPct: pick.trendPct, tvlSats: pick.tvlSats } : {}),
      });
      round = report.rounds[report.rounds.length - 1];
    }
    if (live.entryPriceBch) {
      round.entry = Number(live.entryPriceBch);
      if (marketScaled !== null && round.entry > 0) {
        const move = (toBch(marketScaled) / round.entry - 1) * 100;
        round.maxUpPct = Math.max(round.maxUpPct ?? move, move);
        round.maxDownPct = Math.min(round.maxDownPct ?? move, move);
      }
    }
  }
  const cash = Number(run.cashSats);
  report.status = run.status;
  report.result = { 'Cash in fund': amount(cash), ...(live || run.retainedPosition ? { 'Still in tokens': 'yes (not counted in the result)' } : {}) };
  report.pnlSats = live || run.retainedPosition ? undefined : cash - Number(config.fundSats);
  if (report.pnlSats !== undefined) report.result['Run result'] = bch(report.pnlSats);
  if (!/^Scanning/.test(run.message)) addEvent(report, run.message);
  close(report, ended, run.updatedAt, run.endedReason && run.status !== 'attention' ? run.endedReason : run.message);
}

export function recordGrid(grid: AutoSpotGrid) {
  const ended = grid.status !== 'active' && grid.status !== 'executing';
  const report = open(grid.id, () => newReport(grid.id, 'grid', `Spot grid · ${grid.symbol ?? grid.displayName}`, grid.walletName, grid.createdAt), ended);
  if (!report) return;
  const levels = (grid.levelPricesBch ?? []).map((level) => toBch(level));
  setSettings(report, {
    Investment: amount(grid.investmentSats), 'Range (USD)': `${grid.lowPriceUsd} – ${grid.highPriceUsd}`, Levels: String(grid.gridQuantity),
    'Take profit': `${grid.takeProfitPercent}%`, 'Stop loss': `${grid.stopLossPercent}%`,
    'Exit slippage': `${grid.exitSlippagePercent}%`, 'Trade tolerance': `${(grid.tradeToleranceBps ?? 50) / 100}%`,
  });
  if (!ended && grid.lastPriceBchScaled && grid.updatedAt !== report.lastSampleAt) {
    samplePrice(report, toBch(grid.lastPriceBchScaled), levels[0], levels[levels.length - 1]);
    if (report.lastSampleAt) report.longestGapMs = Math.max(report.longestGapMs ?? 0, grid.updatedAt - report.lastSampleAt);
    report.lastSampleAt = grid.updatedAt;
  }
  const done = grid.trades.filter((trade) => trade.status === 'completed');
  const total = (side: 'buy' | 'sell') => done.filter((trade) => trade.side === side).reduce((sum, trade) => sum + Number(trade.bchAmountSats ?? 0), 0);
  const held = grid.lots.filter((lot) => lot.status === 'holding').reduce((sum, lot) => sum + Number(lot.amountRaw), 0);
  // With nothing left in tokens the result is exact; lastPnlSats is only the estimate from before the sale.
  // After a half-recorded trade the saved cash and tokens are out of date, so there is no trustworthy result.
  const unsure = grid.status === 'partial' || grid.status === 'interrupted';
  report.pnlSats = unsure ? undefined : held === 0 ? Number(grid.cashBalanceSats) - Number(grid.investmentSats) : grid.lastPnlSats === undefined ? undefined : Number(grid.lastPnlSats);
  report.status = grid.status;
  report.result = {
    'Grid buys': String(done.filter((trade) => trade.side === 'buy' && trade.kind === 'grid').length),
    'Grid sells': String(done.filter((trade) => trade.side === 'sell' && trade.kind === 'grid').length),
    'Failed / partial trades': String(grid.trades.filter((trade) => trade.status === 'failed' || trade.status === 'partial').length),
    'BCH spent on buys': amount(total('buy')), 'BCH received from sells': amount(total('sell')),
    'Grid cash left': amount(grid.cashBalanceSats), 'Tokens still held': String(held / 10 ** grid.decimals),
    ...(report.pnlSats !== undefined ? { [held === 0 ? 'Final P/L' : 'Estimated P/L']: `${bch(report.pnlSats)} (${((report.pnlSats / Number(grid.investmentSats)) * 100).toFixed(1)}% of investment)` } : {}),
    ...(report.longestGapMs ? { 'Longest gap between price updates': `${Math.round(report.longestGapMs / 60_000)} min` } : {}),
    'Exit type': grid.exitReason ?? '—',
    ...(unsure ? { Warning: 'A trade was not fully recorded. Check the wallet for the real BCH and token balance.' } : {}),
  };
  for (const trade of grid.trades) {
    if (trade.status === 'pending') continue;
    const text = `${trade.kind} ${trade.side} ${trade.status}${trade.levelIndex !== undefined ? ` at level ${trade.levelIndex}` : ''}${trade.bchAmountSats ? ` for ${amount(trade.bchAmountSats)}` : ''}${trade.message ? ` — ${trade.message}` : ''} [${trade.id.slice(-4)}]`;
    if (!report.events.some((event) => event.text === text)) addEvent(report, text, trade.updatedAt ?? grid.updatedAt);
  }
  if (grid.message) addEvent(report, grid.message, grid.updatedAt);
  close(report, ended, grid.updatedAt, grid.message ?? grid.exitReason ?? grid.status);
}

export function recordLimit(order: LimitOrder) {
  if (order.autopilotRunId) return; // covered by the Autopilot report
  const ended = order.status !== 'active' && order.status !== 'executing';
  const report = open(order.id, () => newReport(order.id, 'limit', `Limit ${order.side} · ${order.symbol ?? order.displayName}`, order.walletName, order.createdAt), ended);
  if (!report) return;
  setSettings(report, {
    Side: order.side, Amount: order.amountText, 'Limit price': order.limitPriceBch,
    Expires: order.expiresAt ? new Date(order.expiresAt).toLocaleString() : 'never',
  });
  if (!ended && order.lastPrice) {
    try {
      samplePrice(report, toBch(marketPriceBchScaledFromSatsPerUnit(order.lastPrice, order.decimals)));
    } catch { /* unreadable price: skip the sample */ }
  }
  report.status = order.status;
  report.result = {
    ...(order.filledBchSats ? { [order.side === 'buy' ? 'BCH paid' : 'BCH received']: amount(order.filledBchSats) } : {}),
    ...(order.filledTokenRaw ? { 'Tokens filled': String(Number(order.filledTokenRaw) / 10 ** order.decimals) } : {}),
    ...(order.feeSats ? { 'Miner fee': `${order.feeSats} sats` } : {}),
    Transactions: String(order.transactionIds.length),
  };
  if (ended || order.message) addEvent(report, ended ? `Order ${order.status}${order.message ? `: ${order.message}` : ''}` : order.message!);
  close(report, ended, order.updatedAt, order.message ?? order.status);
}
