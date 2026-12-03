import { access } from 'node:fs/promises';
import path from 'node:path';
import type { ParsedArgs } from '../args.js';
import { getBoolean, getString } from '../args.js';
import { loadForgeConfig, resolveSourcesDir } from '../../config/config.js';
import { discoverSourceFiles } from '../../runtime/loader.js';

export async function doctorCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const config = await loadForgeConfig({
    cwd,
    configPath: getString(args, 'config'),
  });
  const sourcesDir = resolveSourcesDir(cwd, config);
  let sourcesExist = true;
  let fileCount = 0;
  try {
    await access(sourcesDir);
    fileCount = (await discoverSourceFiles(sourcesDir)).length;
  } catch {
    sourcesExist = false;
  }

  const report = {
    ok: sourcesExist,
    node: process.version,
    typescriptRuntime: process.features.typescript,
    platform: `${process.platform}/${process.arch}`,
    cwd,
    sourcesDir,
    sourcesExist,
    sourceFiles: fileCount,
    config: {
      name: config.name,
      version: config.version,
      host: config.host,
      port: config.port,
      sourceTimeoutMs: config.sourceTimeoutMs,
    },
  };

  if (getBoolean(args, 'json')) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  console.log(`CatSource Forge doctor`);
  console.log(`Node: ${report.node} (TS ${report.typescriptRuntime})`);
  console.log(`Platform: ${report.platform}`);
  console.log(`Sources: ${path.relative(cwd, sourcesDir) || '.'} (${fileCount} files)`);
  console.log(`Config: ${config.name}@${config.version} -> http://${config.host}:${config.port}`);
  if (!sourcesExist) {
    process.exitCode = 1;
  }
}
