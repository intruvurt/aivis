/**
 * Error-related types
 */
export const ERROR_STATUS_CODES = {
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    VALIDATION_ERROR: 422,
    RATE_LIMIT_EXCEEDED: 429,
    USAGE_LIMIT_EXCEEDED: 429,
    INTERNAL_ERROR: 500,
    BAD_REQUEST: 400,
    CONFLICT: 409,
    SERVICE_UNAVAILABLE: 503,
};
export function createAppError(code, message, details) {
    return {
        code,
        message,
        details,
        statusCode: ERROR_STATUS_CODES[code],
    };
}
//# sourceMappingURL=error.js.map