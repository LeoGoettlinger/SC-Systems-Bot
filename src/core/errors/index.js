class AppError extends Error {
  constructor(code, message, context = {}, originalError = null) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.context = context;
    this.originalError = originalError;
    Error.captureStackTrace(this, this.constructor);
  }
}

const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  PERMISSION_DENIED: 'PERMISSION_DENIED',
  RATE_LIMITED: 'RATE_LIMITED',
  EXTERNAL_API_FAILED: 'EXTERNAL_API_FAILED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  NOT_FOUND: 'NOT_FOUND',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  MODULE_NOT_LOADED: 'MODULE_NOT_LOADED',
  MODULE_DEPENDENCY_MISSING: 'MODULE_DEPENDENCY_MISSING',
  CONFIG_INVALID: 'CONFIG_INVALID',
  KEY_INVALID: 'KEY_INVALID',
  KEY_EXPIRED: 'KEY_EXPIRED',
  KEY_LIMIT_REACHED: 'KEY_LIMIT_REACHED',
  GUILD_NOT_ACTIVATED: 'GUILD_NOT_ACTIVATED',
  POLICY_VIOLATION: 'POLICY_VIOLATION',
  DATABASE_ERROR: 'DATABASE_ERROR',
  LAVALINK_ERROR: 'LAVALINK_ERROR',
  SHARD_ERROR: 'SHARD_ERROR',
};

const HttpStatus = {
  [ErrorCode.VALIDATION_ERROR]: 400,
  [ErrorCode.PERMISSION_DENIED]: 403,
  [ErrorCode.RATE_LIMITED]: 429,
  [ErrorCode.EXTERNAL_API_FAILED]: 502,
  [ErrorCode.INTERNAL_ERROR]: 500,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.UNAUTHORIZED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.MODULE_NOT_LOADED]: 503,
  [ErrorCode.MODULE_DEPENDENCY_MISSING]: 503,
  [ErrorCode.CONFIG_INVALID]: 500,
  [ErrorCode.KEY_INVALID]: 400,
  [ErrorCode.KEY_EXPIRED]: 400,
  [ErrorCode.KEY_LIMIT_REACHED]: 400,
  [ErrorCode.GUILD_NOT_ACTIVATED]: 403,
  [ErrorCode.POLICY_VIOLATION]: 403,
  [ErrorCode.DATABASE_ERROR]: 500,
  [ErrorCode.LAVALINK_ERROR]: 503,
  [ErrorCode.SHARD_ERROR]: 503,
};

function createError(code, message, context = {}, originalError = null) {
  return new AppError(code, message, context, originalError);
}

function isAppError(error) {
  return error instanceof AppError;
}

function getHttpStatus(code) {
  return HttpStatus[code] || 500;
}

function formatErrorForLogging(error) {
  if (isAppError(error)) {
    return {
      code: error.code,
      message: error.message,
      context: error.context,
      stack: error.stack,
      originalError: error.originalError?.message,
    };
  }
  return {
    code: ErrorCode.INTERNAL_ERROR,
    message: error?.message || String(error),
    stack: error?.stack,
  };
}

function formatErrorForResponse(error, includeStack = false) {
  const formatted = formatErrorForLogging(error);
  const response = {
    error: {
      code: formatted.code,
      message: formatted.message,
      context: formatted.context,
    },
  };
  if (includeStack && formatted.stack) {
    response.error.stack = formatted.stack;
  }
  return response;
}

function handleError(error, logger, context = {}) {
  const formatted = formatErrorForLogging(error);
  logger.error(formatted.message, {
    code: formatted.code,
    context: { ...formatted.context, ...context },
    stack: formatted.stack,
  });
  return formatted;
}

module.exports = {
  AppError,
  ErrorCode,
  HttpStatus,
  createError,
  isAppError,
  getHttpStatus,
  formatErrorForLogging,
  formatErrorForResponse,
  handleError,
};
