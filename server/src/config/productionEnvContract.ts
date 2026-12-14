export const CRITICAL_ENV_KEYS = [
    'DATABASE_URL',
    'JWT_SECRET',
    'SESSION_SECRET',
    'FRONTEND_URL',
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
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
    return !/replace[_-]?with|replace(?:_|-)?me|changeme|REPLACE_|^todo$|^tbd$/i.test(trimmed); // placeholder-scan-ignore: detector pattern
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

export function hasRedisConfigured(): boolean {
    return isEnvKeyConfigured('REDIS_URL') || isEnvKeyConfigured('REDIS_HOST');
}

export function hasArtifactStorageConfigured(): boolean {
    const keys = [
        'AIVIS_ARTIFACTS_S3_ENDPOINT',
        'AIVIS_ARTIFACTS_S3_BUCKET',
        'AIVIS_ARTIFACTS_S3_ACCESS_KEY_ID',
        'AIVIS_ARTIFACTS_S3_SECRET_ACCESS_KEY',
    ];
    return keys.every(isEnvKeyConfigured);
}

export function hasEncryptionKeyConfigured(): boolean {
    return ['APP_ENCRYPTION_KEY', 'GSC_TOKEN_ENCRYPTION_KEY', 'KG_TOKEN_ENCRYPTION_KEY']
        .some(isEnvKeyConfigured);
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

    if (!hasRedisConfigured()) {
        missing.push('REDIS_URL or REDIS_HOST');
    }

    const encryptionRequired = process.env.REQUIRE_ENCRYPTION_KEY !== 'false';
    if (encryptionRequired && !hasEncryptionKeyConfigured()) {
        missing.push('APP_ENCRYPTION_KEY (or feature-specific encryption key)');
    }

    const storageRequired = process.env.REQUIRE_ARTIFACT_STORAGE === 'true';
    if (storageRequired && !hasArtifactStorageConfigured()) {
        missing.push('artifact storage credentials (AIVIS_ARTIFACTS_S3_*)');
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
        redis: hasRedisConfigured(),
        encryption: hasEncryptionKeyConfigured(),
        storage: hasArtifactStorageConfigured(),
        frontend: hasFrontendUrlConfigured(),
        observability: OPTIONAL_OBSERVABILITY_ENV_KEYS.some(isEnvKeyConfigured),
    };
}
