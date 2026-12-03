import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  LoadedSource,
  SourceDefinition,
  SourceHandlers,
  SourceMeta,
} from '../domain/source.js';
import { ForgeError, toError } from '../domain/errors.js';
import { adaptLegacySource, isLegacySource } from '../adapters/legacy.js';

const SOURCE_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']);
const SKIPPED_DIRS = new Set(['node_modules', 'dist', '.git', '.local', '.ref-git', '.archify']);
let importCounter = 0;

export interface LoadSourceOptions {
  config?: Readonly<Record<string, unknown>>;
}

export interface SourceLoadFailure {
  filePath: string;
  error: ForgeError;
}

export interface LoadSourcesResult {
  loaded: LoadedSource[];
  failures: SourceLoadFailure[];
}

export async function loadSourceFile(
  filePath: string,
  options: LoadSourceOptions = {},
): Promise<LoadedSource> {
  const absolutePath = path.resolve(filePath);
  let candidate: unknown;

  try {
    const info = await stat(absolutePath);
    importCounter += 1;
    const namespace = (await import(
      `${pathToFileURL(absolutePath).href}?forge=${info.mtimeMs}-${importCounter}`
    )) as Record<string, unknown>;
    const exported = namespace.default ?? namespace.createSpider ?? namespace;
    candidate = typeof exported === 'function'
      ? await (exported as (key?: string, config?: Readonly<Record<string, unknown>>) => unknown)(
          path.basename(absolutePath, path.extname(absolutePath)),
          options.config,
        )
      : exported;
  } catch (error) {
    throw new ForgeError('SOURCE_LOAD_FAILED', `Failed to import source: ${absolutePath}`, {
      cause: toError(error),
      details: toError(error).message,
    });
  }

  if (isNativeDefinition(candidate)) {
    return {
      filePath: absolutePath,
      definition: normalizeNativeDefinition(candidate),
      format: 'native',
    };
  }

  if (isLegacySource(candidate)) {
    return {
      filePath: absolutePath,
      definition: await adaptLegacySource(candidate, { filePath: absolutePath }),
      format: 'catpaw-legacy',
    };
  }

  throw new ForgeError(
    'SOURCE_INVALID',
    'Source must export a CatPaw { meta, api } object or a native { meta, handlers } object',
    { details: absolutePath },
  );
}

export async function loadSources(
  sourcesDir: string,
  options: LoadSourceOptions = {},
): Promise<LoadSourcesResult> {
  const files = await discoverSourceFiles(sourcesDir);
  const loaded: LoadedSource[] = [];
  const failures: SourceLoadFailure[] = [];

  for (const file of files) {
    try {
      loaded.push(await loadSourceFile(file, options));
    } catch (error) {
      failures.push({
        filePath: file,
        error:
          error instanceof ForgeError
            ? error
            : new ForgeError('SOURCE_LOAD_FAILED', `Failed to load source: ${file}`, {
                cause: toError(error),
              }),
      });
    }
  }

  return { loaded, failures };
}

export async function discoverSourceFiles(sourcesDir: string): Promise<string[]> {
  const entries = await readdir(sourcesDir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(sourcesDir, entry.name);
    if (entry.isDirectory()) {
      if (SKIPPED_DIRS.has(entry.name) || entry.name.startsWith('.')) {
        continue;
      }
      files.push(...(await discoverSourceFiles(fullPath)));
      continue;
    }
    if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

function isNativeDefinition(value: unknown): value is SourceDefinition {
  return (
    typeof value === 'object' &&
    value !== null &&
    'meta' in value &&
    'handlers' in value &&
    typeof (value as { handlers?: unknown }).handlers === 'object' &&
    (value as { handlers?: unknown }).handlers !== null
  );
}

function normalizeNativeDefinition(definition: SourceDefinition): SourceDefinition {
  const handlers: SourceHandlers = {};
  for (const [action, handler] of Object.entries(definition.handlers)) {
    if (typeof handler === 'function') {
      handlers[action] = handler;
    }
  }

  if (!isRecord(definition.meta)) {
    throw new ForgeError('SOURCE_INVALID', 'Native source meta must be an object');
  }

  return {
    ...definition,
    meta: normalizeMeta(definition.meta),
    handlers,
  };
}

function normalizeMeta(meta: Record<string, unknown>): SourceMeta {
  if (typeof meta.key !== 'string' || typeof meta.name !== 'string' || typeof meta.type !== 'number') {
    throw new ForgeError('SOURCE_INVALID', 'meta.key, meta.name and meta.type are required');
  }
  return {
    ...meta,
    key: meta.key,
    name: meta.name,
    type: meta.type,
  } as SourceMeta;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
