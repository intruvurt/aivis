export const CRITICAL_ENV_KEYS = [
    'DATABASE_URL',
    'JWT_SECRET',
    'SESSION_SECRET',
    'FRONTEND_URL',
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'REDIS_URL',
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

export const FRONTEND_URL_KEYS = ['FRONTEND_URL', 'VITE_FRONTEND_URL'] as const;

export const AI_PROVIDER_ENV_KEYS = [
    'OPENROUTER_API_KEY',
    'OPEN_ROUTER_API_KEY',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'CLAUDE_API_KEY',
    'GOOGLE_API_KEY',
    'GEMINI_API_KEY',
    'OLLAMA_BASE_URL',
] as const;

export const REQUIRED_AI_PROVIDER_LABEL =
    'OPENROUTER_API_KEY | OPENAI_API_KEY | ANTHROPIC_API_KEY | GOOGLE_API_KEY | GEMINI_API_KEY | OLLAMA_BASE_URL';

export function isEnvKeyConfigured(key: string): boolean {
    const value = process.env[key];
    if (!value) return false;
    const trimmed = String(value).trim();
    if (!trimmed) return false;
    return !/replace[_-]?with|replace(?:_|-)?me|changeme|REPLACE_|^todo$|^tbd$/i.test(trimmed);
}

export function getConfiguredFrontendUrlKey(): string | null {
    return FRONTEND_URL_KEYS.find(isEnvKeyConfigured) ?? null;
}

export function hasFrontendUrlConfigured(): boolean {
    return getConfiguredFrontendUrlKey() !== null;
}

export function getConfiguredAiProviderKeys(): string[] {
    return AI_PROVIDER_ENV_KEYS.filter(isEnvKeyConfigured);
}

export function hasAiProviderConfigured(): boolean {
    return getConfiguredAiProviderKeys().length > 0;
}

export function getMissingProductionEnvKeys(): string[] {
    const missing: string[] = [];
    for (const key of CRITICAL_ENV_KEYS) {
        if (key === 'FRONTEND_URL') {
            if (!hasFrontendUrlConfigured()) {
                missing.push('FRONTEND_URL or VITE_FRONTEND_URL');
            }
        } else if (!isEnvKeyConfigured(key)) {
            missing.push(key);
        }
    }

    if (!hasAiProviderConfigured()) {
        missing.push(`AI provider key (${REQUIRED_AI_PROVIDER_LABEL})`);
    }

    return missing;
}

export function getProductionEnvGroupSummary() {
    return {
        database: isEnvKeyConfigured('DATABASE_URL'),
        auth: isEnvKeyConfigured('JWT_SECRET') && isEnvKeyConfigured('SESSION_SECRET'),
        internal: isEnvKeyConfigured('INTERNAL_API_SECRET'),
        ai: hasAiProviderConfigured(),
        payments:
            isEnvKeyConfigured('STRIPE_SECRET_KEY') && isEnvKeyConfigured('STRIPE_WEBHOOK_SECRET'),
        redis: isEnvKeyConfigured('REDIS_URL'),
        frontend: hasFrontendUrlConfigured(),
        observability: OPTIONAL_OBSERVABILITY_ENV_KEYS.some(isEnvKeyConfigured),
    };
}
