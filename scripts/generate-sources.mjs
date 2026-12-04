import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configDir = path.join(root, 'config', 'sources');
const sourceDir = path.join(root, 'sources');
const templatePath = path.join(root, 'templates', 'catpaw-generic-spider.js');
const sourceProfilesPath = path.join(root, 'config', 'source-profiles.json');
const check = process.argv.includes('--check');

if (!fs.existsSync(templatePath)) {
  console.error(`Missing template: ${templatePath}`);
  process.exit(1);
}

const template = fs.readFileSync(templatePath, 'utf8');
const configs = fs
  .readdirSync(configDir)
  .filter((name) => name.endsWith('.json'))
  .sort((left, right) => left.localeCompare(right));
const expectedOutputs = new Set(configs.map((name) => `${path.basename(name, '.json')}.js`));

if (configs.length === 0) {
  console.error(`No site configs found in ${configDir}`);
  process.exit(1);
}

let changed = 0;
const derivedProfiles = {};
for (const configFile of configs) {
  const configPath = path.join(configDir, configFile);
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  derivedProfiles[path.basename(configFile, '.json')] = {
    contentRating: config.contentRating,
    genres: config.genres,
  };
  const outputName = `${path.basename(configFile, '.json')}.js`;
  const outputPath = path.join(sourceDir, outputName);
  const content = template.replace('__SOURCE_CONFIG__', JSON.stringify(config, null, 2));
  const previous = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : '';

  if (content !== previous) {
    changed += 1;
    if (!check) {
      fs.writeFileSync(outputPath, content, 'utf8');
    }
  }
}

const sourceProfilesContent = `${JSON.stringify(derivedProfiles, null, 2)}\n`;
const previousSourceProfiles = fs.existsSync(sourceProfilesPath) ? fs.readFileSync(sourceProfilesPath, 'utf8') : '';
const sourceProfilesChanged = sourceProfilesContent !== previousSourceProfiles;

const existingOutputs = fs.existsSync(sourceDir)
  ? fs.readdirSync(sourceDir).filter((name) => name.endsWith('.js'))
  : [];
const staleOutputs = existingOutputs.filter((name) => !expectedOutputs.has(name));

if (!check) {
  for (const name of staleOutputs) {
    fs.unlinkSync(path.join(sourceDir, name));
  }
  if (sourceProfilesChanged) {
    fs.writeFileSync(sourceProfilesPath, sourceProfilesContent, 'utf8');
  }
}

if (check) {
  if (changed > 0 || staleOutputs.length > 0 || sourceProfilesChanged) {
    console.error(`Generated source files are out of date: changed=${changed}, stale=${staleOutputs.length}, profiles=${sourceProfilesChanged}`);
    process.exitCode = 1;
  } else {
    console.log(`Source files are up to date: ${configs.length}`);
  }
} else {
  console.log(`Generated ${configs.length} source file(s), changed ${changed}, pruned ${staleOutputs.length}, profiles=${sourceProfilesChanged}`);
}