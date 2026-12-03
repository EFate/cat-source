import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ParsedArgs } from '../args.js';
import { getString } from '../args.js';
import { buildCatalog, buildCatPawConfig } from '../../adapters/manifest.js';
import { assertProjectHealthy, loadProject } from '../project.js';

export async function buildCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const project = await loadProject({
    cwd,
    sourcesDir: getString(args, 'sources'),
    configPath: getString(args, 'config'),
  });
  assertProjectHealthy(project);

  const publicBaseUrl = getString(args, 'public-base') ?? project.config.publicBaseUrl;
  const apiBaseUrl =
    getString(args, 'api-base') ??
    (project.config.apiBaseUrl || `http://${project.config.host}:${project.config.port}`);
  const outDir = path.resolve(cwd, getString(args, 'out') ?? '.local/forge-dist');
  const catalog = buildCatalog(project.loaded, {
    name: project.config.name,
    version: project.config.version,
    rootDir: cwd,
    publicBaseUrl,
  });
  const catpaw = buildCatPawConfig(project.loaded, {
    pathPrefix: apiBaseUrl,
  });

  await mkdir(outDir, { recursive: true });
  await writeJson(path.join(outDir, 'manifest.json'), catalog);
  await writeJson(path.join(outDir, 'catpaw.config.json'), catpaw);
  await writeJson(path.join(outDir, 'summary.json'), {
    name: catalog.name,
    version: catalog.version,
    generatedAt: catalog.generatedAt,
    count: catalog.count,
    sourcesDir: path.relative(cwd, project.sourcesDir),
    publicBaseUrl,
    apiBaseUrl,
  });

  console.log(`Built ${catalog.count} source(s) into ${outDir}`);
  console.log(`- manifest.json`);
  console.log(`- catpaw.config.json`);
  console.log(`  source base: ${publicBaseUrl || '(relative)'}`);
  console.log(`  api base:    ${apiBaseUrl}`);
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}
