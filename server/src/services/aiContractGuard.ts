import { z } from 'zod';

export type AiProviderAttemptResult<T> = {
    ok: true;
    provider: string;
    model: string;
    value: T;
    raw: string;
} | {
    ok: false;
    provider: string;
    model: string;
    error: string;
};

export type AiProviderFailureMeta = {
    provider: string;
    model: string;
    reason: string;
};

function parseJsonCandidate(raw: string): unknown {
    const input = String(raw || '').trim();
    try {
        return JSON.parse(input);
    } catch {
        const start = input.indexOf('{');
        const end = input.lastIndexOf('}');
        if (start >= 0 && end > start) {
            return JSON.parse(input.slice(start, end + 1));
        }
        throw new Error('No parseable JSON object found in provider response');
    }
}

export function validateAiContract<T>(raw: string, schema: z.ZodSchema<T>): T {
    const parsed = parseJsonCandidate(raw);
    return schema.parse(parsed);
}

export async function runDeterministicProviderFallback<T>(args: {
    providers: Array<{ provider: string; model: string }>;
    execute: (provider: string, model: string) => Promise<string>;
    schema?: z.ZodSchema<T>;
    validate?: (value: unknown) => T;
    createDegraded: (failures: AiProviderFailureMeta[]) => T;
}): Promise<{
    value: T;
    attempts: AiProviderAttemptResult<T>[];
    degraded: boolean;
}> {
    if (!args.validate && !args.schema) {
        throw new Error('runDeterministicProviderFallback requires either schema or validate');
    }

    const attempts: AiProviderAttemptResult<T>[] = [];
    const failures: AiProviderFailureMeta[] = [];

    for (const candidate of args.providers) {
        try {
            const raw = await args.execute(candidate.provider, candidate.model);
            const parsed = parseJsonCandidate(raw);
            const value = args.validate
                ? args.validate(parsed)
                : validateAiContract(raw, args.schema as z.ZodSchema<T>);
            attempts.push({
                ok: true,
                provider: candidate.provider,
                model: candidate.model,
                value,
                raw,
            });
            return {
                value,
                attempts,
                degraded: false,
            };
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error || 'Provider failed');
            failures.push({
                provider: candidate.provider,
                model: candidate.model,
                reason,
            });
            attempts.push({
                ok: false,
                provider: candidate.provider,
                model: candidate.model,
                error: reason,
            });
        }
    }

    return {
        value: args.createDegraded(failures),
        attempts,
        degraded: true,
    };
}
