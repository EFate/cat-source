import type { ParsedArgs } from '../args.js';
import { getBoolean, getString } from '../args.js';
import { loadProject } from '../project.js';

export async function listCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const project = await loadProject({
    cwd,
    sourcesDir: getString(args, 'sources'),
    configPath: getString(args, 'config'),
  });

  const rows = project.loaded.map((source) => ({
    key: source.definition.meta.key,
    name: source.definition.meta.name,
    type: source.definition.meta.type,
    format: source.format,
    file: source.filePath,
    actions: Object.entries(source.definition.handlers)
      .filter(([, handler]) => typeof handler === 'function')
      .map(([action]) => action)
      .sort(),
  }));

  if (getBoolean(args, 'json')) {
    console.log(JSON.stringify({ sources: rows, failures: project.failures.map(toFailure) }, null, 2));
    return;
  }

  if (rows.length === 0) {
    console.log('No sources found.');
  } else {
    const keyWidth = Math.min(28, Math.max(7, ...rows.map((row) => row.key.length)));
    const nameWidth = Math.min(30, Math.max(7, ...rows.map((row) => row.name.length)));
    console.log(`${'KEY'.padEnd(keyWidth)}  ${'NAME'.padEnd(nameWidth)}  TYPE  FORMAT          ACTIONS`);
    for (const row of rows) {
      console.log(
        `${row.key.padEnd(keyWidth)}  ${row.name.padEnd(nameWidth)}  ${String(row.type).padEnd(4)}  ${row.format.padEnd(14)}  ${row.actions.join(',')}`,
      );
    }
  }

  if (project.failures.length > 0) {
    process.exitCode = 1;
    console.error(`\n${project.failures.length} source(s) failed to load:`);
    for (const failure of project.failures) {
      console.error(`- ${failure.filePath}: ${failure.error.message}`);
    }
  }
}

function toFailure(failure: { filePath: string; error: Error }) {
  return { file: failure.filePath, message: failure.error.message };
}
