import path from 'node:path';
import type { LoadedSource } from '../domain/source.js';
import type {
  CatalogSource,
  CatPawConfig,
  CatPawSite,
  SourceCatalog,
} from '../domain/manifest.js';

export interface CatalogOptions {
  name: string;
  version: string;
  rootDir: string;
  publicBaseUrl?: string;
  generatedAt?: string;
}

export interface CatPawConfigOptions {
  pathPrefix: string;
  keyPrefix?: string;
}

export function buildCatalog(sources: LoadedSource[], options: CatalogOptions): SourceCatalog {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const baseUrl = options.publicBaseUrl?.replace(/\/+$/, '') ?? '';
  const entries = sources
    .map((source) => catalogEntry(source, options.rootDir, baseUrl))
    .sort((left, right) => left.key.localeCompare(right.key));

  return {
    name: options.name,
    version: options.version,
    generatedAt,
    count: entries.length,
    sources: entries,
  };
}

export function buildCatPawConfig(
  sources: LoadedSource[],
  options: CatPawConfigOptions,
): CatPawConfig {
  const config: CatPawConfig = {
    video: { sites: [] },
    read: { sites: [] },
    comic: { sites: [] },
    music: { sites: [] },
    pan: { sites: [] },
  };
  const prefix = options.pathPrefix.replace(/\/+$/, '');
  const keyPrefix = options.keyPrefix ?? 'forge_';

  for (const source of sources) {
    const meta = source.definition.meta;
    const site: CatPawSite = {
      ...meta,
      key: `${keyPrefix}${meta.key}`,
      api: `${prefix}/spider/${meta.key}/${meta.type}`,
    };
    if (meta.type < 10) {
      config.video.sites.push(site);
    } else if (meta.type < 20) {
      config.read.sites.push(site);
    } else if (meta.type < 30) {
      config.comic.sites.push(site);
    } else if (meta.type < 40) {
      config.music.sites.push(site);
    } else if (meta.type < 50) {
      config.pan.sites.push(site);
    } else {
      config.video.sites.push(site);
    }
  }

  const groups = [config.video, config.read, config.comic, config.music, config.pan];
  for (const group of groups) {
    group.sites.sort((left, right) => left.key.localeCompare(right.key));
  }

  return config;
}

function catalogEntry(
  source: LoadedSource,
  rootDir: string,
  baseUrl: string,
): CatalogSource {
  const relativeFile = path
    .relative(rootDir, source.filePath)
    .split(path.sep)
    .join('/');
  const actions = Object.entries(source.definition.handlers)
    .filter(([, handler]) => typeof handler === 'function')
    .map(([action]) => action)
    .sort();

  return {
    key: source.definition.meta.key,
    name: source.definition.meta.name,
    type: source.definition.meta.type,
    file: relativeFile,
    url: baseUrl ? `${baseUrl}/${relativeFile}` : relativeFile,
    actions,
    searchable: Number(source.definition.meta.searchable ?? 1),
    quickSearch: Number(source.definition.meta.quickSearch ?? 1),
    filterable: Number(source.definition.meta.filterable ?? 1),
  };
}

