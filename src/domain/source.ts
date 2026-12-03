export type JsonPrimitive = string | number | boolean | null;

export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

export interface SourceMeta {
  key: string;
  name: string;
  type: number;
  searchable?: number;
  quickSearch?: number;
  filterable?: number;
  [key: string]: unknown;
}

export interface SourceRequest {
  body: JsonObject;
  query: Readonly<Record<string, string | string[]>>;
  headers: Readonly<Record<string, string>>;
  params: Readonly<Record<string, string>>;
}

export interface SourceLogger {
  debug(message: string, details?: unknown): void;
  info(message: string, details?: unknown): void;
  warn(message: string, details?: unknown): void;
  error(message: string, details?: unknown): void;
  child(scope: string): SourceLogger;
}

export interface SourceCache {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs?: number): void;
  delete(key: string): boolean;
  clear(): void;
}

export interface SourceHttpRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
  timeoutMs?: number;
  retries?: number;
  signal?: AbortSignal;
}

export interface SourceHttpResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  url: string;
  text: string;
  data: T;
}

export interface SourceHttpClient {
  request<T = unknown>(url: string, options?: SourceHttpRequest): Promise<SourceHttpResponse<T>>;
  getText(url: string, options?: Omit<SourceHttpRequest, 'method'>): Promise<string>;
  getJson<T>(url: string, options?: Omit<SourceHttpRequest, 'method'>): Promise<T>;
  postJson<T>(url: string, body: unknown, options?: Omit<SourceHttpRequest, 'method' | 'body'>): Promise<T>;
}

export interface SourceContext {
  readonly meta: SourceMeta;
  readonly config: Readonly<Record<string, unknown>>;
  readonly logger: SourceLogger;
  readonly cache: SourceCache;
  readonly http: SourceHttpClient;
  readonly signal: AbortSignal;
}

export type SourceHandler = (
  request: SourceRequest,
  context: SourceContext,
) => Promise<unknown> | unknown;

export interface SourceHandlers {
  [action: string]: SourceHandler | undefined;
  init?: SourceHandler;
  home?: SourceHandler;
  homeVod?: SourceHandler;
  category?: SourceHandler;
  detail?: SourceHandler;
  play?: SourceHandler;
  search?: SourceHandler;
}

export interface SourceDefinition {
  meta: SourceMeta;
  handlers: SourceHandlers;
  check?: (context: SourceContext) => Promise<boolean> | boolean;
  dispose?: () => Promise<void> | void;
}

export interface SourceFactoryOptions {
  key?: string;
  config?: Readonly<Record<string, unknown>>;
}

export type SourceFactory = (
  nameOrOptions?: string | SourceFactoryOptions,
  config?: Readonly<Record<string, unknown>>,
) => SourceDefinition | Promise<SourceDefinition>;

export interface LoadedSource {
  filePath: string;
  definition: SourceDefinition;
  format: 'native' | 'catpaw-legacy';
}

export interface SourceSnapshot {
  key: string;
  name: string;
  type: number;
  filePath: string;
  format: LoadedSource['format'];
  actions: string[];
  searchable: number;
  quickSearch: number;
  filterable: number;
}
