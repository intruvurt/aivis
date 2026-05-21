export function toClientSafeProviderFailures(traces: string[], maxItems = 8): string[] {
    if (!Array.isArray(traces) || traces.length === 0) return [];

    return traces
        .slice(-Math.max(1, maxItems))
        .map((entry) => {
            const parts = String(entry || '').split(':');
            const stage = parts[0] || 'unknown';
            const provider = parts[1] || 'unknown';
            const model = parts[2] || 'unknown';
            return `${stage}:${provider}:${model}`;
        });
}
