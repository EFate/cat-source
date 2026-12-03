import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface ForgeConfig {
  name: string;
  version: string;
  sourcesDir: string;
  host: string;
  port: number;
  publicBaseUrl: string;
  apiBaseUrl: string;
  sourceTimeoutMs: number;
  httpTimeoutMs: number;
  cacheTtlMs: number;
  maxCacheEntries: number;
}

export interface LoadForgeConfigOptions {
  cwd: string;
  configPath?: string;
}

const DEFAULTS: ForgeConfig = {
  name: 'cat-source-forge',
  version: '0.1.0',
  sourcesDir: 'sources',
  host: '127.0.0.1',
  port: 3006,
  publicBaseUrl: '',
  apiBaseUrl: '',
  sourceTimeoutMs: 20_000,
  httpTimeoutMs: 12_000,
  cacheTtlMs: 5_000,
  maxCacheEntries: 500,
};

export async function loadForgeConfig(options: LoadForgeConfigOptions): Promise<ForgeConfig> {
  const configPath = path.resolve(options.cwd, options.configPath ?? 'forge.config.json');
  let fileConfig: Partial<ForgeConfig> = {};

  try {
    const raw = await readFile(configPath, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      throw new Error('forge.config.json must contain a JSON object');
    }
    fileConfig = pickConfig(parsed);
  } catch (error) {
    if (!isMissingFile(error)) {
      throw error;
    }
  }

  return {
    ...DEFAULTS,
    ...fileConfig,
    host: process.env.FORGE_HOST ?? fileConfig.host ?? DEFAULTS.host,
    port: readInteger(process.env.FORGE_PORT) ?? fileConfig.port ?? DEFAULTS.port,
    sourcesDir: process.env.FORGE_SOURCES_DIR ?? fileConfig.sourcesDir ?? DEFAULTS.sourcesDir,
    publicBaseUrl:
      process.env.FORGE_PUBLIC_BASE_URL ?? fileConfig.publicBaseUrl ?? DEFAULTS.publicBaseUrl,
    apiBaseUrl: process.env.FORGE_API_BASE_URL ?? fileConfig.apiBaseUrl ?? DEFAULTS.apiBaseUrl,
  };
}

export function resolveSourcesDir(cwd: string, config: ForgeConfig): string {
  return path.resolve(cwd, config.sourcesDir);
}

function pickConfig(value: Record<string, unknown>): Partial<ForgeConfig> {
  return {
    name: readString(value.name) ?? DEFAULTS.name,
    version: readString(value.version) ?? DEFAULTS.version,
    sourcesDir: readString(value.sourcesDir) ?? DEFAULTS.sourcesDir,
    host: readString(value.host) ?? DEFAULTS.host,
    port: readInteger(value.port) ?? DEFAULTS.port,
    publicBaseUrl: readString(value.publicBaseUrl) ?? DEFAULTS.publicBaseUrl,
    apiBaseUrl: readString(value.apiBaseUrl) ?? DEFAULTS.apiBaseUrl,
    sourceTimeoutMs: readInteger(value.sourceTimeoutMs) ?? DEFAULTS.sourceTimeoutMs,
    httpTimeoutMs: readInteger(value.httpTimeoutMs) ?? DEFAULTS.httpTimeoutMs,
    cacheTtlMs: readInteger(value.cacheTtlMs) ?? DEFAULTS.cacheTtlMs,
    maxCacheEntries: readInteger(value.maxCacheEntries) ?? DEFAULTS.maxCacheEntries,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function readInteger(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number.parseInt(value, 10);
    return Number.isInteger(parsed) ? parsed : undefined;
  }
  return undefined;
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

