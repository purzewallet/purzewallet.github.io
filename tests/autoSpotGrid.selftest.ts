import { AUTO_GRID_ROUND_FEE_SATS, autoSpotGridRoundGainSats, balancedAutoSpotGridIntervals } from '../src/lib/defi/autoSpotGrid';
import { justSoldGridLine } from '../src/lib/defi/autoSpotGrid';
import assert from 'node:assert/strict';
import {
  autoSpotGridPendingTriggers,
  autoSpotGridRangeState,
  planAutoSpotGrid,
  autoSpotGridExitReason,
  autoSpotGridCanStopAndSell,
  autoSpotGridExitLabel,
  autoSpotGridHoldingAmountRaw,
  autoSpotGridPendingTradeExpired,
  autoSpotGridTradeLimitPrice,
  autoSpotGridTradeToleranceBps,
  calculateAutoSpotGridPnlSats,
  calculateGridLevels,
  GRID_PRICE_DECIMALS,
  gridPriceBchScaledFromUsd,
  marketPriceUsdScaledFromSatsPerUnit,
  suggestAutoSpotGridPriceRange,
  satsToUsdCents,
  tokenAmountForBchBudgetSats,
  usdCentsToSats,
  AUTO_GRID_ARMED_RETRY_WINDOW_MS,
  type AutoSpotGrid,
} from '../src/lib/defi/autoSpotGrid';

const usdScale = 10n ** BigInt(GRID_PRICE_DECIMALS);
assert.deepEqual(
  calculateGridLevels(10n * usdScale, 20n * usdScale, 2),
  [10n * usdScale, 15n * usdScale, 20n * usdScale],
);
assert.throws(() => calculateGridLevels(20n, 10n, 2), /price range/);
assert.throws(() => calculateGridLevels(10n, 20n, 1), /between 2 and 100/);

assert.deepEqual(
  suggestAutoSpotGridPriceRange(10n * usdScale),
  { lowPriceUsdScaled: 85n * usdScale / 10n, highPriceUsdScaled: 115n * usdScale / 10n },
);
assert.deepEqual(
  suggestAutoSpotGridPriceRange(1n),
  { lowPriceUsdScaled: 1n, highPriceUsdScaled: 2n },
);
assert.throws(() => suggestAutoSpotGridPriceRange(0n), /greater than zero/);

assert.equal(marketPriceUsdScaledFromSatsPerUnit('1000', 2, 100), usdScale / 10n);
assert.equal(gridPriceBchScaledFromUsd(5n * usdScale, 100), usdScale / 20n);
assert.equal(usdCentsToSats(100n, 100), 1_000_000n);
assert.equal(satsToUsdCents(1_000_000n, 100), 100n);
assert.equal(satsToUsdCents(999_999n, 100), 99n);
assert.equal(tokenAmountForBchBudgetSats(1_000_000n, usdScale / 20n, 2), 20n);

// Ultra-low-priced token: ~$8e-11 per token, BCH at $500, 0 decimals
const tinyUsd = marketPriceUsdScaledFromSatsPerUnit('0.0000160061', 0, 500);
assert.ok(tinyUsd > 1_000_000n, 'tiny USD price keeps precision');
assert.ok(gridPriceBchScaledFromUsd(tinyUsd, 500) > 100_000n, 'tiny BCH price does not round to zero');
const tinyLevels = calculateGridLevels(tinyUsd * 85n / 100n, tinyUsd * 115n / 100n, 10);
assert.ok(tinyLevels[1] > tinyLevels[0] && tinyLevels[10] > tinyLevels[9], 'grid levels are distinct at tiny prices');

const triggerGrid: AutoSpotGrid = {
  id: 'grid-1',
  walletName: 'wallet',
  category: 'a'.repeat(64),
  displayName: 'Token',
  decimals: 0,
  lowPriceUsd: '10',
  highPriceUsd: '20',
  gridQuantity: 2,
  investmentUsd: '10',
  investmentSats: '1000000',
  takeProfitPercent: '10',
  stopLossPercent: '5',
  exitSlippagePercent: '2',
  initialMarketPriceUsdScaled: (15n * usdScale).toString(),
  initialSellLevelIndices: [2],
  initialBuyAmountRaw: '10',
  initialBuyLimitPriceBch: '0.1',
  initialBuyPending: true,
  cashBalanceSats: '500000',
  lots: [],
  trades: [],
  status: 'active',
  createdAt: 1,
  updatedAt: 1,
  transactionIds: [],
};
assert.deepEqual(autoSpotGridPendingTriggers(triggerGrid), [{
  id: 'grid-1-initial-buy',
  side: 'buy',
  kind: 'initial',
  amountRaw: '10',
  priceUsdScaled: 15n * usdScale,
  status: 'waiting',
}]);

const activeTriggerGrid: AutoSpotGrid = {
  ...triggerGrid,
  initialBuyPending: false,
  lots: [
    { id: 'initial-lot', buyLevelIndex: null, sellLevelIndex: 2, amountRaw: '10', costSats: '500000', status: 'holding', buyTransactionIds: [] },
    { id: 'grid-lot', buyLevelIndex: 0, sellLevelIndex: 1, amountRaw: '5', costSats: '100000', status: 'holding', buyTransactionIds: [] },
  ],
  trades: [{
    id: 'pending-buy',
    side: 'buy',
    kind: 'grid',
    status: 'pending',
    amountRaw: '5',
    levelIndex: 1,
    createdAt: 10,
    updatedAt: 20,
    message: 'Latest quote is outside the limit',
    transactionIds: [],
  }],
};
const pendingTriggers = autoSpotGridPendingTriggers(activeTriggerGrid);
assert.equal(pendingTriggers.length, 3);
assert.equal(pendingTriggers[0].side, 'buy');
assert.equal(pendingTriggers[0].levelIndex, 1);
assert.equal(pendingTriggers[0].status, 'pending');
assert.equal(pendingTriggers[0].armedAt, 10);
assert.equal(pendingTriggers[0].lastAttemptAt, 20);
assert.equal(pendingTriggers[0].message, 'Latest quote is outside the limit');
assert.deepEqual(
  pendingTriggers.filter((trigger) => trigger.side === 'sell').map((trigger) => trigger.levelIndex),
  [2, 1],
);
assert.equal(
  autoSpotGridPendingTriggers({ ...activeTriggerGrid, status: 'executing' })[0].status,
  'executing',
);
const pendingExitGrid: AutoSpotGrid = {
  ...activeTriggerGrid,
  trades: [{
    id: 'pending-exit',
    side: 'sell',
    kind: 'exit',
    status: 'pending',
    amountRaw: '15',
    transactionIds: [],
  }],
};
assert.deepEqual(autoSpotGridPendingTriggers(pendingExitGrid), [{
  id: 'grid-1-pending-exit-pending-exit',
  side: 'sell',
  kind: 'exit',
  amountRaw: '15',
  priceUsdScaled: 15n * usdScale,
  status: 'pending',
}]);
assert.deepEqual(autoSpotGridPendingTriggers({ ...activeTriggerGrid, status: 'completed' }), []);

const pnlGrid = {
  investmentSats: '1000000',
  cashBalanceSats: '500000',
  lots: [{
    id: 'lot-1',
    buyLevelIndex: null,
    sellLevelIndex: 1,
    amountRaw: '100',
    costSats: '500000',
    status: 'holding' as const,
    buyTransactionIds: [],
  }],
};
assert.equal(calculateAutoSpotGridPnlSats(pnlGrid, '10000'), 500_000n);
assert.equal(autoSpotGridExitReason(500_000n, 1_000_000n, 5_000n, 500n), 'take-profit');
assert.equal(autoSpotGridExitReason(-100_000n, 1_000_000n, 1_000n, 1_000n), 'stop-loss');
assert.equal(autoSpotGridExitReason(99_999n, 1_000_000n, 1_000n, 1_000n), null);

// Stop and sell helpers
const heldLot = { ...pnlGrid.lots[0] };
const soldLot = { ...heldLot, id: 'lot-2', status: 'sold' as const };
assert.equal(autoSpotGridHoldingAmountRaw({ lots: [heldLot, soldLot, { ...heldLot, id: 'lot-3', amountRaw: '25' }] }), 125n);
assert.equal(autoSpotGridCanStopAndSell({ status: 'active', lots: [heldLot], initialBuyPending: false }), true);
assert.equal(autoSpotGridCanStopAndSell({ status: 'failed', lots: [heldLot], initialBuyPending: false }), true);
assert.equal(autoSpotGridCanStopAndSell({ status: 'interrupted', lots: [heldLot], initialBuyPending: false }), true);
assert.equal(autoSpotGridCanStopAndSell({ status: 'partial', lots: [heldLot], initialBuyPending: false }), false);
assert.equal(autoSpotGridCanStopAndSell({ status: 'executing', lots: [heldLot], initialBuyPending: false }), false);
assert.equal(autoSpotGridCanStopAndSell({ status: 'active', lots: [soldLot], initialBuyPending: false }), false);
assert.equal(autoSpotGridCanStopAndSell({ status: 'active', lots: [heldLot], initialBuyPending: true }), true);
assert.equal(autoSpotGridCanStopAndSell({ status: 'active', lots: [], initialBuyPending: true }), false);
assert.equal(autoSpotGridExitLabel('manual'), 'Manual stop');
assert.equal(autoSpotGridExitLabel('take-profit'), 'Take profit');
assert.equal(autoSpotGridExitLabel('stop-loss'), 'Stop loss');
const armedAt = 1_000;
assert.equal(autoSpotGridPendingTradeExpired({ createdAt: armedAt, updatedAt: armedAt + 10_000 }, armedAt + AUTO_GRID_ARMED_RETRY_WINDOW_MS - 1), false);
assert.equal(autoSpotGridPendingTradeExpired({ createdAt: armedAt, updatedAt: armedAt + 10_000 }, armedAt + AUTO_GRID_ARMED_RETRY_WINDOW_MS), true);
assert.equal(autoSpotGridPendingTradeExpired({ updatedAt: armedAt }, armedAt + AUTO_GRID_ARMED_RETRY_WINDOW_MS), true);
assert.equal(autoSpotGridPendingTradeExpired({}, armedAt), false);
assert.equal(autoSpotGridTradeToleranceBps({}), 50);
assert.equal(autoSpotGridTradeToleranceBps({ tradeToleranceBps: 200 }), 200);
assert.equal(autoSpotGridTradeLimitPrice('buy', 10_000n, 50), 10_050n);
assert.equal(autoSpotGridTradeLimitPrice('sell', 10_000n, 50), 9_950n);
assert.equal(autoSpotGridTradeLimitPrice('buy', 10_000n, 200), 10_200n);
assert.throws(() => autoSpotGridTradeLimitPrice('buy', 10_000n, 501), /between 0% and 5%/);
// A grid in manual-exit mode shows a single pending exit sell for all held tokens
const manualExitGrid = { ...activeTriggerGrid, exitReason: 'manual' as const, lots: [heldLot], initialBuyPending: false };
const manualTriggers = autoSpotGridPendingTriggers(manualExitGrid);
assert.equal(manualTriggers.length, 1);
assert.equal(manualTriggers[0].kind, 'exit');
assert.equal(manualTriggers[0].side, 'sell');
assert.equal(manualTriggers[0].amountRaw, '100');

// Range state and pre-start plan
assert.equal(autoSpotGridRangeState(9n * usdScale, 10n * usdScale, 20n * usdScale), 'below');
assert.equal(autoSpotGridRangeState(10n * usdScale, 10n * usdScale, 20n * usdScale), 'inside');
assert.equal(autoSpotGridRangeState(20n * usdScale, 10n * usdScale, 20n * usdScale), 'inside');
assert.equal(autoSpotGridRangeState(21n * usdScale, 10n * usdScale, 20n * usdScale), 'above');
const plan = planAutoSpotGrid(10n * usdScale, 20n * usdScale, 10, 1_000_001n, 14n * usdScale + usdScale / 2n, 1_000n, 500n);
assert.equal(plan.stepUsdScaled, usdScale);
assert.equal(plan.initialBuySats, 500_000n);
assert.equal(plan.reserveSats, 500_001n);
assert.equal(plan.perLevelBuySats, 50_000n);
assert.equal(plan.buyLevelsBelow, 5); // levels 10,11,12,13,14 are below 14.5
assert.equal(plan.sellLevelsAbove, 6); // levels 15..20
assert.equal(plan.takeProfitSats, 100_000n); // 10% of 1_000_001 truncated
assert.equal(plan.stopLossSats, 50_000n);
assert.equal(plan.rangeState, 'inside');
assert.throws(() => planAutoSpotGrid(10n * usdScale, 20n * usdScale, 10, 0n, 15n * usdScale, 1_000n, 500n), /greater than zero/);

console.log('Auto spot-grid self-test passed');

// Split sells: the largest passing size is found, and lots keep their unsold tokens and cost.
{
  const { findLargestPassingAmount } = await import('../src/lib/defi/limitOrderMath');
  const { sellFromAutoSpotGridLots } = await import('../src/lib/defi/autoSpotGrid');
  const check = (ok: boolean) => { if (!ok) throw new Error('split sell selftest failed'); };
  check(findLargestPassingAmount(91n, (n) => n <= 33n) === 33n);
  check(findLargestPassingAmount(91n, () => false) === 0n);
  const lot = { buyLevelIndex: null, sellLevelIndex: 1, costSats: '1000', status: 'holding' as const, buyTransactionIds: [] };
  const lots = sellFromAutoSpotGridLots([{ ...lot, id: 'a', amountRaw: '10' }, { ...lot, id: 'b', amountRaw: '10' }], 15n, 3000n, ['tx']);
  const held = lots.filter((l) => l.status === 'holding');
  check(held.length === 1 && held[0].amountRaw === '5' && held[0].costSats === '500');
  check(lots.reduce((s, l) => s + BigInt(l.proceedsSats ?? '0'), 0n) === 3000n);
  console.log('split sell selftest passed');
}

// Price impact: 5% is the safe maximum for both sides.
{
  const { priceImpactBps, MAX_PRICE_IMPACT_BPS } = await import('../src/lib/defi/limitOrderMath');
  const check = (ok: boolean) => { if (!ok) throw new Error('price impact selftest failed'); };
  // Pool price is 100 sats per token unit.
  check(priceImpactBps('sell', 10n, 950n, 100_000n, 1_000n) === MAX_PRICE_IMPACT_BPS);
  check(priceImpactBps('sell', 10n, 949n, 100_000n, 1_000n) > MAX_PRICE_IMPACT_BPS);
  check(priceImpactBps('buy', 1_050n, 10n, 100_000n, 1_000n) === MAX_PRICE_IMPACT_BPS);
  check(priceImpactBps('buy', 1_051n, 10n, 100_000n, 1_000n) > MAX_PRICE_IMPACT_BPS);
  console.log('price impact selftest passed');
}

// ---- presets ----
{
  const { AUTO_GRID_PRESETS, autoSpotGridPreset, suggestAutoSpotGridPriceRange, AUTO_GRID_DEFAULT_INTERVALS, AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT, AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT, AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS } = await import('../src/lib/defi/autoSpotGrid');
  const balanced = autoSpotGridPreset('balanced');
  if (balanced.rangePercent !== 15 || balanced.intervals !== AUTO_GRID_DEFAULT_INTERVALS || balanced.takeProfitPercent !== AUTO_GRID_DEFAULT_TAKE_PROFIT_PERCENT || balanced.stopLossPercent !== AUTO_GRID_DEFAULT_STOP_LOSS_PERCENT || balanced.toleranceBps !== AUTO_GRID_DEFAULT_TRADE_TOLERANCE_BPS) throw new Error('balanced preset must equal the defaults');
  const ranges = AUTO_GRID_PRESETS.map((p) => p.rangePercent);
  if (!(ranges[0] < ranges[1] && ranges[1] < ranges[2])) throw new Error('preset ranges must widen mild -> risk');
  for (const preset of AUTO_GRID_PRESETS) {
    if (preset.intervals < 2 || preset.intervals > 100) throw new Error(`${preset.id}: intervals out of range`);
    if (Number(preset.stopLossPercent) >= Number(preset.takeProfitPercent) * 2) throw new Error(`${preset.id}: stop loss unreasonably large`);
  }
  const r = suggestAutoSpotGridPriceRange(1_000_000n, 30);
  if (r.lowPriceUsdScaled !== 700_000n || r.highPriceUsdScaled !== 1_300_000n) throw new Error('30% range maths');
  const d = suggestAutoSpotGridPriceRange(1_000_000n);
  if (d.lowPriceUsdScaled !== 850_000n || d.highPriceUsdScaled !== 1_150_000n) throw new Error('default range unchanged');
  const { roundScaledPriceToSignificant } = await import('../src/lib/defi/autoSpotGrid');
  assert.equal(roundScaledPriceToSignificant(1_026_672_896_808_194_490n, 6, 'down'), 1_026_670_000_000_000_000n);
  assert.equal(roundScaledPriceToSignificant(1_389_028_036_858_145_488n, 6, 'up'), 1_389_030_000_000_000_000n);
  assert.equal(roundScaledPriceToSignificant(1_000_000_000_000_000_000n, 6, 'up'), 1_000_000_000_000_000_000n);
  assert.equal(roundScaledPriceToSignificant(123n, 6, 'up'), 123n);
  const tiny = suggestAutoSpotGridPriceRange(426_800_000_000n); // ~4.268e-7 USD
  assert.ok(tiny.lowPriceUsdScaled < 426_800_000_000n && tiny.highPriceUsdScaled > 426_800_000_000n && tiny.lowPriceUsdScaled > 0n);
  const odd = suggestAutoSpotGridPriceRange(1_213_850_000_000_000_001n);
  assert.ok(odd.lowPriceUsdScaled <= (1_213_850_000_000_000_001n * 85n) / 100n && odd.highPriceUsdScaled >= (1_213_850_000_000_000_001n * 115n) / 100n);
  console.log('grid presets ok');
}

// Just-sold grid line
{
  const trade = (side: 'buy' | 'sell', levelIndex: number, updatedAt: number, transactionIds = ['t']) =>
    ({ side, levelIndex, updatedAt, transactionIds, kind: 'grid' as const, status: 'completed' as const });
  assert.equal(justSoldGridLine([]), undefined);
  assert.equal(justSoldGridLine([trade('sell', 5, 2), trade('buy', 4, 1)]), 5);
  assert.equal(justSoldGridLine([trade('sell', 5, 1), trade('buy', 4, 2)]), undefined);
  assert.equal(justSoldGridLine([trade('sell', 5, 1), trade('buy', 4, 2, [])]), 5); // nothing was broadcast
}

// Balanced levels scale with the amount so rounds are not eaten by miner fees
{
  if (balancedAutoSpotGridIntervals(null, 15, 50) !== 6) throw new Error('default levels');
  if (balancedAutoSpotGridIntervals(270_000n, 15, 50) !== 3) throw new Error('small amount should use 3 levels');
  if (balancedAutoSpotGridIntervals(550_000n, 15, 50) !== 4) throw new Error('mid amount should use 4 levels');
  if (balancedAutoSpotGridIntervals(3_000_000n, 15, 50) !== 6) throw new Error('large amount should use 6 levels');
  if (autoSpotGridRoundGainSats(550_000n, 10, 300, 100) >= AUTO_GRID_ROUND_FEE_SATS) throw new Error('old settings lose to fees');
  if (autoSpotGridRoundGainSats(550_000n, 3, 1000, 50) < AUTO_GRID_ROUND_FEE_SATS * 2n) throw new Error('new settings cover fees');
}
