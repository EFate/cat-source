import type { SourceLogger } from '../domain/source.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

export interface LoggerOptions {
  level?: LogLevel;
  scope?: string;
  sink?: (line: string) => void;
}

const LEVEL_WEIGHT: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

export class Logger implements SourceLogger {
  readonly #level: LogLevel;
  readonly #scope: string;
  readonly #sink: (line: string) => void;

  constructor(options: LoggerOptions = {}) {
    this.#level = options.level ?? 'info';
    this.#scope = options.scope ?? 'forge';
    this.#sink = options.sink ?? ((line) => console.log(line));
  }

  debug(message: string, details?: unknown): void {
    this.#write('debug', message, details);
  }

  info(message: string, details?: unknown): void {
    this.#write('info', message, details);
  }

  warn(message: string, details?: unknown): void {
    this.#write('warn', message, details);
  }

  error(message: string, details?: unknown): void {
    this.#write('error', message, details);
  }

  child(scope: string): Logger {
    return new Logger({
      level: this.#level,
      scope: this.#scope ? `${this.#scope}:${scope}` : scope,
      sink: this.#sink,
    });
  }

  #write(level: Exclude<LogLevel, 'silent'>, message: string, details?: unknown): void {
    if (LEVEL_WEIGHT[level] < LEVEL_WEIGHT[this.#level]) {
      return;
    }
    const suffix = details === undefined ? '' : ` ${safeJson(details)}`;
    this.#sink(
      `${new Date().toISOString()} ${level.toUpperCase()} [${this.#scope}] ${message}${suffix}`,
    );
  }
}

export function createSilentLogger(): Logger {
  return new Logger({ level: 'silent', sink: () => undefined });
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}
