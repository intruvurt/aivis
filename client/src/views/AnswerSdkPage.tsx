import React, { useCallback, useState } from 'react';
import {
  Package,
  FileJson,
  FileText,
  Code2,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Zap,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { apiFetch } from '../utils/api.js';

// ── Types ────────────────────────────────────────────────────────────────────

interface PricingTier {
  plan: string;
  price: string;
}
interface ManifestInput {
  product: {
    name: string;
    description: string;
    category: string;
    officialSite: string;
    documentation: string;
    github: string;
    changelog: string;
    faq: string;
    benchmarks: string;
    pricing: PricingTier[];
    integrations: string[];
  };
  docs: { hasExamples: boolean; hasApiReference: boolean };
  framework: string;
}

interface DimScore {
  name: string;
  score: number;
  max: number;
  issues: string[];
  lift_potential: number;
}
interface ReadinessResult {
  total: number;
  grade: string;
  dimensions: DimScore[];
}
interface ManifestResult {
  project_id: string;
  readiness: ReadinessResult;
  recommendations: Array<{ title: string; lift_pct: number; priority: string }>;
  estimated_citation_lift: string;
  assets: Record<string, unknown>;
  next_steps: string[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const GRADE_COLOR: Record<string, string> = {
  A: 'var(--signal, #22ff6e)',
  B: '#f4b860',
  C: '#f4b860',
  D: '#f87171',
};

function ScoreBar({ score, max = 100 }: { score: number; max?: number }) {
  const pct = Math.round((score / max) * 100);
  const color = pct >= 85 ? 'var(--signal, #22ff6e)' : pct >= 55 ? '#f4b860' : '#f87171';
  return (
    <div className="flex items-center gap-2">
      <div
        className="flex-1 h-1.5 rounded-full overflow-hidden"
        style={{ background: 'var(--border, #222)' }}
      >
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <span
        className="text-xs tabular-nums w-10 text-right"
        style={{ color: 'var(--muted, #888)' }}
      >
        {score}/{max}
      </span>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [text]);
  return (
    <button
      onClick={copy}
      className="flex items-center gap-1 rounded px-2 py-1 text-xs transition-opacity hover:opacity-70"
      style={{ background: 'var(--surface-raised, #1a1a1a)', color: 'var(--muted, #888)' }}
    >
      {copied ? (
        <CheckCircle2 size={11} style={{ color: 'var(--signal, #22ff6e)' }} />
      ) : (
        <Copy size={11} />
      )}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

function AssetPanel({
  label,
  icon,
  content,
}: {
  label: string;
  icon: React.ReactNode;
  content: unknown;
}) {
  const [open, setOpen] = useState(false);
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  return (
    <div
      className="rounded-xl border overflow-hidden"
      style={{ borderColor: 'var(--border, #222)' }}
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center justify-between w-full px-4 py-3 text-left"
        style={{ background: 'var(--surface, #111)' }}
      >
        <div className="flex items-center gap-2">
          <span style={{ color: 'var(--signal, #22ff6e)' }}>{icon}</span>
          <span className="text-sm font-medium" style={{ color: 'var(--fg, #f0f0f0)' }}>
            {label}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <CopyButton text={text} />
          {open ? (
            <ChevronUp size={14} style={{ color: 'var(--muted, #888)' }} />
          ) : (
            <ChevronDown size={14} style={{ color: 'var(--muted, #888)' }} />
          )}
        </div>
      </button>
      {open && (
        <pre
          className="p-4 text-xs font-mono overflow-auto max-h-64"
          style={{
            background: 'var(--surface-raised, #1a1a1a)',
            color: 'var(--fg-muted, #ccc)',
            borderTop: '1px solid var(--border, #222)',
          }}
        >
          {text}
        </pre>
      )}
    </div>
  );
}

// ── Default form state ────────────────────────────────────────────────────────

const DEFAULT: ManifestInput = {
  product: {
    name: '',
    description: '',
    category: '',
    officialSite: '',
    documentation: '',
    github: '',
    changelog: '',
    faq: '',
    benchmarks: '',
    pricing: [
      { plan: 'Free', price: '$0/mo' },
      { plan: 'Pro', price: '$49/mo' },
    ],
    integrations: [],
  },
  docs: { hasExamples: false, hasApiReference: false },
  framework: '',
};

// ── Component ─────────────────────────────────────────────────────────────────

export default function AnswerSdkPage() {
  usePageMeta({
    title: 'Answer Inclusion SDK · AiVIS.biz Cite Ledger',
    description:
      'Generate AI-optimised entity manifests (llms.txt, entity.json, schema.json) and get citation readiness scores.',
  });

  const [form, setForm] = useState<ManifestInput>(DEFAULT);
  const [integInput, setIntegInput] = useState('');
  const [pricingInput, setPricingInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ManifestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const set = useCallback((path: string, value: unknown) => {
    setForm((prev) => {
      const next = structuredClone(prev) as any;
      const keys = path.split('.');
      let cur = next;
      for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]];
      cur[keys[keys.length - 1]] = value;
      return next;
    });
  }, []);

  const addIntegration = useCallback(() => {
    const v = integInput.trim();
    if (!v) return;
    setForm((prev) => ({
      ...prev,
      product: { ...prev.product, integrations: [...prev.product.integrations, v] },
    }));
    setIntegInput('');
  }, [integInput]);

  const removeIntegration = useCallback((i: number) => {
    setForm((prev) => ({
      ...prev,
      product: {
        ...prev.product,
        integrations: prev.product.integrations.filter((_, idx) => idx !== i),
      },
    }));
  }, []);

  const submit = useCallback(async () => {
    if (!form.product.name) {
      setError('Product name is required.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      // apiFetch resolves /api against API_URL (api.aivis.biz) and attaches the
      // session bearer; a bare relative fetch hit the Pages frontend instead.
      const res = await apiFetch('/api/v1/knowledge-manifest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      // Guard against empty bodies (proxy/204/network) before parsing JSON.
      const text = await res.text();
      let data: any = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }
      }
      if (!res.ok) {
        throw new Error(
          data?.error || `HTTP ${res.status}${text ? `: ${text.slice(0, 120)}` : ''}`
        );
      }
      if (!data) throw new Error('Empty response from server');
      setResult(data as ManifestResult);
    } catch (e: any) {
      setError(e?.message || 'Request failed');
    } finally {
      setLoading(false);
    }
  }, [form]);

  const inp = (label: string, path: string, placeholder = '', type = 'text') => (
    <div className="space-y-1">
      <label className="block text-xs font-medium" style={{ color: 'var(--muted, #888)' }}>
        {label}
      </label>
      <input
        type={type}
        placeholder={placeholder}
        value={(path.split('.').reduce((o: any, k) => o?.[k], form as any) as string) || ''}
        onChange={(e) => set(path, e.target.value)}
        className="w-full rounded-lg px-3 py-2 text-sm outline-none"
        style={{
          background: 'var(--surface-raised, #1a1a1a)',
          border: '1px solid var(--border, #222)',
          color: 'var(--fg, #f0f0f0)',
        }}
      />
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 space-y-8">
      {/* Header */}
      <div className="flex items-start gap-3">
        <div
          className="flex h-10 w-10 items-center justify-center rounded-xl shrink-0"
          style={{ background: 'rgba(34,255,110,0.08)' }}
        >
          <Package size={20} style={{ color: 'var(--signal, #22ff6e)' }} />
        </div>
        <div>
          <h1 className="text-xl font-bold" style={{ color: 'var(--fg, #f0f0f0)' }}>
            Answer Inclusion SDK
          </h1>
          <p className="text-sm" style={{ color: 'var(--muted, #888)' }}>
            Generate AI-optimised entity manifests and get your citation readiness score — AiVIS
            Answer Inclusion Protocol v0.1
          </p>
        </div>
      </div>

      {/* Why it matters */}
      <div
        className="rounded-xl p-4 space-y-3"
        style={{ background: 'rgba(34,255,110,0.05)', border: '1px solid rgba(34,255,110,0.2)' }}
      >
        <h3 className="text-sm font-semibold" style={{ color: 'var(--signal, #22ff6e)' }}>
          Why it matters
        </h3>
        <p className="text-sm leading-relaxed" style={{ color: 'var(--fg-muted, #ccc)' }}>
          This page controls the critical step of generating AI-optimized entity manifests that tell
          AI systems exactly what your product is and how to cite it. Without these structured
          manifests, your entity has zero chance of being discovered or cited by AI models, making
          your entire visibility strategy ineffective.
        </p>
      </div>

      {/* Install strip */}
      <div
        className="flex items-center gap-3 rounded-xl px-4 py-3"
        style={{ background: 'var(--surface, #111)', border: '1px solid var(--border, #222)' }}
      >
        <Code2 size={14} style={{ color: 'var(--signal, #22ff6e)', flexShrink: 0 }} />
        <code className="flex-1 text-xs" style={{ color: 'var(--fg-muted, #ccc)' }}>
          npx @aivisguru/cli check --url https://yoursite.com
        </code>
        <CopyButton text="npx @aivisguru/cli check --url https://yoursite.com" />
      </div>

      {/* Form */}
      <Card className="border" style={{ borderColor: 'var(--border, #222)' }}>
        <CardContent className="p-5 space-y-5">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--fg, #f0f0f0)' }}>
            Product / Entity
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {inp('Product name *', 'product.name', 'My SaaS')}
            {inp('Category', 'product.category', 'Developer Tool')}
            {inp('Official site', 'product.officialSite', 'https://yoursite.com')}
            {inp('Documentation URL', 'product.documentation', 'https://docs.yoursite.com')}
            {inp('GitHub URL', 'product.github', 'https://github.com/you/repo')}
            {inp('Changelog URL', 'product.changelog', 'https://yoursite.com/changelog')}
            {inp('FAQ URL', 'product.faq', 'https://yoursite.com/faq')}
            {inp('Benchmarks URL', 'product.benchmarks', 'https://yoursite.com/benchmarks')}
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium" style={{ color: 'var(--muted, #888)' }}>
              Description (60+ chars)
            </label>
            <textarea
              placeholder="AI developer platform for citation readiness and visibility auditing…"
              value={form.product.description}
              onChange={(e) => set('product.description', e.target.value)}
              rows={3}
              className="w-full rounded-lg px-3 py-2 text-sm outline-none resize-none"
              style={{
                background: 'var(--surface-raised, #1a1a1a)',
                border: '1px solid var(--border, #222)',
                color: 'var(--fg, #f0f0f0)',
              }}
            />
          </div>

          {/* Integrations */}
          <div className="space-y-2">
            <label className="block text-xs font-medium" style={{ color: 'var(--muted, #888)' }}>
              Integrations
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="OpenAI, Supabase, Vercel…"
                value={integInput}
                onChange={(e) => setIntegInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addIntegration())}
                className="flex-1 rounded-lg px-3 py-2 text-sm outline-none"
                style={{
                  background: 'var(--surface-raised, #1a1a1a)',
                  border: '1px solid var(--border, #222)',
                  color: 'var(--fg, #f0f0f0)',
                }}
              />
              <button
                onClick={addIntegration}
                className="rounded-lg px-3 py-2 text-sm font-medium"
                style={{
                  background: 'rgba(34,255,110,0.1)',
                  color: 'var(--signal, #22ff6e)',
                  border: '1px solid rgba(34,255,110,0.2)',
                }}
              >
                Add
              </button>
            </div>
            {form.product.integrations.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {form.product.integrations.map((integ, i) => (
                  <span
                    key={i}
                    className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs"
                    style={{
                      background: 'var(--surface-raised, #1a1a1a)',
                      border: '1px solid var(--border, #222)',
                      color: 'var(--fg-muted, #ccc)',
                    }}
                  >
                    {integ}
                    <button
                      onClick={() => removeIntegration(i)}
                      className="ml-0.5 opacity-50 hover:opacity-100"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Docs flags */}
          <div className="flex gap-4">
            {(
              [
                ['docs.hasExamples', 'Has code examples'],
                ['docs.hasApiReference', 'Has API reference'],
              ] as const
            ).map(([path, label]) => (
              <label key={path} className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(path.split('.').reduce((o: any, k) => o?.[k], form as any))}
                  onChange={(e) => set(path, e.target.checked)}
                  className="h-4 w-4 rounded accent-[#22ff6e]"
                />
                <span className="text-sm" style={{ color: 'var(--fg-muted, #ccc)' }}>
                  {label}
                </span>
              </label>
            ))}
          </div>

          <button
            onClick={submit}
            disabled={loading}
            className="flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
            style={{ background: 'var(--signal, #22ff6e)', color: '#000' }}
          >
            {loading ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
            {loading ? 'Generating…' : 'Generate Manifest'}
          </button>

          {error && (
            <div className="flex items-center gap-2 text-sm" style={{ color: '#f87171' }}>
              <AlertTriangle size={14} />
              {error}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Results */}
      {result && (
        <div className="space-y-5">
          {/* Score card */}
          <Card className="border" style={{ borderColor: 'var(--border, #222)' }}>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--fg, #f0f0f0)' }}>
                  Citation Readiness Score
                </h2>
                <div className="flex items-center gap-2">
                  <span
                    className="text-3xl font-black"
                    style={{ color: GRADE_COLOR[result.readiness.grade] ?? 'var(--fg, #f0f0f0)' }}
                  >
                    {result.readiness.grade}
                  </span>
                  <span className="text-2xl font-bold" style={{ color: 'var(--fg, #f0f0f0)' }}>
                    {result.readiness.total}
                    <span className="text-base font-normal text-[#888]">/100</span>
                  </span>
                </div>
              </div>
              <div className="space-y-3">
                {result.readiness.dimensions.map((d) => (
                  <div key={d.name} className="space-y-1">
                    <div
                      className="flex justify-between text-xs"
                      style={{ color: 'var(--muted, #888)' }}
                    >
                      <span>{d.name}</span>
                    </div>
                    <ScoreBar score={d.score} max={d.max} />
                    {d.issues.map((issue, i) => (
                      <p
                        key={i}
                        className="text-xs flex items-start gap-1.5"
                        style={{ color: '#f4b860' }}
                      >
                        <AlertTriangle size={10} className="shrink-0 mt-0.5" />
                        {issue}
                      </p>
                    ))}
                  </div>
                ))}
              </div>
              {result.estimated_citation_lift && (
                <div
                  className="flex items-center gap-2 pt-2 border-t"
                  style={{ borderColor: 'var(--border, #222)' }}
                >
                  <span className="text-sm" style={{ color: 'var(--muted, #888)' }}>
                    Estimated citation lift if all fixes applied:
                  </span>
                  <span className="text-sm font-bold" style={{ color: 'var(--signal, #22ff6e)' }}>
                    {result.estimated_citation_lift}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Recommendations */}
          {result.recommendations.length > 0 && (
            <Card className="border" style={{ borderColor: 'var(--border, #222)' }}>
              <CardContent className="p-5 space-y-3">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--fg, #f0f0f0)' }}>
                  Fixes (ranked by citation lift)
                </h2>
                {result.recommendations.map((r, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <span
                      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                      style={{
                        background:
                          r.priority === 'high'
                            ? 'rgba(248,113,113,0.12)'
                            : 'rgba(244,184,96,0.12)',
                        color: r.priority === 'high' ? '#f87171' : '#f4b860',
                      }}
                    >
                      {r.priority === 'high' ? 'HIGH' : r.priority === 'medium' ? 'MED' : 'LOW'}
                    </span>
                    <span className="text-sm flex-1" style={{ color: 'var(--fg-muted, #ccc)' }}>
                      {r.title}
                    </span>
                    <span
                      className="shrink-0 text-xs font-semibold"
                      style={{ color: 'var(--signal, #22ff6e)' }}
                    >
                      +{r.lift_pct}%
                    </span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Generated assets */}
          <div className="space-y-2">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--fg, #f0f0f0)' }}>
              Generated Assets
            </h2>
            {Boolean(result.assets['entity.json']) && (
              <AssetPanel
                label="/.ai/entity.json"
                icon={<FileJson size={14} />}
                content={result.assets['entity.json']}
              />
            )}
            {Boolean(result.assets['llms.txt']) && (
              <AssetPanel
                label="/llms.txt"
                icon={<FileText size={14} />}
                content={result.assets['llms.txt'] as string}
              />
            )}
            {Boolean(result.assets['schema.json']) && (
              <AssetPanel
                label="/schema.json (JSON-LD)"
                icon={<Code2 size={14} />}
                content={result.assets['schema.json']}
              />
            )}
            {Boolean(result.assets['ai.json']) && (
              <AssetPanel
                label="/ai.json"
                icon={<FileJson size={14} />}
                content={result.assets['ai.json']}
              />
            )}
          </div>

          {/* Next steps */}
          {result.next_steps?.length > 0 && (
            <Card className="border" style={{ borderColor: 'var(--border, #222)' }}>
              <CardContent className="p-5 space-y-2">
                <h2 className="text-sm font-semibold" style={{ color: 'var(--fg, #f0f0f0)' }}>
                  Next Steps
                </h2>
                {result.next_steps.map((s, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 text-sm"
                    style={{ color: 'var(--fg-muted, #ccc)' }}
                  >
                    <span
                      className="shrink-0 font-semibold"
                      style={{ color: 'var(--signal, #22ff6e)' }}
                    >
                      {i + 1}.
                    </span>
                    {s}
                  </div>
                ))}
                <div className="pt-2 flex gap-3 flex-wrap">
                  <a
                    href="/app/scan"
                    className="flex items-center gap-1.5 text-xs font-medium"
                    style={{ color: 'var(--signal, #22ff6e)' }}
                  >
                    <Zap size={11} /> Run full CITE LEDGER audit
                  </a>
                  <a
                    href="/security/webmcp.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1.5 text-xs"
                    style={{ color: 'var(--muted, #888)' }}
                  >
                    <ExternalLink size={11} /> Security policy
                  </a>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
