/**
 * Cloudflare Browser Run integration.
 *
 * Uses the CF Browser Run /content Quick Action endpoint to render
 * JavaScript-heavy pages remotely. Falls back gracefully when
 * account ID or Browser Run token are missing.
 *
 * Docs: https://developers.cloudflare.com/browser-run/quick-actions/content-endpoint/
 */

const CF_BROWSER_RUN_ACCOUNT_ID =
    process.env.CF_BROWSER_RUN_ACCOUNT_ID
    || process.env.CF_ACCOUNT_ID
    || '';

const CF_BROWSER_RUN_API_TOKEN =
    process.env.CF_BROWSER_RUN_API_TOKEN
    || process.env.CF_BROWSER_RUN_TOKEN
    || process.env.BROWSER_RUN_KEY
    || '';

const CF_CONTENT_URL = CF_BROWSER_RUN_ACCOUNT_ID
    ? `https://api.cloudflare.com/client/v4/accounts/${CF_BROWSER_RUN_ACCOUNT_ID}/browser-rendering/content`
    : '';

/** Whether CF Browser Run credentials are configured */
export function isCfBrowserRunAvailable(): boolean {
    return CF_CONTENT_URL.length > 0 && CF_BROWSER_RUN_API_TOKEN.length > 0;
}

export interface CfContentResult {
    html: string;
    browserMs: number;
}

/**
 * Fetch fully rendered HTML via CF Browser Run /content endpoint.
 * Throws on misconfiguration, timeout, or HTTP error.
 */
export async function cfFetchContent(
    url: string,
    timeoutMs = 10_000,
): Promise<CfContentResult> {
    if (!isCfBrowserRunAvailable()) {
        throw new Error('[CfBrowserRun] Not configured (missing CF_BROWSER_RUN_ACCOUNT_ID/CF_ACCOUNT_ID or CF_BROWSER_RUN_API_TOKEN)');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const start = new Date().getTime();
        const res = await fetch(CF_CONTENT_URL, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${CF_BROWSER_RUN_API_TOKEN}`,
            },
            body: JSON.stringify({
                url,
                gotoOptions: { waitUntil: 'networkidle2' },
                rejectResourceTypes: ['image', 'font', 'media'],
            }),
            signal: controller.signal,
        });

        const browserMs = Number(res.headers.get('x-browser-ms-used') || 0);

        if (!res.ok) {
            const body = await res.text().catch(() => '');
            throw new Error(
                `[CfBrowserRun] HTTP ${res.status}: ${body.slice(0, 200)}`,
            );
        }

        const raw = await res.text();
        // Cloudflare Browser Rendering /content returns a JSON envelope:
        //   {"success":true,"result":"<!DOCTYPE html>...","errors":[],...}
        // Passing the raw envelope downstream makes the HTML parser read JSON as
        // HTML , every <head> signal (JSON-LD, meta, canonical, OG) is then missed
        // and the page is under-scored. Unwrap `result` to the real HTML string.
        // Falls back to the raw text if the endpoint ever returns plain HTML.
        let html = raw;
        const trimmed = raw.trimStart();
        if (trimmed.startsWith('{')) {
            try {
                const env = JSON.parse(raw) as { result?: unknown; html?: unknown; success?: boolean };
                const candidate =
                    typeof env.result === 'string' ? env.result :
                    typeof env.html === 'string' ? env.html :
                    '';
                if (candidate && /<(!doctype|html|head|body)\b/i.test(candidate)) {
                    html = candidate;
                }
            } catch {
                // Not JSON after all , keep the raw text as-is.
            }
        }
        return { html, browserMs: browserMs || (new Date().getTime() - start) };
    } finally {
        clearTimeout(timer);
    }
}
