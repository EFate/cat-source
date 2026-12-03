import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import type { ForgeConfig } from '../src/config/config.js';
import { loadSourceFile } from '../src/runtime/loader.js';
import { SourceRuntime } from '../src/runtime/runtime.js';
import { ForgeServer } from '../src/server/http-server.js';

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

test('HTTP server exposes CatPaw-compatible routes', async () => {
  const loaded = await loadSourceFile(path.resolve('tests/fixtures/native-source.mjs'));
  const runtime = new SourceRuntime({ config });
  runtime.register(loaded);
  const server = new ForgeServer(runtime, {
    host: '127.0.0.1',
    port: 0,
    rootDir: process.cwd(),
  });

  const address = await server.listen();
  try {
    const health = (await (await fetch(`${address.url}/health`)).json()) as { ok: boolean };
    assert.equal(health.ok, true);

    const configPayload = (await (await fetch(`${address.url}/config`)).json()) as {
      video: { sites: Array<{ api: string }> };
    };
    assert.equal(configPayload.video.sites.length, 1);
    assert.match(configPayload.video.sites[0]?.api ?? '', /\/spider\/forge_native\/3$/);

    const response = await fetch(`${address.url}/spider/forge_native/3/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ wd: 'native' }),
    });
    assert.equal(response.status, 200);
    const payload = (await response.json()) as { total: number };
    assert.equal(payload.total, 1);
  } finally {
    await server.close();
    await runtime.dispose();
  }
});

