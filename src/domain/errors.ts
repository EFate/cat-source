export type ForgeErrorCode =
  | 'SOURCE_LOAD_FAILED'
  | 'SOURCE_INVALID'
  | 'SOURCE_DUPLICATE'
  | 'SOURCE_NOT_FOUND'
  | 'ACTION_NOT_FOUND'
  | 'INVOCATION_FAILED'
  | 'INVOCATION_TIMEOUT'
  | 'HTTP_INVALID_REQUEST'
  | 'HTTP_BODY_TOO_LARGE'
  | 'CLI_USAGE';

export class ForgeError extends Error {
  readonly code: ForgeErrorCode;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(
    code: ForgeErrorCode,
    message: string,
    options: { statusCode?: number; details?: unknown; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'ForgeError';
    this.code = code;
    this.statusCode = options.statusCode ?? 500;
    this.details = options.details;
  }
}

export function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export function errorMessage(error: unknown): string {
  return toError(error).message;
}
