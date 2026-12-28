import { autoSpotGridExitReason, calculateAutoSpotGridPnlSats, maxAutoSpotGridIntervalsForInvestment, type AutoSpotGrid } from './autoSpotGrid';
import { AUTOPILOT_MIN_FUND_SATS, isAutopilotGoalReached, lossCapFloorSats, type AutopilotRun } from './autopilot';
import { LIMIT_PRICE_DECIMALS, parseFixedDecimal } from './limitOrderMath';

// Funds are only reserved in the wallet, never escrowed, so a fund change moves the budget and the cash
// ledger by the same amount (negative = withdraw). P/L in BCH is unchanged; percentages use the new fund.

export function planGridFundChange(grid: AutoSpotGrid, deltaSats: bigint, marketPriceSatsPerUnit: string) {
  if (grid.status !== 'active' && grid.status !== 'failed') throw new Error('Only a running or failed grid can be edited');
  if (grid.initialBuyPending || grid.exitReason || grid.trades.some((t) => t.status === 'pending')) {
    throw new Error('A trade is in progress on this grid. Try again after it finishes.');
  }
  const cash = BigInt(grid.cashBalanceSats) + deltaSats;
  if (cash < 0n) throw new Error('You can only withdraw the grid’s unused BCH');
  const investment = BigInt(grid.investmentSats) + deltaSats;
  // Saved level prices are already scaled integers; only the initial limit price is a decimal string.
  const frozenHigh = grid.levelPricesBch?.at(-1);
  const high = frozenHigh !== undefined ? BigInt(frozenHigh) : parseFixedDecimal(grid.initialBuyLimitPriceBch, LIMIT_PRICE_DECIMALS);
  if (maxAutoSpotGridIntervalsForInvestment(investment, high, grid.decimals) < grid.gridQuantity) {
    throw new Error('The remaining fund is too small for this many grid levels');
  }
  const next = { investmentSats: investment.toString(), cashBalanceSats: cash.toString(), lots: grid.lots };
  const pnlSats = calculateAutoSpotGridPnlSats(next, marketPriceSatsPerUnit);
  const exit = autoSpotGridExitReason(pnlSats, investment, parseFixedDecimal(grid.takeProfitPercent, 2), parseFixedDecimal(grid.stopLossPercent, 2));
  if (exit) throw new Error(`This change would trigger ${exit === 'stop-loss' ? 'stop loss' : 'take profit'} right away`);
  const oldInvestment = BigInt(grid.investmentSats);
  return {
    investmentSats: next.investmentSats,
    cashBalanceSats: next.cashBalanceSats,
    investmentUsd: ((Number(grid.investmentUsd) * Number(investment)) / Number(oldInvestment)).toFixed(2),
    lastPnlSats: pnlSats.toString(),
  };
}

/** `freeCashSats` is idle cash not promised to an open buy; `valueSats` is cash plus any held token. */
export function planAutopilotFundChange(run: AutopilotRun, deltaSats: bigint, freeCashSats: bigint, valueSats: bigint | null) {
  if (run.status !== 'running' || run.stopAfterExit || run.recoveryRequired) throw new Error('Autopilot can only be edited while running normally');
  if (deltaSats < 0n && run.round?.phase === 'buying') throw new Error('A buy is in progress. Withdraw after it fills or times out.');
  if (-deltaSats > freeCashSats) throw new Error('You can only withdraw Autopilot’s idle BCH');
  const fund = BigInt(run.config.fundSats) + deltaSats;
  const cash = BigInt(run.cashSats) + deltaSats;
  if (fund < AUTOPILOT_MIN_FUND_SATS || cash < 0n) throw new Error('The fund would be below the 0.01 BCH minimum');
  if (valueSats === null) throw new Error('The held token’s value is not known yet. Try again shortly.');
  const value = valueSats + deltaSats;
  if (value <= lossCapFloorSats(fund, BigInt(run.config.maxLossHundredths))) throw new Error('This change would hit the total loss cap right away');
  if (isAutopilotGoalReached(value, fund, BigInt(run.config.targetHundredths))) throw new Error('This change would reach the target right away. Raise the target first.');
  return { config: { ...run.config, fundSats: fund.toString() }, cashSats: cash.toString() };
}
