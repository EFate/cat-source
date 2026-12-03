import assert from 'node:assert/strict';
import test from 'node:test';
import { RequestGate } from '../src/infrastructure/request-gate.js';

test('RequestGate deduplicates identical inflight work', async () => {
  const gate = new RequestGate({ maxConcurrent: 2 });
  let calls = 0;
  const task = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 20));
    return 'value';
  };

  const [left, right] = await Promise.all([gate.run('same', task), gate.run('same', task)]);
  assert.equal(left, 'value');
  assert.equal(right, 'value');
  assert.equal(calls, 1);
});

test('RequestGate respects max concurrency', async () => {
  const gate = new RequestGate({ maxConcurrent: 2 });
  let active = 0;
  let maxActive = 0;
  const task = async () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, 10));
    active -= 1;
  };

  await Promise.all(Array.from({ length: 6 }, (_, index) => gate.run(`key-${index}`, task)));
  assert.equal(maxActive, 2);
});
