/**
 * QueryPage - Deterministic query-driven visibility node
 *
 * Each /query/{slug} renders:
 * - Metadata with unique canonical URL
 * - Cite-ledger injection for external AI/crawler access
 * - Immediate cached insight
 * - Scan CTA (optional auto-trigger)
 * - Schema injection
 * - Related query linking
 */

import { useParams, useNavigate } from 'react-router-dom';
import { useEffect, useState, useMemo } from 'react';
import { getPrecomputedCache, getRelatedQueries, mapQueryToScanIntent } from '../lib/queryCache.js';
import { useQueryPageMetadata } from '../hooks/usePageMetadata.js';
import queriesData from '../generated/queries.json';
import {
  generateCiteLedgerMeta,
  generateScoresFromAudit,
  extractCitationsFromAudit,
  extractEntitiesFromAudit,
} from '../lib/citeLedgerMeta.js';
import type { PrecomputedCache } from '../lib/queryCache.js';
import type { CiteLedgerMeta } from '../lib/citeLedgerMeta.js';
import { UrlInputWithPaste } from '../components/ui/UrlInputWithPaste.js';

interface QueryPageProps {
  onScanTrigger?: (slug: string, url: string) => void;
}

type QueryNode = {
  slug: string;
  rawText: string;
  normalizedText: string;
  canonical: string;
  intent: string;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  rationale: string;
  brandScoped: boolean;
  source: 'core_product_seed' | 'public_gsc_seed' | 'entity_identity';
  dataset: 'public_marketing';
};

const QUERY_NODES = queriesData as QueryNode[];

function toTitleCase(input: string): string {
  return input
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function fallbackInsights(intent: string): string[] {
  return [
    `This page targets the intent: "${intent}".`,
    'AI citation visibility depends on crawl access, extraction clarity, and brand integrity signals.',
    'Most missing citations come from structure and entity clarity issues, not content quality alone.',
    'A focused scan shows the exact blockers reducing your citation probability.',
  ];
}

export default function QueryPage({ onScanTrigger }: QueryPageProps) {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [cache, setCache] = useState<PrecomputedCache | null>(null);
  const [queryNode, setQueryNode] = useState<QueryNode | null>(null);
  const [related, setRelated] = useState<string[]>([]);
  const [userUrl, setUserUrl] = useState('');
  const [showScanForm, setShowScanForm] = useState(false);

  useEffect(() => {
    const node = QUERY_NODES.find((q) => q.slug === slug) || null;
    setQueryNode(node);

    const data = getPrecomputedCache(slug);
    setCache(data);
    setRelated(getRelatedQueries(slug));

    if (!data && !node) {
      // 404 - query not found
      navigate('/query');
    }
  }, [slug, navigate]);

  const pageModel = useMemo(() => {
    if (cache) {
      return {
        title: cache.title.replace(' | AiVIS', ''),
        description: cache.description,
        insights: cache.insights,
        recommendedChecks: cache.recommendedChecks,
        expectedScore: cache.expectedScore,
      };
    }

    if (!queryNode) return null;

    return {
      title: toTitleCase(queryNode.intent),
      description: `Run a focused AI visibility audit for "${queryNode.intent}" and get exact fixes for citation blockers.`,
      insights: fallbackInsights(queryNode.intent),
      recommendedChecks: [
        'Crawler access and robots directives',
        'Entity clarity and structured data coverage',
        'Heading and answer-block extractability',
        'Citation and brand integrity readiness',
      ],
      expectedScore: { min: 25, typical: 64, max: 95 },
    };
  }, [cache, queryNode]);

  // Generate cite-ledger metadata (machine-readable evidence graph)
  const citeLedgerMeta: CiteLedgerMeta | undefined = useMemo(() => {
    if (!cache) return undefined;

    // Generate scores from cache (would be from actual audit in production)
    const scores = generateScoresFromAudit({
      category_grades: {
        'Schema & Structured Data': cache.expectedScore.typical > 60 ? 'B' : 'C',
        'Entity & Heading Signals': cache.expectedScore.typical > 55 ? 'B' : 'C',
        'Authority & E-E-A-T': cache.expectedScore.typical > 65 ? 'A' : 'B',
        'Crawlability & Bot Access': cache.expectedScore.typical > 50 ? 'B' : 'C',
        'Content Depth': cache.expectedScore.typical > 60 ? 'B' : 'C',
      },
      visibility_score: cache.expectedScore.typical,
    });

    // Extract audit findings (would be from real audit response)
    const citations = extractCitationsFromAudit({
      url: `https://aivis.biz/query/${slug}`,
      findings: cache.insights?.map((insight, idx) => ({
        evidence_id: `query-${slug}-insight-${idx}`,
        element_type: 'insight',
        confidence: 85,
        extract_ready: true,
      })),
    });

    const entities = extractEntitiesFromAudit({
      entities: [
        {
          id: 'aivis-query-page',
          name: 'AiVIS Cite Ledger Query Page',
          type: 'SoftwareApplication',
          clarity_score: 90,
          mention_count: 1,
        },
      ],
    });

    return generateCiteLedgerMeta({
      page: `https://aivis.biz/query/${slug}`,
      citations,
      entities,
      scores,
      auditChain: undefined, // Would be populated from server-side ledger service
    });
  }, [cache, slug]);

  // Set page metadata with cite-ledger injection
  useQueryPageMetadata(
    slug,
    pageModel?.title || 'Query | AiVIS Cite Ledger',
    pageModel?.description || 'AiVIS Cite Ledger Query Analysis',
    undefined,
    citeLedgerMeta
  );

  if (!pageModel) return null;

  const scanIntent = mapQueryToScanIntent(slug, queryNode?.rawText);

  const handleTriggerScan = async () => {
    const url = (userUrl || '').trim();
    if (!url) {
      alert('Please enter a URL');
      return;
    }

    onScanTrigger?.(slug, url);
  };

  // Structured data for index (JSON-LD schema validation compliant)
  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    name: pageModel.title,
    description: pageModel.description,
    about: {
      '@type': 'Thing',
      name: slug.replace(/-/g, ' '),
    },
    mainEntity: {
      '@type': 'SoftwareApplication',
      name: 'AiVIS Query',
      applicationCategory: 'UtilitiesApplication',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'USD',
      },
    },
    dateModified: new Date().toISOString(),
  };

  return (
    <div className="min-h-screen bg-slate-900 text-white">
      {/* Hero */}
      <div className="px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-4xl sm:text-5xl font-bold text-white mb-4">{pageModel.title}</h1>
          <p className="text-lg text-slate-300 mb-8">{pageModel.description}</p>

          {queryNode?.source === 'public_gsc_seed' ? (
            <p className="mb-6 inline-flex items-center rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-[0.08em] text-cyan-200">
              real user search intent
            </p>
          ) : null}

          {/* CTA Button */}
          <button
            onClick={() => setShowScanForm(!showScanForm)}
            className="inline-flex items-center px-6 py-3 rounded-lg font-semibold transition-all bg-gradient-to-r from-purple-500 to-pink-500 text-white hover:shadow-lg hover:shadow-purple-500/50"
          >
            {scanIntent.autoTrigger ? 'Run Audit' : 'Check Your Site'}
            <span className="ml-2">→</span>
          </button>
        </div>
      </div>

      {/* Scan Form (conditional) */}
      {showScanForm && (
        <div className="px-4 sm:px-6 lg:px-8 py-8 bg-slate-800/50 border-t border-b border-slate-700">
          <div className="max-w-2xl mx-auto">
            <div className="flex gap-2">
              <UrlInputWithPaste
                wrapperClassName="flex-1"
                placeholder="https://yoursite.com"
                value={userUrl}
                onChange={(e) => setUserUrl(e.target.value)}
                className="w-full px-4 py-2 rounded bg-slate-700 text-white placeholder-slate-400 border border-slate-600 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
              <button
                onClick={handleTriggerScan}
                className="px-6 py-2 rounded font-semibold bg-purple-600 text-white hover:bg-purple-700 transition-colors"
              >
                Test
              </button>
            </div>
            <p className="text-sm text-slate-400 mt-2">
              We'll analyze your site for this exact question and provide a detailed report.
            </p>
          </div>
        </div>
      )}

      {/* Insights Section */}
      <div className="px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl font-bold text-white mb-6">Key Insights</h2>
          <div className="grid gap-4">
            {pageModel.insights.map((insight, idx) => (
              <div key={idx} className="p-4 rounded-lg bg-slate-800 border border-slate-700">
                <p className="text-slate-100">{insight}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Expected Score Range */}
      <div className="px-4 sm:px-6 lg:px-8 py-12 bg-slate-800/50">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl font-bold text-white mb-6">Typical Score Distribution</h2>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="p-6 rounded-lg bg-slate-700 border border-slate-600">
              <p className="text-slate-400 text-sm">Minimum</p>
              <p className="text-3xl font-bold text-blue-400">{pageModel.expectedScore.min}</p>
            </div>
            <div className="p-6 rounded-lg bg-slate-700 border border-slate-600">
              <p className="text-slate-400 text-sm">Typical Site</p>
              <p className="text-3xl font-bold text-purple-400">
                {pageModel.expectedScore.typical}
              </p>
            </div>
            <div className="p-6 rounded-lg bg-slate-700 border border-slate-600">
              <p className="text-slate-400 text-sm">Maximum</p>
              <p className="text-3xl font-bold text-green-400">{pageModel.expectedScore.max}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Recommended Checks */}
      <div className="px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl font-bold text-white mb-6">What We'll Check</h2>
          <ul className="grid sm:grid-cols-2 gap-3">
            {pageModel.recommendedChecks.map((check, idx) => (
              <li key={idx} className="flex items-start">
                <span className="text-purple-400 mr-3">✓</span>
                <span className="text-slate-100">{check}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Related Queries */}
      {related.length > 0 && (
        <div className="px-4 sm:px-6 lg:px-8 py-12 bg-slate-800/50 border-t border-slate-700">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold text-white mb-6">Related Topics</h2>
            <div className="flex flex-wrap gap-3">
              {related.map((q) => (
                <a
                  key={q}
                  href={`/query/${q}`}
                  className="px-4 py-2 rounded-lg bg-slate-700 text-slate-100 hover:bg-slate-600 transition-colors text-sm"
                >
                  {q.replace(/-/g, ' ')}
                </a>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* CTA Footer */}
      <div className="px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-2xl font-bold text-white mb-4">Ready to Improve?</h2>
          <p className="text-slate-300 mb-6">
            Get a complete visibility audit and actionable recommendations.
          </p>
          <button
            onClick={() => setShowScanForm(true)}
            className="inline-flex items-center px-8 py-3 rounded-lg font-semibold bg-gradient-to-r from-purple-500 to-pink-500 text-white hover:shadow-lg hover:shadow-purple-500/50 transition-all"
          >
            Run This Audit Now →
          </button>
        </div>
      </div>
    </div>
  );
}
