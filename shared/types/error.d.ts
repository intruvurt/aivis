/**
 * Error-related types
 */
export interface AppError {
    code: ErrorCode;
    message: string;
    details?: string;
    statusCode: number;
}
export type ErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN' | 'NOT_FOUND' | 'VALIDATION_ERROR' | 'RATE_LIMIT_EXCEEDED' | 'USAGE_LIMIT_EXCEEDED' | 'INTERNAL_ERROR' | 'BAD_REQUEST' | 'CONFLICT' | 'SERVICE_UNAVAILABLE';
export declare const ERROR_STATUS_CODES: Record<ErrorCode, number>;
export declare function createAppError(code: ErrorCode, message: string, details?: string): AppError;
//# sourceMappingURL=error.d.ts.map