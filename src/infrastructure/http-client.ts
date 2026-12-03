import type {
  SourceHttpClient,
  SourceHttpRequest,
  SourceHttpResponse,
} from '../domain/source.js';
import { ForgeError, toError } from '../domain/errors.js';
import type { Logger } from './logger.js';

export interface HttpClientOptions {
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  userAgent?: string;
  logger?: Logger;
  fetchImpl?: typeof fetch;
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

export class HttpClient implements SourceHttpClient {
  readonly #timeoutMs: number;
  readonly #retries: number;
  readonly #retryDelayMs: number;
  readonly #userAgent: string;
  readonly #logger?: Logger;
  readonly #fetch: typeof fetch;

  constructor(options: HttpClientOptions = {}) {
    this.#timeoutMs = options.timeoutMs ?? 12_000;
    this.#retries = Math.max(0, options.retries ?? 1);
    this.#retryDelayMs = Math.max(0, options.retryDelayMs ?? 250);
    this.#userAgent =
      options.userAgent ??
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36';
    this.#logger = options.logger;
    this.#fetch = options.fetchImpl ?? fetch;
  }

  async request<T = unknown>(
    url: string,
    options: SourceHttpRequest = {},
  ): Promise<SourceHttpResponse<T>> {
    const method = (options.method ?? 'GET').toUpperCase();
    const retries = Math.max(0, options.retries ?? this.#retries);
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(new Error(`Request timed out after ${this.#timeoutMs}ms`)),
        options.timeoutMs ?? this.#timeoutMs,
      );

      try {
        const signal = options.signal
          ? AbortSignal.any([controller.signal, options.signal])
          : controller.signal;
        const response = await this.#fetch(url, {
          method,
          headers: {
            'User-Agent': this.#userAgent,
            Accept: 'application/json, text/plain, text/html, */*',
            ...options.headers,
          },
          body: options.body,
          signal,
          redirect: 'follow',
        });
        const text = await response.text();
        const data = parseBody(text, response.headers.get('content-type') ?? '') as T;

        if (RETRYABLE_STATUS.has(response.status) && attempt < retries) {
          this.#logger?.warn('retrying HTTP response', {
            url,
            status: response.status,
            attempt: attempt + 1,
          });
          await sleep(delayFor(attempt, this.#retryDelayMs));
          continue;
        }

        return {
          status: response.status,
          ok: response.ok,
          headers: response.headers,
          url: response.url || url,
          text,
          data,
        };
      } catch (error) {
        lastError = toError(error);
        if (attempt >= retries) {
          break;
        }
        this.#logger?.warn('retrying HTTP failure', {
          url,
          attempt: attempt + 1,
          error: lastError.message,
        });
        await sleep(delayFor(attempt, this.#retryDelayMs));
      } finally {
        clearTimeout(timeout);
      }
    }

    throw new ForgeError('INVOCATION_FAILED', `HTTP request failed: ${url}`, {
      cause: lastError,
      details: lastError?.message,
    });
  }

  async getText(
    url: string,
    options: Omit<SourceHttpRequest, 'method'> = {},
  ): Promise<string> {
    return (await this.request<string>(url, { ...options, method: 'GET' })).text;
  }

  async getJson<T>(
    url: string,
    options: Omit<SourceHttpRequest, 'method'> = {},
  ): Promise<T> {
    return (await this.request<T>(url, { ...options, method: 'GET' })).data;
  }

  async postJson<T>(
    url: string,
    body: unknown,
    options: Omit<SourceHttpRequest, 'method' | 'body'> = {},
  ): Promise<T> {
    return (
      await this.request<T>(url, {
        ...options,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
        body: JSON.stringify(body),
      })
    ).data;
  }
}

function parseBody(text: string, contentType: string): unknown {
  if (!text) {
    return null;
  }
  if (/[+]json\b|[/]json\b/i.test(contentType) || /^[\s]*[\[{]/.test(text)) {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

function delayFor(attempt: number, base: number): number {
  return base * 2 ** attempt + Math.floor(Math.random() * Math.max(1, base / 2));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
