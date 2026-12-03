import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { loadSourceFile } from '../src/runtime/loader.js';
import { SourceRuntime } from '../src/runtime/runtime.js';
import type { ForgeConfig } from '../src/config/config.js';

const config: ForgeConfig = {
  name: 'test',
  version: '0.0.0',
  sourcesDir: 'sources',
  host: '127.0.0.1',
  port: 0,
  publicBaseUrl: '',
  apiBaseUrl: '',
  sourceTimeoutMs: 1000,
  httpTimeoutMs: 1000,
  cacheTtlMs: 1000,
  maxCacheEntries: 10,
};

test('loads native source modules', async () => {
  const loaded = await loadSourceFile(path.resolve('tests/fixtures/native-source.mjs'));
  assert.equal(loaded.format, 'native');
  assert.equal(loaded.definition.meta.key, 'forge_native');
  assert.equal(typeof loaded.definition.handlers.home, 'function');
});

test('adapts CatPaw legacy { meta, api } sources', async () => {
  const loaded = await loadSourceFile(path.resolve('tests/fixtures/legacy-source.mjs'));
  assert.equal(loaded.format, 'catpaw-legacy');
  assert.equal(typeof loaded.definition.handlers.search, 'function');

  const runtime = new SourceRuntime({ config });
  runtime.register(loaded);
  const result = (await runtime.invoke('forge_legacy', 'search', { body: { wd: 'legacy' } })) as {
    total: number;
    list: unknown[];
  };
  assert.equal(result.total, 1);
  assert.equal(result.list.length, 1);
  assert.equal(await runtime.check('forge_legacy'), true);
  await runtime.dispose();
});

