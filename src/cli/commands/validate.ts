import type { ParsedArgs } from '../args.js';
import { getBoolean, getString } from '../args.js';
import { loadProject } from '../project.js';
import type { ValidationIssue } from '../../domain/validation.js';

export async function validateCommand(args: ParsedArgs, cwd: string): Promise<void> {
  const project = await loadProject({
    cwd,
    sourcesDir: getString(args, 'sources'),
    configPath: getString(args, 'config'),
  });

  const loadIssues: ValidationIssue[] = project.failures.map((failure) => ({
    severity: 'error' as const,
    code: failure.error.code,
    message: failure.error.message,
    file: failure.filePath,
  }));
  const issues = [...loadIssues, ...project.validation.issues];
  const errors = issues.filter((issue) => issue.severity === 'error');
  const warnings = issues.filter((issue) => issue.severity === 'warning');
  const ok = errors.length === 0;

  if (getBoolean(args, 'json')) {
    console.log(JSON.stringify({ ok, checked: project.loaded.length, errors, warnings }, null, 2));
  } else {
    console.log(`Checked ${project.loaded.length} source(s): ${ok ? 'OK' : 'FAILED'}`);
    for (const issue of issues) {
      console.log(
        `${issue.severity.toUpperCase().padEnd(7)} ${issue.code.padEnd(22)} ${issue.source ?? '-'}  ${issue.message}`,
      );
    }
  }

  if (!ok) {
    process.exitCode = 1;
  }
}

