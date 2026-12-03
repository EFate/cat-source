import type { SourceDefinition } from '../domain/source.js';

export function defineSource<T extends SourceDefinition>(definition: T): T {
  return definition;
}
