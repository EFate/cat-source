import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

type ContentRating = 'r18' | 'general';
type ProfileName = 'r18' | 'general' | 'anime' | 'all';

interface Site {
  id: string;
  contentRating?: ContentRating;
  genres?: string[];
}

interface ProfilesModule {
  loadProfiles(root?: string): unknown;
  matchesProfile(site: Site, profile: ProfileName): boolean;
  selectSites(sites: Site[], profile: ProfileName): Site[];
}

const moduleUrl = pathToFileURL(path.resolve(process.cwd(), 'scripts', 'profiles.mjs')).href;
const profiles = (await import(moduleUrl)) as ProfilesModule;
profiles.loadProfiles(process.cwd());

const sites: Site[] = [
  { id: 'r18-anime', contentRating: 'r18', genres: ['anime'] },
  { id: 'r18-video', contentRating: 'r18', genres: ['video'] },
  { id: 'general-anime', contentRating: 'general', genres: ['anime'] },
  { id: 'general-video', contentRating: 'general', genres: ['video'] },
];

function selectedIds(profile: ProfileName): string[] {
  return profiles.selectSites(sites, profile).map((site) => site.id);
}

test('r18 profile only selects r18 sites', () => {
  assert.deepEqual(selectedIds('r18'), ['r18-anime', 'r18-video']);
  assert.equal(profiles.matchesProfile(sites[0]!, 'r18'), true);
  assert.equal(profiles.matchesProfile(sites[2]!, 'r18'), false);
});

test('general profile only selects general sites', () => {
  assert.deepEqual(selectedIds('general'), ['general-anime', 'general-video']);
  assert.equal(profiles.matchesProfile(sites[2]!, 'general'), true);
  assert.equal(profiles.matchesProfile(sites[0]!, 'general'), false);
});

test('anime profile requires general rating and anime genre', () => {
  assert.deepEqual(selectedIds('anime'), ['general-anime']);
  assert.equal(profiles.matchesProfile(sites[2]!, 'anime'), true);
  assert.equal(profiles.matchesProfile(sites[0]!, 'anime'), false);
  assert.equal(
    profiles.matchesProfile({ id: 'general-without-genre', contentRating: 'general' }, 'anime'),
    false,
  );
});

test('all profile selects every site in original order', () => {
  assert.deepEqual(selectedIds('all'), [
    'r18-anime',
    'r18-video',
    'general-anime',
    'general-video',
  ]);
});

test('all is an explicit aggregation of known content ratings', () => {
  const metadataFree: Site[] = [{ id: 'metadata-free' }];

  assert.deepEqual(profiles.selectSites(metadataFree, 'all'), []);
  assert.deepEqual(profiles.selectSites(metadataFree, 'r18'), []);
  assert.deepEqual(profiles.selectSites(metadataFree, 'general'), []);
});

test('source-profiles derived index matches enabled config sources', () => {
  const sourceDir = path.resolve(process.cwd(), 'config', 'sources');
  const enabled = fs.readdirSync(sourceDir).filter((name) => name.endsWith('.json')).map((name) => path.basename(name, '.json')).sort();
  const derived = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'config', 'source-profiles.json'), 'utf8')) as Record<string, unknown>;
  assert.deepEqual(Object.keys(derived).sort(), enabled);
  for (const key of enabled) {
    const config = JSON.parse(fs.readFileSync(path.join(sourceDir, `${key}.json`), 'utf8')) as { contentRating?: string; genres?: string[] };
    assert.equal((derived[key] as { contentRating?: string }).contentRating, config.contentRating);
    assert.deepEqual((derived[key] as { genres?: string[] }).genres, config.genres);
  }
});