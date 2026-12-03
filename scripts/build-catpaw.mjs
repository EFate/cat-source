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
const profileDirs = { all: 'catpaw', r18: 'r18', general: 'general', anime: 'anime' };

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

function resolveDir(profileKey) {
  return profileDirs[profileKey] || profileKey;
}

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

async function buildProfile(profileKey) {
  const profile = profileSet.profiles[profileKey];
  if (!profile) throw new Error(`Unknown profile: ${profileKey}`);
  const selected = selectSites(sites, profile);
  const dirName = resolveDir(profileKey);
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
    searchable: 1,
    quickSearch: 1,
    filterable: 1,
    contentRating: site.contentRating,
    genres: site.genres,
  }));
  const configSource = `export default ${JSON.stringify({
    name: `cat-source ${profile.label}`,
    version,
    generatedAt: new Date().toISOString(),
    profile: profileKey,
    type: 3,
    video: { sites: configSites },
    sites: { list: configSites },
    color: [],
  }, null, 2)};\n`;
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
    target: 'node18',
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
    target: 'node18',
    logLevel: 'silent',
  });

  const hashes = {};
  for (const name of ['index.js', 'index.config.js']) {
    const filePath = path.join(releaseDir, name);
    const hash = createHash('md5').update(fs.readFileSync(filePath)).digest('hex');
    hashes[name] = hash;
    fs.writeFileSync(`${filePath}.md5`, `${hash}\n`, 'utf8');
  }

  fs.writeFileSync(path.join(releaseDir, 'package.json'), `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`, 'utf8');
  const base = `${publicBaseUrl.replace(/\/+$/, '')}/release/${dirName}`;
  const manifest = {
    name: `cat-source ${profile.label}`,
    version,
    generatedAt: new Date().toISOString(),
    profile: profileKey,
    profileLabel: profile.label,
    description: profile.description,
    type: 3,
    count: selected.length,
    independentSiteCount: new Set(selected.map((site) => site.base)).size,
    duplicateSites: duplicateSites(selected),
    spider: `${base}/index.js.md5`,
    spiderConfig: `${base}/index.config.js.md5`,
    entrypoints: {
      runtime: `${base}/index.js.md5`,
      config: `${base}/index.config.js.md5`,
    },
    md5: hashes,
    sites: selected.map((site) => ({
      key: site.key,
      name: site.name,
      type: 3,
      host: site.base,
      contentRating: site.contentRating,
      genres: site.genres,
      sourceFile: site.sourceFile,
      file: `sources/${site.outputFile}`,
      api: `/spider/${site.key}/3`,
      searchable: 1,
      quickSearch: 1,
      filterable: 1,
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

const catalogue = {
  name: 'cat-source subscriptions',
  version,
  generatedAt: new Date().toISOString(),
  defaultProfile: profileSet.defaultProfile,
  profiles: Object.fromEntries(summaries.map((item) => [item.profile, {
    dir: item.dir,
    count: item.count,
    spider: item.manifest.spider,
    spiderConfig: item.manifest.spiderConfig,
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
