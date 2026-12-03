#!/usr/bin/env node
import { parseArgs } from './args.js';
import { buildCommand } from './commands/build.js';
import { doctorCommand } from './commands/doctor.js';
import { initCommand } from './commands/init.js';
import { listCommand } from './commands/list.js';
import { runCommand } from './commands/run.js';
import { serveCommand } from './commands/serve.js';
import { validateCommand } from './commands/validate.js';
import { HELP } from './help.js';
import { ForgeError, errorMessage } from '../domain/errors.js';

async function main(argv: string[]): Promise<void> {
  const args = parseArgs(argv);
  const cwd = process.cwd();
  const command = args.command ?? 'help';

  switch (command) {
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return;
    case 'doctor':
      await doctorCommand(args, cwd);
      return;
    case 'list':
      await listCommand(args, cwd);
      return;
    case 'validate':
      await validateCommand(args, cwd);
      return;
    case 'serve':
      await serveCommand(args, cwd);
      return;
    case 'build':
      await buildCommand(args, cwd);
      return;
    case 'run':
      await runCommand(args, cwd);
      return;
    case 'init':
      await initCommand(args, cwd);
      return;
    default:
      throw new ForgeError('CLI_USAGE', `Unknown command: ${command}`, { statusCode: 400 });
  }
}

main(process.argv.slice(2)).catch((error: unknown) => {
  if (error instanceof ForgeError) {
    console.error(`${error.code}: ${error.message}`);
    if (error.details !== undefined) {
      console.error(JSON.stringify(error.details, null, 2));
    }
  } else {
    console.error(errorMessage(error));
  }
  process.exitCode = 1;
});
