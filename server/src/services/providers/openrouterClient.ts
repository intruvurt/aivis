/* Minimal OpenRouter client used by retrieval adapters. Reads CITE_LEDGER_KEY first,
   falls back to OPENROUTER_API_KEY. Does not log secrets. */
export class OpenRouterClient {
    base: string;
    keyAlias: string | null;
    key: string | null;

    constructor(base = process.env.OPENROUTER_API_URL || 'https://openrouter.ai/api/v1') {
        this.base = base.replace(/\/$/, '');
        this.key = process.env.CITE_LEDGER_KEY || process.env.OPENROUTER_API_KEY || null;
        this.keyAlias = process.env.CITE_LEDGER_KEY ? 'CITE_LEDGER_KEY' : process.env.OPENROUTER_API_KEY ? 'OPENROUTER_API_KEY' : null;
    }

    hasKey() {
        return !!this.key;
    }

    async post(path: string, body: any, timeoutMs = 10_000) {
        if (!this.key) throw new Error('OpenRouter key not configured');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const res = await fetch(`${this.base.replace(/\/$/, '')}/${path.replace(/^\//, '')}`, {
                method: 'POST',
                headers: { 'content-type': 'application/json', Authorization: `Bearer ${this.key}` },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
            const text = await res.text();
            let json: any = null;
            try { json = JSON.parse(text); } catch { json = text; }
            return { ok: res.ok, status: res.status, body: json };
        } finally {
            clearTimeout(timer);
        }
    }
}

export default OpenRouterClient;
