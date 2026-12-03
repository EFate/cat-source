import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const release = path.join(root, 'release', 'catpaw');

test('CatPaw import config points to md5 artifacts', () => {
  const importConfig = JSON.parse(fs.readFileSync(path.join(root, 'catvod-config.example.json'), 'utf8')) as { spider: string };
  const manifest = JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8')) as {
    count: number;
    spider: string;
    spiderConfig: string;
  };
  assert.equal(manifest.count, 31);
  assert.equal(importConfig.spider, manifest.spider);
  assert.match(importConfig.spider, /\/release\/catpaw\/index[.]js[.]md5$/);
  assert.match(manifest.spiderConfig, /\/release\/catpaw\/index[.]config[.]js[.]md5$/);
  assert.ok(!importConfig.spider.endsWith('/index.js'));
});

test('CatPaw release md5 files match their bundles', () => {
  for (const name of ['index.js', 'index.config.js']) {
    const file = path.join(release, name);
    const checksum = fs.readFileSync(`${file}.md5`, 'utf8').trim();
    const actual = createHash('md5').update(fs.readFileSync(file)).digest('hex');
    assert.equal(actual, checksum);
  }
  assert.ok(fs.statSync(path.join(release, 'index.js')).size > 1_000_000);
});
