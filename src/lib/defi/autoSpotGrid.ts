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
  initialMarketPriceUsdScaled: string;
  initialSellLevelIndices: number[];
  initialBuyAmountRaw: string;
  initialBuyLimitPriceBch: string;
  initialBuyPending: boolean;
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
export const AUTO_GRID_DEFAULT_INTERVALS = 10;
export const AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT = '10';
export const AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT = '5';
const MAX_GRID_QUANTITY = 100;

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

/** A grid can be stopped with an automatic sell only while it still holds grid tokens and is not mid-trade. */
export function autoSpotGridCanStopAndSell(
  grid: Pick<AutoSpotGrid, 'status' | 'lots' | 'initialBuyPending'>,
): boolean {
  if (grid.status !== 'active' && grid.status !== 'failed' && grid.status !== 'interrupted') return false;
  if (grid.initialBuyPending) return false;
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
    });
  }
  return triggers;
}

export function suggestAutoSpotGridPriceRange(currentPriceUsdScaled: bigint): {
  lowPriceUsdScaled: bigint;
  highPriceUsdScaled: bigint;
} {
  if (currentPriceUsdScaled <= 0n) throw new Error('Current USD price must be greater than zero');

  const lowPriceUsdScaled = (currentPriceUsdScaled * 85n) / 100n;
  const roundedHighPriceUsdScaled = (currentPriceUsdScaled * 115n + 99n) / 100n;
  const low = lowPriceUsdScaled > 0n ? lowPriceUsdScaled : 1n;
  return {
    lowPriceUsdScaled: low,
    highPriceUsdScaled: roundedHighPriceUsdScaled > low ? roundedHighPriceUsdScaled : low + 1n,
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
