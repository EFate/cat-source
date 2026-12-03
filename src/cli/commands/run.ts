import type { ParsedArgs } from '../args.js';
import { getString, requirePositional } from '../args.js';
import { loadForgeConfig } from '../../config/config.js';
import { loadSourceFile } from '../../runtime/loader.js';
import { SourceRuntime } from '../../runtime/runtime.js';
import { ForgeError } from '../../domain/errors.js';

export async function runCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const filePath = requirePositional(args, 0, 'source-file');
  const action = getString(args, 'action') ?? 'home';
  const rawBody = getString(args, 'body') ?? '{}';
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch (error) {
    throw new ForgeError('CLI_USAGE', '--body must be valid JSON', {
      statusCode: 400,
      cause: error,
    });
  }

  const config = await loadForgeConfig({
    cwd,
    configPath: getString(args, 'config'),
  });
  const loaded = await loadSourceFile(filePath, {
    config: config as unknown as Readonly<Record<string, unknown>>,
  });
  const runtime = new SourceRuntime({ config });
  runtime.register(loaded);
  try {
    const data = await runtime.invoke(loaded.definition.meta.key, action, { body });
    console.log(JSON.stringify(data, null, 2));
  } finally {
    await runtime.dispose();
  }
}
