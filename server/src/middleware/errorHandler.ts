import { Request, Response, NextFunction } from 'express';
import { sanitizeError } from '../lib/safeLogging.js';

const errorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  const safeError = sanitizeError(err);
  console.error('[ErrorHandler]', {
    error: safeError,
    method: req.method,
    path: req.path,
    userId: (req as any).user?.id ?? null,
    requestId: (req.headers['x-request-id'] as string | undefined) ?? null,
  });

  const statusCode = err.statusCode || 500;
  const isClientError = statusCode >= 400 && statusCode < 500;
  const fallbackMessage = "Internal Server Error";
  const message = isClientError
    ? (err.message || fallbackMessage)
    : (process.env.NODE_ENV === 'production' ? fallbackMessage : (err.message || fallbackMessage));

  res.status(statusCode).json({
    success: false,
    error: message,
    statusCode: statusCode,
    ...(process.env.NODE_ENV !== 'production' && err?.code ? { code: err.code } : {}),
  });
};

export default errorHandler;

