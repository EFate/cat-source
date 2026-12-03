import type { LoadedSource, SourceSnapshot } from '../domain/source.js';
import { ForgeError } from '../domain/errors.js';

export class SourceRegistry {
  readonly #sources = new Map<string, LoadedSource>();

  register(source: LoadedSource): void {
    const key = source.definition.meta.key;
    if (this.#sources.has(key)) {
      throw new ForgeError('SOURCE_DUPLICATE', `Duplicate source key: ${key}`, {
        details: source.filePath,
      });
    }
    this.#sources.set(key, source);
  }

  has(key: string): boolean {
    return this.#sources.has(key);
  }

  get(key: string): LoadedSource | undefined {
    return this.#sources.get(key);
  }

  require(key: string): LoadedSource {
    const source = this.get(key);
    if (!source) {
      throw new ForgeError('SOURCE_NOT_FOUND', `Source not found: ${key}`, { statusCode: 404 });
    }
    return source;
  }

  list(): LoadedSource[] {
    return [...this.#sources.values()].sort((left, right) =>
      left.definition.meta.key.localeCompare(right.definition.meta.key),
    );
  }

  snapshots(): SourceSnapshot[] {
    return this.list().map((source) => {
      const { definition, filePath, format } = source;
      return {
        key: definition.meta.key,
        name: definition.meta.name,
        type: definition.meta.type,
        filePath,
        format,
        actions: Object.entries(definition.handlers)
          .filter(([, handler]) => typeof handler === 'function')
          .map(([action]) => action)
          .sort(),
        searchable: Number(definition.meta.searchable ?? 1),
        quickSearch: Number(definition.meta.quickSearch ?? 1),
        filterable: Number(definition.meta.filterable ?? 1),
      };
    });
  }

  async dispose(): Promise<void> {
    await Promise.all(
      this.list().map(async (source) => {
        await source.definition.dispose?.();
      }),
    );
    this.#sources.clear();
  }
}
