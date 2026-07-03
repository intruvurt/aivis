type CaptchaVerifyResult = {
  ok: boolean;
  message?: string;
};

function auditCaptchaSecretExposure(): void {
  const envPairs = Object.entries(process.env);
  const leakedSecretVarNames = envPairs
    .map(([key, value]) => ({ key, value: String(value || '').trim() }))
    .filter(({ key, value }) =>
      key.startsWith('VITE_') &&
      /CAPTCHA|TURNSTILE/i.test(key) &&
      /SECRET/i.test(key) &&
      value.length > 0,
    )
    .map(({ key }) => key);

  if (leakedSecretVarNames.length === 0) return;

  const message = `[Security] CAPTCHA secret is mis-scoped to client-prefixed env var(s): ${leakedSecretVarNames.join(', ')}. Move these secrets to server-only env vars immediately.`;
  if (process.env.NODE_ENV === 'production') {
    throw new Error(message);
  }
  console.warn(message);
}

auditCaptchaSecretExposure();

function getTurnstileSecret(): string {
  return String(process.env.TURNSTILE_SECRET_KEY || '').trim();
}

import httpFetch from '../lib/httpClient.js';

function getRecaptchaSecret(): string {
  return String(process.env.RECAPT_SAFE_KEY || process.env.RECAPTCHA_SECRET_KEY || '').trim();
}

export function isRecaptchaEnforced(): boolean {
  return Boolean(getTurnstileSecret() || getRecaptchaSecret());
}

if (process.env.NODE_ENV === 'production' && !getTurnstileSecret() && !getRecaptchaSecret()) {
  console.warn('[Security] ⚠️  TURNSTILE_SECRET_KEY / RECAPTCHA_SECRET_KEY not set, captcha verification is disabled. All captcha checks will auto-pass.');
}

export async function verifyRecaptchaToken(
  token: string,
  remoteIp?: string
): Promise<CaptchaVerifyResult> {
  const turnstileSecret = getTurnstileSecret();
  const recaptchaSecret = getRecaptchaSecret();
  if (!turnstileSecret && !recaptchaSecret) {
    return { ok: true };
  }

  if (!token || !String(token).trim()) {
    return { ok: false, message: "Missing captcha token" };
  }

  try {
    if (turnstileSecret) {
      const params = new URLSearchParams({
        secret: turnstileSecret,
        response: String(token).trim(),
      });
      if (remoteIp) params.set('remoteip', remoteIp);
      const response = await httpFetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
        timeoutMs: 10_000,
        attempts: 2,
      } as any);
      const payload: any = await response.json().catch(() => ({}));
      if (!response.ok || payload?.success !== true) {
        const errorCodes = Array.isArray(payload?.['error-codes'])
          ? payload['error-codes'].join(',')
          : 'invalid-captcha';
        return { ok: false, message: errorCodes };
      }
      return { ok: true };
    }

    const params = new URLSearchParams({
      secret: recaptchaSecret,
      response: String(token).trim(),
    });

    if (remoteIp) {
      params.set("remoteip", remoteIp);
    }

    const response = await httpFetch("https://www.google.com/recaptcha/api/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
      timeoutMs: 10_000,
      attempts: 2,
    } as any);

    const payload: any = await response.json().catch(() => ({}));
    if (!response.ok || payload?.success !== true) {
      const errorCodes = Array.isArray(payload?.["error-codes"])
        ? payload["error-codes"].join(",")
        : "invalid-captcha";
      return { ok: false, message: errorCodes };
    }

    return { ok: true };
  } catch (error: any) {
    return { ok: false, message: error?.message || "captcha-verification-failed" };
  }
}
