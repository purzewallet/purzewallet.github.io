import assert from 'node:assert/strict';
import {
  autoSpotGridPendingTriggers,
  autoSpotGridRangeState,
  planAutoSpotGrid,
  autoSpotGridExitReason,
  autoSpotGridCanStopAndSell,
  autoSpotGridExitLabel,
  autoSpotGridHoldingAmountRaw,
  calculateAutoSpotGridPnlSats,
  calculateGridLevels,
  GRID_PRICE_DECIMALS,
  gridPriceBchScaledFromUsd,
  marketPriceUsdScaledFromSatsPerUnit,
  suggestAutoSpotGridPriceRange,
  satsToUsdCents,
  tokenAmountForBchBudgetSats,
  usdCentsToSats,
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
    transactionIds: [],
  }],
};
const pendingTriggers = autoSpotGridPendingTriggers(activeTriggerGrid);
assert.equal(pendingTriggers.length, 3);
assert.equal(pendingTriggers[0].side, 'buy');
assert.equal(pendingTriggers[0].levelIndex, 1);
assert.equal(pendingTriggers[0].status, 'pending');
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
assert.equal(autoSpotGridCanStopAndSell({ status: 'active', lots: [heldLot], initialBuyPending: true }), false);
assert.equal(autoSpotGridExitLabel('manual'), 'Manual stop');
assert.equal(autoSpotGridExitLabel('take-profit'), 'Take profit');
assert.equal(autoSpotGridExitLabel('stop-loss'), 'Stop loss');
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
