import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { buildCatalog, buildCatPawConfig } from '../src/adapters/manifest.js';
import { loadSourceFile } from '../src/runtime/loader.js';
import { validateSources } from '../src/domain/validation.js';

test('builds catalog and CatPaw config from loaded sources', async () => {
  const loaded = await loadSourceFile(path.resolve('tests/fixtures/native-source.mjs'));
  const validation = validateSources([loaded]);
  assert.equal(validation.ok, true);

  const catalog = buildCatalog([loaded], {
    name: 'fixture',
    version: '1.0.0',
    rootDir: process.cwd(),
    publicBaseUrl: 'https://example.com/cat-source',
    generatedAt: '2026-01-01T00:00:00.000Z',
  });
  assert.equal(catalog.count, 1);
  assert.equal(catalog.sources[0]?.key, 'forge_native');
  assert.match(catalog.sources[0]?.url ?? '', /native-source[.]mjs$/);

  const config = buildCatPawConfig([loaded], {
    pathPrefix: 'https://example.com/cat-source/',
  });
  assert.equal(config.video.sites.length, 1);
  assert.equal(config.video.sites[0]?.key, 'forge_forge_native');
});

