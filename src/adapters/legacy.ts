import type {
  SourceContext,
  SourceDefinition,
  SourceHandler,
  SourceMeta,
  SourceRequest,
} from '../domain/source.js';
import { ForgeError, toError } from '../domain/errors.js';

export interface LegacySource {
  meta: SourceMeta;
  api: ((app: LegacyRouteTable) => unknown) | Record<string, LegacyHandler>;
  check?: (context?: SourceContext) => Promise<boolean> | boolean;
  dispose?: () => Promise<void> | void;
}

export type LegacyHandler = (
  request: LegacyRequest,
  reply: LegacyReply,
) => Promise<unknown> | unknown;

export interface LegacyRequest extends Record<string, unknown> {
  body: SourceRequest['body'];
  query: SourceRequest['query'];
  headers: SourceRequest['headers'];
  params: SourceRequest['params'];
  server: LegacyServer;
}

export interface LegacyReply {
  send(value?: unknown): LegacyReply;
  code(statusCode: number): LegacyReply;
  status(statusCode: number): LegacyReply;
  header(name: string, value: string): LegacyReply;
  type(value: string): LegacyReply;
  readonly sent: unknown;
}

export interface LegacyServer {
  config: Readonly<Record<string, unknown>>;
  db: LegacyDb;
  messageToDart: (payload: unknown) => Promise<unknown>;
  prefix: string;
  stop: boolean;
}

export interface LegacyDb {
  getObjectDefault<T>(path: string, fallback: T): T;
  push(path: string, value: unknown): unknown;
  delete(path: string): boolean;
}

interface RouteEntry {
  path: string;
  handler: LegacyHandler;
}

export class LegacyRouteTable {
  readonly #routes = new Map<string, RouteEntry>();

  post(path: string, handler: LegacyHandler): this {
    this.#routes.set(path, { path, handler });
    return this;
  }

  get(path: string, handler: LegacyHandler): this {
    this.#routes.set(path, { path, handler });
    return this;
  }

  route(options: { method: string | string[]; url: string; handler: LegacyHandler }): this {
    this.#routes.set(options.url, { path: options.url, handler: options.handler });
    return this;
  }

  addHook(): this {
    return this;
  }

  entries(): RouteEntry[] {
    return [...this.#routes.values()];
  }
}

export async function adaptLegacySource(
  legacy: LegacySource,
  options: { filePath?: string } = {},
): Promise<SourceDefinition> {
  if (!isRecord(legacy.meta)) {
    throw new ForgeError('SOURCE_INVALID', 'Legacy source meta is missing', {
      details: options.filePath,
    });
  }

  const meta = normalizeMeta(legacy.meta, options.filePath);
  const routes = new LegacyRouteTable();

  if (typeof legacy.api === 'function') {
    await legacy.api(routes);
  } else if (isRecord(legacy.api)) {
    for (const [routePath, handler] of Object.entries(legacy.api)) {
      if (typeof handler === 'function') {
        routes.post(routePath, handler as LegacyHandler);
      }
    }
  } else {
    throw new ForgeError('SOURCE_INVALID', 'Legacy source api must register routes', {
      details: options.filePath,
    });
  }

  const handlers: Record<string, SourceHandler> = {};
  const db = new MemoryLegacyDb();

  for (const route of routes.entries()) {
    const action = actionFromPath(route.path);
    handlers[action] = async (request, context) => {
      const reply = createReply();
      const legacyRequest: LegacyRequest = {
        ...request,
        server: {
          config: context.config,
          db,
          messageToDart: async () => null,
          prefix: '',
          stop: false,
        },
      };
      const result = await route.handler(legacyRequest, reply);
      return result ?? reply.sent;
    };
  }

  return {
    meta,
    handlers,
    ...(legacy.check
      ? {
          check: async (context: SourceContext) => legacy.check?.(context) ?? true,
        }
      : {}),
    ...(legacy.dispose ? { dispose: legacy.dispose } : {}),
  };
}

export function isLegacySource(value: unknown): value is LegacySource {
  return isRecord(value) && isRecord(value.meta) && ('api' in value);
}

class MemoryLegacyDb implements LegacyDb {
  readonly #values = new Map<string, unknown>();

  getObjectDefault<T>(path: string, fallback: T): T {
    return (this.#values.has(path) ? this.#values.get(path) : fallback) as T;
  }

  push(path: string, value: unknown): unknown {
    this.#values.set(path, value);
    return value;
  }

  delete(path: string): boolean {
    return this.#values.delete(path);
  }
}

function createReply(): LegacyReply {
  let sent: unknown;
  const reply: LegacyReply = {
    send(value?: unknown) {
      sent = value;
      return reply;
    },
    code() {
      return reply;
    },
    status() {
      return reply;
    },
    header() {
      return reply;
    },
    type() {
      return reply;
    },
    get sent() {
      return sent;
    },
  };
  return reply;
}

function normalizeMeta(raw: Record<string, unknown>, filePath?: string): SourceMeta {
  if (typeof raw.key !== 'string' || typeof raw.name !== 'string' || typeof raw.type !== 'number') {
    throw new ForgeError('SOURCE_INVALID', 'meta.key, meta.name and meta.type are required', {
      details: filePath,
    });
  }
  return {
    ...raw,
    key: raw.key,
    name: raw.name,
    type: raw.type,
  } as SourceMeta;
}

function actionFromPath(routePath: string): string {
  const normalized = routePath
    .replace(/^\/+/, '')
    .replace(/[:*]/g, '_')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || 'root';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function legacyLoadError(error: unknown, filePath: string): ForgeError {
  return error instanceof ForgeError
    ? error
    : new ForgeError('SOURCE_LOAD_FAILED', `Failed to load source: ${filePath}`, {
        cause: toError(error),
      });
}

