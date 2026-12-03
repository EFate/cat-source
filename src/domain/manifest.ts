import type { SourceMeta } from './source.js';

export interface CatalogSource {
  key: string;
  name: string;
  type: number;
  file: string;
  url: string;
  actions: string[];
  searchable: number;
  quickSearch: number;
  filterable: number;
}

export interface SourceCatalog {
  name: string;
  version: string;
  generatedAt: string;
  count: number;
  sources: CatalogSource[];
}

export interface CatPawSite extends SourceMeta {
  api: string;
}

export interface CatPawConfig {
  video: { sites: CatPawSite[] };
  read: { sites: CatPawSite[] };
  comic: { sites: CatPawSite[] };
  music: { sites: CatPawSite[] };
  pan: { sites: CatPawSite[] };
}
