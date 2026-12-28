import assert from 'node:assert/strict';
import { AUTOPILOT_STALE_AFTER_MS as GAP, autopilotHoldBlocksOrder, observeAutopilot, observeTrading, rebaseGridReference, resumeNeedsAsk } from '../src/lib/defi/autopilotResume';

const start = observeAutopilot(null, 'a', 1_000, 1_000);
assert.equal(start.heldSince, null);
assert.equal(observeAutopilot(start, 'a', 0, 1_000 + GAP).heldSince, null);
const held = observeAutopilot(start, 'a', 0, 1_001 + GAP);
assert.equal(held.heldSince, 1_000);
assert.deepEqual(observeAutopilot(held, 'a', 0, 10 * GAP), held); // stays held until answered
assert.equal(observeAutopilot(held, 'b', 10 * GAP, 10 * GAP).heldSince, null); // a new run starts clean
assert.equal(observeAutopilot(null, 'a', 0, 10 * GAP).heldSince, 0); // saved run with no record
assert.equal(autopilotHoldBlocksOrder('buy', 'buying'), true);
assert.equal(autopilotHoldBlocksOrder('sell', 'exiting'), true);
assert.equal(autopilotHoldBlocksOrder('sell', 'selling'), false);
assert.deepEqual(observeTrading({ seenAt: 0, held: [] }, ['x'], GAP).held, []);
assert.deepEqual(observeTrading({ seenAt: 0, held: ['y'] }, ['x', 'y'], GAP + 1).held, ['y', 'x']);
assert.equal(rebaseGridReference(100n, [110n, 120n]), 100n);
assert.equal(rebaseGridReference(100n, [90n, 80n, 120n]), 79n);
assert.equal(resumeNeedsAsk(1_000, 1_000 + GAP), false);
assert.equal(resumeNeedsAsk(1_000, 1_001 + GAP), true);
assert.equal(resumeNeedsAsk(undefined, 1_000), true);
console.log('Autopilot resume self-test passed');
