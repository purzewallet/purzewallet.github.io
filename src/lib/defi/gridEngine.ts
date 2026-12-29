// Spot grid rules moved out of App.vue, unchanged. Pure: no Vue, storage, wallet or network.
// Shared with purze-grid-bot, so keep browser-only code out of this file.
import {
  autoSpotGridExitReason, autoSpotGridHoldingAmountRaw, autoSpotGridExitLabel, autoSpotGridTradeLimitPrice,
  autoSpotGridTradeToleranceBps, calculateGridLevels, gridPriceBchScaledFromUsd, justSoldGridLine,
  sellFromAutoSpotGridLots, tokenAmountForBchBudgetSats, GRID_PRICE_DECIMALS,
  type AutoSpotGrid, type AutoSpotGridExitReason, type AutoSpotGridLot,
} from './autoSpotGrid';
import { gridBelowFloor } from './gridSafety';
import { LIMIT_PRICE_DECIMALS, maxSpendAtLimitSats, parseFixedDecimal } from './limitOrderMath';
import { stableBuyState, stableTriggers } from './stableGrid';

export const AUTO_GRID_ENTRY_SLIPPAGE_BPS = 200n;
export const AUTO_GRID_EXIT_SLIPPAGE_BPS = 500n;

export type GridAction = {
  kind: 'seed' | 'buy' | 'sell' | 'exit';
  amountRaw: bigint;
  limitPriceBchScaled: bigint;
  lot?: AutoSpotGridLot;
  reason?: AutoSpotGridExitReason;
};

const hundredths = (value: string) => parseFixedDecimal(value, 2);

/** Highest price the first buy may pay: 2% above the market, never above the top of the range. */
export function initialBuyLimit(currentPriceBchScaled: bigint, highPriceBchScaled: bigint): bigint {
  return [
    (currentPriceBchScaled * (10_000n + AUTO_GRID_ENTRY_SLIPPAGE_BPS) + 9_999n) / 10_000n,
    highPriceBchScaled,
  ].reduce((lowest, price) => price < lowest ? price : lowest);
}

/** Levels above the starting price, which the first buy is split across. */
export function initialSellLevels(levels: readonly bigint[], marketPriceUsdScaled: bigint, gridQuantity: number): number[] {
  const indices = levels
    .map((price, index) => ({ price, index }))
    .filter(({ price, index }) => index > 0 && price > marketPriceUsdScaled)
    .map(({ index }) => index);
  if (indices.length === 0) indices.push(gridQuantity);
  return indices;
}

export function makeAutoGridLots(
  tokenAmountRaw: bigint,
  costSats: bigint,
  sellLevelIndices: number[],
  transactionIds: string[],
): AutoSpotGridLot[] {
  const maxLots = BigInt(sellLevelIndices.length);
  const lotCount = Math.min(
    sellLevelIndices.length,
    Number(tokenAmountRaw < maxLots ? tokenAmountRaw : maxLots),
    Number(costSats < maxLots ? costSats : maxLots),
  );
  if (lotCount <= 0) throw new Error('The initial token allocation is too small to distribute across the grid');
  let remainingAmount = tokenAmountRaw;
  let remainingCost = costSats;
  return sellLevelIndices.slice(0, lotCount).map((sellLevelIndex, index) => {
    const remainingSlots = BigInt(lotCount - index);
    const amountRaw = index === lotCount - 1 ? remainingAmount : remainingAmount / remainingSlots;
    const lotCostSats = index === lotCount - 1 ? remainingCost : remainingCost / remainingSlots;
    remainingAmount -= amountRaw;
    remainingCost -= lotCostSats;
    return {
      id: `${Date.now()}-${index}-${Math.random().toString(36).slice(2)}`,
      buyLevelIndex: null,
      sellLevelIndex,
      amountRaw: amountRaw.toString(),
      costSats: lotCostSats.toString(),
      status: 'holding',
      buyTransactionIds: transactionIds,
    };
  });
}

export function addToGridLot(lot: AutoSpotGridLot, added: AutoSpotGridLot): AutoSpotGridLot {
  return {
    ...lot,
    amountRaw: (BigInt(lot.amountRaw) + BigInt(added.amountRaw)).toString(),
    costSats: (BigInt(lot.costSats) + BigInt(added.costSats)).toString(),
    buyTransactionIds: [...lot.buyTransactionIds, ...added.buyTransactionIds],
  };
}

/** A split buy is complete once no more than 5% of it is left, the same tolerance as a full buy. */
export function needsAnotherPart(requestedRaw: bigint, boughtRaw: bigint): boolean {
  return (requestedRaw - boughtRaw) * 20n > requestedRaw;
}

export type AutoSpotGridPnlSummary = {
  totalSats: bigint;
  realizedSats: bigint;
  unrealizedSats: bigint;
  percent: number | null;
};

/** Total P/L (as last checked), split into profit already locked in by sold lots and the rest still riding on held tokens. */
export function autoSpotGridPnlSummary(grid: AutoSpotGrid): AutoSpotGridPnlSummary | null {
  if (grid.lastPnlSats === undefined) return null;
  let totalSats: bigint;
  try {
    totalSats = BigInt(grid.lastPnlSats);
  } catch {
    return null;
  }
  let realizedSats = 0n;
  for (const lot of grid.lots) {
    if (lot.status !== 'sold' || lot.proceedsSats === undefined) continue;
    realizedSats += BigInt(lot.proceedsSats) - BigInt(lot.costSats);
  }
  const investmentSats = Number(BigInt(grid.investmentSats));
  const percent = investmentSats > 0 ? (Number(totalSats) / investmentSats) * 100 : null;
  return { totalSats, realizedSats, unrealizedSats: totalSats - realizedSats, percent };
}

/** Take profit, stop loss or manual stop while a split initial buy is still filling. */
export function seedExitReason(grid: AutoSpotGrid, pnlSats: bigint): AutoSpotGridExitReason | null {
  return grid.initialBuyPending && (grid.exitReason || !grid.stableRules) && autoSpotGridHoldingAmountRaw(grid) > 0n
    ? grid.exitReason ?? autoSpotGridExitReason(pnlSats, BigInt(grid.investmentSats), hundredths(grid.takeProfitPercent), hundredths(grid.stopLossPercent))
    : null;
}

/** The pending initial buy. Call only when stable rules allow buying. */
export function seedAction(grid: AutoSpotGrid, bchUsdRate: number): GridAction {
  const seedLimit = grid.stableRules
    ? gridPriceBchScaledFromUsd(parseFixedDecimal(grid.stableRules.buyMax, GRID_PRICE_DECIMALS), bchUsdRate)
    : parseFixedDecimal(grid.initialBuyLimitPriceBch, LIMIT_PRICE_DECIMALS);
  const wanted = BigInt(grid.initialBuyAmountRaw);
  const half = BigInt(grid.investmentSats) / 2n;
  const cash = BigInt(grid.cashBalanceSats);
  const affordable = grid.stableRules ? tokenAmountForBchBudgetSats(cash < half ? cash : half, seedLimit, grid.decimals) : wanted;
  return {
    kind: 'seed',
    amountRaw: affordable < wanted ? affordable : wanted,
    limitPriceBchScaled: seedLimit,
  };
}

/** Why a running grid should sell everything now, if it should. */
export function gridExitReason(grid: AutoSpotGrid, marketPriceBchScaled: bigint, pnlSats: bigint): AutoSpotGridExitReason | null {
  const lowestLevel = grid.levelPricesBch?.[0];
  const belowFloor = lowestLevel !== undefined
    && autoSpotGridHoldingAmountRaw(grid) > 0n
    && gridBelowFloor(marketPriceBchScaled, lowestLevel, hundredths(grid.stopLossPercent));
  return grid.exitReason ?? (grid.stableRules ? null : autoSpotGridExitReason(
    pnlSats,
    BigInt(grid.investmentSats),
    hundredths(grid.takeProfitPercent),
    hundredths(grid.stopLossPercent),
  ) ?? (belowFloor ? 'stop-loss' : null));
}

export function exitLimitPrice(marketPriceBchScaled: bigint): bigint {
  return (marketPriceBchScaled * (10_000n - AUTO_GRID_EXIT_SLIPPAGE_BPS)) / 10_000n;
}

/** Trigger ladder and the prices compared with it. Throws on an invalid saved range. */
export function gridLadder(grid: AutoSpotGrid, market: { usd: bigint; bch: bigint; bchUsdRate: number }) {
  const levels = calculateGridLevels(
    parseFixedDecimal(grid.lowPriceUsd, GRID_PRICE_DECIMALS),
    parseFixedDecimal(grid.highPriceUsd, GRID_PRICE_DECIMALS),
    grid.gridQuantity,
  );
  const levelPricesBch = grid.levelPricesBch
    ? grid.levelPricesBch.map(BigInt)
    : levels.map((level) => gridPriceBchScaledFromUsd(level, market.bchUsdRate));
  const marketTriggerPrice = grid.levelPricesBch ? market.bch : market.usd;
  const previousTriggerPrice = grid.levelPricesBch
    ? BigInt(grid.lastPriceBchScaled ?? market.bch.toString())
    : BigInt(grid.lastPriceUsdScaled ?? market.usd.toString());
  return { levels, levelPricesBch, marketTriggerPrice, previousTriggerPrice };
}

/** Stable grids trigger in USD, clamped to their rules; others use the saved ladder. */
export function gridTriggers(grid: AutoSpotGrid, ladder: { levels: bigint[]; levelPricesBch: bigint[] }, market: { usd: bigint; bchUsdRate: number }) {
  const { levels, levelPricesBch } = ladder;
  const rules = grid.stableRules;
  const triggers = rules ? stableTriggers(levels, rules, autoSpotGridTradeToleranceBps(grid)) : { buy: levelPricesBch, sell: levelPricesBch };
  const toBch = (price: bigint) => rules ? gridPriceBchScaledFromUsd(price, market.bchUsdRate) : price;
  const buysPaused = !!rules && stableBuyState(market.usd, rules) === 'paused';
  return { triggers, toBch, buysPaused };
}

export function gridTradeLimit(grid: AutoSpotGrid, side: 'buy' | 'sell', triggerBchScaled: bigint): bigint {
  return autoSpotGridTradeLimitPrice(side, triggerBchScaled, autoSpotGridTradeToleranceBps(grid));
}

/** Levels that have no holding lot, so a buy can still happen there. Used by the drop guard. */
export function openBuyLevels(grid: AutoSpotGrid, buyTriggers: readonly bigint[]): bigint[] {
  return [...new Set(buyTriggers.filter((_, index) => index < grid.gridQuantity && !grid.lots.some((lot) => lot.status === 'holding' && lot.buyLevelIndex === index)))];
}

/** The lot to sell after the price rose through its level. */
export function pickGridSell(grid: AutoSpotGrid, sellTriggers: readonly bigint[], previous: bigint, market: bigint): AutoSpotGridLot | undefined {
  return grid.lots
    .filter((candidate) =>
      candidate.status === 'holding'
      && sellTriggers[candidate.sellLevelIndex] !== undefined
      && previous < sellTriggers[candidate.sellLevelIndex]
      && market >= sellTriggers[candidate.sellLevelIndex],
    )
    .sort((a, b) => a.sellLevelIndex - b.sellLevelIndex)[0];
}

/** The level to buy after the price fell through it. */
export function pickGridBuy(grid: AutoSpotGrid, buyTriggers: readonly bigint[], reference: bigint, market: bigint): { price: bigint; index: number } | undefined {
  const soldLine = justSoldGridLine(grid.trades);
  return buyTriggers
    .map((price, index) => ({ price, index }))
    .filter(({ price, index }) =>
      index < grid.gridQuantity
      && index !== soldLine
      && reference > price
      && market <= price
      && !grid.lots.some((lot) => lot.status === 'holding' && lot.buyLevelIndex === index),
    )
    .sort((a, b) => b.index - a.index)[0];
}

/** Sizes a level buy. null means the grid cash cannot pay for it. cashSats lets a caller set fees aside. */
export function gridBuyAction(grid: AutoSpotGrid, levelIndex: number, triggerBchScaled: bigint, cashSats = BigInt(grid.cashBalanceSats)): GridAction | null {
  const startingBuyBudgetSats = BigInt(grid.investmentSats) - BigInt(grid.investmentSats) / 2n;
  const buyBudgetPerLevelSats = startingBuyBudgetSats / BigInt(grid.gridQuantity);
  const orderBudgetSats = cashSats < buyBudgetPerLevelSats ? cashSats : buyBudgetPerLevelSats;
  const limitPriceBchScaled = gridTradeLimit(grid, 'buy', triggerBchScaled);
  const amountRaw = orderBudgetSats > 0n
    ? tokenAmountForBchBudgetSats(orderBudgetSats, limitPriceBchScaled, grid.decimals)
    : 0n;
  if (amountRaw <= 0n || maxSpendAtLimitSats(amountRaw, limitPriceBchScaled, grid.decimals) > orderBudgetSats) return null;
  return { kind: 'buy', amountRaw, limitPriceBchScaled, lot: { id: '', buyLevelIndex: levelIndex, sellLevelIndex: levelIndex + 1, amountRaw: '', costSats: '', status: 'holding', buyTransactionIds: [] } };
}

export type GridFill = { supplyRaw: string | bigint; demandRaw: string | bigint; partial: boolean; transactionIds: string[] };

/** Books a broadcast trade on the grid's lots and cash. */
export function applyGridFill(grid: AutoSpotGrid, action: GridAction, result: GridFill, formatAmount: (raw: bigint, decimals: number) => string, pendingAction: string) {
  const supplySats = BigInt(result.supplyRaw);
  const demandRaw = BigInt(result.demandRaw);
  let lots = grid.lots;
  let cashBalanceSats = BigInt(grid.cashBalanceSats);
  let initialBuyPending = grid.initialBuyPending;
  let gridStatus: AutoSpotGrid['status'] = 'active';
  let message = `${pendingAction} completed`;
  let completedExitReason: AutoSpotGridExitReason | undefined;

  if (action.kind === 'seed') {
    if (supplySats > cashBalanceSats) throw new Error('Initial trade exceeded the grid BCH budget');
    const seedLots = makeAutoGridLots(
      demandRaw,
      supplySats,
      grid.initialSellLevelIndices,
      result.transactionIds,
    );
    for (const seed of seedLots) {
      // Parts of a split buy are added to the same lot per sell level.
      const held = lots.find((lot) => lot.status === 'holding' && lot.buyLevelIndex === null && lot.sellLevelIndex === seed.sellLevelIndex);
      lots = held
        ? lots.map((lot) => lot === held ? addToGridLot(lot, seed) : lot)
        : [...lots, seed];
    }
    cashBalanceSats -= supplySats;
    initialBuyPending = result.partial && needsAnotherPart(action.amountRaw, demandRaw);
    message = `Initial token inventory bought; ${result.transactionIds.length} transaction${result.transactionIds.length === 1 ? '' : 's'} broadcast`;
  } else if (action.kind === 'buy') {
    if (supplySats > cashBalanceSats || !action.lot) throw new Error('Grid buy exceeded its BCH budget');
    const bought: AutoSpotGridLot = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      buyLevelIndex: action.lot.buyLevelIndex,
      sellLevelIndex: action.lot.sellLevelIndex,
      amountRaw: demandRaw.toString(),
      costSats: supplySats.toString(),
      status: 'holding',
      buyTransactionIds: result.transactionIds,
    };
    const held = lots.find((lot) => lot.status === 'holding' && lot.buyLevelIndex === bought.buyLevelIndex);
    lots = held ? lots.map((lot) => lot === held ? addToGridLot(lot, bought) : lot) : [...lots, bought];
    cashBalanceSats -= supplySats;
    message = `Grid buy filled at level ${action.lot.buyLevelIndex! + 1}`;
  } else {
    const proceedsSats = demandRaw;
    cashBalanceSats += proceedsSats;
    if (result.partial) {
      lots = sellFromAutoSpotGridLots(lots, supplySats, proceedsSats, result.transactionIds, action.lot?.id);
      message = `Sold ${formatAmount(supplySats, grid.decimals)} of ${formatAmount(action.amountRaw, grid.decimals)} to limit price impact; the rest follows`;
    } else if (action.kind === 'sell' && action.lot) {
      lots = lots.map((lot) => lot.id === action.lot?.id
        ? { ...lot, status: 'sold' as const, sellTransactionIds: result.transactionIds, proceedsSats: proceedsSats.toString() }
        : lot);
      message = `Grid sell filled at level ${action.lot.sellLevelIndex}`;
    } else {
      const holdingLots = lots.filter((lot) => lot.status === 'holding');
      const totalHolding = holdingLots.reduce((sum, lot) => sum + BigInt(lot.amountRaw), 0n);
      let remainingProceeds = proceedsSats;
      lots = lots.map((lot, index) => {
        if (lot.status !== 'holding') return lot;
        const isLastHolding = !lots.slice(index + 1).some((nextLot) => nextLot.status === 'holding');
        const lotProceeds = isLastHolding
          ? remainingProceeds
          : (proceedsSats * BigInt(lot.amountRaw)) / totalHolding;
        remainingProceeds -= lotProceeds;
        return {
          ...lot,
          status: 'sold' as const,
          sellTransactionIds: result.transactionIds,
          proceedsSats: lotProceeds.toString(),
        };
      });
      gridStatus = 'completed';
      completedExitReason = action.reason;
      message = action.reason === 'manual'
        ? 'Grid stopped; grid tokens sold to BCH within the 5% liquidation limit'
        : `${autoSpotGridExitLabel(action.reason)} reached; grid tokens sold within the 5% liquidation limit`;
    }
  }
  return { supplySats, demandRaw, lots, cashBalanceSats, initialBuyPending, gridStatus, message, completedExitReason };
}
