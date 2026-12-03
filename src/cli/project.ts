import path from 'node:path';
import { access } from 'node:fs/promises';
import type { ForgeConfig } from '../config/config.js';
import { loadForgeConfig } from '../config/config.js';
import type { LoadedSource } from '../domain/source.js';
import type { ValidationResult } from '../domain/validation.js';
import { validateSources } from '../domain/validation.js';
import { loadSources } from '../runtime/loader.js';
import type { SourceLoadFailure } from '../runtime/loader.js';
import { SourceRuntime } from '../runtime/runtime.js';
import { ForgeError } from '../domain/errors.js';

export interface ProjectOptions {
  cwd: string;
  sourcesDir?: string;
  configPath?: string;
}

export interface ProjectSnapshot {
  config: ForgeConfig;
  sourcesDir: string;
  loaded: LoadedSource[];
  failures: SourceLoadFailure[];
  validation: ValidationResult;
}

export async function loadProject(options: ProjectOptions): Promise<ProjectSnapshot> {
  const config = await loadForgeConfig({ cwd: options.cwd, configPath: options.configPath });
  const sourcesDir = path.resolve(options.cwd, options.sourcesDir ?? config.sourcesDir);
  await assertDirectory(sourcesDir);
  const result = await loadSources(sourcesDir, {
    config: config as unknown as Readonly<Record<string, unknown>>,
  });
  const validation = validateSources(result.loaded, { requireStandardActions: true });

  return {
    config,
    sourcesDir,
    loaded: result.loaded,
    failures: result.failures,
    validation,
  };
}

export function assertProjectHealthy(project: ProjectSnapshot): void {
  if (project.failures.length > 0) {
    throw new ForgeError('SOURCE_LOAD_FAILED', 'One or more sources failed to load', {
      details: project.failures.map((failure) => ({
        file: failure.filePath,
        message: failure.error.message,
      })),
    });
  }
  if (!project.validation.ok) {
    throw new ForgeError('SOURCE_INVALID', 'Source validation failed', {
      details: project.validation.issues.filter((issue) => issue.severity === 'error'),
    });
  }
}

export function createRuntime(project: ProjectSnapshot): SourceRuntime {
  const runtime = new SourceRuntime({ config: project.config });
  runtime.registerAll(project.loaded);
  return runtime;
}

async function assertDirectory(directory: string): Promise<void> {
  try {
    await access(directory);
  } catch (error) {
    throw new ForgeError('SOURCE_LOAD_FAILED', `Sources directory does not exist: ${directory}`, {
      cause: error,
      statusCode: 400,
    });
  }
}
