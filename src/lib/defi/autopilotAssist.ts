// Autopilot setup assistant (pure maths, no UI, no trading).
//
// Everything here only READS numbers the user already typed and the wallet balance, then explains what they imply
// and offers one-tap fixes. A "fix" is a patch of form fields: the user still has to see it, and the normal
// parseAutopilotSettings checks and consent box apply before anything runs.
//
// Price impact is an ESTIMATE from a constant-product pool: buying X of BCH into a pool holding R BCH moves the
// average price against you by about X / R, and selling back costs about the same, plus the pool fee each way.
// Cauldron's "TVL" may count both sides of the pool, so R is taken as half the TVL (the cautious reading).
import {
  AUTOPILOT_MAX_ROUND_GAIN_BPS,
  AUTOPILOT_MIN_FUND_SATS,
  AUTOPILOT_ROUND_FEE_SATS,
  parseAutopilotSettings,
  type AutopilotSettings,
  type AutopilotSettingsInput,
} from './autopilot';
import { formatFixedDecimal } from './limitOrderMath';

/** Cauldron pool fee per swap, in basis points (0.3%). */
export const AUTOPILOT_POOL_FEE_BPS = 30;
/** Round-trip price impact plus pool fees is kept under this share of the profit per round when a fix is suggested. */
export const AUTOPILOT_IMPACT_BUDGET_SHARE = 0.4;
/** Miner fees above this share of a winning round's gross gain are called out. */
export const AUTOPILOT_FEE_DRAG_WARN_SHARE = 0.25;
/** Fund shares offered by the quick-pick chips, in percent of the usable BCH. */
export const AUTOPILOT_FUND_SHARE_CHIPS = [25, 50, 75] as const;
/** The "Max" chip never goes above this share, so the wallet always keeps some BCH for fees. */
export const AUTOPILOT_FUND_MAX_SHARE_PERCENT = 90n;
const FUND_STEP_SATS = 10_000n; // 0.0001 BCH

// --- Spendable allowance -----------------------------------------------------------------------------

export interface SpendableInput {
  balanceSats: bigint;
  /** BCH held back by open buy orders. */
  ordersSats: bigint;
  /** BCH held back by spot grids. */
  gridsSats: bigint;
  /** BCH held back by another live Autopilot run (its cash that is not in an order). */
  autopilotSats: bigint;
  /** Left in the wallet for miner fees. */
  feeBufferSats: bigint;
}

export interface SpendableBreakdown {
  usableSats: bigint;
  /** Everything that is not usable, with a label for each non-zero part. */
  parts: { key: 'orders' | 'grids' | 'autopilot' | 'fees'; label: string; sats: bigint }[];
  /** Share of the wallet balance that is usable, 0 to 100. */
  usablePercent: number;
}

export function spendableBreakdown(input: SpendableInput): SpendableBreakdown {
  const nonNegative = (value: bigint) => (value > 0n ? value : 0n);
  const parts = [
    { key: 'orders' as const, label: 'Open buy orders', sats: nonNegative(input.ordersSats) },
    { key: 'grids' as const, label: 'Spot grids', sats: nonNegative(input.gridsSats) },
    { key: 'autopilot' as const, label: 'Running Autopilot', sats: nonNegative(input.autopilotSats) },
    { key: 'fees' as const, label: 'Miner-fee buffer', sats: nonNegative(input.feeBufferSats) },
  ].filter((part) => part.sats > 0n);
  const reserved = parts.reduce((sum, part) => sum + part.sats, 0n);
  const balance = nonNegative(input.balanceSats);
  const usableSats = balance > reserved ? balance - reserved : 0n;
  const usablePercent = balance > 0n ? Number((usableSats * 10_000n) / balance) / 100 : 0;
  return { usableSats, parts, usablePercent };
}

/**
 * A fund that is `percent` of the usable BCH, rounded down to 0.0001 BCH. Never above the Max share and never
 * below the minimum fund; null when the wallet cannot reach the minimum.
 */
export function fundFromSharePercent(usableSats: bigint, percent: number): bigint | null {
  if (usableSats < AUTOPILOT_MIN_FUND_SATS || !Number.isFinite(percent) || percent <= 0) return null;
  const maxFund = (usableSats * AUTOPILOT_FUND_MAX_SHARE_PERCENT) / 100n;
  let fund = (usableSats * BigInt(Math.round(Math.min(percent, 100) * 100))) / 10_000n;
  fund -= fund % FUND_STEP_SATS;
  if (fund > maxFund) fund = maxFund - (maxFund % FUND_STEP_SATS);
  if (fund < AUTOPILOT_MIN_FUND_SATS) fund = AUTOPILOT_MIN_FUND_SATS;
  return fund > maxFund ? null : fund;
}

/** The fund as a share of the usable BCH, in percent (0 when unknown). */
export function fundSharePercent(fundSats: bigint, usableSats: bigint): number {
  return usableSats > 0n ? Number((fundSats * 10_000n) / usableSats) / 100 : 0;
}

// --- Plan projection ---------------------------------------------------------------------------------

export interface PlanProjection {
  fundSats: bigint;
  /** Gross profit of one winning round, before miner fees. */
  grossWinSats: bigint;
  /** What one winning round keeps after estimated miner fees. */
  netWinSats: bigint;
  /** What one losing round costs at its exit loss: the stop plus fees (an exit at market can be worse). */
  netLossSats: bigint;
  /** Miner fees as a share of the gross win, 0 to 1+. */
  feeDragShare: number;
  /** Share of rounds that must win just to break even after fees, 0 to 1. */
  breakEvenWinRate: number;
  /** Winning rounds in a row that reach the target, if every round wins. */
  winsToTarget: number;
  /** Losing rounds in a row that reach the total loss cap. */
  lossesToCap: number;
  targetGainSats: bigint;
  worstCaseLossSats: bigint;
  /** Estimated round-trip cost of price impact plus pool fees, as a share of the fund; null without a pool size. */
  roundTripCostShare: number | null;
  /** That cost as a share of the gross win; null without a pool size. */
  impactVsGainShare: number | null;
}

/** Cautious BCH reserve of a pool: half its TVL. */
export function poolBchReserveSats(tvlSats: bigint): bigint {
  return tvlSats / 2n;
}

/** Estimated round-trip price impact plus pool fees as a share of the trade (0.02 = 2%). */
export function estimateRoundTripCostShare(fundSats: bigint, poolTvlSats: bigint): number | null {
  const reserve = poolBchReserveSats(poolTvlSats);
  if (reserve <= 0n || fundSats <= 0n) return null;
  const impact = Number(fundSats) / Number(reserve);
  return 2 * impact + (2 * AUTOPILOT_POOL_FEE_BPS) / 10_000;
}

export function projectAutopilotPlan(settings: AutopilotSettings, feeSats: bigint = AUTOPILOT_ROUND_FEE_SATS): PlanProjection {
  const fund = settings.fundSats;
  const grossWinSats = (fund * settings.roundGainBps) / 10_000n;
  const netWinSats = grossWinSats - feeSats;
  const netLossSats = (fund * settings.roundStopBps) / 10_000n + feeSats;
  const targetGainSats = (fund * settings.targetHundredths) / 10_000n;
  const worstCaseLossSats = (fund * settings.maxLossHundredths) / 10_000n;
  const win = Number(netWinSats > 0n ? netWinSats : 0n);
  const loss = Number(netLossSats);
  const roundTripCostShare = estimateRoundTripCostShare(fund, settings.minTvlSats);
  return {
    fundSats: fund,
    grossWinSats,
    netWinSats,
    netLossSats,
    feeDragShare: grossWinSats > 0n ? Number(feeSats) / Number(grossWinSats) : 1,
    breakEvenWinRate: win + loss > 0 ? loss / (win + loss) : 1,
    winsToTarget: netWinSats > 0n ? Number((targetGainSats + netWinSats - 1n) / netWinSats) : Infinity,
    lossesToCap: netLossSats > 0n ? Math.max(1, Math.floor(Number(worstCaseLossSats) / loss)) : Infinity,
    targetGainSats,
    worstCaseLossSats,
    roundTripCostShare,
    impactVsGainShare: roundTripCostShare !== null && grossWinSats > 0n
      ? (roundTripCostShare * Number(fund)) / Number(grossWinSats)
      : null,
  };
}

// --- Findings with one-tap fixes ---------------------------------------------------------------------

export type AssistSeverity = 'info' | 'warn' | 'bad';

export interface AssistFinding {
  id: string;
  severity: AssistSeverity;
  text: string;
  /** Form fields to change when the user taps "Fix". Empty when there is nothing to change. */
  patch: Partial<AutopilotSettingsInput>;
  /** Short button label for the fix, e.g. "Min. liquidity 3.2 BCH". */
  fixLabel?: string;
}

/**
 * The smallest pool (TVL, sats) at which a round trip (price impact plus pool fees on both swaps) stays within the
 * impact budget of the profit per round. 0n when the pool fees alone already use the budget: a deeper pool cannot
 * fix that, only a larger profit per round can.
 */
export function recommendedMinTvlSats(fundSats: bigint, roundGainBps: bigint): bigint {
  if (fundSats <= 0n || roundGainBps <= 0n) return 0n;
  // Budget in tenths of a basis point: 40% of the gain, minus the pool fee paid on both swaps.
  const roomTenthsBps = 4n * roundGainBps - 10n * 2n * BigInt(AUTOPILOT_POOL_FEE_BPS);
  if (roomTenthsBps <= 0n) return 0n;
  // 2 * X / R <= room (as a fraction of the fund)  =>  R >= 2 * X / room;  TVL = 2 * R.
  const reserve = (2n * fundSats * 100_000n + roomTenthsBps - 1n) / roomTenthsBps;
  const step = 10_000_000n; // round up to 0.1 BCH so the value reads cleanly
  return ((reserve * 2n + step - 1n) / step) * step;
}

/** The smallest profit per round (bps) at which miner fees stay under the fee-drag limit. */
export function recommendedRoundGainBps(fundSats: bigint, feeSats: bigint = AUTOPILOT_ROUND_FEE_SATS): bigint {
  if (fundSats <= 0n) return AUTOPILOT_MAX_ROUND_GAIN_BPS;
  const bps = (feeSats * 10_000n * 4n + fundSats - 1n) / fundSats; // fee <= 25% of the gross gain
  return ((bps + 9n) / 10n) * 10n; // up to 0.1%
}

const bchText = (sats: bigint) => formatFixedDecimal(sats, 8);
const pct = (share: number, digits = 1) => `${(share * 100).toFixed(digits).replace(/\.0+$/, '')}%`;
const hundredthsText = (bps: bigint) => formatFixedDecimal(bps, 2);

export interface AssistContext {
  /** BCH the wallet can use (after reserves), when known. */
  usableSats?: bigint;
  /** Tokens that meet the current minimum liquidity, when the scan has finished. */
  qualifyingTokens?: number;
}

/**
 * Plain-language checks of a valid setup. Returns [] when the form does not parse yet. Order: most important first.
 */
export function assistFindings(input: AutopilotSettingsInput, context: AssistContext = {}): AssistFinding[] {
  let settings: AutopilotSettings;
  try {
    settings = parseAutopilotSettings(input).settings;
  } catch {
    return [];
  }
  const plan = projectAutopilotPlan(settings);
  const out: AssistFinding[] = [];

  if (context.usableSats !== undefined && settings.fundSats > context.usableSats) {
    const safe = fundFromSharePercent(context.usableSats, 90);
    out.push({
      id: 'fund-too-big',
      severity: 'bad',
      text: `This fund is more than the ${bchText(context.usableSats)} BCH this wallet can use right now. Autopilot would not be able to start.`,
      patch: safe !== null ? { fundBch: formatFixedDecimal(safe, 8) } : {},
      ...(safe !== null ? { fixLabel: `Fund ${formatFixedDecimal(safe, 8)} BCH` } : {}),
    });
  }

  if (plan.roundTripCostShare !== null && plan.impactVsGainShare !== null) {
    const costText = pct(plan.roundTripCostShare, 2);
    if (plan.impactVsGainShare >= 1) {
      out.push({
        id: 'impact-high',
        severity: 'bad',
        text: `On the smallest pool you allow (${bchText(settings.minTvlSats)} BCH), buying and selling this fund costs about ${costText} of it in price impact and pool fees. That is more than the ${hundredthsText(settings.roundGainBps)}% you aim to win per round, so a round can lose even when the price rises.`,
        ...impactFix(settings),
      });
    } else if (plan.impactVsGainShare > AUTOPILOT_IMPACT_BUDGET_SHARE) {
      out.push({
        id: 'impact-medium',
        severity: 'warn',
        text: `On the smallest pool you allow, a round trip costs about ${costText} of the fund (${pct(plan.impactVsGainShare, 0)} of your profit per round) in price impact and pool fees. Estimate only.`,
        ...impactFix(settings),
      });
    }
  }

  if (plan.feeDragShare > AUTOPILOT_FEE_DRAG_WARN_SHARE && plan.grossWinSats > 0n) {
    const gain = recommendedRoundGainBps(settings.fundSats);
    const canRaise = gain <= AUTOPILOT_MAX_ROUND_GAIN_BPS && gain > settings.roundGainBps;
    out.push({
      id: 'fee-drag',
      severity: plan.netWinSats <= 0n ? 'bad' : 'warn',
      text: `Miner fees (about ${Number(AUTOPILOT_ROUND_FEE_SATS).toLocaleString('en-US')} sats per round) take ${pct(plan.feeDragShare, 0)} of each win on this fund. A bigger fund or a larger profit per round keeps more of it.`,
      patch: canRaise ? { roundGainPercent: hundredthsText(gain) } : {},
      ...(canRaise ? { fixLabel: `Profit / round ${hundredthsText(gain)}%` } : {}),
    });
  }

  if (plan.netWinSats > 0n) {
    const needed = plan.breakEvenWinRate;
    out.push({
      id: 'break-even',
      severity: needed > 0.7 ? 'warn' : 'info',
      text: needed > 0.7
        ? `You need to win about ${pct(needed, 0)} of rounds to break even after fees. That is a high bar: widen the profit per round or tighten the exit loss.`
        : `You need to win about ${pct(needed, 0)} of rounds to break even after fees.`,
      patch: {},
    });
    out.push({
      id: 'path',
      severity: 'info',
      text: `Best case: ${plan.winsToTarget} winning round${plan.winsToTarget === 1 ? '' : 's'} in a row reach the target. ${plan.lossesToCap} losing round${plan.lossesToCap === 1 ? '' : 's'} in a row reach the loss cap.`,
      patch: {},
    });
  }

  if (settings.patienceMs < 2 * 3_600_000 && settings.roundGainBps >= 300n) {
    out.push({
      id: 'patience-short',
      severity: 'warn',
      text: `A ${Math.round(settings.patienceMs / 3_600_000)} h patience is short for a ${hundredthsText(settings.roundGainBps)}% target: most rounds would be closed at market before the price gets there.`,
      patch: { patienceHours: '6' },
      fixLabel: 'Patience 6 h',
    });
  }

  if (context.qualifyingTokens !== undefined && context.qualifyingTokens > 0 && context.qualifyingTokens < 3) {
    out.push({
      id: 'few-tokens',
      severity: 'warn',
      text: `Only ${context.qualifyingTokens} scanned token${context.qualifyingTokens === 1 ? ' meets' : 's meet'} your minimum liquidity. Autopilot may sit idle or keep re-trading the same token.`,
      patch: {},
    });
  }
  return out;
}

function impactFix(settings: AutopilotSettings): Pick<AssistFinding, 'patch' | 'fixLabel'> {
  const tvl = recommendedMinTvlSats(settings.fundSats, settings.roundGainBps);
  if (tvl === 0n || tvl <= settings.minTvlSats) return { patch: {} };
  const text = formatFixedDecimal(tvl, 8).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return { patch: { minTvlBch: text }, fixLabel: `Min. liquidity ${text} BCH` };
}

/** Applies a finding's patch to the form text. */
export function applyAssistPatch(input: AutopilotSettingsInput, patch: Partial<AutopilotSettingsInput>): AutopilotSettingsInput {
  return { ...input, ...patch };
}
