export interface RequestGateOptions {
  maxConcurrent?: number;
}

export class RequestGate {
  readonly #maxConcurrent: number;
  readonly #inflight = new Map<string, Promise<unknown>>();
  readonly #queue: Array<() => void> = [];
  #active = 0;

  constructor(options: RequestGateOptions = {}) {
    this.#maxConcurrent = Math.max(1, options.maxConcurrent ?? 8);
  }

  async run<T>(key: string | undefined, task: () => Promise<T>): Promise<T> {
    if (key) {
      const existing = this.#inflight.get(key);
      if (existing) {
        return existing as Promise<T>;
      }
    }

    const promise = this.#schedule(task);
    if (key) {
      this.#inflight.set(key, promise);
      promise.finally(() => this.#inflight.delete(key)).catch(() => undefined);
    }
    return promise;
  }

  get active(): number {
    return this.#active;
  }

  get pending(): number {
    return this.#queue.length;
  }

  async #schedule<T>(task: () => Promise<T>): Promise<T> {
    await this.#acquire();
    try {
      return await task();
    } finally {
      this.#release();
    }
  }

  #acquire(): Promise<void> {
    if (this.#active < this.#maxConcurrent) {
      this.#active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.#queue.push(() => {
        this.#active += 1;
        resolve();
      });
    });
  }

  #release(): void {
    this.#active -= 1;
    const next = this.#queue.shift();
    next?.();
  }
}
