import type { Response } from 'express';

type AiErrorPayload = {
  error: string;
  code: string;
  detail?: string;
};

type AiErrorResult = {
  status: number;
  body: AiErrorPayload;
};

function compactMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  const asAny = err as any;
  return String(asAny?.message || asAny || '');
}

export function buildAiErrorResponse(
  err: unknown,
  fallbackError: string,
  fallbackCode = 'AI_OPERATION_FAILED',
): AiErrorResult {
  const message = compactMessage(err);
  const lowered = message.toLowerCase();
  const detail = message.replace(/\s+/g, ' ').trim().slice(0, 220);

  if (
    lowered.includes('ai provider key not configured') ||
    lowered.includes('key not configured') ||
    lowered.includes('api key not configured') ||
    lowered.includes('provider not configured')
  ) {
    return {
      status: 503,
      body: {
        error: 'AI provider unavailable: key not configured',
        code: 'AI_PROVIDER_UNAVAILABLE',
      },
    };
  }

  if (lowered.includes('timed out') || lowered.includes('timeout') || lowered.includes('canceled') || lowered.includes('abort') || lowered.includes('aborted')) {
    return {
      status: 504,
      body: {
        error: 'AI provider request timed out',
        code: 'AI_PROVIDER_TIMEOUT',
        ...(detail ? { detail } : {}),
      },
    };
  }

  if (
    lowered.includes('failed to parse ai response as json') ||
    lowered.includes('json parse') ||
    lowered.includes('unexpected token')
  ) {
    return {
      status: 502,
      body: {
        error: 'AI provider returned invalid response format',
        code: 'AI_RESPONSE_INVALID',
        ...(detail ? { detail } : {}),
      },
    };
  }

  if (
    lowered.includes('ai provider failed') ||
    lowered.includes('openrouter') ||
    lowered.includes('deepseek') ||
    lowered.includes('ollama') ||
    lowered.includes('rate limit') ||
    lowered.includes('quota') ||
    lowered.includes('insufficient') ||
    lowered.includes('authentication') ||
    lowered.includes('no allowed providers are available')
  ) {
    return {
      status: 502,
      body: {
        error: 'Upstream AI provider failed to process this request',
        code: 'AI_PROVIDER_FAILURE',
        ...(detail ? { detail } : {}),
      },
    };
  }

  return {
    status: 500,
    body: {
      error: fallbackError,
      code: fallbackCode,
      ...(detail ? { detail } : {}),
    },
  };
}

export function sendAiError(
  res: Response,
  err: unknown,
  fallbackError: string,
  fallbackCode = 'AI_OPERATION_FAILED',
  extras?: Record<string, unknown>,
) {
  const classified = buildAiErrorResponse(err, fallbackError, fallbackCode);
  return res.status(classified.status).json({
    ...classified.body,
    ...(extras || {}),
  });
}
