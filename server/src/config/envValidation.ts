export const CRITICAL_ENV_KEYS = [
    'DATABASE_URL',
    'JWT_SECRET',
    'SESSION_SECRET',
    'INTERNAL_API_SECRET',
] as const;

export const OPTIONAL_OBSERVABILITY_ENV_KEYS = [
    'SENTRY_DSN',
    'GA4_MEASUREMENT_ID',
    'GA4_API_SECRET',
    'ANALYTICS_ENDPOINT',
    'ANALYTICS_API_KEY',
] as const;

export function validateRuntimeEnvironment(opts?: { failFast?: boolean }): {
    missingCritical: string[];
    missingOptional: string[];
} {
    const missingCritical = CRITICAL_ENV_KEYS.filter((key) => !String(process.env[key] || '').trim());
    const missingOptional = OPTIONAL_OBSERVABILITY_ENV_KEYS.filter((key) => !String(process.env[key] || '').trim());

    const groupSummary = {
        database: Boolean(process.env.DATABASE_URL),
        auth: Boolean(process.env.JWT_SECRET) && Boolean(process.env.SESSION_SECRET),
        internal: Boolean(process.env.INTERNAL_API_SECRET),
        ai: Boolean(process.env.OPEN_ROUTER_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.OLLAMA_BASE_URL),
        payments: Boolean(process.env.STRIPE_SECRET_KEY),
        redis: Boolean(process.env.REDIS_URL),
        observability: Boolean(process.env.SENTRY_DSN || process.env.ANALYTICS_ENDPOINT),
    };

    console.info('[ConfigValidation] Runtime config presence summary', groupSummary);

    if (missingOptional.length > 0) {
        console.warn('[ConfigValidation] Optional observability keys missing', {
            keys: missingOptional,
        });
    }

    const failFast = opts?.failFast ?? true;
    if (failFast && missingCritical.length > 0) {
        throw new Error(`Missing critical environment keys: ${missingCritical.join(', ')}`);
    }

    return {
        missingCritical,
        missingOptional,
    };
}
