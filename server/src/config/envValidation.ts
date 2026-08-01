export const CRITICAL_ENV_KEYS = [
    'DATABASE_URL',
    'JWT_SECRET',
    'SESSION_SECRET',
] as const;

export const STRICT_OPTIONAL_ENV_KEYS = [
    'INTERNAL_API_SECRET',
] as const;

export const OPTIONAL_OBSERVABILITY_ENV_KEYS = [
    'SENTRY_DSN',
    'GA4_MEASUREMENT_ID',
    'GA4_API_SECRET',
    'ANALYTICS_ENDPOINT',
    'ANALYTICS_API_KEY',
] as const;

export function validateRuntimeEnvironment(opts?: {
    failFast?: boolean;
    requireInternalSecret?: boolean;
}): {
    missingCritical: string[];
    missingOptional: string[];
    missingStrictOptional: string[];
} {
    function isPlaceholderValue(v?: string): boolean {
        if (!v) return true;
        const s = String(v).trim();
        if (!s) return true;
        const patterns = [
            /replace[_-]?with/i,
            /replace(?:_|-)?me/i,
            /changeme/i,
            /REPLACE_/i,
            /^todo$/i,
            /^tbd$/i,
        ];
        return patterns.some((p) => p.test(s));
    }

    const missingCritical = CRITICAL_ENV_KEYS.filter((key) => {
        const val = String(process.env[key] || '').trim();
        return !val || isPlaceholderValue(val);
    });
    const missingOptional = OPTIONAL_OBSERVABILITY_ENV_KEYS.filter((key) => !String(process.env[key] || '').trim());
    const missingStrictOptional = STRICT_OPTIONAL_ENV_KEYS.filter((key) => {
        const val = String(process.env[key] || '').trim();
        return !val || isPlaceholderValue(val);
    });

    const groupSummary = {
        database: Boolean(process.env.DATABASE_URL && !isPlaceholderValue(process.env.DATABASE_URL)),
        auth:
            Boolean(process.env.JWT_SECRET && !isPlaceholderValue(process.env.JWT_SECRET)) &&
            Boolean(process.env.SESSION_SECRET && !isPlaceholderValue(process.env.SESSION_SECRET)),
        internal: Boolean(process.env.INTERNAL_API_SECRET && !isPlaceholderValue(process.env.INTERNAL_API_SECRET)),
        ai: Boolean(process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.OLLAMA_BASE_URL),
        payments: Boolean(process.env.STRIPE_SECRET_KEY && !isPlaceholderValue(process.env.STRIPE_SECRET_KEY)),
        redis: Boolean(process.env.REDIS_URL),
        observability: Boolean(process.env.SENTRY_DSN || process.env.ANALYTICS_ENDPOINT),
    };

    console.info('[ConfigValidation] Runtime config presence summary', groupSummary);

    if (missingOptional.length > 0) {
        console.log('[ConfigValidation][warn] Optional observability keys missing', {
            keys: missingOptional,
        });
    }

    const failFast = opts?.failFast ?? true;
    const requireInternalSecret = opts?.requireInternalSecret ?? false;

    if (missingStrictOptional.length > 0) {
        console.log('[ConfigValidation][warn] Optional internal keys missing', {
            keys: missingStrictOptional,
            mode: requireInternalSecret ? 'strict' : 'degraded',
        });
    }

    const effectiveCritical = requireInternalSecret
        ? [...missingCritical, ...missingStrictOptional]
        : missingCritical;

    if (failFast && effectiveCritical.length > 0) {
        throw new Error(`Missing critical environment keys: ${effectiveCritical.join(', ')}`);
    }

    return {
        missingCritical,
        missingOptional,
        missingStrictOptional,
    };
}

export function isPlaceholderValue(value?: string): boolean {
    if (!value) return true;
    const s = String(value).trim();
    if (!s) return true;
    const patterns = [/replace[_-]?with/i, /replace(?:_|-)?me/i, /changeme/i, /REPLACE_/i, /^todo$/i, /^tbd$/i];
    return patterns.some((p) => p.test(s));
}
