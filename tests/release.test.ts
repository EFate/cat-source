import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const require = createRequire(import.meta.url);
const profileSet = JSON.parse(fs.readFileSync(path.join(root, 'config', 'profiles.json'), 'utf8')) as {
  defaultProfile: string;
  profiles: Record<string, { label: string; outputDir: string; contentBoundary: string; legacy?: boolean }>;
};
const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'release', 'subscriptions.json'), 'utf8')) as {
  defaultProfile: string;
  profiles: Record<string, { dir: string; count: number; spider: string; spiderConfig: string; manifest: string }>;
};
type Site = { key: string; contentRating: 'r18' | 'general'; genres: string[] };
type Manifest = {
  schemaVersion: number;
  profile: string;
  count: number;
  spider: string;
  spiderConfig: string;
  manifestUrl: string;
  contentBoundary: string;
  legacy: boolean;
  md5: Record<string, string>;
  sha256: Record<string, string>;
  sites: Site[];
};

const manifests = Object.fromEntries(
  Object.keys(profileSet.profiles).map((key) => {
    const file = path.join(root, 'release', catalogue.profiles[key]!.dir, 'manifest.json');
    return [key, JSON.parse(fs.readFileSync(file, 'utf8')) as Manifest];
  }),
);

test('CatPaw subscription profiles expose separated md5 entrypoints', () => {
  assert.equal(profileSet.defaultProfile, 'r18');
  assert.equal(catalogue.defaultProfile, 'r18');
  assert.equal(profileSet.profiles.all?.legacy, true);
  for (const key of Object.keys(profileSet.profiles)) {
    const entry = catalogue.profiles[key];
    const profile = profileSet.profiles[key]!;
    assert.ok(entry, `missing subscription profile ${key}`);
    assert.equal(entry.dir, profile.outputDir);
    assert.match(entry.spider, new RegExp(`/release/${profile.outputDir}/index[.]js[.]md5$`));
    assert.match(entry.spiderConfig, new RegExp(`/release/${profile.outputDir}/index[.]config[.]js[.]md5$`));
    assert.match(entry.manifest, new RegExp(`/release/${profile.outputDir}/manifest[.]json$`));
    assert.ok(!entry.spider.endsWith('/index.js'));
    assert.equal(manifests[key]?.contentBoundary, profile.contentBoundary);
  }
});

test('CatPaw profiles are exact disjoint unions rather than only matching counts', () => {
  const r18 = manifests.r18!;
  const general = manifests.general!;
  const anime = manifests.anime!;
  const all = manifests.all!;
  const keys = (manifest: Manifest) => manifest.sites.map((site) => site.key).sort();
  const r18Keys = keys(r18);
  const generalKeys = keys(general);
  const animeKeys = keys(anime);
  const allKeys = keys(all);
  assert.equal(r18Keys.filter((key) => generalKeys.includes(key)).length, 0);
  assert.deepEqual([...r18Keys, ...generalKeys].sort(), allKeys);
  assert.deepEqual(
    general.sites.filter((site) => site.genres.includes('anime')).map((site) => site.key).sort(),
    animeKeys,
  );
  assert.ok(r18.sites.every((site) => site.contentRating === 'r18'));
  assert.ok(general.sites.every((site) => site.contentRating === 'general'));
  assert.ok(anime.sites.every((site) => site.contentRating === 'general'));
  assert.equal(r18.count + general.count, all.count);
});

test('CatPaw release hashes are strict and configuration exposes compatibility keys', () => {
  for (const [key, entry] of Object.entries(catalogue.profiles)) {
    const release = path.join(root, 'release', entry.dir);
    const manifest = manifests[key]!;
    assert.equal(manifest.profile, key);
    assert.equal(manifest.count, entry.count);
    assert.equal(manifest.spider, entry.spider);
    assert.equal(manifest.spiderConfig, entry.spiderConfig);
    for (const name of ['index.js', 'index.config.js']) {
      const file = path.join(release, name);
      const md5Bytes = fs.readFileSync(`${file}.md5`);
      assert.equal(md5Bytes.length, 32, `${file}.md5 must be exactly 32 bytes`);
      const checksum = md5Bytes.toString('ascii');
      assert.match(checksum, /^[0-9a-f]{32}$/);
      assert.equal(createHash('md5').update(fs.readFileSync(file)).digest('hex'), checksum);
      assert.equal(manifest.md5[name], checksum);
      assert.equal(createHash('sha256').update(fs.readFileSync(file)).digest('hex'), manifest.sha256[name]);
    }
    const exported = require(path.join(release, 'index.config.js')) as Record<string, unknown> & { default?: Record<string, unknown> };
    const config = exported.default ?? exported;
    for (const name of ['video', 'sites', 'pans', 'danmu', 't4', 'cms', 'customSpiders', 'live2vod', 'alist', 'color']) {
      assert.ok(name in config, `missing CatPaw config key ${name}`);
    }
    const runtime = require(path.join(release, 'index.js')) as Record<string, unknown>;
    assert.equal(typeof runtime.start, 'function', `${key} runtime must export start()`);
    assert.equal(typeof runtime.stop, 'function', `${key} runtime must export stop()`);
    assert.ok(fs.statSync(path.join(release, 'index.js')).size > 1_000);
  }
});