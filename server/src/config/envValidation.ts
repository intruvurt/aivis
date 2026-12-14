import {
    OPTIONAL_OBSERVABILITY_ENV_KEYS,
    STRICT_OPTIONAL_ENV_KEYS,
    getMissingProductionEnvKeys,
    getProductionEnvGroupSummary,
    isEnvKeyConfigured,
} from './productionEnvContract.js';

export function validateRuntimeEnvironment(opts?: {
    failFast?: boolean;
    requireInternalSecret?: boolean;
}): {
    missingCritical: string[];
    missingOptional: string[];
    missingStrictOptional: string[];
} {
    const missingCritical = getMissingProductionEnvKeys();
    const missingOptional = OPTIONAL_OBSERVABILITY_ENV_KEYS.filter((key) => !isEnvKeyConfigured(key));
    const missingStrictOptional = STRICT_OPTIONAL_ENV_KEYS.filter((key) => !isEnvKeyConfigured(key));

    const groupSummary = getProductionEnvGroupSummary();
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
    const patterns = [/replace[_-]?with/i, /replace(?:_|-)?me/i, /changeme/i, /REPLACE_/i, /^todo$/i, /^tbd$/i]; // placeholder-scan-ignore: detector pattern
    return patterns.some((p) => p.test(s));
}
