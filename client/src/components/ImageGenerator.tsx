import { useState } from 'react';
import { ImagePlus, Loader2, Download, Sparkles } from 'lucide-react';
import { API_URL } from '../config.js';
import { apiFetch } from '../utils/api.js';
import { TextareaWithPaste } from './ui/TextareaWithPaste.js';

const PURPOSE_PRESETS = [
  { key: 'blog_hero', label: 'Blog hero' },
  { key: 'audit_visual', label: 'Audit visual' },
  { key: 'entity_illustration', label: 'Entity art' },
  { key: 'social_card', label: 'Social card' },
];

/**
 * AI image generation surface. Calls /api/content/generate-image (OpenRouter,
 * FLUX.1 Schnell by default) and renders the result inline with a download.
 * Alignment+ gated server-side; surfaced wherever content tooling lives.
 */
export default function ImageGenerator({ defaultPrompt = '' }: { defaultPrompt?: string }) {
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [purpose, setPurpose] = useState('blog_hero');
  const [loading, setLoading] = useState(false);
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);

  const generate = async () => {
    if (prompt.trim().length < 3) {
      setError('Enter a prompt (at least 3 characters).');
      return;
    }
    setLoading(true);
    setError(null);
    setDataUrl(null);
    try {
      const base = (API_URL || '').replace(/\/+$/, '');
      const res = await apiFetch(`${base}/api/content/generate-image`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ prompt: prompt.trim(), purpose }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: { dataUrl?: string; model?: string };
        error?: string;
      };
      if (res.status === 403) {
        setError('Image generation requires the Alignment plan or higher.');
        return;
      }
      if (!res.ok || !payload?.success || !payload?.data?.dataUrl) {
        setError(payload?.error || `Generation failed (${res.status}).`);
        return;
      }
      setDataUrl(payload.data.dataUrl);
      setModel(payload.data.model || null);
    } catch (e: any) {
      setError(e?.message || 'Image generation failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-charcoal-deep/50 p-5">
      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-white/85">
        <ImagePlus className="h-4 w-4 text-violet-400" /> AI Image Generator
      </h3>
      <p className="mb-3 text-xs text-white/45">
        Blog heroes, audit visuals, entity art , generated via OpenRouter (FLUX.1 Schnell).
      </p>

      <div className="mb-2 flex flex-wrap gap-1.5">
        {PURPOSE_PRESETS.map((p) => (
          <button
            key={p.key}
            onClick={() => setPurpose(p.key)}
            className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
              purpose === p.key
                ? 'border-violet-400/40 bg-violet-400/15 text-violet-100'
                : 'border-white/10 text-white/50 hover:text-white/80'
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      <TextareaWithPaste
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        placeholder="Describe the image , e.g. 'minimal isometric illustration of a knowledge graph, cyan and violet, dark background'"
        className="w-full resize-y rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white/80 outline-none placeholder:text-white/30 focus:border-violet-400/40"
      />

      <button
        onClick={generate}
        disabled={loading}
        className="mt-3 inline-flex items-center gap-2 rounded-lg border border-violet-400/30 bg-violet-500/15 px-4 py-2 text-sm font-medium text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        {loading ? 'Generating…' : 'Generate image'}
      </button>

      {error && <p className="mt-3 text-xs text-amber-400/80">{error}</p>}

      {dataUrl && (
        <div className="mt-4">
          <img src={dataUrl} alt="Generated" className="w-full rounded-xl border border-white/10" />
          <div className="mt-2 flex items-center justify-between">
            <span className="font-mono text-[10px] text-white/35">{model}</span>
            <a
              href={dataUrl}
              download={`aivis-${purpose}-${Date.now()}.png`}
              className="inline-flex items-center gap-1 text-xs text-violet-200/80 hover:text-violet-100"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
