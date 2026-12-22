// Autopilot (experimental): automatic BCH -> token -> BCH rounds built on limit orders.
//
// The user sets a fund and a target GAIN over that fund, plus the safety limits shown in the app. Autopilot
// then repeats rounds until the gain is reached or a limit stops it:
//   1. pick the best token that meets the user's minimum liquidity and passes the supply, activity and history checks
//      (quiet tokens with no recent trading are skipped, and the biggest 24 h movers are looked at first),
//   2. place a BUY limit order a little below the market,
//   3. when it fills, place a SELL limit order a set % above what was paid (fees included),
//   4. when it sells, the BCH is back in the fund; check the goal; start the next round.
// A round that does not fill in time, falls too far, or takes too long is closed at market. A total loss cap
// ends the whole run. This file holds the pure decisions and numbers; App.vue places the orders.
//
// Risk-LIMITING, not risk-free: a limit order never trades worse than its price, but a token can fall
// before it sells, an exit at market can slip on a thin pool, and nothing here promises a profit.
import {
  formatFixedDecimal,
  limitPriceFromMarketOffset,
  LIMIT_PRICE_SCALE,
  parseFixedDecimal,
  SATOSHIS_PER_BCH,
} from './limitOrderMath';

export type AutopilotTargetKind = 'percent' | 'bch';

/** Raw text from the settings form. */
export interface AutopilotSettingsInput {
  fundBch: string;
  targetKind: AutopilotTargetKind;
  /** A gain over the fund: a percentage of the fund when targetKind is 'percent', an amount of BCH when it is 'bch'. */
  targetValue: string;
  /** Total loss cap, as a percentage of the fund. */
  maxLossPercent: string;
  minTvlBch: string;
  /** Each round sells this % above what it paid. */
  roundGainPercent: string;
  /** Each round exits at market when the price falls this % below its entry. */
  roundStopPercent: string;
  /** Each round exits at market when its sell has not filled after this many hours. */
  patienceHours: string;
  /** A buy that has not filled after this many minutes is cancelled and another token is picked. */
  buyTimeoutMinutes: string;
}

export interface AutopilotSettings {
  fundSats: bigint;
  /** Target gain over the fund, in hundredths of a percent (500 = 5.00%). */
  targetHundredths: bigint;
  /** Total loss cap, in hundredths of a percent of the fund. */
  maxLossHundredths: bigint;
  minTvlSats: bigint;
  /** Sell this many basis points above the buy (hundredths of a percent equal basis points). */
  roundGainBps: bigint;
  roundStopBps: bigint;
  patienceMs: number;
  buyTimeoutMs: number;
}

export const AUTOPILOT_DEFAULT_TARGET_PERCENT = '5';
export const AUTOPILOT_DEFAULT_MAX_LOSS_PERCENT = '10';
export const AUTOPILOT_DEFAULT_MIN_TVL_BCH = '10';
export const AUTOPILOT_DEFAULT_ROUND_GAIN_PERCENT = '3';
export const AUTOPILOT_DEFAULT_ROUND_STOP_PERCENT = '5';
export const AUTOPILOT_DEFAULT_PATIENCE_HOURS = '12';
export const AUTOPILOT_DEFAULT_BUY_TIMEOUT_MINUTES = '30';

/** The liquidity requirement is the user's call, but below this the pool is thin enough to warrant a warning. */
export const AUTOPILOT_LOW_TVL_WARNING_SATS = 5n * SATOSHIS_PER_BCH;
/** A conservative floor so fees and token rounding do not dominate the result. */
export const AUTOPILOT_MIN_FUND_SATS = 1_000_000n; // 0.01 BCH
export const AUTOPILOT_MIN_TARGET_HUNDREDTHS = 100n; // 1%
export const AUTOPILOT_MAX_TARGET_HUNDREDTHS = 10_000n; // 100%
export const AUTOPILOT_MAX_LOSS_CAP_HUNDREDTHS = 2_000n; // 20%
export const AUTOPILOT_MIN_ROUND_GAIN_BPS = 100n; // 1%
export const AUTOPILOT_MAX_ROUND_GAIN_BPS = 5_000n; // 50%
export const AUTOPILOT_MIN_ROUND_STOP_BPS = 100n; // 1%
export const AUTOPILOT_MAX_ROUND_STOP_BPS = 3_000n; // 30%
export const AUTOPILOT_MAX_PATIENCE_HOURS = 168; // a week
export const AUTOPILOT_MAX_BUY_TIMEOUT_MINUTES = 1_440; // a day
/** Tokens that moved more than this in 24h get a "volatile" note (not a block). */
export const AUTOPILOT_MAX_ABS_CHANGE_24H_PERCENT = 10;

/**
 * The buy limit sits this far ABOVE the market (basis points). A buy only executes when the real quote (pool fee and
 * price impact included) fits the limit, so a limit at or below the market needs a dip of more than the limit's own
 * distance and usually times out. A small premium lets the buy fill right away; the real price is still capped here.
 */
export const AUTOPILOT_ENTRY_PREMIUM_BPS = 60n;
/** An exit at market accepts a price down to this far below the market (basis points) so it fills on thin pools. */
export const AUTOPILOT_EXIT_SLIPPAGE_BPS = 500n;
/** Miner fees for one buy and one sell, added to each round's sell target so a "win" is a win after fees. */
export const AUTOPILOT_ROUND_FEE_SATS = 4_000n;
/** A token whose buy never filled or failed is skipped for this long. */
export const AUTOPILOT_BLOCK_AFTER_NO_FILL_MS = 15 * 60_000;
/** A token whose round had to be closed at market (stop-loss, patience, loss cap) is skipped for this long. */
export const AUTOPILOT_BLOCK_AFTER_EXIT_MS = 24 * 60 * 60_000;
export const AUTOPILOT_HISTORY_LIMIT = 30;

export interface AutopilotParseResult {
  settings: AutopilotSettings;
  /** Non-blocking notes the UI should show next to the form. */
  warnings: string[];
}

function parsePercentHundredths(text: string, label: string): bigint {
  try {
    return parseFixedDecimal(text, 2);
  } catch (error) {
    throw new Error(`${label}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseWholeNumber(text: string, label: string, min: number, max: number): number {
  const value = text.trim();
  if (!/^\d{1,6}$/.test(value)) throw new Error(`${label}: enter a whole number`);
  const number = Number(value);
  if (number < min || number > max) throw new Error(`${label}: must be between ${min} and ${max}`);
  return number;
}

export function parseAutopilotSettings(input: AutopilotSettingsInput): AutopilotParseResult {
  const warnings: string[] = [];

  let fundSats: bigint;
  try {
    fundSats = parseFixedDecimal(input.fundBch, 8);
  } catch (error) {
    throw new Error(`Fund: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (fundSats < AUTOPILOT_MIN_FUND_SATS) {
    throw new Error(`Fund must be at least ${formatFixedDecimal(AUTOPILOT_MIN_FUND_SATS, 8)} BCH`);
  }

  let targetHundredths: bigint;
  if (input.targetKind === 'bch') {
    let targetSats: bigint;
    try {
      targetSats = parseFixedDecimal(input.targetValue, 8);
    } catch (error) {
      throw new Error(`Target: ${error instanceof Error ? error.message : String(error)}`);
    }
    // Round half up to the nearest 0.01% of the fund.
    targetHundredths = (targetSats * 10_000n + fundSats / 2n) / fundSats;
  } else {
    targetHundredths = parsePercentHundredths(input.targetValue, 'Target');
  }
  if (targetHundredths < AUTOPILOT_MIN_TARGET_HUNDREDTHS) {
    throw new Error('Target gain must be at least 1% of the fund, or fees and rounding could eat the gain');
  }
  if (targetHundredths > AUTOPILOT_MAX_TARGET_HUNDREDTHS) {
    throw new Error('Target gain must be 100% of the fund or less');
  }

  const maxLossHundredths = parsePercentHundredths(input.maxLossPercent, 'Total loss cap');
  if (maxLossHundredths > AUTOPILOT_MAX_LOSS_CAP_HUNDREDTHS) {
    throw new Error('Total loss cap must be 20% of the fund or less for Autopilot');
  }

  let minTvlSats: bigint;
  try {
    minTvlSats = parseFixedDecimal(input.minTvlBch, 8);
  } catch (error) {
    throw new Error(`Minimum liquidity: ${error instanceof Error ? error.message : String(error)}`);
  }

  const roundGainBps = parsePercentHundredths(input.roundGainPercent, 'Profit per round');
  if (roundGainBps < AUTOPILOT_MIN_ROUND_GAIN_BPS || roundGainBps > AUTOPILOT_MAX_ROUND_GAIN_BPS) {
    throw new Error('Profit per round must be between 1% and 50%');
  }
  const roundStopBps = parsePercentHundredths(input.roundStopPercent, 'Exit loss per round');
  if (roundStopBps < AUTOPILOT_MIN_ROUND_STOP_BPS || roundStopBps > AUTOPILOT_MAX_ROUND_STOP_BPS) {
    throw new Error('Exit loss per round must be between 1% and 30%');
  }
  const patienceHours = parseWholeNumber(input.patienceHours, 'Patience limit', 1, AUTOPILOT_MAX_PATIENCE_HOURS);
  const buyTimeoutMinutes = parseWholeNumber(input.buyTimeoutMinutes, 'Buy timeout', 5, AUTOPILOT_MAX_BUY_TIMEOUT_MINUTES);

  if (minTvlSats < AUTOPILOT_LOW_TVL_WARNING_SATS) {
    warnings.push(`Pools under ${formatFixedDecimal(AUTOPILOT_LOW_TVL_WARNING_SATS, 8)} BCH are thin: your own trades move the price more, and an exit at market can slip a lot.`);
  }
  if (targetHundredths > 3_000n) {
    warnings.push('A target gain above 30% may take a very long time to reach, or never be reached.');
  }
  if (roundStopBps > roundGainBps * 2n) {
    warnings.push('Your exit loss is more than twice your profit per round: one losing round cancels several winning ones.');
  }
  if (maxLossHundredths < roundStopBps) {
    warnings.push('Your total loss cap is smaller than the exit loss per round, so a single losing round can end Autopilot.');
  }
  const roundGainSats = (fundSats * roundGainBps) / 10_000n;
  if (roundGainSats < AUTOPILOT_ROUND_FEE_SATS * 3n) {
    warnings.push('The profit per round is small next to miner fees on this fund, so fees would eat much of each win. Use a larger fund or a larger profit per round.');
  }

  return {
    settings: {
      fundSats,
      targetHundredths,
      maxLossHundredths,
      minTvlSats,
      roundGainBps,
      roundStopBps,
      patienceMs: patienceHours * 3_600_000,
      buyTimeoutMs: buyTimeoutMinutes * 60_000,
    },
    warnings,
  };
}

// --- Wallet-aware presets ---------------------------------------------------------------------------
// Looks at the BCH the selected wallet can actually use and proposes three ready-made setups (low, moderate
// and high risk) so the user can start right away. A preset only fills in the same form fields the user
// could type by hand, every value stays inside the limits parseAutopilotSettings enforces, and none of it is
// a promise of profit: the "worst case" numbers are the loss cap, and an exit at market can slip past it.

export type AutopilotPresetId = 'low' | 'moderate' | 'high';

interface AutopilotPresetProfile {
  id: AutopilotPresetId;
  label: string;
  /** Share of the usable BCH put into the fund, in percent. The rest stays in the wallet for fees. */
  fundSharePercent: bigint;
  targetPercent: string;
  roundGainPercent: string;
  roundStopPercent: string;
  maxLossPercent: string;
  patienceHours: string;
  buyTimeoutMinutes: string;
  minTvlBch: string;
}

export const AUTOPILOT_PRESET_PROFILES: readonly AutopilotPresetProfile[] = [
  { id: 'low', label: 'Low risk', fundSharePercent: 25n, targetPercent: '3', roundGainPercent: '2', roundStopPercent: '2', maxLossPercent: '4', patienceHours: '6', buyTimeoutMinutes: '20', minTvlBch: '20' },
  { id: 'moderate', label: 'Moderate', fundSharePercent: 50n, targetPercent: '6', roundGainPercent: '3', roundStopPercent: '5', maxLossPercent: '8', patienceHours: '12', buyTimeoutMinutes: '30', minTvlBch: '10' },
  { id: 'high', label: 'High risk', fundSharePercent: 75n, targetPercent: '15', roundGainPercent: '5', roundStopPercent: '8', maxLossPercent: '15', patienceHours: '24', buyTimeoutMinutes: '45', minTvlBch: '5' },
];

/** Fund sizes are rounded down to this step (0.0001 BCH) so the suggested amount reads cleanly. */
const AUTOPILOT_PRESET_FUND_STEP_SATS = 10_000n;
/** Presets never put more than this share of the usable BCH into the fund, whatever the minimum fund is. */
const AUTOPILOT_PRESET_MAX_SHARE_PERCENT = 90n;

export interface AutopilotPreset {
  id: AutopilotPresetId;
  label: string;
  /** Ready to assign to the form: the same strings a user would type. */
  input: AutopilotSettingsInput;
  fundSats: bigint;
  /** Gain that ends the run, in sats. */
  targetGainSats: bigint;
  /** Loss at which the total loss cap sells everything and stops, in sats of the fund. */
  worstCaseLossSats: bigint;
  /** Profit of one winning round after estimated miner fees, in sats. */
  roundNetGainSats: bigint;
  /** True when the profit per round was raised so miner fees do not eat the win on a small fund. */
  gainRaisedForFees: boolean;
}

export interface AutopilotPresetSuggestion {
  /** BCH the wallet can use after open-order reserves and the fee buffer. */
  usableSats: bigint;
  /** Empty when the wallet cannot fund Autopilot; then `reason` says why. */
  presets: AutopilotPreset[];
  reason: string | null;
}

function ceilDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator - 1n) / denominator;
}

export function suggestAutopilotPresets(usableSats: bigint): AutopilotPresetSuggestion {
  const usable = usableSats > 0n ? usableSats : 0n;
  if (usable < AUTOPILOT_MIN_FUND_SATS) {
    return {
      usableSats: usable,
      presets: [],
      reason: `Autopilot needs at least ${formatFixedDecimal(AUTOPILOT_MIN_FUND_SATS, 8)} BCH free to trade with; this wallet has ${formatFixedDecimal(usable, 8)} BCH available after open-order reserves and a fee buffer.`,
    };
  }

  const maxFund = (usable * AUTOPILOT_PRESET_MAX_SHARE_PERCENT) / 100n;
  const presets: AutopilotPreset[] = [];
  for (const profile of AUTOPILOT_PRESET_PROFILES) {
    let fundSats = (usable * profile.fundSharePercent) / 100n;
    fundSats -= fundSats % AUTOPILOT_PRESET_FUND_STEP_SATS;
    if (fundSats < AUTOPILOT_MIN_FUND_SATS) fundSats = AUTOPILOT_MIN_FUND_SATS;
    if (fundSats > maxFund) fundSats = maxFund - (maxFund % AUTOPILOT_PRESET_FUND_STEP_SATS);
    // A small wallet cannot reach every tier: skip a tier whose fund would fall under the minimum.
    if (fundSats < AUTOPILOT_MIN_FUND_SATS) continue;

    // Keep each win at least 3x the round's miner fees (the same bar parseAutopilotSettings warns about).
    let roundGainBps = parseFixedDecimal(profile.roundGainPercent, 2);
    const minGainBps = ceilDiv(AUTOPILOT_ROUND_FEE_SATS * 3n * 10_000n, fundSats);
    let gainRaisedForFees = false;
    if (minGainBps > roundGainBps) {
      roundGainBps = ceilDiv(minGainBps, 10n) * 10n; // round up to 0.1%
      gainRaisedForFees = true;
    }
    if (roundGainBps > AUTOPILOT_MAX_ROUND_GAIN_BPS) continue;

    let targetHundredths = parseFixedDecimal(profile.targetPercent, 2);
    if (targetHundredths < roundGainBps) targetHundredths = roundGainBps;
    let maxLossHundredths = parseFixedDecimal(profile.maxLossPercent, 2);
    const roundStopBps = parseFixedDecimal(profile.roundStopPercent, 2);
    if (maxLossHundredths < roundStopBps) maxLossHundredths = roundStopBps;

    const input: AutopilotSettingsInput = {
      fundBch: formatFixedDecimal(fundSats, 8),
      targetKind: 'percent',
      targetValue: formatFixedDecimal(targetHundredths, 2),
      maxLossPercent: formatFixedDecimal(maxLossHundredths, 2),
      minTvlBch: profile.minTvlBch,
      roundGainPercent: formatFixedDecimal(roundGainBps, 2),
      roundStopPercent: profile.roundStopPercent,
      patienceHours: profile.patienceHours,
      buyTimeoutMinutes: profile.buyTimeoutMinutes,
    };
    // Never hand the form something parseAutopilotSettings would reject.
    try {
      parseAutopilotSettings(input);
    } catch {
      continue;
    }
    presets.push({
      id: profile.id,
      label: profile.label,
      input,
      fundSats,
      targetGainSats: targetGainSats(fundSats, targetHundredths),
      worstCaseLossSats: (fundSats * maxLossHundredths) / 10_000n,
      roundNetGainSats: (fundSats * roundGainBps) / 10_000n - AUTOPILOT_ROUND_FEE_SATS,
      gainRaisedForFees,
    });
  }

  return {
    usableSats: usable,
    presets,
    reason: presets.length === 0 ? 'This wallet is too small for a preset that keeps miner fees from eating each win. Enter a fund by hand.' : null,
  };
}

/** The preset whose every field matches the form, or null once the user has changed anything ("Custom"). */
export function matchAutopilotPreset(input: AutopilotSettingsInput, presets: readonly AutopilotPreset[]): AutopilotPresetId | null {
  const keys = Object.keys(input) as (keyof AutopilotSettingsInput)[];
  const normalize = (value: string) => value.trim().replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  for (const preset of presets) {
    if (keys.every((key) => normalize(String(input[key])) === normalize(String(preset.input[key])))) return preset.id;
  }
  return null;
}

/** What Autopilot knows about one listed token. Callers fill this from the picker's market data. */
export interface AutopilotCandidate {
  category: string;
  name: string;
  symbol?: string;
  /** Total value locked in BCH sats; undefined when the indexer sent none. */
  tvlSats?: number;
  /** Has a name, symbol and icon in the BCMR registry. Informational only: a registry entry is not a safety audit. */
  registered: boolean;
  /** Decimals are known and the registry and Cauldron do not disagree. */
  decimalsConfirmed: boolean;
  priceSats: number | null;
  change24hPercent: number | null;
  /**
   * Share of the token's total supply that sits in its pools, in percent. undefined / null when the
   * supply or the pool reserve is unknown; an unknown share is never treated as low.
   */
  poolSupplySharePercent?: number | null;
}

/** Below this share of total supply in the pool, a token goes to the warning list. */
export const AUTOPILOT_MIN_POOL_SUPPLY_SHARE_PERCENT = 10;

/**
 * Pool tokens as a percentage of total supply (both in smallest units), to two decimals.
 * Null when the supply is unusable, or when the pool claims more than the whole supply, which means
 * the two numbers are not in the same unit and the comparison cannot be trusted.
 */
export function poolSupplySharePercent(poolTokensRaw: bigint, totalSupplyRaw: bigint): number | null {
  if (totalSupplyRaw <= 0n || poolTokensRaw < 0n || poolTokensRaw > totalSupplyRaw) return null;
  return Number((poolTokensRaw * 10_000n) / totalSupplyRaw) / 100;
}

/** Blocking reasons. All of them protect against mis-sized or untradeable trades, or are the user's own TVL setting. */
export type AutopilotReasonCode = 'decimals' | 'price' | 'tvl';
/** Non-blocking notes shown on a token that is still eligible. */
export type AutopilotNoteCode = 'unregistered' | 'volatile';

export interface AutopilotEligibility {
  /** Passes every blocking check and is not on the warning list: Autopilot may pick it. */
  eligible: boolean;
  /** Why the token was rejected; empty when it passes the blocking checks. */
  reasons: string[];
  reasonCodes: AutopilotReasonCode[];
  /**
   * Passes the blocking checks (including the user's minimum TVL) but the pool holds under
   * AUTOPILOT_MIN_POOL_SUPPLY_SHARE_PERCENT of the supply. Autopilot skips it unless the user opts in.
   */
  warning: boolean;
  warningText: string | null;
  notes: AutopilotNoteCode[];
}

export interface AutopilotEvaluateOptions {
  /** The user ticked this token even though its pool is below the minimum liquidity. Price and decimals are still required. */
  allowBelowMinTvl?: boolean;
}

export function evaluateAutopilotCandidate(
  candidate: AutopilotCandidate,
  settings: Pick<AutopilotSettings, 'minTvlSats'>,
  options: AutopilotEvaluateOptions = {},
): AutopilotEligibility {
  const reasons: string[] = [];
  const reasonCodes: AutopilotReasonCode[] = [];
  const reject = (code: AutopilotReasonCode, text: string) => {
    reasonCodes.push(code);
    reasons.push(text);
  };
  if (!candidate.decimalsConfirmed) reject('decimals', 'Token decimals could not be confirmed');
  if (candidate.priceSats === null || !(candidate.priceSats > 0) || !Number.isFinite(candidate.priceSats)) {
    reject('price', 'No current Cauldron price');
  }
  if (candidate.tvlSats === undefined || !Number.isFinite(candidate.tvlSats)) {
    reject('tvl', 'Liquidity (TVL) is unknown');
  } else if (!options.allowBelowMinTvl && BigInt(Math.floor(candidate.tvlSats)) < settings.minTvlSats) {
    reject('tvl', `Liquidity below ${formatFixedDecimal(settings.minTvlSats, 8)} BCH`);
  }

  const notes: AutopilotNoteCode[] = [];
  if (!candidate.registered) notes.push('unregistered');
  const change = candidate.change24hPercent;
  if (change !== null && Number.isFinite(change) && Math.abs(change) > AUTOPILOT_MAX_ABS_CHANGE_24H_PERCENT) notes.push('volatile');

  const share = candidate.poolSupplySharePercent;
  const lowShare = reasons.length === 0
    && share !== undefined && share !== null
    && share < AUTOPILOT_MIN_POOL_SUPPLY_SHARE_PERCENT;
  return {
    eligible: reasons.length === 0 && !lowShare,
    reasons,
    reasonCodes,
    warning: lowShare,
    warningText: lowShare
      ? `Pool holds only ${formatSharePercent(share as number)}% of the total supply (under ${AUTOPILOT_MIN_POOL_SUPPLY_SHARE_PERCENT}%)`
      : null,
    notes,
  };
}

export function formatSharePercent(percent: number): string {
  return percent >= 10 ? String(Math.round(percent)) : percent.toFixed(percent >= 1 ? 1 : 2).replace(/\.?0+$/, '');
}

/**
 * Tokens that pass the user's liquidity setting and the blocking checks, plus warning-list tokens the user
 * explicitly allowed. Deepest liquidity first, steadier price breaking ties.
 */
/**
 * True when the ONLY thing keeping a token out is a pool below the user's minimum liquidity, so the user may
 * choose to allow it. A token with no price, unconfirmed decimals or unknown liquidity can never be allowed:
 * an order could not be sized or priced safely.
 */
export function canAllowBelowMinTvl(candidate: AutopilotCandidate, settings: Pick<AutopilotSettings, 'minTvlSats'>): boolean {
  const result = evaluateAutopilotCandidate(candidate, settings);
  return result.reasonCodes.length > 0
    && result.reasonCodes.every((code) => code === 'tvl')
    && candidate.tvlSats !== undefined
    && Number.isFinite(candidate.tvlSats);
}

export function rankAutopilotCandidates<T extends AutopilotCandidate>(
  candidates: readonly T[],
  settings: Pick<AutopilotSettings, 'minTvlSats'>,
  allowedAnyway: ReadonlySet<string> = new Set(),
): T[] {
  return candidates
    .filter((candidate) => {
      const allowed = allowedAnyway.has(candidate.category);
      const result = evaluateAutopilotCandidate(candidate, settings, { allowBelowMinTvl: allowed });
      return result.eligible || (result.warning && allowed);
    })
    .sort((a, b) => {
      const tvlDiff = (b.tvlSats ?? 0) - (a.tvlSats ?? 0);
      if (tvlDiff !== 0) return tvlDiff;
      return Math.abs(a.change24hPercent ?? 0) - Math.abs(b.change24hPercent ?? 0);
    });
}

// --- Round maths -----------------------------------------------------------------------------------

const powerOfTen = (decimals: number): bigint => 10n ** BigInt(decimals);

/** BCH-per-whole-token price (limit-price scale) of a trade, from the BCH sats and the raw token amount. */
export function averagePriceScaled(bchSats: bigint, tokenAmountRaw: bigint, tokenDecimals: number): bigint {
  if (bchSats <= 0n || tokenAmountRaw <= 0n) throw new Error('Amounts must be positive');
  return (bchSats * powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE) / (tokenAmountRaw * SATOSHIS_PER_BCH);
}

/** Where the BUY limit goes: a little above the market, so the buy fills right away but never above this price. */
export function autopilotBuyLimitPriceScaled(marketPriceScaled: bigint): bigint {
  return limitPriceFromMarketOffset(marketPriceScaled, AUTOPILOT_ENTRY_PREMIUM_BPS);
}

/**
 * Where the SELL limit goes: what was paid plus the round's profit and the miner fees, rounded up. The sell
 * order only executes when the real quote (pool fee and price impact included) is at or above this price,
 * so a filled sell is at least this much BCH.
 */
export function autopilotSellLimitPriceScaled(
  costSats: bigint,
  tokenAmountRaw: bigint,
  tokenDecimals: number,
  gainBps: bigint,
  feeSats: bigint = AUTOPILOT_ROUND_FEE_SATS,
): bigint {
  if (costSats <= 0n || tokenAmountRaw <= 0n) throw new Error('Amounts must be positive');
  const targetSats = (costSats * (10_000n + gainBps) + 9_999n) / 10_000n + feeSats;
  const numerator = targetSats * powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE;
  const denominator = tokenAmountRaw * SATOSHIS_PER_BCH;
  return (numerator + denominator - 1n) / denominator;
}

/** Where an exit at market goes: below the market by the allowed slippage, so it fills right away. */
export function autopilotExitLimitPriceScaled(marketPriceScaled: bigint): bigint {
  return limitPriceFromMarketOffset(marketPriceScaled, -AUTOPILOT_EXIT_SLIPPAGE_BPS);
}

/** BCH value of held tokens at a market price (limit-price scale), rounded down. */
export function holdingValueSats(tokenAmountRaw: bigint, marketPriceScaled: bigint, tokenDecimals: number): bigint {
  if (tokenAmountRaw <= 0n || marketPriceScaled <= 0n) return 0n;
  return (tokenAmountRaw * marketPriceScaled * SATOSHIS_PER_BCH) / (powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE);
}

export function autopilotBuyAccounting(
  cashSats: bigint,
  costSats: bigint,
  feeSats: bigint,
): { cashSats: bigint } {
  if (cashSats < 0n || costSats <= 0n || feeSats < 0n) throw new Error('Invalid buy accounting values');
  const remaining = cashSats - costSats - feeSats;
  if (remaining < 0n) throw new Error('Autopilot buy exceeds its reserved BCH fund');
  return { cashSats: remaining };
}

export function autopilotSellAccounting(
  cashSats: bigint,
  costSats: bigint,
  proceedsSats: bigint,
  buyFeeSats: bigint,
  sellFeeSats: bigint,
): { cashSats: bigint; profitSats: bigint } {
  if (cashSats < 0n || costSats <= 0n || proceedsSats <= 0n || buyFeeSats < 0n || sellFeeSats < 0n) {
    throw new Error('Invalid sell accounting values');
  }
  const nextCash = cashSats + proceedsSats - sellFeeSats;
  if (nextCash < 0n) throw new Error('Autopilot sell fee exceeds its proceeds');
  return {
    cashSats: nextCash,
    profitSats: proceedsSats - costSats - buyFeeSats - sellFeeSats,
  };
}

export function targetGainSats(fundSats: bigint, targetHundredths: bigint): bigint {
  return (fundSats * targetHundredths) / 10_000n;
}

/** The goal is reached when the fund has grown by the target gain, counting only BCH (nothing held in tokens). */
export function isAutopilotGoalReached(cashSats: bigint, fundSats: bigint, targetHundredths: bigint): boolean {
  return cashSats >= fundSats + targetGainSats(fundSats, targetHundredths);
}

/** The lowest value (cash plus tokens at market) the run may reach before the total loss cap ends it. */
export function lossCapFloorSats(fundSats: bigint, maxLossHundredths: bigint): bigint {
  return fundSats - (fundSats * maxLossHundredths) / 10_000n;
}

export type AutopilotExitReason = 'stop-loss' | 'patience' | 'loss-cap';

export type AutopilotSellDecision =
  | { kind: 'wait' }
  | { kind: 'exit'; reason: AutopilotExitReason; text: string };

export interface AutopilotSellCheck {
  now: number;
  /** When the sell order was placed. */
  sellStartedAt: number;
  patienceMs: number;
  /** What was paid per whole token (limit-price scale). */
  entryPriceScaled: bigint;
  roundStopBps: bigint;
  marketPriceScaled: bigint | null;
  tokenAmountRaw: bigint;
  tokenDecimals: number;
  cashSats: bigint;
  fundSats: bigint;
  maxLossHundredths: bigint;
}

/** Whether the current round should be closed at market instead of waiting for its sell target. Order of checks: loss cap, stop-loss, patience. */
export function decideAutopilotSell(check: AutopilotSellCheck): AutopilotSellDecision {
  const price = check.marketPriceScaled;
  if (price !== null && price > 0n) {
    const equity = check.cashSats + holdingValueSats(check.tokenAmountRaw, price, check.tokenDecimals);
    if (equity <= lossCapFloorSats(check.fundSats, check.maxLossHundredths)) {
      return { kind: 'exit', reason: 'loss-cap', text: 'Total loss cap reached' };
    }
    const stopPrice = (check.entryPriceScaled * (10_000n - check.roundStopBps)) / 10_000n;
    if (price <= stopPrice) {
      return { kind: 'exit', reason: 'stop-loss', text: `Price fell ${formatFixedDecimal(check.roundStopBps, 2)}% below the entry` };
    }
  }
  if (check.now - check.sellStartedAt >= check.patienceMs) {
    return { kind: 'exit', reason: 'patience', text: 'Sell did not fill within the patience limit' };
  }
  return { kind: 'wait' };
}

export function hasBuyTimedOut(now: number, buyStartedAt: number, buyTimeoutMs: number): boolean {
  return now - buyStartedAt >= buyTimeoutMs;
}

// --- Token choice from price history ---------------------------------------------------------------

// --- Recent activity ("top movers") -------------------------------------------------------------------
// A pool price only changes when somebody trades (or adds or removes liquidity), so a token whose price has
// not moved over the last 24 hours has had no buyers or sellers worth speaking of: a buy may never fill and
// a sell target may never be reached. The market data Autopilot already fetches carries no trade volume, so
// activity is read from the price itself: how far it moved in 24 h, and how often it changed since.

/** A token that moved less than this over 24 h counts as quiet and is skipped for new rounds. */
export const AUTOPILOT_MIN_24H_MOVE_PERCENT = 0.5;
/** Between two history points, a price change of at least this much means trades happened. */
export const AUTOPILOT_ACTIVE_STEP_PERCENT = 0.1;
/** The last 24 h are sampled at four steps (24 h, 12 h, 6 h, 2 h ago, then now); at least this many must show a change. */
export const AUTOPILOT_MIN_ACTIVE_STEPS = 2;
/** The preview marks this many of the biggest 24 h movers. */
export const AUTOPILOT_TOP_MOVER_COUNT = 5;

/** True only when the 24 h move is known and small. An unknown move is not treated as quiet here. */
export function isQuietCandidate(candidate: Pick<AutopilotCandidate, 'change24hPercent'>): boolean {
  const change = candidate.change24hPercent;
  return change !== null && Number.isFinite(change) && Math.abs(change) < AUTOPILOT_MIN_24H_MOVE_PERCENT;
}

/** Biggest 24 h move first (up or down), then the deeper pool. Tokens with no known move go last. */
export function sortByMovement<T extends Pick<AutopilotCandidate, 'change24hPercent' | 'tvlSats'>>(candidates: readonly T[]): T[] {
  const size = (candidate: T) => {
    const change = candidate.change24hPercent;
    return change !== null && Number.isFinite(change) ? Math.abs(change) : -1;
  };
  return [...candidates].sort((a, b) => size(b) - size(a) || (b.tvlSats ?? 0) - (a.tvlSats ?? 0));
}

/** Categories of the biggest movers among these candidates; quiet tokens never count as movers. */
export function topMoverCategories(
  candidates: readonly Pick<AutopilotCandidate, 'category' | 'change24hPercent' | 'tvlSats'>[],
  count: number = AUTOPILOT_TOP_MOVER_COUNT,
): Set<string> {
  return new Set(
    sortByMovement(candidates)
      .filter((candidate) => candidate.change24hPercent !== null && Number.isFinite(candidate.change24hPercent) && !isQuietCandidate(candidate))
      .slice(0, count)
      .map((candidate) => candidate.category),
  );
}

/**
 * How many of the last 24 h steps (the final five history points, oldest first, NaN for a gap) show a price
 * change, and the size of the move across the window. Gaps are skipped.
 */
export function autopilotRecentActivity(prices: readonly number[]): { activeSteps: number; movePercent: number } {
  const recent = prices.slice(-5);
  let activeSteps = 0;
  for (let i = 1; i < recent.length; i++) {
    const before = recent[i - 1];
    const after = recent[i];
    if (!(before > 0) || !Number.isFinite(before) || !Number.isFinite(after)) continue;
    if ((Math.abs(after - before) / before) * 100 >= AUTOPILOT_ACTIVE_STEP_PERCENT) activeSteps++;
  }
  const valid = recent.filter((price) => Number.isFinite(price) && price > 0);
  const movePercent = valid.length >= 2 ? (Math.abs(valid[valid.length - 1] - valid[0]) / valid[0]) * 100 : 0;
  return { activeSteps, movePercent };
}

/** Hours before now at which a token's past price is sampled (the indexer only gives a price at a time). */
export const AUTOPILOT_HISTORY_HOURS_AGO: readonly number[] = [168, 120, 72, 48, 24, 12, 6, 2];

export interface AutopilotHistoryScore {
  ok: boolean;
  /** 0 to 100; higher is a better fit for short buy-low sell-high rounds (a price near its recent low scores higher). */
  score: number;
  reasons: string[];
  rangePercent: number;
  trendPercent: number;
}

/**
 * Scores a token's price history (oldest first, sats per unit, the current price last). It is a proxy
 * for "nice trade history", not a promise: it favours prices that move enough to reach the round's sell
 * target, keep crossing their own average, sit near the bottom of their recent range, and are not trending
 * down or crashing right now.
 */
export function scoreAutopilotHistory(prices: readonly number[], roundGainBps: bigint): AutopilotHistoryScore {
  const valid = prices.filter((price) => Number.isFinite(price) && price > 0);
  const empty = { ok: false, score: 0, rangePercent: 0, trendPercent: 0 };
  if (valid.length < 5) return { ...empty, reasons: ['Not enough price history'] };

  const sorted = [...valid].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const rangePercent = ((sorted[sorted.length - 1] - sorted[0]) / median) * 100;
  const first = valid[0];
  const last = valid[valid.length - 1];
  const trendPercent = ((last - first) / first) * 100;
  const lastStepPercent = ((last - valid[valid.length - 2]) / valid[valid.length - 2]) * 100;
  const gainPercent = Number(roundGainBps) / 100;

  const reasons: string[] = [];
  if (rangePercent < gainPercent * 1.5) reasons.push('Barely moves, so a sell target is unlikely to be reached');
  if (rangePercent > 60) reasons.push('Too wild: prices swung more than 60%');
  const activity = autopilotRecentActivity(prices);
  if (activity.activeSteps < AUTOPILOT_MIN_ACTIVE_STEPS) reasons.push('No recent trading: the price has barely changed in the last 24 hours');
  if (trendPercent < -15) reasons.push('In a downtrend');
  if (lastStepPercent < -10) reasons.push('Dropping fast right now');
  if (reasons.length > 0) return { ok: false, score: 0, reasons, rangePercent, trendPercent };

  const mean = valid.reduce((sum, price) => sum + price, 0) / valid.length;
  let crossings = 0;
  for (let i = 1; i < valid.length; i++) {
    if ((valid[i - 1] - mean) * (valid[i] - mean) < 0) crossings++;
  }
  const crossRate = crossings / (valid.length - 1);
  const ideal = gainPercent * 5;
  const rangeFit = 1 - Math.min(1, Math.abs(rangePercent - ideal) / ideal);
  const trendFit = Math.max(0, Math.min(1, (trendPercent + 15) / 30));
  // Buy dips: the nearer the price sits to the bottom of its range, the more room it has to reach the sell target.
  const span = sorted[sorted.length - 1] - sorted[0];
  const position = span > 0 ? (last - sorted[0]) / span : 0.5;
  const roomFit = 1 - position;
  const score = Math.round(40 * rangeFit + 25 * crossRate + 15 * trendFit + 20 * roomFit);
  return { ok: true, score, reasons: [], rangePercent, trendPercent };
}

export function isAutopilotTokenBlocked(blocked: Readonly<Record<string, number>>, category: string, now: number): boolean {
  return (blocked[category] ?? 0) > now;
}

export function pruneAutopilotBlocked(blocked: Readonly<Record<string, number>>, now: number): Record<string, number> {
  return Object.fromEntries(Object.entries(blocked).filter(([, until]) => until > now));
}

// --- Run state (saved in the browser so a reload resumes) -------------------------------------------

export type AutopilotRunStatus = 'running' | 'stopping' | 'completed' | 'stopped' | 'attention';
export type AutopilotPhase = 'buying' | 'selling' | 'exiting';
export type AutopilotRoundOutcome = 'target' | 'stop-loss' | 'patience' | 'loss-cap' | 'user-stop';

export interface AutopilotRunConfig {
  fundSats: string;
  targetHundredths: string;
  maxLossHundredths: string;
  minTvlSats: string;
  roundGainBps: string;
  roundStopBps: string;
  patienceMs: number;
  buyTimeoutMs: number;
}

export interface AutopilotRound {
  n: number;
  phase: AutopilotPhase;
  category: string;
  name: string;
  symbol?: string;
  decimals: number;
  startedAt: number;
  phaseStartedAt: number;
  buyOrderId: string;
  sellOrderId?: string;
  /** Tokens bought and BCH paid, set when the buy filled. */
  tokenAmountRaw?: string;
  costSats?: string;
  buyFeeSats?: string;
  /** BCH per whole token, limit-price scale, as decimal text. */
  entryPriceBch?: string;
  sellTargetBch?: string;
  exitReason?: AutopilotRoundOutcome;
}

export interface AutopilotRoundRecord {
  n: number;
  category: string;
  name: string;
  symbol?: string;
  costSats: string;
  proceedsSats: string;
  profitSats: string;
  outcome: AutopilotRoundOutcome;
  endedAt: number;
}

export interface AutopilotRun {
  id: string;
  walletName: string;
  config: AutopilotRunConfig;
  status: AutopilotRunStatus;
  startedAt: number;
  updatedAt: number;
  /** The fund's BCH that is not in a token right now; starts at the fund and moves with each trade. */
  cashSats: string;
  round: AutopilotRound | null;
  roundsDone: number;
  history: AutopilotRoundRecord[];
  /** Tokens skipped until a time (ms since epoch). */
  blocked: Record<string, number>;
  message: string;
  /** Set by the Emergency stop buttons. */
  stopMode?: 'sell' | 'keep';
  /** Set when a loss cap or the user asked to stop while a round is still open: finish the exit, then stop. */
  stopAfterExit?: 'loss-cap' | 'user';
  endedReason?: string;
  /** Warning-list tokens (thin pool share) the user allowed before starting. */
  allowedAnyway?: string[];
  /** Tokens kept when the user chose "stop and keep"; their final realized P/L is not known. */
  retainedPosition?: {
    category: string;
    name: string;
    symbol?: string;
    decimals: number;
    tokenAmountRaw: string;
    costSats: string;
    buyFeeSats: string;
    stoppedAt: number;
  };
  /** True after an ambiguous/interrupted state that requires wallet reconciliation by the user. */
  recoveryRequired?: boolean;
  /** Pauses scanning and new decisions without cancelling an existing order. */
  paused?: boolean;
  /** Finishes the current round normally, then stops instead of scanning again. */
  stopAfterRound?: boolean;
}

export function autopilotConfigFromSettings(settings: AutopilotSettings): AutopilotRunConfig {
  return {
    fundSats: settings.fundSats.toString(),
    targetHundredths: settings.targetHundredths.toString(),
    maxLossHundredths: settings.maxLossHundredths.toString(),
    minTvlSats: settings.minTvlSats.toString(),
    roundGainBps: settings.roundGainBps.toString(),
    roundStopBps: settings.roundStopBps.toString(),
    patienceMs: settings.patienceMs,
    buyTimeoutMs: settings.buyTimeoutMs,
  };
}

export function autopilotSettingsFromConfig(config: AutopilotRunConfig): AutopilotSettings {
  return {
    fundSats: BigInt(config.fundSats),
    targetHundredths: BigInt(config.targetHundredths),
    maxLossHundredths: BigInt(config.maxLossHundredths),
    minTvlSats: BigInt(config.minTvlSats),
    roundGainBps: BigInt(config.roundGainBps),
    roundStopBps: BigInt(config.roundStopBps),
    patienceMs: config.patienceMs,
    buyTimeoutMs: config.buyTimeoutMs,
  };
}

// --- Editing a run that is already going ---------------------------------------------------------------
// The runner re-reads `run.config` on every tick, so most settings can change while Autopilot is running:
//   - target gain, total loss cap: checked on the next tick (the loss cap also guards an open round);
//   - exit loss, patience, buy timeout: apply to the round that is open right now;
//   - minimum liquidity: used by the next token scan;
//   - profit per round: used for the next sell order. A sell that is already waiting keeps its price.
// The fund is not changed here; Add funds / Withdraw use planAutopilotFundChange (fundEdit.ts).

/** A run can be edited while it is running, or after it reached its goal (to extend it). */
export function canEditAutopilotRun(status: AutopilotRunStatus): boolean {
  return status === 'running' || status === 'completed';
}

export function autopilotOrderNeedsRecovery(status: string | undefined): boolean {
  return status === undefined || status === 'partial' || status === 'interrupted';
}

/** Form text for a saved run's settings, so the editor starts from what is running now. */
export function autopilotInputFromConfig(config: AutopilotRunConfig): AutopilotSettingsInput {
  const settings = autopilotSettingsFromConfig(config);
  return {
    fundBch: formatFixedDecimal(settings.fundSats, 8),
    targetKind: 'percent',
    targetValue: formatFixedDecimal(settings.targetHundredths, 2),
    maxLossPercent: formatFixedDecimal(settings.maxLossHundredths, 2),
    minTvlBch: formatFixedDecimal(settings.minTvlSats, 8),
    roundGainPercent: formatFixedDecimal(settings.roundGainBps, 2),
    roundStopPercent: formatFixedDecimal(settings.roundStopBps, 2),
    patienceHours: String(Math.round(settings.patienceMs / 3_600_000)),
    buyTimeoutMinutes: String(Math.round(settings.buyTimeoutMs / 60_000)),
  };
}

export interface AutopilotEditResult {
  settings: AutopilotSettings;
  warnings: string[];
  /** One line per setting that differs from what is running, e.g. "Target gain: 5% → 10%". */
  changes: string[];
}

/**
 * Validates an edit of a running (or finished) run with the same rules as a new run. The fund always stays
 * as it is. `currentValueSats` is the fund's value now (cash, plus any held token at market) or null when
 * that is not known yet; it is used to refuse a loss cap the run is already below.
 */
export function parseAutopilotEdit(
  config: AutopilotRunConfig,
  input: AutopilotSettingsInput,
  currentValueSats: bigint | null,
): AutopilotEditResult {
  const before = autopilotSettingsFromConfig(config);
  const { settings, warnings } = parseAutopilotSettings({ ...input, fundBch: formatFixedDecimal(before.fundSats, 8) });
  // The fund is the base of the target and the loss cap; keep the exact stored value, not a re-parsed one.
  const next: AutopilotSettings = { ...settings, fundSats: before.fundSats };

  if (currentValueSats !== null && currentValueSats <= lossCapFloorSats(next.fundSats, next.maxLossHundredths)) {
    throw new Error(
      `Total loss cap: the fund is already at ${formatFixedDecimal(currentValueSats, 8)} BCH, at or below the ${formatFixedDecimal(lossCapFloorSats(next.fundSats, next.maxLossHundredths), 8)} BCH this cap allows, so Autopilot would stop right away. Use a larger cap or stop Autopilot.`,
    );
  }
  if (currentValueSats !== null && isAutopilotGoalReached(currentValueSats, next.fundSats, next.targetHundredths) && next.targetHundredths < before.targetHundredths) {
    warnings.push('The fund has already grown by more than this target, so Autopilot will finish when the current round ends.');
  }

  const changes: string[] = [];
  const pct = (value: bigint) => `${formatFixedDecimal(value, 2)}%`;
  const note = (label: string, from: string, to: string) => {
    if (from !== to) changes.push(`${label}: ${from} → ${to}`);
  };
  note('Target gain', pct(before.targetHundredths), pct(next.targetHundredths));
  note('Total loss cap', pct(before.maxLossHundredths), pct(next.maxLossHundredths));
  note('Min. liquidity', `${formatFixedDecimal(before.minTvlSats, 8)} BCH`, `${formatFixedDecimal(next.minTvlSats, 8)} BCH`);
  note('Profit / round', pct(before.roundGainBps), pct(next.roundGainBps));
  note('Exit loss / round', pct(before.roundStopBps), pct(next.roundStopBps));
  note('Patience', `${Math.round(before.patienceMs / 3_600_000)} h`, `${Math.round(next.patienceMs / 3_600_000)} h`);
  note('Buy timeout', `${Math.round(before.buyTimeoutMs / 60_000)} min`, `${Math.round(next.buyTimeoutMs / 60_000)} min`);
  return { settings: next, warnings, changes };
}

const digits = (value: unknown): value is string => typeof value === 'string' && /^\d{1,30}$/.test(value);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads a saved run; anything malformed returns null (the run is dropped rather than trusted). */
export function parseStoredAutopilotRun(value: unknown): AutopilotRun | null {
  if (!isObject(value) || !isObject(value.config)) return null;
  const config = value.config;
  const statuses: AutopilotRunStatus[] = ['running', 'stopping', 'completed', 'stopped', 'attention'];
  if (
    typeof value.id !== 'string' || typeof value.walletName !== 'string'
    || !statuses.includes(value.status as AutopilotRunStatus)
    || !digits(value.cashSats)
    || typeof value.startedAt !== 'number' || typeof value.updatedAt !== 'number'
    || typeof value.roundsDone !== 'number' || typeof value.message !== 'string'
    || !digits(config.fundSats) || !digits(config.targetHundredths) || !digits(config.maxLossHundredths)
    || !digits(config.minTvlSats) || !digits(config.roundGainBps) || !digits(config.roundStopBps)
    || typeof config.patienceMs !== 'number' || typeof config.buyTimeoutMs !== 'number'
    || !Array.isArray(value.history) || !isObject(value.blocked)
  ) return null;

  let round: AutopilotRound | null = null;
  if (value.round !== null && value.round !== undefined) {
    const r = value.round;
    if (
      !isObject(r) || typeof r.n !== 'number' || !['buying', 'selling', 'exiting'].includes(r.phase as string)
      || typeof r.category !== 'string' || !/^[0-9a-f]{64}$/.test(r.category) || typeof r.name !== 'string'
      || typeof r.decimals !== 'number' || typeof r.startedAt !== 'number' || typeof r.phaseStartedAt !== 'number'
      || typeof r.buyOrderId !== 'string'
      || (r.tokenAmountRaw !== undefined && !digits(r.tokenAmountRaw))
      || (r.costSats !== undefined && !digits(r.costSats))
      || (r.buyFeeSats !== undefined && !digits(r.buyFeeSats))
    ) return null;
    round = r as unknown as AutopilotRound;
  }
  const blocked: Record<string, number> = {};
  for (const [category, until] of Object.entries(value.blocked)) {
    if (/^[0-9a-f]{64}$/.test(category) && typeof until === 'number') blocked[category] = until;
  }
  const history = (value.history as unknown[]).filter((item): item is AutopilotRoundRecord =>
    isObject(item) && typeof item.n === 'number' && typeof item.name === 'string' && typeof item.category === 'string'
    && digits(item.costSats) && digits(item.proceedsSats) && typeof item.profitSats === 'string' && /^-?\d{1,30}$/.test(item.profitSats)
    && typeof item.outcome === 'string' && typeof item.endedAt === 'number').slice(0, AUTOPILOT_HISTORY_LIMIT);
  const retained = value.retainedPosition;
  if (retained !== undefined && (
    !isObject(retained)
    || typeof retained.category !== 'string'
    || !/^[0-9a-f]{64}$/.test(retained.category)
    || typeof retained.name !== 'string'
    || typeof retained.decimals !== 'number'
    || !Number.isInteger(retained.decimals)
    || retained.decimals < 0
    || retained.decimals > 18
    || !digits(retained.tokenAmountRaw)
    || !digits(retained.costSats)
    || !digits(retained.buyFeeSats)
    || typeof retained.stoppedAt !== 'number'
  )) return null;
  return {
    ...(value as unknown as AutopilotRun),
    round,
    blocked,
    history,
    recoveryRequired: value.recoveryRequired === true,
    paused: value.paused === true,
    stopAfterRound: value.stopAfterRound === true,
  };
}
