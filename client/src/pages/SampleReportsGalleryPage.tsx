import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, Loader2, ShieldCheck } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { API_URL } from '../config.js';
import {
  buildCollectionSchema,
  buildBreadcrumbSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';

const PATH = '/sample-reports';
const TITLE = 'Sample AI Visibility Reports — Real CITE LEDGER Audits';
const DESCRIPTION =
  'Browse real, published AI citation-readiness reports. Each shows a live visibility score, the top finding, and evidence — the same audit you can run on your own site for free.';

const base = (API_URL || '').replace(/\/+$/, '');

interface FeedCard {
  domain: string;
  nasScore: number;
  findingTitle: string;
  findingSlug: string;
  priority: string;
  shareUrl: string;
  auditId: string;
  createdAt: string;
}

function scoreColor(s: number): string {
  if (s >= 70) return '#22ff6e';
  if (s >= 50) return '#f4b860';
  if (s >= 30) return '#ff9b6b';
  return '#ff6b6b';
}

function priorityColor(p: string): string {
  const k = p.toLowerCase();
  if (k.includes('critical')) return 'text-red-400 border-red-500/30 bg-red-500/10';
  if (k.includes('high') || k.includes('priority'))
    return 'text-amber-400 border-amber-500/30 bg-amber-500/10';
  return 'text-sky-400 border-sky-500/30 bg-sky-500/10';
}

/**
 * Public gallery of real, published CITE LEDGER reports. Each card links to the
 * permanent /r/:domain/:findingSlug share page. Surfaces only genuine audits
 * (no fabricated scores). Indexable so brand-name searches can land here.
 */
export default function SampleReportsGalleryPage() {
  const [cards, setCards] = useState<FeedCard[]>([]);
  const [loading, setLoading] = useState(true);

  usePageMeta({
    title: TITLE,
    description: DESCRIPTION,
    path: PATH,
    structuredData: [
      buildCollectionSchema('Sample AI Visibility Reports', DESCRIPTION, PATH),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Sample Reports', path: PATH },
      ]),
      buildSharedProductSchema(),
    ],
  });

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch(`${base}/api/public/r?limit=60`);
        const data = await res.json().catch(() => ({}));
        if (mounted && Array.isArray(data?.items)) setCards(data.items as FeedCard[]);
      } catch {
        /* graceful */
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-[#05070f] text-white">
      <div className="mx-auto max-w-4xl px-4 py-12 sm:py-16">
        <header className="mb-8">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-300/70">
            <ShieldCheck className="h-3.5 w-3.5" /> Real published audits
          </p>
          <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">Sample AI visibility reports</h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/60">
            Every report below is a real CITE LEDGER audit of a live site, published by its owner.
            Each shows a 0-100 citation-readiness score and the top evidence-backed finding — the
            same audit you can run on your own site in under a minute.
          </p>
        </header>

        {loading ? (
          <div className="flex items-center gap-2 text-sm text-white/40">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading published reports…
          </div>
        ) : cards.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-8 text-center">
            <p className="text-sm text-white/50">
              No public reports have been published yet. Run an audit and choose “make public” to be
              the first listed here.
            </p>
            <Link
              to="/scan"
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-2.5 text-sm font-bold text-black hover:opacity-90"
            >
              Run a free audit <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {cards.map((c) => (
              <a
                key={`${c.domain}-${c.findingSlug}`}
                href={`/r/${encodeURIComponent(c.domain)}/${encodeURIComponent(c.findingSlug)}`}
                className="group rounded-2xl border border-white/10 bg-[#0d1321] p-5 transition-colors hover:border-white/20"
              >
                <div className="flex items-start justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-sm text-white/80">{c.domain}</p>
                    <p className="mt-0.5 text-[11px] text-white/35">
                      {new Date(c.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span
                      className="text-2xl font-extrabold tabular-nums"
                      style={{ color: scoreColor(c.nasScore) }}
                    >
                      {c.nasScore}
                    </span>
                    <span className="text-xs text-white/30">/100</span>
                  </div>
                </div>
                <div className="mt-3">
                  <span
                    className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold border ${priorityColor(c.priority)}`}
                  >
                    {c.priority}
                  </span>
                  <p className="mt-1.5 text-sm text-white/70 line-clamp-2">{c.findingTitle}</p>
                </div>
                <span className="mt-3 inline-flex items-center gap-1 text-xs text-cyan-300/70 group-hover:text-cyan-200">
                  View full report <ExternalLink className="h-3 w-3" />
                </span>
              </a>
            ))}
          </div>
        )}

        <div className="mt-10 rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.06] p-6 text-center">
          <h2 className="text-lg font-bold">Run your own audit</h2>
          <p className="mt-1 text-sm text-white/60">
            Free visibility score and all ten scoring family grades — publish it here to earn a
            backlink.
          </p>
          <Link
            to="/scan"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black hover:opacity-90"
          >
            Run a free audit <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
