import type {
  JsonObject,
  SourceContext,
  SourceDefinition,
  SourceHttpClient,
  SourceRequest,
} from '../domain/source.js';
import type { LoadedSource, SourceSnapshot } from '../domain/source.js';
import { ForgeError, errorMessage, toError } from '../domain/errors.js';
import type { ForgeConfig } from '../config/config.js';
import { MemoryCache } from '../infrastructure/cache.js';
import { HttpClient } from '../infrastructure/http-client.js';
import { Logger } from '../infrastructure/logger.js';
import { RequestGate } from '../infrastructure/request-gate.js';
import { asJsonObject, stableStringify } from './json.js';
import { SourceRegistry } from './registry.js';

export interface SourceRuntimeOptions {
  config: ForgeConfig;
  logger?: Logger;
  cache?: MemoryCache;
  http?: SourceHttpClient;
  gate?: RequestGate;
  timeoutMs?: number;
}

export interface InvokeOptions {
  body?: unknown;
  query?: Readonly<Record<string, string | string[]>>;
  headers?: Readonly<Record<string, string>>;
  params?: Readonly<Record<string, string>>;
  dedupeKey?: string;
}

export interface InvokeEnvelope {
  ok: boolean;
  source: string;
  action: string;
  durationMs: number;
  data?: unknown;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class SourceRuntime {
  readonly registry = new SourceRegistry();
  readonly logger: Logger;
  readonly cache: MemoryCache;
  readonly http: SourceHttpClient;
  readonly gate: RequestGate;
  readonly config: ForgeConfig;
  readonly timeoutMs: number;

  constructor(options: SourceRuntimeOptions) {
    this.config = options.config;
    this.logger = options.logger ?? new Logger({ level: 'info', scope: 'forge' });
    this.cache =
      options.cache ??
      new MemoryCache({
        defaultTtlMs: options.config.cacheTtlMs,
        maxEntries: options.config.maxCacheEntries,
      });
    this.http =
      options.http ??
      new HttpClient({
        timeoutMs: options.config.httpTimeoutMs,
        logger: this.logger.child('http'),
      });
    this.gate = options.gate ?? new RequestGate({ maxConcurrent: 8 });
    this.timeoutMs = options.timeoutMs ?? options.config.sourceTimeoutMs;
  }

  register(source: LoadedSource): void {
    this.registry.register(source);
  }

  registerAll(sources: LoadedSource[]): void {
    for (const source of sources) {
      this.register(source);
    }
  }

  snapshots(): SourceSnapshot[] {
    return this.registry.snapshots();
  }

  async invoke(key: string, actionInput: string, options: InvokeOptions = {}): Promise<unknown> {
    const source = this.registry.require(key);
    const action = normalizeAction(actionInput);
    const handler = source.definition.handlers[action];
    if (typeof handler !== 'function') {
      throw new ForgeError('ACTION_NOT_FOUND', `Source ${key} has no action: ${action}`, {
        statusCode: 404,
        details: { available: source.definition.handlers },
      });
    }

    const request = this.#request(options);
    const bodyKey = stableStringify(request.body);
    const dedupeKey =
      options.dedupeKey ??
      `${key}:${action}:${bodyKey}:${stableStringify(request.query)}:${stableStringify(request.params)}`;

    return this.gate.run(dedupeKey, async () => {
      const startedAt = Date.now();
      const controller = new AbortController();
      const context = this.#context(source.definition, controller.signal);

      try {
        const result = await this.#withTimeout(
          Promise.resolve().then(() => handler(request, context)),
          controller,
          `${key}/${action}`,
        );
        this.logger.debug('source invocation completed', {
          source: key,
          action,
          durationMs: Date.now() - startedAt,
        });
        return result;
      } catch (error) {
        const normalized =
          error instanceof ForgeError
            ? error
            : new ForgeError('INVOCATION_FAILED', `Source ${key}/${action} failed: ${errorMessage(error)}`, {
                statusCode: 500,
                cause: toError(error),
              });
        this.logger.warn('source invocation failed', {
          source: key,
          action,
          code: normalized.code,
          message: normalized.message,
        });
        throw normalized;
      }
    });
  }

  async invokeEnvelope(
    key: string,
    action: string,
    options: InvokeOptions = {},
  ): Promise<InvokeEnvelope> {
    const startedAt = Date.now();
    try {
      const data = await this.invoke(key, action, options);
      return {
        ok: true,
        source: key,
        action,
        durationMs: Date.now() - startedAt,
        data,
      };
    } catch (error) {
      const normalized = error instanceof ForgeError ? error : new ForgeError('INVOCATION_FAILED', errorMessage(error));
      return {
        ok: false,
        source: key,
        action,
        durationMs: Date.now() - startedAt,
        error: {
          code: normalized.code,
          message: normalized.message,
          ...(normalized.details === undefined ? {} : { details: normalized.details }),
        },
      };
    }
  }

  async check(key: string): Promise<boolean> {
    const source = this.registry.require(key);
    if (!source.definition.check) {
      return true;
    }
    const controller = new AbortController();
    const context = this.#context(source.definition, controller.signal);
    return this.#withTimeout(
      Promise.resolve().then(() => source.definition.check?.(context) ?? true),
      controller,
      `${key}/check`,
    );
  }

  async checkAll(): Promise<Record<string, boolean>> {
    const entries = await Promise.all(
      this.registry.list().map(async (source) => {
        const key = source.definition.meta.key;
        try {
          return [key, await this.check(key)] as const;
        } catch (error) {
          this.logger.warn('source check failed', { source: key, error: errorMessage(error) });
          return [key, false] as const;
        }
      }),
    );
    return Object.fromEntries(entries);
  }

  async dispose(): Promise<void> {
    await this.registry.dispose();
  }

  #context(definition: SourceDefinition, signal: AbortSignal): SourceContext {
    return {
      meta: definition.meta,
      config: this.config as unknown as Readonly<Record<string, unknown>>,
      logger: this.logger.child(definition.meta.key),
      cache: this.cache,
      http: this.http,
      signal,
    };
  }

  #request(options: InvokeOptions): SourceRequest {
    return {
      body: asJsonObject(options.body),
      query: options.query ?? {},
      headers: options.headers ?? {},
      params: options.params ?? {},
    };
  }

  #withTimeout<T>(
    promise: Promise<T>,
    controller: AbortController,
    label: string,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new ForgeError('INVOCATION_TIMEOUT', `Invocation timed out: ${label}`, {
          statusCode: 504,
        });
        controller.abort(error);
        reject(error);
      }, this.timeoutMs);
    });

    return Promise.race([promise, timeout]).finally(() => {
      if (timer) {
        clearTimeout(timer);
      }
    });
  }
}

function normalizeAction(action: string): string {
  return action.replace(/^\/+/, '').trim();
}
