import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ForgeError, errorMessage } from '../domain/errors.js';
import type { SourceRuntime } from '../runtime/runtime.js';
import { buildCatalog, buildCatPawConfig } from '../adapters/manifest.js';

const MAX_BODY_BYTES = 1_048_576;

export interface ForgeServerOptions {
  host: string;
  port: number;
  publicBaseUrl?: string;
  rootDir?: string;
  name?: string;
  version?: string;
}

export interface ForgeServerAddress {
  url: string;
  host: string;
  port: number;
}

export class ForgeServer {
  readonly #runtime: SourceRuntime;
  readonly #options: ForgeServerOptions;
  readonly #server;

  constructor(runtime: SourceRuntime, options: ForgeServerOptions) {
    this.#runtime = runtime;
    this.#options = options;
    this.#server = createServer((request, response) => {
      void this.#handle(request, response);
    });
  }

  async listen(): Promise<ForgeServerAddress> {
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        this.#server.off('listening', onListening);
        reject(error);
      };
      const onListening = () => {
        this.#server.off('error', onError);
        resolve();
      };
      this.#server.once('error', onError);
      this.#server.once('listening', onListening);
      this.#server.listen(this.#options.port, this.#options.host);
    });

    const address = this.#server.address();
    if (!address || typeof address === 'string') {
      throw new Error('Server did not expose a TCP address');
    }
    const { port } = address as AddressInfo;
    const host = this.#options.host;
    return {
      host,
      port,
      url: `http://${host.includes(':') ? `[${host}]` : host}:${port}`,
    };
  }

  async close(): Promise<void> {
    if (!this.#server.listening) {
      return;
    }
    await new Promise<void>((resolve, reject) => {
      this.#server.close((error) => (error ? reject(error) : resolve()));
      this.#server.closeAllConnections();
    });
  }

  get nodeServer() {
    return this.#server;
  }

  async #handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    setCors(response);
    if (request.method === 'OPTIONS') {
      response.writeHead(204);
      response.end();
      return;
    }

    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
      const parts = splitPath(url.pathname);

      if (request.method === 'GET' && (parts.length === 0 || is(parts, 'health'))) {
        json(response, 200, {
          ok: true,
          service: this.#options.name ?? 'cat-source-forge',
          version: this.#options.version ?? '0.1.0',
          sources: this.#runtime.registry.list().length,
        });
        return;
      }

      if (request.method === 'GET' && is(parts, 'check')) {
        json(response, 200, { run: true });
        return;
      }

      if (request.method === 'GET' && is(parts, 'sources')) {
        json(response, 200, { sources: this.#runtime.snapshots() });
        return;
      }

      if (request.method === 'GET' && is(parts, 'config')) {
        json(
          response,
          200,
          buildCatPawConfig(this.#runtime.registry.list(), {
            pathPrefix: this.#baseUrl(request),
          }),
        );
        return;
      }

      if (request.method === 'GET' && is(parts, 'manifest')) {
        json(
          response,
          200,
          buildCatalog(this.#runtime.registry.list(), {
            name: this.#options.name ?? 'cat-source-forge',
            version: this.#options.version ?? '0.1.0',
            rootDir: this.#options.rootDir ?? process.cwd(),
            publicBaseUrl: this.#baseUrl(request),
          }),
        );
        return;
      }

      if (request.method === 'GET' && parts[0] === 'sources' && parts[2] === 'check' && parts[1]) {
        const key = decode(parts[1]);
        const ok = await this.#runtime.check(key);
        json(response, 200, { ok, source: key });
        return;
      }

      if (request.method === 'POST' && parts[0] === 'spider' && parts[1] && parts[3]) {
        const body = await readJsonBody(request);
        const result = await this.#runtime.invoke(decode(parts[1]), decode(parts[3]), {
          body,
          query: queryObject(url),
          headers: headerObject(request),
          params: {
            key: decode(parts[1]),
            type: decode(parts[2] ?? ''),
            action: decode(parts[3]),
          },
        });
        json(response, 200, result);
        return;
      }

      if (request.method === 'POST' && parts[0] === 'invoke' && parts[1] && parts[2]) {
        const body = await readJsonBody(request);
        const envelope = await this.#runtime.invokeEnvelope(decode(parts[1]), decode(parts[2]), {
          body,
          query: queryObject(url),
          headers: headerObject(request),
        });
        json(response, envelope.ok ? 200 : statusForErrorCode(envelope.error?.code), envelope);
        return;
      }

      throw new ForgeError('HTTP_INVALID_REQUEST', 'Route not found', { statusCode: 404 });
    } catch (error) {
      const normalized =
        error instanceof ForgeError
          ? error
          : new ForgeError('INVOCATION_FAILED', errorMessage(error), { cause: error });
      json(response, normalized.statusCode, {
        ok: false,
        error: {
          code: normalized.code,
          message: normalized.message,
          ...(normalized.details === undefined ? {} : { details: normalized.details }),
        },
      });
    }
  }

  #baseUrl(request: IncomingMessage): string {
    if (this.#options.publicBaseUrl?.trim()) {
      return this.#options.publicBaseUrl.replace(/\/+$/, '');
    }
    return `http://${request.headers.host ?? 'localhost'}`;
  }
}

function is(parts: string[], name: string): boolean {
  return parts.length === 1 && parts[0] === name;
}

function splitPath(pathname: string): string[] {
  return pathname.split('/').filter(Boolean);
}

function decode(value: string): string {
  return decodeURIComponent(value);
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new ForgeError('HTTP_BODY_TOO_LARGE', 'Request body exceeds 1 MiB', { statusCode: 413 });
    }
    chunks.push(buffer);
  }
  if (chunks.length === 0) {
    return {};
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('Body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw new ForgeError('HTTP_INVALID_REQUEST', `Invalid JSON body: ${errorMessage(error)}`, {
      statusCode: 400,
    });
  }
}

function queryObject(url: URL): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  for (const key of new Set(url.searchParams.keys())) {
    const values = url.searchParams.getAll(key);
    result[key] = values.length > 1 ? values : (values[0] ?? '');
  }
  return result;
}

function headerObject(request: IncomingMessage): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(request.headers)) {
    if (typeof value === 'string') {
      result[key] = value;
    } else if (Array.isArray(value)) {
      result[key] = value.join(', ');
    }
  }
  return result;
}

function setCors(response: ServerResponse): void {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

function json(response: ServerResponse, status: number, payload: unknown): void {
  if (response.writableEnded) {
    return;
  }
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  response.end(body);
}

function statusForErrorCode(code: string | undefined): number {
  if (code === 'SOURCE_NOT_FOUND' || code === 'ACTION_NOT_FOUND') {
    return 404;
  }
  if (code === 'INVOCATION_TIMEOUT') {
    return 504;
  }
  if (code === 'HTTP_INVALID_REQUEST') {
    return 400;
  }
  return 500;
}

