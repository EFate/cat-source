import { ForgeError } from '../domain/errors.js';

export interface ParsedArgs {
  command?: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let command: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token) {
      continue;
    }
    if (token === '--') {
      positionals.push(...argv.slice(index + 1));
      break;
    }
    if (token.startsWith('--')) {
      const raw = token.slice(2);
      const equals = raw.indexOf('=');
      if (equals >= 0) {
        flags[raw.slice(0, equals)] = raw.slice(equals + 1);
        continue;
      }
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[raw] = next;
        index += 1;
      } else {
        flags[raw] = true;
      }
      continue;
    }
    if (!command) {
      command = token;
    } else {
      positionals.push(token);
    }
  }

  return { command, positionals, flags };
}

export function getString(args: ParsedArgs, name: string): string | undefined {
  const value = args.flags[name];
  return typeof value === 'string' ? value : undefined;
}

export function getBoolean(args: ParsedArgs, name: string): boolean {
  return args.flags[name] === true || args.flags[name] === 'true';
}

export function getNumber(args: ParsedArgs, name: string): number | undefined {
  const value = getString(args, name);
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed)) {
    throw new ForgeError('CLI_USAGE', `Flag --${name} must be an integer`, { statusCode: 400 });
  }
  return parsed;
}

export function requirePositional(args: ParsedArgs, index: number, name: string): string {
  const value = args.positionals[index];
  if (!value) {
    throw new ForgeError('CLI_USAGE', `Missing positional argument: ${name}`, { statusCode: 400 });
  }
  return value;
}
