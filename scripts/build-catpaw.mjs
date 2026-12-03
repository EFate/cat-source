import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configDir = path.join(root, 'config', 'sources');
const sourceDir = path.join(root, 'sources');
const buildDir = path.join(root, '.local', 'catpaw-build');
const releaseDir = path.join(root, 'release', 'catpaw');
const packageInfo = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = packageInfo.version;
const publicBaseUrl =
  process.env.FORGE_PUBLIC_BASE_URL ||
  JSON.parse(fs.readFileSync(path.join(root, 'forge.config.json'), 'utf8')).publicBaseUrl ||
  'https://raw.githubusercontent.com/EFate/cat-source/main';

execFileSync(process.execPath, [path.join(root, 'scripts', 'generate-sources.mjs')], {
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

fs.mkdirSync(buildDir, { recursive: true });
fs.mkdirSync(releaseDir, { recursive: true });

const imports = sites
  .map((site, index) => {
    const sourcePath = path.join(sourceDir, site.outputFile);
    const relative = path.relative(buildDir, sourcePath).split(path.sep).join('/');
    return `import create${index} from ${JSON.stringify(relative)};`;
  })
  .join('\n');
const sourceList = sites.map((_, index) => `create${index}()`).join(',\n  ');
const entrySource = `import { createCatPawRuntime } from '../../catpaw/runtime.js';
${imports}

const runtime = createCatPawRuntime([
  ${sourceList},
]);

export const start = (config = {}) => runtime.start(config);
export const stop = () => runtime.stop();
`;
const entryPath = path.join(buildDir, 'entry.js');
fs.writeFileSync(entryPath, entrySource, 'utf8');

const generatedAt = new Date().toISOString();
const configSites = sites.map((site) => ({
  key: `nodejs_${site.key}`,
  name: site.name,
  type: 3,
  api: `/spider/${site.key}/3`,
  searchable: 1,
  quickSearch: 1,
  filterable: 1,
}));
const configSource = `export default ${JSON.stringify(
  {
    name: 'cat-source 猫源',
    version,
    generatedAt,
    type: 3,
    video: { sites: configSites },
    sites: { list: configSites },
    color: [],
  },
  null,
  2,
)};\n`;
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
  logLevel: 'info',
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
  logLevel: 'info',
});

for (const name of ['index.js', 'index.config.js']) {
  const filePath = path.join(releaseDir, name);
  const hash = createHash('md5').update(fs.readFileSync(filePath)).digest('hex');
  fs.writeFileSync(`${filePath}.md5`, `${hash}\n`, 'utf8');
  console.log(`${name} md5=${hash}`);
}

fs.writeFileSync(
  path.join(releaseDir, 'package.json'),
  `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`,
  'utf8',
);

const manifest = {
  name: 'cat-source 猫源',
  version,
  generatedAt,
  type: 3,
  count: sites.length,
  independentSiteCount: new Set(sites.map((site) => site.base)).size,
  duplicateSites: [
    { names: ['91短视频', '91short'], host: 'https://91short.tv/' },
  ],
  spider: `${publicBaseUrl.replace(/\/+$/, '')}/release/catpaw/index.js.md5`,
  spiderConfig: `${publicBaseUrl.replace(/\/+$/, '')}/release/catpaw/index.config.js.md5`,
  sites: sites.map((site) => ({
    key: site.key,
    name: site.name,
    type: 3,
    host: site.base,
    sourceFile: site.sourceFile,
    file: `sources/${site.outputFile}`,
    api: `/spider/${site.key}/3`,
    searchable: 1,
    quickSearch: 1,
    filterable: 1,
  })),
};
fs.writeFileSync(path.join(releaseDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
fs.writeFileSync(
  path.join(root, 'catvod-config.example.json'),
  `${JSON.stringify({ spider: manifest.spider }, null, 2)}\n`,
  'utf8',
);
console.log(`release/catpaw ready: ${sites.length} sites`);
console.log(`spider: ${manifest.spider}`);
