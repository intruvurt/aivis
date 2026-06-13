import type { Request, Response, NextFunction } from 'express';

/**
 * Error Sanitizer Middleware
 *
 * Strips sensitive information from error responses in production:
 * - SQL queries
 * - Stack traces
 * - File paths
 * - Internal error messages
 *
 * Maps detailed errors to generic messages for security.
 */

const SANITIZE_PATTERNS = [
  /\bSELECT\b|\bFROM\b|\bWHERE\b|\bJOIN\b|\bUPDATE\b|\bDELETE\b/gi,  // SQL keywords
  /\/[a-zA-Z0-9/_\-\.]+\.js/g,                                        // File paths
  /at [a-zA-Z0-9_\.]+\s\(/g,                                          // Stack trace lines
  /Error:\s+.*$/gm,                                                    // Error messages
  /ENOENT|EACCES|EISDIR/g,                                            // OS error codes
];

export function sanitizeError(err: unknown): { statusCode: number; message: string; code: string } {
  if (!(err instanceof Error)) {
    return { statusCode: 500, message: 'Internal server error', code: 'INTERNAL_ERROR' };
  }

  const msg = String(err.message || '').toLowerCase();

  // Handle specific error types
  if (msg.includes('syntax error') || msg.includes('sql')) {
    return { statusCode: 500, message: 'Database error', code: 'DB_ERROR' };
  }

  if (msg.includes('econnrefused') || msg.includes('enotfound')) {
    return { statusCode: 503, message: 'Service temporarily unavailable', code: 'SERVICE_UNAVAILABLE' };
  }

  if (msg.includes('timeout')) {
    return { statusCode: 504, message: 'Request timeout', code: 'TIMEOUT' };
  }

  if (msg.includes('unauthorized') || msg.includes('forbidden')) {
    return { statusCode: 403, message: 'Access denied', code: 'ACCESS_DENIED' };
  }

  if (msg.includes('not found')) {
    return { statusCode: 404, message: 'Resource not found', code: 'NOT_FOUND' };
  }

  if (msg.includes('validation') || msg.includes('invalid')) {
    return { statusCode: 400, message: 'Invalid request', code: 'INVALID_REQUEST' };
  }

  // Default: generic error
  return { statusCode: 500, message: 'Internal server error', code: 'INTERNAL_ERROR' };
}

export function errorSanitizerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const isDevelopment = process.env.NODE_ENV === 'development';

  if (isDevelopment) {
    // In development, show detailed error info
    console.error('[Error Sanitizer] Development mode - showing detailed error:', err);
    if (err instanceof Error) {
      return res.status(500).json({
        error: err.message,
        stack: err.stack,
        code: 'DEVELOPMENT_ERROR',
      });
    }
  }

  // In production, sanitize and return generic error
  const sanitized = sanitizeError(err);
  console.warn(
    JSON.stringify({
      level: 'warn',
      traceId: (req as any).traceId || 'unknown',
      error_type: err instanceof Error ? err.constructor.name : typeof err,
      message: sanitized.message,
      code: sanitized.code,
      path: req.path,
      method: req.method,
    }),
  );

  res.status(sanitized.statusCode).json({
    error: sanitized.message,
    code: sanitized.code,
  });
}
