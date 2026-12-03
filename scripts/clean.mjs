import { rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targets = ['dist', '.test-dist'].map((name) => path.resolve(root, name));

for (const target of targets) {
  if (!target.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Refusing to remove path outside workspace: ${target}`);
  }
  await rm(target, { recursive: true, force: true });
}
