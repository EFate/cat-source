import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryCache } from '../src/infrastructure/cache.js';

test('MemoryCache expires entries and evicts oldest', () => {
  let now = 1000;
  const cache = new MemoryCache({ defaultTtlMs: 100, maxEntries: 2, now: () => now });

  cache.set('a', 1);
  cache.set('b', 2);
  assert.equal(cache.get<number>('a'), 1);

  cache.set('c', 3);
  assert.equal(cache.get<number>('a'), undefined);
  assert.equal(cache.get<number>('b'), 2);

  now = 1200;
  assert.equal(cache.get<number>('b'), undefined);
  assert.equal(cache.size, 0);
});
