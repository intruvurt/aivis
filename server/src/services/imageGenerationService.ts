/**
 * AI image generation via OpenRouter (single key, no extra provider account).
 *
 * Default model: FLUX.1 Schnell — fastest/cheapest, for blog + at-scale visuals.
 * Override with IMAGE_GEN_MODEL (e.g. `openai/gpt-image-1` for premium marketing
 * assets, `ideogram/ideogram-v2` for text-in-image). The call goes through the
 * standard /chat/completions endpoint with image modality; the generated image
 * comes back as a data URL in choices[0].message.images[].image_url.url.
 *
 * Returns the image inline (data URL) — no object-store dependency for v1. Every
 * call is metered via model telemetry. Never throws into the caller's flow.
 */
import axios from 'axios';
import { recordModelInvocation } from './modelTelemetry.js';

const OPEN_ROUTER_API_KEY = process.env.OPEN_ROUTER_API_KEY || '';
const DEFAULT_IMAGE_MODEL = process.env.IMAGE_GEN_MODEL || 'black-forest-labs/flux-1.1-schnell';
const IMAGE_GEN_TIMEOUT_MS = Math.max(15_000, Number(process.env.IMAGE_GEN_TIMEOUT_MS || 60_000));

export interface GenerateImageInput {
  prompt: string;
  model?: string;
  /** Free-form purpose for telemetry, e.g. 'blog_hero', 'audit_visual'. */
  purpose?: string;
  userId?: string | null;
  orgId?: string | null;
}

export interface GenerateImageResult {
  success: boolean;
  model: string;
  /** data:image/...;base64,... — directly usable as <img src>. */
  dataUrl?: string;
  error?: string;
}

function extractImageDataUrl(message: any): string | null {
  // OpenRouter image output: message.images = [{ type:'image_url', image_url:{ url:'data:...' }}]
  const images = message?.images;
  if (Array.isArray(images)) {
    for (const img of images) {
      const url = img?.image_url?.url || img?.url;
      if (typeof url === 'string' && url.startsWith('data:image')) return url;
    }
  }
  // Some models return the data URL directly in content.
  const content = message?.content;
  if (typeof content === 'string') {
    const m = content.match(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/);
    if (m) return m[0];
  }
  if (Array.isArray(content)) {
    for (const part of content) {
      const url = part?.image_url?.url;
      if (typeof url === 'string' && url.startsWith('data:image')) return url;
    }
  }
  return null;
}

export async function generateImage(input: GenerateImageInput): Promise<GenerateImageResult> {
  const model = String(input.model || DEFAULT_IMAGE_MODEL).trim();
  const prompt = String(input.prompt || '').trim().slice(0, 1500);

  if (!OPEN_ROUTER_API_KEY) {
    return { success: false, model, error: 'Image generation is not configured (missing OPEN_ROUTER_API_KEY).' };
  }
  if (!prompt) {
    return { success: false, model, error: 'A prompt is required.' };
  }

  const start = Date.now();
  let httpStatus: number | null = null;
  try {
    const res = await axios.post(
      'https://openrouter.ai/api/v1/chat/completions',
      {
        model,
        modalities: ['image', 'text'],
        messages: [{ role: 'user', content: prompt }],
      },
      {
        headers: {
          Authorization: `Bearer ${OPEN_ROUTER_API_KEY}`,
          'HTTP-Referer': 'https://aivis.biz',
          'X-Title': 'AiVIS Cite Ledger',
          'Content-Type': 'application/json',
        },
        timeout: IMAGE_GEN_TIMEOUT_MS,
      },
    );
    httpStatus = res.status;
    const message = res.data?.choices?.[0]?.message;
    const usage = res.data?.usage || {};
    const dataUrl = extractImageDataUrl(message);

    void recordModelInvocation({
      provider: 'openrouter',
      modelId: model,
      purpose: input.purpose || 'image_generation',
      userId: input.userId ?? null,
      orgId: input.orgId ?? null,
      success: Boolean(dataUrl),
      httpStatus,
      errorCode: dataUrl ? null : 'no_image_in_response',
      latencyMs: Date.now() - start,
      tokensPrompt: usage.prompt_tokens,
      tokensCompletion: usage.completion_tokens,
      tokensTotal: usage.total_tokens,
    }).catch(() => undefined);

    if (!dataUrl) {
      return { success: false, model, error: 'Model returned no image. Try a different image model (IMAGE_GEN_MODEL).' };
    }
    return { success: true, model, dataUrl };
  } catch (err: any) {
    const status = Number(err?.response?.status) || null;
    void recordModelInvocation({
      provider: 'openrouter',
      modelId: model,
      purpose: input.purpose || 'image_generation',
      userId: input.userId ?? null,
      orgId: input.orgId ?? null,
      success: false,
      httpStatus: status,
      errorCode: String(err?.code || err?.name || 'error').slice(0, 60),
      latencyMs: Date.now() - start,
    }).catch(() => undefined);
    const msg = err?.response?.data?.error?.message || err?.message || 'Image generation failed';
    return { success: false, model, error: String(msg).slice(0, 300) };
  }
}
