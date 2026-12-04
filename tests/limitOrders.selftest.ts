import assert from 'node:assert/strict';
import {
  findClosestDemandAtOrBelow,
  isBuyFillCloseEnough,
  isSellFillCloseEnough,
  isLimitPriceTriggered,
  isTradeWithinLimit,
  limitOrderMarketRelation,
  limitPriceFromMarketOffset,
  tradeAveragePriceBchScaled,
  marketPriceBchScaledFromSatsPerUnit,
  maxSpendAtLimitSats,
  LIMIT_PRICE_DECIMALS,
  parseFixedDecimal,
} from '../src/lib/defi/limitOrderMath';

const onePointFiveBch = parseFixedDecimal('1.5', LIMIT_PRICE_DECIMALS);
assert.equal(parseFixedDecimal('1.25', 2), 125n);
assert.throws(() => parseFixedDecimal('1.001', 2), /decimal places/);
assert.throws(() => parseFixedDecimal('0', 2), /greater than zero/);

assert.equal(maxSpendAtLimitSats(100n, onePointFiveBch, 2), 150_000_000n);
assert.equal(marketPriceBchScaledFromSatsPerUnit('1500000', 2), onePointFiveBch);
assert.equal(marketPriceBchScaledFromSatsPerUnit('0.000001', 9), 10_000_000_000_000n);
assert.throws(() => marketPriceBchScaledFromSatsPerUnit('0.0000000000000001', 0), /precision/);

assert.equal(isLimitPriceTriggered('buy', '1500000', onePointFiveBch, 2), true);
assert.equal(isLimitPriceTriggered('buy', '1500000.1', onePointFiveBch, 2), false);
assert.equal(isLimitPriceTriggered('sell', '1500000', onePointFiveBch, 2), true);
assert.equal(isLimitPriceTriggered('sell', '1499999.9', onePointFiveBch, 2), false);

assert.equal(isTradeWithinLimit('buy', 150_000_000n, 100n, onePointFiveBch, 2), true);
assert.equal(isTradeWithinLimit('buy', 150_000_001n, 100n, onePointFiveBch, 2), false);
assert.equal(isTradeWithinLimit('sell', 100n, 150_000_000n, onePointFiveBch, 2), true);
assert.equal(isTradeWithinLimit('sell', 100n, 149_999_999n, onePointFiveBch, 2), false);

// Limit vs market relation: buy fills at or below the limit, sell at or above it
const market = onePointFiveBch;
const belowMarket = limitPriceFromMarketOffset(market, -500n);
const aboveMarket = limitPriceFromMarketOffset(market, 500n);
assert.equal(belowMarket, parseFixedDecimal('1.425', LIMIT_PRICE_DECIMALS));
assert.deepEqual(limitOrderMarketRelation('buy', market, belowMarket), { immediate: false, diffBps: -500n });
assert.deepEqual(limitOrderMarketRelation('buy', market, aboveMarket), { immediate: true, diffBps: 500n });
assert.equal(limitOrderMarketRelation('buy', market, market).immediate, true);
assert.equal(limitOrderMarketRelation('sell', market, market).immediate, true);
assert.equal(limitOrderMarketRelation('sell', market, aboveMarket).immediate, false);
assert.equal(limitOrderMarketRelation('sell', market, belowMarket).immediate, true);
assert.throws(() => limitPriceFromMarketOffset(market, -10_000n), /zero or negative/);

// Average price includes price impact: 100 units (2 decimals = 1 token) for 1.6 BCH => 1.6 BCH per token
assert.equal(tradeAveragePriceBchScaled('buy', 160_000_000n, 100n, 2), parseFixedDecimal('1.6', LIMIT_PRICE_DECIMALS));
assert.equal(tradeAveragePriceBchScaled('sell', 100n, 140_000_000n, 2), parseFixedDecimal('1.4', LIMIT_PRICE_DECIMALS));
assert.equal(isTradeWithinLimit('buy', 160_000_000n, 100n, onePointFiveBch, 2), false);

console.log('Limit-order math self-test passed');

// Ultra-low-priced 0-decimal token (~$8e-11 at ~$500/BCH => ~1.6e-13 BCH): must not round to zero
const tinyMarket = marketPriceBchScaledFromSatsPerUnit('0.0000160061', 0);
assert.ok(tinyMarket > 100_000n, 'tiny price keeps several significant digits');
assert.equal(tinyMarket, parseFixedDecimal('0.000000000000160061', LIMIT_PRICE_DECIMALS));

// Ultra-cheap token: 1 satoshi buys ~154,000 units, so exact demand is unreachable. Demand steps in jumps.
const STEP = 154_000n;
const totalSats = 1_000n;
const demandForSupply = (reduction: bigint) => (totalSats - reduction) * STEP;
const evaluateReduction = (reduction: bigint) => ({ demand: demandForSupply(reduction), value: reduction });
const target = 801_461_773_700_305n % (1000n * STEP) + 500n * STEP + 77_000n; // not a multiple of STEP
const closest = findClosestDemandAtOrBelow(totalSats, target, evaluateReduction);
assert.ok(closest !== null);
assert.ok(closest.demand <= target && target - closest.demand < STEP, 'closest fill below the target within one step');
assert.equal(findClosestDemandAtOrBelow(totalSats, 500n * STEP, evaluateReduction)?.demand, 500n * STEP, 'exact hit wins');
assert.equal(isBuyFillCloseEnough(96n, 100n), true);
assert.equal(isBuyFillCloseEnough(90n, 100n), false);
assert.equal(isSellFillCloseEnough(32n, 32n), true);
assert.equal(isSellFillCloseEnough(31n, 32n), true);
assert.equal(isSellFillCloseEnough(30n, 32n), false);
assert.equal(isSellFillCloseEnough(33n, 32n), false);
assert.equal(isSellFillCloseEnough(0n, 32n), false);
assert.equal(isBuyFillCloseEnough(101n, 100n), false);
