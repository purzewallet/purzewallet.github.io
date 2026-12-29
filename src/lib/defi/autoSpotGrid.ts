import { LIMIT_PRICE_SCALE, parseFixedDecimal, SATOSHIS_PER_BCH } from './limitOrderMath';

export type AutoSpotGridStatus = 'active' | 'executing' | 'completed' | 'failed' | 'partial' | 'interrupted' | 'cancelled';
export type AutoSpotGridExitReason = 'take-profit' | 'stop-loss' | 'manual';
export type AutoSpotGridTradeStatus = 'pending' | 'completed' | 'partial' | 'failed' | 'interrupted' | 'cancelled';

export interface AutoSpotGridTrade {
  id: string;
  side: 'buy' | 'sell';
  kind: 'initial' | 'grid' | 'exit';
  status: AutoSpotGridTradeStatus;
  amountRaw: string;
  limitPriceBch?: string;
  levelIndex?: number;
  lotId?: string;
  createdAt?: number;
  updatedAt?: number;
  filledTokenAmountRaw?: string;
  bchAmountSats?: string;
  transactionIds: string[];
  message?: string;
}

export interface AutoSpotGridPendingTrigger {
  id: string;
  side: 'buy' | 'sell';
  kind: 'initial' | 'grid' | 'exit';
  levelIndex?: number;
  amountRaw?: string;
  priceUsdScaled: bigint;
  status: 'waiting' | 'pending' | 'executing';
  armedAt?: number;
  lastAttemptAt?: number;
  message?: string;
}

export interface AutoSpotGridLot {
  id: string;
  buyLevelIndex: number | null;
  sellLevelIndex: number;
  amountRaw: string;
  costSats: string;
  status: 'holding' | 'sold';
  buyTransactionIds: string[];
  sellTransactionIds?: string[];
  proceedsSats?: string;
}

export interface AutoSpotGrid {
  id: string;
  walletName: string;
  category: string;
  displayName: string;
  symbol?: string;
  decimals: number;
  lowPriceUsd: string;
  highPriceUsd: string;
  gridQuantity: number;
  investmentUsd: string;
  investmentSats: string;
  takeProfitPercent: string;
  stopLossPercent: string;
  exitSlippagePercent: string;
  /** Safe-direction tolerance for executable grid-level quotes. Missing on grids saved before this setting existed. */
  tradeToleranceBps?: number;
  initialMarketPriceUsdScaled: string;
  /** Frozen BCH-per-token trigger ladder for new grids. Older grids omit this and retain legacy USD levels. */
  levelPricesBch?: string[];
  lastPriceBchScaled?: string;
  initialSellLevelIndices: number[];
  initialBuyAmountRaw: string;
  initialBuyLimitPriceBch: string;
  initialBuyPending: boolean;
  /** Started with tokens the wallet already held: no initial buy, and a buy it cannot afford yet just waits. */
  fromHeldTokens?: boolean;
  /** Set on stable-mode grids: USD price rules, no automatic take profit or stop loss. */
  stableRules?: import('./stableGrid').StableRules;
  cashBalanceSats: string;
  lots: AutoSpotGridLot[];
  trades: AutoSpotGridTrade[];
  status: AutoSpotGridStatus;
  createdAt: number;
  updatedAt: number;
  lastPriceUsdScaled?: string;
  /** Decimals of the *UsdScaled fields. Missing on grids saved before the precision upgrade (12). */
  priceScaleDecimals?: number;
  lastPnlSats?: string;
  exitReason?: AutoSpotGridExitReason;
  pendingAction?: string;
  message?: string;
  transactionIds: string[];
}

/** Matches LIMIT_PRICE_DECIMALS. Grids saved before this change used 12 decimals (see LEGACY_GRID_PRICE_DECIMALS). */
export const GRID_PRICE_DECIMALS = 18;
export const LEGACY_GRID_PRICE_DECIMALS = 12;
export const GRID_PRICE_SCALE = 10n ** BigInt(GRID_PRICE_DECIMALS);
export const AUTO_GRID_DEFAULT_INTERVALS = 6;
export const AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT = '10';
export const AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT = '5';
export const AUTO_GRID_ARMED_RETRY_WINDOW_MS = 30_000;
export const AUTO_GRID_LEGACY_TRADE_TOLERANCE_BPS = 50;
export const AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS = 50;
export const AUTO_GRID_TRADE_TOLERANCE_OPTIONS = [50, 100, 200] as const;

export type AutoSpotGridPresetId = 'mild' | 'balanced' | 'risk';

export interface AutoSpotGridPreset {
  id: AutoSpotGridPresetId;
  label: string;
  blurb: string;
  /** Range is centred on the current price: low = price - rangePercent%, high = price + rangePercent%. */
  rangePercent: number;
  intervals: number;
  takeProfitPercent: string;
  stopLossPercent: string;
  toleranceBps: number;
}

/** Starting points, not advice. "balanced" matches the long-standing defaults. */
export const AUTO_GRID_PRESETS: readonly AutoSpotGridPreset[] = [
  { id: 'mild', label: 'Mild', blurb: 'Tight range, fewer trades, small targets, early exit.', rangePercent: 8, intervals: 6, takeProfitPercent: '5', stopLossPercent: '3', toleranceBps: 50 },
  { id: 'balanced', label: 'Balanced', blurb: 'Levels follow your amount, so trades are spaced to cover fees.', rangePercent: 15, intervals: AUTO_GRID_DEFAULT_INTERVALS, takeProfitPercent: AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT, stopLossPercent: AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT, toleranceBps: AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS },
  { id: 'risk', label: 'Risk taker', blurb: 'Wide range, more levels, bigger targets, more room to lose.', rangePercent: 30, intervals: 16, takeProfitPercent: '25', stopLossPercent: '12', toleranceBps: 200 },
] as const;

export function autoSpotGridPreset(id: AutoSpotGridPresetId): AutoSpotGridPreset {
  const preset = AUTO_GRID_PRESETS.find((candidate) => candidate.id === id);
  if (!preset) throw new Error(`Unknown grid preset: ${id}`);
  return preset;
}
const MAX_GRID_QUANTITY = 100;

export function autoSpotGridTradeLimitPrice(
  side: 'buy' | 'sell',
  levelPriceBchScaled: bigint,
  toleranceBps: number,
): bigint {
  if (!Number.isInteger(toleranceBps) || toleranceBps < 0 || toleranceBps > 500) {
    throw new Error('Grid fill tolerance must be between 0% and 5%');
  }
  const tolerance = BigInt(toleranceBps);
  return side === 'buy'
    ? (levelPriceBchScaled * (10_000n + tolerance)) / 10_000n
    : (levelPriceBchScaled * (10_000n - tolerance)) / 10_000n;
}

export function autoSpotGridTradeToleranceBps(grid: Pick<AutoSpotGrid, 'tradeToleranceBps'>): number {
  return grid.tradeToleranceBps ?? AUTO_GRID_LEGACY_TRADE_TOLERANCE_BPS;
}

type DecimalRatio = { numerator: bigint; denominator: bigint };

function powerOfTen(decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error('Decimal precision must be between 0 and 18');
  }
  return 10n ** BigInt(decimals);
}

function parseDecimalRatio(value: string | number): DecimalRatio {
  const text = String(value).trim();
  if (text.length > 100) throw new Error('Decimal value is too long');
  const match = /^(\d+)(?:\.(\d*))?(?:e([+-]?\d+))?$/i.exec(text);
  if (!match) throw new Error(`Invalid positive decimal: ${text}`);

  const exponent = match[3] === undefined ? 0 : Number(match[3]);
  const fraction = match[2] ?? '';
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 30 || fraction.length > 60) {
    throw new Error('Decimal exponent is out of range');
  }
  let numerator = BigInt(`${match[1]}${fraction}`);
  const scale = fraction.length - exponent;
  let denominator = 1n;
  if (scale > 0) denominator = 10n ** BigInt(scale);
  if (scale < 0) numerator *= 10n ** BigInt(-scale);
  if (numerator <= 0n) throw new Error('Value must be greater than zero');
  return { numerator, denominator };
}

function roundedDivide(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator;
}

export function calculateGridLevels(lowPriceUsdScaled: bigint, highPriceUsdScaled: bigint, gridQuantity: number): bigint[] {
  if (lowPriceUsdScaled <= 0n || highPriceUsdScaled <= lowPriceUsdScaled) {
    throw new Error('Enter a positive price range with the high price above the low price');
  }
  if (!Number.isInteger(gridQuantity) || gridQuantity < 2 || gridQuantity > MAX_GRID_QUANTITY) {
    throw new Error(`Grid quantity must be between 2 and ${MAX_GRID_QUANTITY}`);
  }

  const span = highPriceUsdScaled - lowPriceUsdScaled;
  return Array.from({ length: gridQuantity + 1 }, (_, index) =>
    lowPriceUsdScaled + (span * BigInt(index)) / BigInt(gridQuantity),
  );
}

export function autoSpotGridHoldingAmountRaw(grid: Pick<AutoSpotGrid, 'lots'>): bigint {
  return grid.lots
    .filter((lot) => lot.status === 'holding')
    .reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
}

export function autoSpotGridPendingTradeExpired(
  trade: Pick<AutoSpotGridTrade, 'createdAt' | 'updatedAt'>,
  now: number,
): boolean {
  const armedAt = trade.createdAt ?? trade.updatedAt;
  return armedAt !== undefined && now - armedAt >= AUTO_GRID_ARMED_RETRY_WINDOW_MS;
}

/**
 * Books a split sell: takes `soldRaw` from the holding lots (only `lotId` when given), splitting the last one
 * touched so the unsold tokens stay held with their share of the cost. Proceeds are shared by amount sold.
 */
export function sellFromAutoSpotGridLots(
  lots: AutoSpotGridLot[],
  soldRaw: bigint,
  proceedsSats: bigint,
  transactionIds: string[],
  lotId?: string,
): AutoSpotGridLot[] {
  let remaining = soldRaw;
  let proceedsLeft = proceedsSats;
  return lots.flatMap((lot): AutoSpotGridLot[] => {
    if (remaining <= 0n || lot.status !== 'holding' || (lotId !== undefined && lot.id !== lotId)) return [lot];
    const amount = BigInt(lot.amountRaw);
    const take = remaining < amount ? remaining : amount;
    remaining -= take;
    const share = remaining === 0n ? proceedsLeft : (proceedsSats * take) / soldRaw;
    proceedsLeft -= share;
    const sold = { status: 'sold' as const, sellTransactionIds: transactionIds, proceedsSats: share.toString() };
    if (take === amount) return [{ ...lot, ...sold }];
    // Saved lots need a positive cost on both halves.
    const cost = BigInt(lot.costSats);
    let soldCost = (cost * take) / amount;
    if (soldCost < 1n) soldCost = 1n;
    const keptCost = cost - soldCost > 0n ? cost - soldCost : 1n;
    return [
      { ...lot, amountRaw: (amount - take).toString(), costSats: keptCost.toString() },
      { ...lot, ...sold, id: `${lot.id}-part-${transactionIds[0] ?? remaining}`, amountRaw: take.toString(), costSats: soldCost.toString() },
    ];
  });
}

/** A grid can be stopped with an automatic sell only while it still holds grid tokens and is not mid-trade. */
export function autoSpotGridCanStopAndSell(
  grid: Pick<AutoSpotGrid, 'status' | 'lots' | 'initialBuyPending'>,
): boolean {
  if (grid.status !== 'active' && grid.status !== 'failed' && grid.status !== 'interrupted') return false;
  // A split initial buy already holds tokens, which can be sold before the rest is bought.
  return autoSpotGridHoldingAmountRaw(grid) > 0n;
}

export function autoSpotGridExitLabel(reason: AutoSpotGridExitReason | undefined): string {
  if (reason === 'take-profit') return 'Take profit';
  if (reason === 'stop-loss') return 'Stop loss';
  return 'Manual stop';
}

export function autoSpotGridPendingTriggers(grid: AutoSpotGrid): AutoSpotGridPendingTrigger[] {
  if (grid.status !== 'active' && grid.status !== 'executing') return [];
  const pendingTrade = grid.trades.find((trade) => trade.status === 'pending');
  if (pendingTrade?.kind === 'exit') {
    return [{
      id: `${grid.id}-pending-exit-${pendingTrade.id}`,
      side: 'sell',
      kind: 'exit',
      amountRaw: pendingTrade.amountRaw,
      priceUsdScaled: BigInt(grid.lastPriceUsdScaled ?? grid.initialMarketPriceUsdScaled),
      status: grid.status === 'executing' ? 'executing' : 'pending',
      ...(pendingTrade.createdAt !== undefined ? { armedAt: pendingTrade.createdAt } : {}),
      ...(pendingTrade.updatedAt !== undefined ? { lastAttemptAt: pendingTrade.updatedAt } : {}),
      ...(pendingTrade.message !== undefined ? { message: pendingTrade.message } : {}),
    }];
  }

  const statusFor = (
    side: 'buy' | 'sell',
    kind: 'initial' | 'grid',
    levelIndex?: number,
    lotId?: string,
  ): AutoSpotGridPendingTrigger['status'] => {
    const matchesPendingTrade = pendingTrade
      && pendingTrade.side === side
      && pendingTrade.kind === kind
      && pendingTrade.levelIndex === levelIndex
      && pendingTrade.lotId === lotId;
    if (!matchesPendingTrade) return 'waiting';
    return grid.status === 'executing' ? 'executing' : 'pending';
  };

  const pendingMeta = (
    side: 'buy' | 'sell',
    kind: 'initial' | 'grid',
    levelIndex?: number,
    lotId?: string,
  ): Pick<AutoSpotGridPendingTrigger, 'armedAt' | 'lastAttemptAt' | 'message'> => {
    if (
      !pendingTrade
      || pendingTrade.side !== side
      || pendingTrade.kind !== kind
      || pendingTrade.levelIndex !== levelIndex
      || pendingTrade.lotId !== lotId
    ) return {};
    return {
      ...(pendingTrade.createdAt !== undefined ? { armedAt: pendingTrade.createdAt } : {}),
      ...(pendingTrade.updatedAt !== undefined ? { lastAttemptAt: pendingTrade.updatedAt } : {}),
      ...(pendingTrade.message !== undefined ? { message: pendingTrade.message } : {}),
    };
  };

  if (grid.exitReason && !grid.initialBuyPending) {
    const holdingAmount = autoSpotGridHoldingAmountRaw(grid);
    if (holdingAmount > 0n) {
      return [{
        id: `${grid.id}-pending-exit`,
        side: 'sell',
        kind: 'exit',
        amountRaw: holdingAmount.toString(),
        priceUsdScaled: BigInt(grid.lastPriceUsdScaled ?? grid.initialMarketPriceUsdScaled),
        status: grid.status === 'executing' ? 'executing' : 'pending',
      }];
    }
  }

  if (grid.initialBuyPending) {
    return [{
      id: `${grid.id}-initial-buy`,
      side: 'buy',
      kind: 'initial',
      amountRaw: grid.initialBuyAmountRaw,
      priceUsdScaled: BigInt(grid.initialMarketPriceUsdScaled),
      status: statusFor('buy', 'initial'),
      ...pendingMeta('buy', 'initial'),
    }];
  }

  const levels = calculateGridLevels(
    parseFixedDecimal(grid.lowPriceUsd, GRID_PRICE_DECIMALS),
    parseFixedDecimal(grid.highPriceUsd, GRID_PRICE_DECIMALS),
    grid.gridQuantity,
  );
  const triggers: AutoSpotGridPendingTrigger[] = [];
  if (BigInt(grid.cashBalanceSats) > 0n) {
    for (let levelIndex = 0; levelIndex < grid.gridQuantity; levelIndex++) {
      if (grid.lots.some((lot) => lot.status === 'holding' && lot.buyLevelIndex === levelIndex)) continue;
      triggers.push({
        id: `${grid.id}-buy-${levelIndex}`,
        side: 'buy',
        kind: 'grid',
        levelIndex,
        priceUsdScaled: levels[levelIndex],
        status: statusFor('buy', 'grid', levelIndex),
        ...pendingMeta('buy', 'grid', levelIndex),
      });
    }
  }
  for (const lot of grid.lots) {
    if (lot.status !== 'holding') continue;
    triggers.push({
      id: `${grid.id}-sell-${lot.id}`,
      side: 'sell',
      kind: 'grid',
      levelIndex: lot.sellLevelIndex,
      amountRaw: lot.amountRaw,
      priceUsdScaled: levels[lot.sellLevelIndex],
      status: statusFor('sell', 'grid', lot.sellLevelIndex, lot.id),
      ...pendingMeta('sell', 'grid', lot.sellLevelIndex, lot.id),
    });
  }
  return triggers;
}

/** Rounds a scaled price to `digits` significant digits, down for a lower bound and up for an upper bound. */
export function roundScaledPriceToSignificant(value: bigint, digits: number, direction: 'down' | 'up'): bigint {
  if (value <= 0n || !Number.isInteger(digits) || digits < 1) return value;
  const length = value.toString().length;
  if (length <= digits) return value;
  const unit = 10n ** BigInt(length - digits);
  const down = (value / unit) * unit;
  return direction === 'down' || down === value ? down : down + unit;
}

export const AUTO_GRID_PRICE_DISPLAY_DIGITS = 6;

export function suggestAutoSpotGridPriceRange(currentPriceUsdScaled: bigint, rangePercent = 15): {
  lowPriceUsdScaled: bigint;
  highPriceUsdScaled: bigint;
} {
  if (currentPriceUsdScaled <= 0n) throw new Error('Current USD price must be greater than zero');
  if (!Number.isInteger(rangePercent) || rangePercent < 1 || rangePercent > 90) throw new Error('Range percent must be a whole number from 1 to 90');

  const range = BigInt(rangePercent);
  const lowPriceUsdScaled = (currentPriceUsdScaled * (100n - range)) / 100n;
  const roundedHighPriceUsdScaled = (currentPriceUsdScaled * (100n + range) + 99n) / 100n;
  const low = lowPriceUsdScaled > 0n ? lowPriceUsdScaled : 1n;
  const tidyLow = roundScaledPriceToSignificant(low, AUTO_GRID_PRICE_DISPLAY_DIGITS, 'down');
  const tidyHigh = roundScaledPriceToSignificant(
    roundedHighPriceUsdScaled > low ? roundedHighPriceUsdScaled : low + 1n,
    AUTO_GRID_PRICE_DISPLAY_DIGITS,
    'up',
  );
  return {
    lowPriceUsdScaled: tidyLow > 0n ? tidyLow : low,
    highPriceUsdScaled: tidyHigh > tidyLow ? tidyHigh : tidyLow + 1n,
  };
}

export function marketPriceUsdScaledFromSatsPerUnit(
  marketPriceSatsPerUnit: string | number,
  tokenDecimals: number,
  bchUsdRate: string | number,
): bigint {
  const market = parseDecimalRatio(marketPriceSatsPerUnit);
  const rate = parseDecimalRatio(bchUsdRate);
  const numerator = market.numerator * powerOfTen(tokenDecimals) * rate.numerator * GRID_PRICE_SCALE;
  const denominator = market.denominator * SATOSHIS_PER_BCH * rate.denominator;
  return roundedDivide(numerator, denominator);
}

export function gridPriceBchScaledFromUsd(priceUsdScaled: bigint, bchUsdRate: string | number): bigint {
  if (priceUsdScaled <= 0n) throw new Error('Grid price must be greater than zero');
  const rate = parseDecimalRatio(bchUsdRate);
  const price = roundedDivide(priceUsdScaled * rate.denominator, rate.numerator);
  if (price <= 0n) throw new Error('Grid price is below the supported BCH-per-token precision');
  return price;
}

export function usdCentsToSats(amountUsdCents: bigint, bchUsdRate: string | number): bigint {
  if (amountUsdCents <= 0n) throw new Error('Investment amount must be greater than zero');
  const rate = parseDecimalRatio(bchUsdRate);
  return (amountUsdCents * SATOSHIS_PER_BCH * rate.denominator) / (100n * rate.numerator);
}

export function satsToUsdCents(amountSats: bigint, bchUsdRate: string | number): bigint {
  if (amountSats <= 0n) return 0n;
  const rate = parseDecimalRatio(bchUsdRate);
  return (amountSats * 100n * rate.numerator) / (SATOSHIS_PER_BCH * rate.denominator);
}

export function tokenAmountForBchBudgetSats(
  budgetSats: bigint,
  priceBchScaled: bigint,
  tokenDecimals: number,
): bigint {
  if (budgetSats <= 0n || priceBchScaled <= 0n) throw new Error('Budget and price must be greater than zero');
  const numerator = budgetSats * powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE;
  const denominator = priceBchScaled * SATOSHIS_PER_BCH;
  return numerator / denominator;
}

/** The fewest sats that still buy one smallest token unit at this price (BCH per whole token, scaled). */
function satsForOneRawUnit(priceBchScaled: bigint, tokenDecimals: number): bigint {
  const denominator = powerOfTen(tokenDecimals) * LIMIT_PRICE_SCALE;
  return (priceBchScaled * SATOSHIS_PER_BCH + denominator - 1n) / denominator;
}

/**
 * The smallest investment a grid can start with. Half buys tokens right away (at up to the entry slippage
 * above the market) and the other half is split over the intervals, so every interval must still buy at
 * least one smallest token unit at the highest price. For a token that costs a lot per unit (whole tokens,
 * no decimals) this is roughly 2 x intervals x the highest price.
 */
export function minAutoSpotGridInvestmentSats(input: {
  marketPriceBchScaled: bigint;
  highPriceBchScaled: bigint;
  gridQuantity: number;
  tokenDecimals: number;
  entrySlippageBps: bigint;
}): bigint {
  const slipped = (input.marketPriceBchScaled * (10_000n + input.entrySlippageBps) + 9_999n) / 10_000n;
  const initialLimitPrice = slipped < input.highPriceBchScaled ? slipped : input.highPriceBchScaled;
  const initialNeed = satsForOneRawUnit(initialLimitPrice, input.tokenDecimals);
  const perLevelNeed = satsForOneRawUnit(input.highPriceBchScaled, input.tokenDecimals);
  const forInitial = initialNeed * 2n;
  const forLevels = perLevelNeed * BigInt(input.gridQuantity) * 2n;
  return forInitial > forLevels ? forInitial : forLevels;
}

/** How many intervals an investment can fund at this highest price; 0 when it cannot fund even two. */
export function maxAutoSpotGridIntervalsForInvestment(
  investmentSats: bigint,
  highPriceBchScaled: bigint,
  tokenDecimals: number,
): number {
  if (investmentSats <= 0n) return 0;
  const reserve = investmentSats - investmentSats / 2n;
  const fit = reserve / satsForOneRawUnit(highPriceBchScaled, tokenDecimals);
  const capped = fit > BigInt(MAX_GRID_QUANTITY) ? MAX_GRID_QUANTITY : Number(fit);
  return capped >= 2 ? capped : 0;
}

export function tokenAmountValueSats(
  amountRaw: bigint,
  marketPriceSatsPerUnit: string | number,
): bigint {
  if (amountRaw <= 0n) return 0n;
  const market = parseDecimalRatio(marketPriceSatsPerUnit);
  return (amountRaw * market.numerator) / market.denominator;
}

export function calculateAutoSpotGridPnlSats(
  grid: Pick<AutoSpotGrid, 'investmentSats' | 'cashBalanceSats' | 'lots'>,
  marketPriceSatsPerUnit: string | number,
): bigint {
  const holdingAmount = grid.lots
    .filter((lot) => lot.status === 'holding')
    .reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
  const tokenValueSats = tokenAmountValueSats(holdingAmount, marketPriceSatsPerUnit);
  return BigInt(grid.cashBalanceSats) + tokenValueSats - BigInt(grid.investmentSats);
}

export function autoSpotGridExitReason(
  pnlSats: bigint,
  investmentSats: bigint,
  takeProfitHundredths: bigint,
  stopLossHundredths: bigint,
): AutoSpotGridExitReason | null {
  if (investmentSats <= 0n || takeProfitHundredths <= 0n || stopLossHundredths <= 0n) return null;
  if (pnlSats > 0n && pnlSats * 10_000n >= investmentSats * takeProfitHundredths) return 'take-profit';
  if (pnlSats < 0n && -pnlSats * 10_000n >= investmentSats * stopLossHundredths) return 'stop-loss';
  return null;
}

export type AutoSpotGridRangeState = 'below' | 'inside' | 'above';

export function autoSpotGridRangeState(
  priceUsdScaled: bigint,
  lowPriceUsdScaled: bigint,
  highPriceUsdScaled: bigint,
): AutoSpotGridRangeState {
  if (priceUsdScaled < lowPriceUsdScaled) return 'below';
  if (priceUsdScaled > highPriceUsdScaled) return 'above';
  return 'inside';
}

export interface AutoSpotGridPlan {
  stepUsdScaled: bigint;
  /** Spent right after start on the initial token inventory (half of the investment). */
  initialBuySats: bigint;
  /** Kept as BCH for grid buys (the other half). */
  reserveSats: bigint;
  perLevelBuySats: bigint;
  /** Grid levels below the current price where a buy can trigger. */
  buyLevelsBelow: number;
  /** Grid levels above the current price where inventory is sold. */
  sellLevelsAbove: number;
  takeProfitSats: bigint;
  stopLossSats: bigint;
  rangeState: AutoSpotGridRangeState;
}

/** Mirrors how createAutoSpotGrid and the grid watcher split the budget, so the pre-start summary matches what will happen. */
export function planAutoSpotGrid(
  lowPriceUsdScaled: bigint,
  highPriceUsdScaled: bigint,
  gridQuantity: number,
  investmentSats: bigint,
  marketPriceUsdScaled: bigint,
  takeProfitHundredths: bigint,
  stopLossHundredths: bigint,
): AutoSpotGridPlan {
  if (investmentSats <= 0n) throw new Error('Investment must be greater than zero');
  const levels = calculateGridLevels(lowPriceUsdScaled, highPriceUsdScaled, gridQuantity);
  const initialBuySats = investmentSats / 2n;
  const reserveSats = investmentSats - initialBuySats;
  return {
    stepUsdScaled: (highPriceUsdScaled - lowPriceUsdScaled) / BigInt(gridQuantity),
    initialBuySats,
    reserveSats,
    perLevelBuySats: reserveSats / BigInt(gridQuantity),
    buyLevelsBelow: levels.filter((price, index) => index < gridQuantity && price < marketPriceUsdScaled).length,
    sellLevelsAbove: levels.filter((price, index) => index > 0 && price > marketPriceUsdScaled).length,
    takeProfitSats: (investmentSats * takeProfitHundredths) / 10_000n,
    stopLossSats: (investmentSats * stopLossHundredths) / 10_000n,
    rangeState: autoSpotGridRangeState(marketPriceUsdScaled, lowPriceUsdScaled, highPriceUsdScaled),
  };
}

/**
 * The grid line the latest grid trade sold on, if that trade was a sell. Buying there again would pay back the price
 * just received, plus fees, so the next buy waits for a lower line. Another trade frees the line.
 */
export function justSoldGridLine(
  trades: readonly Pick<AutoSpotGridTrade, 'side' | 'kind' | 'status' | 'levelIndex' | 'updatedAt' | 'transactionIds'>[],
): number | undefined {
  const latest = trades
    .filter((trade) => trade.kind === 'grid' && trade.status !== 'pending' && trade.transactionIds.length > 0)
    .reduce<(typeof trades)[number] | undefined>(
      (last, trade) => (!last || (trade.updatedAt ?? 0) > (last.updatedAt ?? 0) ? trade : last),
      undefined,
    );
  return latest?.side === 'sell' ? latest.levelIndex : undefined;
}

/** Estimated miner fees for one buy plus one sell. Autopilot keeps its own, higher figure. */
export const AUTO_GRID_ROUND_FEE_SATS = 1_500n;

/**
 * What one level's buy and sell earns when both fill at the edge of the fill tolerance. Pool fee and price impact are
 * already inside the limit prices; miner fees are not.
 */
export function autoSpotGridRoundGainSats(investmentSats: bigint, intervals: number, stepBps: number, toleranceBps: number): bigint {
  const perLevel = (investmentSats - investmentSats / 2n) / BigInt(intervals);
  const step = BigInt(Math.floor(stepBps));
  const tolerance = BigInt(toleranceBps);
  return (perLevel * ((10_000n + step) * (10_000n - tolerance) - 10_000n * (10_000n + tolerance))) / (10_000n * (10_000n + tolerance));
}

/**
 * Levels for the Balanced preset: as many as the amount can carry while each round still earns at least twice its
 * miner fees. Never fewer than 3; the form warns when even 3 is too many for the amount.
 */
export function balancedAutoSpotGridIntervals(investmentSats: bigint | null, rangePercent: number, toleranceBps: number): number {
  if (investmentSats === null) return AUTO_GRID_DEFAULT_INTERVALS;
  for (let intervals = AUTO_GRID_DEFAULT_INTERVALS; intervals > 3; intervals -= 1) {
    const stepBps = (rangePercent * 200) / intervals;
    if (autoSpotGridRoundGainSats(investmentSats, intervals, stepBps, toleranceBps) >= AUTO_GRID_ROUND_FEE_SATS * 2n) return intervals;
  }
  return 3;
}
