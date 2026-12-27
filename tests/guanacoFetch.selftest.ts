import assert from 'node:assert/strict';
import { fetchGuanacoPools, resetGuanacoCache } from '../src/lib/defi/guanaco';

let now = 1_000;
let failedCalls = 0;
let successfulCalls = 0;
const fail = async () => {
  failedCalls += 1;
  return { ok: false, status: 503, json: async () => [] };
};
const succeed = async () => {
  successfulCalls += 1;
  return { ok: true, json: async () => [] };
};

await assert.rejects(fetchGuanacoPools(fail, () => now), /HTTP 503/);
await assert.rejects(fetchGuanacoPools(succeed, () => now), /HTTP 503/);
assert.equal(failedCalls, 1);
assert.equal(successfulCalls, 0);

now += 30_001;
assert.deepEqual(await fetchGuanacoPools(succeed, () => now), []);
assert.deepEqual(await fetchGuanacoPools(succeed, () => now), []);
assert.equal(successfulCalls, 1);

resetGuanacoCache();
console.log('Guanaco fetch cooldown self-test passed');
