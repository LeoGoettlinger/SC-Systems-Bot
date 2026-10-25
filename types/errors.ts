export enum ErrorCode {
  VALIDATION_ERROR = "VALIDATION_ERROR",
  PERMISSION_DENIED = "PERMISSION_DENIED",
  RATE_LIMITED = "RATE_LIMITED",
  EXTERNAL_API_FAILED = "EXTERNAL_API_FAILED",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  NOT_FOUND = "NOT_FOUND",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  MODULE_NOT_LOADED = "MODULE_NOT_LOADED",
  MODULE_DEPENDENCY_MISSING = "MODULE_DEPENDENCY_MISSING",
  CONFIG_INVALID = "CONFIG_INVALID",
  KEY_INVALID = "KEY_INVALID",
  KEY_EXPIRED = "KEY_EXPIRED",
  KEY_LIMIT_REACHED = "KEY_LIMIT_REACHED",
  GUILD_NOT_ACTIVATED = "GUILD_NOT_ACTIVATED",
  POLICY_VIOLATION = "POLICY_VIOLATION",
  DATABASE_ERROR = "DATABASE_ERROR",
  LAVALINK_ERROR = "LAVALINK_ERROR",
  SHARD_ERROR = "SHARD_ERROR",
}

export interface AppError extends Error {
  code: ErrorCode;
  statusCode?: number;
  context?: ErrorContext | undefined;
  originalError?: Error | undefined;
}

export interface ErrorContext {
  guildId?: string;
  userId?: string;
  commandName?: string;
  shardId?: number;
  moduleId?: string;
  stackTrace?: string;
  [key: string]: unknown;
}

export interface ErrorResponse {
  error: {
    code: ErrorCode;
    message: string;
    context?: ErrorContext;
  };
}

export function createAppError(
  code: ErrorCode,
  message: string,
  context?: ErrorContext,
  originalError?: Error
): AppError {
  const error = new Error(message) as AppError;
  error.code = code;
  error.context = context;
  error.originalError = originalError;
  return error;
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof Error && "code" in error && Object.values(ErrorCode).includes((error as AppError).code);
}