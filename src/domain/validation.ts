import type { LoadedSource, SourceDefinition, SourceMeta } from '../domain/source.js';

export type ValidationSeverity = 'error' | 'warning';

export interface ValidationIssue {
  severity: ValidationSeverity;
  code: string;
  message: string;
  source?: string;
  file?: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}

const KEY_PATTERN = /^[a-zA-Z0-9_-]+$/;
const STANDARD_ACTIONS = ['home', 'category', 'detail', 'play', 'search'] as const;

export function validateSources(
  sources: LoadedSource[],
  options: { requireStandardActions?: boolean } = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const keys = new Map<string, string>();

  for (const source of sources) {
    issues.push(...validateDefinition(source.definition, source.filePath, options));
    const key = source.definition.meta.key;
    const existing = keys.get(key);
    if (existing) {
      issues.push({
        severity: 'error',
        code: 'duplicate-key',
        message: `Duplicate source key "${key}" also used by ${existing}`,
        source: key,
        file: source.filePath,
      });
    } else {
      keys.set(key, source.filePath);
    }
  }

  return {
    ok: !issues.some((issue) => issue.severity === 'error'),
    issues,
  };
}

export function validateDefinition(
  definition: SourceDefinition,
  filePath?: string,
  options: { requireStandardActions?: boolean } = {},
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const meta = definition.meta;

  if (!isRecord(meta)) {
    return [
      {
        severity: 'error',
        code: 'meta-missing',
        message: 'Source meta must be an object',
        file: filePath,
      },
    ];
  }

  const key = readString(meta.key);
  if (!key || !KEY_PATTERN.test(key)) {
    issues.push({
      severity: 'error',
      code: 'meta-key',
      message: 'meta.key must contain only letters, numbers, underscore or hyphen',
      file: filePath,
    });
  }

  if (!readString(meta.name)) {
    issues.push({
      severity: 'error',
      code: 'meta-name',
      message: 'meta.name is required',
      source: key,
      file: filePath,
    });
  }

  if (!Number.isInteger(meta.type) || meta.type <= 0) {
    issues.push({
      severity: 'error',
      code: 'meta-type',
      message: 'meta.type must be a positive integer',
      source: key,
      file: filePath,
    });
  }

  const actions = Object.entries(definition.handlers)
    .filter(([, handler]) => typeof handler === 'function')
    .map(([action]) => action);

  if (actions.length === 0) {
    issues.push({
      severity: 'error',
      code: 'handlers-empty',
      message: 'Source must expose at least one handler',
      source: key,
      file: filePath,
    });
  }

  if (options.requireStandardActions ?? true) {
    for (const action of STANDARD_ACTIONS) {
      if (!actions.includes(action)) {
        issues.push({
          severity: 'error',
          code: 'action-missing',
          message: `Standard CatPaw action is missing: ${action}`,
          source: key,
          file: filePath,
        });
      }
    }
  }

  if (!actions.includes('init')) {
    issues.push({
      severity: 'warning',
      code: 'action-init-missing',
      message: 'Optional init action is absent',
      source: key,
      file: filePath,
    });
  }

  return issues;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}
