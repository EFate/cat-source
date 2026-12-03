import { access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ParsedArgs } from '../args.js';
import { getBoolean } from '../args.js';
import { ForgeError } from '../../domain/errors.js';

export async function initCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const target = path.resolve(cwd, args.positionals[0] ?? 'cat-source-demo');
  const force = getBoolean(args, 'force');

  if (!force) {
    try {
      await access(target);
      throw new ForgeError('CLI_USAGE', `Target already exists: ${target}. Use --force to overwrite.`, {
        statusCode: 400,
      });
    } catch (error) {
      if (error instanceof ForgeError) {
        throw error;
      }
    }
  }

  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, 'source.ts'), SOURCE_TEMPLATE, 'utf8');
  await writeFile(path.join(target, 'forge.config.json'), CONFIG_TEMPLATE, 'utf8');
  await writeFile(path.join(target, 'README.md'), README_TEMPLATE, 'utf8');
  console.log(`Created source project at ${target}`);
  console.log('Next: npm install && npm run forge -- validate --sources .');
}

const SOURCE_TEMPLATE = `import { defineSource } from 'cat-source-forge';

export default defineSource({
  meta: { key: 'my_source', name: '我的视频源', type: 3 },
  handlers: {
    async init() {
      return {};
    },
    async home() {
      return { class: [{ type_id: 'all', type_name: '全部' }], filters: {}, list: [] };
    },
    async category({ body }) {
      return { page: Number(body.page ?? 1), pagecount: 1, limit: 20, total: 0, list: [] };
    },
    async detail({ body }) {
      return { list: [{ vod_id: body.id, vod_name: '示例', vod_play_from: '默认', vod_play_url: '' }] };
    },
    async play({ body }) {
      return { parse: 0, url: String(body.id ?? '') };
    },
    async search({ body }) {
      return { page: 1, pagecount: 1, limit: 20, total: 0, list: [] };
    },
  },
});
`;

const CONFIG_TEMPLATE = JSON.stringify(
  {
    name: 'my-source',
    version: '0.1.0',
    sourcesDir: '.',
    host: '127.0.0.1',
    port: 3006,
    sourceTimeoutMs: 20000,
    httpTimeoutMs: 12000,
    cacheTtlMs: 5000,
    maxCacheEntries: 500,
  },
  null,
  2,
) + '\n';

const README_TEMPLATE = `# My CatPaw Source

\`source.ts\` 使用 CatSource Forge 的原生契约。也可以直接放置 CatPaw 旧版 \`{ meta, api }\` JavaScript 源，框架会自动适配。

\`\`\`bash
npm run forge -- validate --sources .
npm run forge -- serve --sources .
\`\`\`
`;
