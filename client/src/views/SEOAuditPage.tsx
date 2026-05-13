/**
 * SEO Audit Page — Technical SEO validation separate from AI visibility pipeline.
 * Route: /app/seo-audit
 *
 * Runs 12 technical SEO checks on any URL and returns a structured health score.
 * Separate from the AI visibility score — purely deterministic HTTP/HTML signals.
 */

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Info,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Shield,
  Code2,
  FileText,
  Globe,
  Hash,
  Image,
  Tag,
  LayoutTemplate,
  MapPin,
  Lock,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame';
import { apiFetch } from '../utils/api';
import { UrlInputWithPaste } from '../components/ui/UrlInputWithPaste';

// ── Types ────────────────────────────────────────────────────────────────────

interface SeoCheck {
  id: string;
  label: string;
  status: 'pass' | 'fail' | 'warn';
  detail: string;
  impact: 'high' | 'medium' | 'low';
  tier_required: 'observer' | 'starter';
}

interface SeoAuditResult {
  url: string;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  checks: SeoCheck[];
  score_version: string;
  scanned_at: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function normaliseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

const STATUS_ICON: Record<SeoCheck['status'], React.ReactNode> = {
  pass: <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />,
  warn: <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />,
  fail: <XCircle className="w-4 h-4 text-red-400 shrink-0" />,
};

const STATUS_BADGE: Record<SeoCheck['status'], string> = {
  pass: 'bg-green-500/10 text-green-400 border-green-500/20',
  warn: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  fail: 'bg-red-500/10 text-red-400 border-red-500/20',
};

const IMPACT_BADGE: Record<SeoCheck['impact'], string> = {
  high: 'bg-red-500/10 text-red-400 border-red-500/20',
  medium: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  low: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
};

const CHECK_ICON: Record<string, React.ReactNode> = {
  https: <Lock className="w-4 h-4 text-[#f4b860] shrink-0" />,
  title_tag: <Tag className="w-4 h-4 text-[#f4b860] shrink-0" />,
  meta_description: <FileText className="w-4 h-4 text-[#f4b860] shrink-0" />,
  h1_tag: <Hash className="w-4 h-4 text-[#f4b860] shrink-0" />,
  canonical: <MapPin className="w-4 h-4 text-[#f4b860] shrink-0" />,
  viewport: <LayoutTemplate className="w-4 h-4 text-[#f4b860] shrink-0" />,
  robots_txt: <Shield className="w-4 h-4 text-[#f4b860] shrink-0" />,
  sitemap: <Globe className="w-4 h-4 text-[#f4b860] shrink-0" />,
  og_tags: <ExternalLink className="w-4 h-4 text-[#f4b860] shrink-0" />,
  structured_data: <Code2 className="w-4 h-4 text-[#f4b860] shrink-0" />,
  lang_attribute: <Info className="w-4 h-4 text-[#f4b860] shrink-0" />,
  image_alt: <Image className="w-4 h-4 text-[#f4b860] shrink-0" />,
};

function gradeColor(grade: string): string {
  if (grade === 'A') return 'text-green-400';
  if (grade === 'B') return 'text-emerald-400';
  if (grade === 'C') return 'text-amber-400';
  if (grade === 'D') return 'text-orange-400';
  return 'text-red-400';
}

function scoreBgColor(score: number): string {
  if (score >= 85) return 'from-green-500/20 to-green-500/5 border-green-500/30';
  if (score >= 70) return 'from-emerald-500/20 to-emerald-500/5 border-emerald-500/30';
  if (score >= 50) return 'from-amber-500/20 to-amber-500/5 border-amber-500/30';
  return 'from-red-500/20 to-red-500/5 border-red-500/30';
}

// ── Check Card ───────────────────────────────────────────────────────────────

function CheckCard({ check }: { check: SeoCheck }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div
      className={`rounded-[20px] border bg-[#0f0f0f] p-4 transition-all ${
        check.status === 'fail'
          ? 'border-red-500/20'
          : check.status === 'warn'
            ? 'border-amber-500/20'
            : 'border-white/5'
      }`}
    >
      <button
        className="w-full flex items-center gap-3 text-left"
        onClick={() => setExpanded((v) => !v)}
      >
        {CHECK_ICON[check.id] ?? <Info className="w-4 h-4 text-[#f4b860] shrink-0" />}
        <span className="flex-1 font-medium text-sm text-white">{check.label}</span>
        <span
          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase tracking-wide ${IMPACT_BADGE[check.impact]}`}
        >
          {check.impact}
        </span>
        <span
          className={`ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full border uppercase tracking-wide ${STATUS_BADGE[check.status]}`}
        >
          {check.status}
        </span>
        {STATUS_ICON[check.status]}
        {expanded ? (
          <ChevronUp className="w-4 h-4 text-white/30 shrink-0" />
        ) : (
          <ChevronDown className="w-4 h-4 text-white/30 shrink-0" />
        )}
      </button>
      {expanded && (
        <p className="mt-3 text-sm text-[#ffe5c1]/70 leading-relaxed pl-7">{check.detail}</p>
      )}
    </div>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────────

export default function SEOAuditPage() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SeoAuditResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runAudit() {
    const normUrl = normaliseUrl(url);
    if (!normUrl) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await apiFetch(`/api/seo-audit?url=${encodeURIComponent(normUrl)}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({ error: 'Audit failed' }))) as {
          error?: string;
        };
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      setResult((await res.json()) as SeoAuditResult);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Audit failed. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function handleKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') void runAudit();
  }

  // Group checks by status for summary
  const passCount = result?.checks.filter((c) => c.status === 'pass').length ?? 0;
  const warnCount = result?.checks.filter((c) => c.status === 'warn').length ?? 0;
  const failCount = result?.checks.filter((c) => c.status === 'fail').length ?? 0;

  // Sort: fail first, then warn, then pass
  const sortedChecks = result
    ? [...result.checks].sort((a, b) => {
        const order = { fail: 0, warn: 1, pass: 2 };
        return order[a.status] - order[b.status];
      })
    : [];

  return (
    <AppPageFrame
      title="Technical SEO Audit"
      subtitle="12-point technical SEO health check — separate from AI visibility score"
    >
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="mb-8">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#f4b860]/10 border border-[#f4b860]/20 text-[#f4b860] text-xs font-semibold uppercase tracking-wide mb-4">
          <Search className="w-3.5 h-3.5" />
          SEO Audit — Deterministic Checks
        </div>
        <h1 className="text-2xl font-bold text-white mb-2">Technical SEO Health Check</h1>
        <p className="text-[#ffe5c1]/70 text-sm leading-relaxed max-w-2xl">
          Checks 12 technical signals that search engines and AI crawlers use to evaluate page
          quality. This audit runs independently from your AI visibility score — it measures
          structured-data presence, meta completeness, crawler access, and on-page technical
          correctness.
        </p>
      </div>

      {/* ── URL Input ──────────────────────────────────────────────────── */}
      <div className="rounded-[20px] border border-white/5 bg-[#0f0f0f] p-6 mb-6">
        <label className="block text-sm font-medium text-white/70 mb-3">Enter a URL to audit</label>
        <div className="flex gap-3">
          <input
          <UrlInputWithPaste
            wrapperClassName="flex-1"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={handleKey}
            placeholder="https://example.com/page"
            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none focus:border-[#f4b860]/40 focus:ring-1 focus:ring-[#f4b860]/20 transition-all"
            disabled={loading}
          />
          <button
            onClick={() => void runAudit()}
            disabled={loading || !url.trim()}
            className="px-6 py-3 rounded-xl bg-[#f4b860] hover:bg-[#e5a84f] text-black font-semibold text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Scanning…
              </>
            ) : (
              <>
                <Search className="w-4 h-4" />
                Run Audit
              </>
            )}
          </button>
        </div>
        <p className="mt-2 text-xs text-white/30">
          Observer tier: 6 core checks. Starter+ tier: all 12 checks including robots.txt, sitemap,
          structured data, and Open Graph.
        </p>
      </div>

      {/* ── Error ─────────────────────────────────────────────────────── */}
      {error && (
        <div className="rounded-[20px] border border-red-500/20 bg-red-500/5 p-4 mb-6 flex items-start gap-3">
          <XCircle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          <p className="text-sm text-red-300">{error}</p>
        </div>
      )}

      {/* ── Results ───────────────────────────────────────────────────── */}
      {result && (
        <>
          {/* Score card */}
          <div
            className={`rounded-[20px] border bg-gradient-to-br p-6 mb-6 ${scoreBgColor(result.score)}`}
          >
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-white/50 mb-1">
                  Technical SEO Score
                </p>
                <p className="text-[#ffe5c1]/60 text-sm truncate max-w-sm">{result.url}</p>
              </div>
              <div className="text-right">
                <div className="flex items-end gap-3">
                  <span className={`text-5xl font-black ${gradeColor(result.grade)}`}>
                    {result.grade}
                  </span>
                  <span className="text-3xl font-bold text-white pb-1">{result.score}</span>
                </div>
                <p className="text-xs text-white/30 mt-1">
                  {new Date(result.scanned_at).toLocaleString()}
                </p>
              </div>
            </div>

            {/* Summary bar */}
            <div className="flex gap-4 mt-5 pt-4 border-t border-white/5">
              <div className="flex items-center gap-1.5 text-sm">
                <CheckCircle2 className="w-4 h-4 text-green-400" />
                <span className="text-white font-semibold">{passCount}</span>
                <span className="text-white/40">passed</span>
              </div>
              <div className="flex items-center gap-1.5 text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <span className="text-white font-semibold">{warnCount}</span>
                <span className="text-white/40">warnings</span>
              </div>
              <div className="flex items-center gap-1.5 text-sm">
                <XCircle className="w-4 h-4 text-red-400" />
                <span className="text-white font-semibold">{failCount}</span>
                <span className="text-white/40">failed</span>
              </div>
            </div>
          </div>

          {/* Checks list */}
          <div className="mb-6">
            <h2 className="text-sm font-semibold text-white/50 uppercase tracking-wide mb-3">
              Check Results — {result.checks.length} signals
            </h2>
            <div className="space-y-2">
              {sortedChecks.map((check) => (
                <CheckCard key={check.id} check={check} />
              ))}
            </div>
          </div>

          {/* What this is not */}
          <div className="rounded-[20px] border border-white/5 bg-[#0f0f0f] p-5">
            <h3 className="text-sm font-semibold text-[#f4b860] mb-2">
              How this differs from your AI Visibility Score
            </h3>
            <p className="text-sm text-[#ffe5c1]/60 leading-relaxed">
              This Technical SEO audit checks deterministic HTTP and HTML signals — metadata
              presence, schema markup, crawler files, and tag completeness. Your{' '}
              <strong className="text-white">AI Visibility Score</strong> measures whether AI models
              can extract, cite, and reproduce your content in answer contexts. A page can score
              well on technical SEO but still be invisible to AI answer engines if its content lacks
              quotable structure, entity clarity, or sufficient evidence density. Run a full AI
              visibility audit from the{' '}
              <Link to="/app/analyze" className="text-[#f4b860] hover:underline">
                Analyze
              </Link>{' '}
              page to see both dimensions together.
            </p>
          </div>
        </>
      )}

      {/* ── Empty state ────────────────────────────────────────────────── */}
      {!result && !loading && !error && (
        <div className="rounded-[20px] border border-white/5 bg-[#0f0f0f] p-10 text-center">
          <div className="w-12 h-12 rounded-full bg-[#f4b860]/10 flex items-center justify-center mx-auto mb-4">
            <Search className="w-6 h-6 text-[#f4b860]" />
          </div>
          <p className="text-white/50 text-sm">
            Enter a URL above to run a 12-point technical SEO health check.
          </p>
          <p className="text-white/30 text-xs mt-1">
            Checks: HTTPS, title tag, meta description, H1, canonical, viewport, robots.txt,
            sitemap, Open Graph, JSON-LD schema, lang attribute, image alt text.
          </p>
        </div>
      )}
    </AppPageFrame>
  );
}
