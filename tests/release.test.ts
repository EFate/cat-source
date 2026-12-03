import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const profileSet = JSON.parse(fs.readFileSync(path.join(root, 'config', 'profiles.json'), 'utf8')) as {
  profiles: Record<string, { label: string }>;
};
const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'release', 'subscriptions.json'), 'utf8')) as {
  profiles: Record<string, { dir: string; count: number; spider: string; spiderConfig: string }>;
};
const dirs: Record<string, string> = { all: 'catpaw', r18: 'r18', general: 'general', anime: 'anime' };

test('CatPaw subscription profiles use md5 entries and separate directories', () => {
  for (const key of Object.keys(profileSet.profiles)) {
    const entry = catalogue.profiles[key];
    assert.ok(entry, `missing subscription profile ${key}`);
    assert.equal(entry.dir, dirs[key]);
    assert.match(entry.spider, new RegExp(`/release/${dirs[key]}/index[.]js[.]md5$`));
    assert.match(entry.spiderConfig, new RegExp(`/release/${dirs[key]}/index[.]config[.]js[.]md5$`));
    assert.ok(!entry.spider.endsWith('/index.js'));
  }
  const r18 = catalogue.profiles.r18;
  const general = catalogue.profiles.general;
  const anime = catalogue.profiles.anime;
  const all = catalogue.profiles.all;
  assert.ok(r18 && general && anime && all);
  assert.equal(r18.count + general.count, all.count);
  assert.ok(anime.count <= general.count);
});

test('CatPaw release md5 files match every profile bundle', () => {
  for (const [key, entry] of Object.entries(catalogue.profiles)) {
    const release = path.join(root, 'release', entry.dir);
    const manifest = JSON.parse(fs.readFileSync(path.join(release, 'manifest.json'), 'utf8')) as {
      profile: string;
      count: number;
      spider: string;
      spiderConfig: string;
    };
    assert.equal(manifest.profile, key);
    assert.equal(manifest.count, entry.count);
    assert.equal(manifest.spider, entry.spider);
    assert.equal(manifest.spiderConfig, entry.spiderConfig);
    for (const name of ['index.js', 'index.config.js']) {
      const file = path.join(release, name);
      const checksum = fs.readFileSync(`${file}.md5`, 'utf8').trim();
      const actual = createHash('md5').update(fs.readFileSync(file)).digest('hex');
      assert.equal(actual, checksum);
    }
    assert.ok(fs.statSync(path.join(release, 'index.js')).size > 1_000);
  }
});
