import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { loadProfiles, selectSites } from './profiles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configDir = path.join(root, 'config', 'sources');
const sourceDir = path.join(root, 'sources');
const buildRoot = path.join(root, '.local', 'catpaw-build');
const releaseRoot = path.join(root, 'release');
const packageInfo = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = packageInfo.version;
const forgeConfig = JSON.parse(fs.readFileSync(path.join(root, 'forge.config.json'), 'utf8'));
const publicBaseUrl = process.env.FORGE_PUBLIC_BASE_URL || forgeConfig.publicBaseUrl || 'https://raw.githubusercontent.com/EFate/cat-source/main';
const buildTimestamp = resolveBuildTimestamp();

function resolveBuildTimestamp() {
  const explicit = Number(process.env.SOURCE_DATE_EPOCH || process.env.BUILD_EPOCH || '');
  if (Number.isFinite(explicit) && explicit > 0) return new Date(explicit * 1000).toISOString();
  try {
    const value = execFileSync('git', ['log', '-1', '--format=%cI'], { cwd: root, encoding: 'utf8' }).trim();
    if (value) return new Date(value).toISOString();
  } catch {}
  return new Date().toISOString();
}

function hashFile(filePath, algorithm) {
  return createHash(algorithm).update(fs.readFileSync(filePath)).digest('hex');
}

execFileSync(process.execPath, [path.join(root, 'scripts', 'generate-sources.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
execFileSync(process.execPath, [path.join(root, 'scripts', 'validate-catpaw-standard.mjs')], {
  cwd: root,
  stdio: 'inherit',
});

const configFiles = fs
  .readdirSync(configDir)
  .filter((name) => name.endsWith('.json'))
  .sort((left, right) => left.localeCompare(right));
const sites = configFiles.map((name) => {
  const config = JSON.parse(fs.readFileSync(path.join(configDir, name), 'utf8'));
  return { ...config, outputFile: `${path.basename(name, '.json')}.js` };
});
const profileSet = loadProfiles(root);

function duplicateSites(list) {
  const groups = new Map();
  for (const site of list) {
    const host = String(site.base || '').replace(/\/+$/, '');
    if (!groups.has(host)) groups.set(host, []);
    groups.get(host).push(site.name);
  }
  return [...groups.entries()]
    .filter(([, names]) => names.length > 1)
    .map(([host, names]) => ({ names, host }));
}

function configDocument(profile, profileKey, configSites) {
  return {
    name: `cat-source ${profile.label}`,
    version,
    profile: profileKey,
    type: 3,
    video: { sites: configSites },
    sites: { list: configSites },
    pans: { list: [] },
    danmu: { urls: [], format: 'xml', autoPush: false, debug: false },
    t4: { list: [] },
    cms: { list: [] },
    customSpiders: {
      enabled: false,
      dir: '',
      urls: [],
      strict: false,
      allowOverride: false,
      cacheTtlMs: 5000,
      factoryTimeoutMs: 10000,
      urlTimeoutMs: 10000,
    },
    live2vod: { sources: [], showMode: 'groups', def_pic: '' },
    alist: [],
    color: [],
  };
}

async function buildProfile(profileKey) {
  const profile = profileSet.profiles[profileKey];
  if (!profile) throw new Error(`Unknown profile: ${profileKey}`);
  const selected = selectSites(sites, profile);
  const dirName = profile.outputDir;
  const buildDir = path.join(buildRoot, profileKey);
  const releaseDir = path.join(releaseRoot, dirName);
  fs.mkdirSync(buildDir, { recursive: true });
  fs.mkdirSync(releaseDir, { recursive: true });

  const imports = selected
    .map((site, index) => {
      const sourcePath = path.join(sourceDir, site.outputFile);
      const relative = path.relative(buildDir, sourcePath).split(path.sep).join('/');
      return `import create${index} from ${JSON.stringify(relative)};`;
    })
    .join('\n');
  const sourceList = selected.map((_, index) => `create${index}()`).join(',\n  ');
  const runtimeImport = path.relative(buildDir, path.join(root, 'catpaw', 'runtime.js')).split(path.sep).join('/');
  const entrySource = `import { createCatPawRuntime } from ${JSON.stringify(runtimeImport)};
${imports}

const runtime = createCatPawRuntime([
  ${sourceList},
]);

export const start = (config = {}) => runtime.start(config);
export const stop = () => runtime.stop();
`;
  const entryPath = path.join(buildDir, 'entry.js');
  fs.writeFileSync(entryPath, entrySource, 'utf8');

  const configSites = selected.map((site) => ({
    key: `nodejs_${site.key}`,
    name: site.name,
    type: 3,
    api: `/spider/${site.key}/3`,
    searchable: site.searchable === false ? 0 : 1,
    quickSearch: site.quickSearch === true ? 1 : 0,
    filterable: site.filters && typeof site.filters === 'object' && Object.keys(site.filters).length > 0 ? 1 : 0,
    contentRating: site.contentRating,
    genres: site.genres,
  }));
  const configSource = `export default ${JSON.stringify(configDocument(profile, profileKey, configSites), null, 2)};\n`;
  const configPath = path.join(buildDir, 'index.config.js');
  fs.writeFileSync(configPath, configSource, 'utf8');

  await esbuild.build({
    entryPoints: [entryPath],
    outfile: path.join(releaseDir, 'index.js'),
    bundle: true,
    minify: true,
    write: true,
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    legalComments: 'none',
    logLevel: 'silent',
  });
  await esbuild.build({
    entryPoints: [configPath],
    outfile: path.join(releaseDir, 'index.config.js'),
    bundle: true,
    minify: false,
    write: true,
    charset: 'utf8',
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    logLevel: 'silent',
  });

  const md5 = {};
  const sha256 = {};
  for (const name of ['index.js', 'index.config.js']) {
    const filePath = path.join(releaseDir, name);
    md5[name] = hashFile(filePath, 'md5');
    sha256[name] = hashFile(filePath, 'sha256');
    fs.writeFileSync(`${filePath}.md5`, md5[name], 'ascii');
  }

  fs.writeFileSync(path.join(releaseDir, 'package.json'), `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`, 'utf8');
  const base = `${publicBaseUrl.replace(/\/+$/, '')}/release/${dirName}`;
  const manifest = {
    schemaVersion: 1,
    name: `cat-source ${profile.label}`,
    version,
    generatedAt: buildTimestamp,
    profile: profileKey,
    profileLabel: profile.label,
    description: profile.description,
    contentBoundary: profile.contentBoundary,
    legacy: profile.legacy === true,
    type: 3,
    count: selected.length,
    independentSiteCount: new Set(selected.map((site) => site.base)).size,
    duplicateSites: duplicateSites(selected),
    spider: `${base}/index.js.md5`,
    spiderConfig: `${base}/index.config.js.md5`,
    manifestUrl: `${base}/manifest.json`,
    entrypoints: {
      runtime: `${base}/index.js.md5`,
      config: `${base}/index.config.js.md5`,
    },
    hashes: {
      algorithm: 'md5',
      files: md5,
    },
    sha256,
    md5,
    sites: selected.map((site) => ({
      key: site.key,
      name: site.name,
      type: 3,
      host: site.base,
      contentRating: site.contentRating,
      genres: site.genres,
      sourcePath: `config/sources/${site.outputFile.replace(/\.js$/, '.json')}`,
      file: `sources/${site.outputFile}`,
      api: `/spider/${site.key}/3`,
      searchable: site.searchable === false ? 0 : 1,
      quickSearch: site.quickSearch === true ? 1 : 0,
      filterable: site.filters && typeof site.filters === 'object' && Object.keys(site.filters).length > 0 ? 1 : 0,
    })),
  };
  fs.writeFileSync(path.join(releaseDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { profile: profileKey, dir: dirName, count: selected.length, manifest };
}

const summaries = [];
for (const profileKey of Object.keys(profileSet.profiles)) {
  const summary = await buildProfile(profileKey);
  summaries.push(summary);
  console.log(`release/${summary.dir} ready: ${summary.count} sites (${profileKey})`);
}

const expectedDirs = new Set(summaries.map((item) => item.dir));
const staleDirs = fs.readdirSync(releaseRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !expectedDirs.has(entry.name))
  .map((entry) => entry.name);
if (staleDirs.length > 0) {
  throw new Error(`发现未声明的 release 目录: ${staleDirs.join(', ')}`);
}

const catalogue = {
  name: 'cat-source subscriptions',
  version,
  schemaVersion: 1,
  generatedAt: buildTimestamp,
  defaultProfile: profileSet.defaultProfile,
  profiles: Object.fromEntries(summaries.map((item) => [item.profile, {
    label: item.manifest.profileLabel,
    description: item.manifest.description,
    contentBoundary: item.manifest.contentBoundary,
    legacy: item.manifest.legacy,
    dir: item.dir,
    count: item.count,
    spider: item.manifest.spider,
    spiderConfig: item.manifest.spiderConfig,
    manifest: item.manifest.manifestUrl,
  }])),
};
fs.writeFileSync(path.join(releaseRoot, 'subscriptions.json'), `${JSON.stringify(catalogue, null, 2)}\n`, 'utf8');

for (const summary of summaries) {
  const fileBase = summary.profile === 'all' ? 'catvod-config' : `catvod-${summary.profile}`;
  fs.writeFileSync(
    path.join(root, `${fileBase}.example.json`),
    `${JSON.stringify({ spider: summary.manifest.spider, spiderConfig: summary.manifest.spiderConfig }, null, 2)}\n`,
    'utf8',
  );
}
console.log('subscription profiles ready');