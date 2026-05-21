import * as Sentry from '@sentry/node';
import { redactSensitive } from './safeLogging.js';

export type AsyncRuntimeContext = {
    source: 'route' | 'worker' | 'ai_provider' | 'external_fetch' | 'scheduler' | 'service';
    route?: string;
    requestId?: string;
    workspaceId?: string;
    userId?: string;
    jobId?: string;
    queueName?: string;
    provider?: string;
    model?: string;
    timeoutMs?: number;
    tags?: Record<string, string>;
    extra?: Record<string, unknown>;
};

function trimMessage(input: unknown): string {
    const raw = input instanceof Error ? input.message : String(input || 'Unknown async error');
    return raw.replace(/\s+/g, ' ').slice(0, 500);
}

export function reportAsyncError(error: unknown, context: AsyncRuntimeContext): void {
    const message = trimMessage(error);
    const baseEvent = {
        event: 'async_error',
        source: context.source,
        route: context.route,
        requestId: context.requestId,
        workspaceId: context.workspaceId,
        userId: context.userId,
        jobId: context.jobId,
        queueName: context.queueName,
        provider: context.provider,
        model: context.model,
        timeoutMs: context.timeoutMs,
        message,
        extra: context.extra,
    };

    const safeEvent = redactSensitive(baseEvent);
    console.error('[AsyncRuntime]', safeEvent);

    Sentry.withScope((scope) => {
        scope.setTag('source', context.source);
        if (context.route) scope.setTag('route', context.route);
        if (context.queueName) scope.setTag('queue', context.queueName);
        if (context.provider) scope.setTag('provider', context.provider);
        if (context.model) scope.setTag('model', context.model);
        if (context.workspaceId) scope.setTag('workspace_id', context.workspaceId);
        if (context.requestId) scope.setTag('request_id', context.requestId);
        if (context.tags) {
            for (const [key, value] of Object.entries(context.tags)) {
                if (value) scope.setTag(key, value);
            }
        }
        scope.setContext('async_runtime', safeEvent as Record<string, unknown>);
        Sentry.captureException(error instanceof Error ? error : new Error(message));
    });
}
