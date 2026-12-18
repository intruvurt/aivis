import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ExternalLink,
  FileText,
  Home,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { AnalysisResponse } from '@aivis/shared-types';
import { CANONICAL_DIMENSION_META } from '@aivis/shared-types';

import { API_URL } from '../config.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { toSafeHref } from '../utils/safeHref.js';
import ShareButtons from '../components/ShareButtons.js';
import AuditReportCard from '../components/AuditReportCard.js';
import { RecommendationList } from '../components/RecommendationList.js';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard.js';
import TextSummaryView from '../components/TextSummaryView.js';
import SyntheticResultBanner from '../components/SyntheticResultBanner.js';
import EntityProfilePanel from '../components/EntityProfilePanel.js';
import { LiveProbePanel, ScrapedHeadingsPanel } from '../components/AuditEvidencePanels.js';
import ScoringCoverageNote, { type ScoringCoverageInput } from '../components/scoring/ScoringCoverageNote';

interface PublicAuditResponse {
  id: string;
  url: string;
  visibility_score: number;
  created_at: string;
  result: AnalysisResponse;
  is_public_share: true;
  redacted?: boolean;
  redaction_note?: string | null;
  analysis_tier?: string;
  analysis_tier_display?: string;
}

type PublicAuditState =
  | 'loading'
  | 'audit_found'
  | 'audit_unavailable'
  | 'audit_private'
  | 'audit_processing'
  | 'audit_missing_evidence_chain';

type EvidenceTeaserItem = {
  evidence_id: string;
  status: string;
  title: string;
  preview_excerpt?: string;
  trace_locked?: boolean;
};

function hasTimeoutWarning(warning: string): boolean {
  return /timed?\s*out|timeout|deterministic[-\s]?fallback/i.test(String(warning || ''));
}

function isBenchmarkEligibleAudit(result: AnalysisResponse | null | undefined): boolean {
  const integrity = result?.analysis_integrity;
  if (!integrity || integrity.mode !== 'live') return false;
  if (typeof integrity.fallback_mode === 'string' && hasTimeoutWarning(integrity.fallback_mode)) {
    return false;
  }
  return !(integrity.warnings || []).some(hasTimeoutWarning);
}

function slugifyEntity(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 96);
}

function deriveEntitySlug(targetUrl: string): string {
  try {
    const parsed = new URL(/^https?:\/\//i.test(targetUrl) ? targetUrl : `https://${targetUrl}`);
    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const parts = hostname.split('.').filter(Boolean);
    const base = parts.length >= 2 ? parts[parts.length - 2] : hostname;
    return slugifyEntity(base || hostname || 'entity');
  } catch {
    return 'entity';
  }
}

function buildPublicReportOgImageUrl(domain: string, score: number, shareId: string): string {
  const normalizedScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const query = new URLSearchParams({
    domain,
    score: String(normalizedScore),
    token: shareId,
  });
  return `https://api.aivis.biz/api/public/audits/og-image?${query.toString()}`;
}

export default function PublicReportPage() {
  const { shareId, entitySlug } = useParams<{ shareId: string; entitySlug?: string }>();
  const location = useLocation();
  const isAuditRoute = location.pathname.startsWith('/audits/');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [audit, setAudit] = useState<PublicAuditResponse | null>(null);
  const [leadEmail, setLeadEmail] = useState('');
  const [leadCaptured, setLeadCaptured] = useState(false);
  const [softGateOpen, setSoftGateOpen] = useState(false);
  const [selectedEvidence, setSelectedEvidence] = useState<EvidenceTeaserItem | null>(null);
  const [lastStatusCode, setLastStatusCode] = useState<number | null>(null);
  const [payloadIncomplete, setPayloadIncomplete] = useState(false);
  const [showOnlyNonAivis, setShowOnlyNonAivis] = useState(false);

  const resolvedEntitySlug = useMemo(() => {
    if (entitySlug) return entitySlug;
    if (audit?.url) return deriveEntitySlug(audit.url);
    return null;
  }, [audit?.url, entitySlug]);

  const pageMeta = useMemo(() => {
    const basePath = shareId
      ? isAuditRoute
        ? location.pathname
        : entitySlug
          ? `/entity/${entitySlug}/audit/${shareId}`
          : `/reports/public/${shareId}`
      : '/reports/public';
    if (audit) {
      let domain: string;
      try {
        domain = new URL(audit.url).hostname;
      } catch {
        domain = audit.url;
      }

      const pageUrl = `https://aivis.biz${basePath}`;
      const reviewId = `${pageUrl}#review`;
      const benchmarkEligible = isBenchmarkEligibleAudit(audit.result);

      const structuredData: Record<string, unknown>[] = [
        {
          '@context': 'https://schema.org',
          '@type': 'WebPage',
          '@id': `${pageUrl}#webpage`,
          name: `AI Visibility Audit: ${domain}`,
          description: benchmarkEligible
            ? `Evidence-backed AI visibility audit dataset snapshot for ${domain}, scored ${audit.visibility_score}/100 and eligible for benchmark or case-study citation.`
            : `Evidence-backed AI visibility audit for ${domain}, scored ${audit.visibility_score}/100.`,
          url: pageUrl,
          datePublished: audit.created_at,
          publisher: {
            '@type': 'Organization',
            name: 'AiVIS Cite Ledger',
            url: 'https://aivis.biz',
          },
          mainEntity: { '@id': reviewId },
        },
        {
          '@type': 'Review',
          '@id': reviewId,
          reviewBody: `AI Visibility audit for ${domain}, scored ${audit.visibility_score} out of 100.`,
          author: { '@type': 'Organization', name: 'AiVIS Cite Ledger' },
          itemReviewed: { '@type': 'WebSite', url: audit.url, name: domain },
          reviewRating: {
            '@type': 'Rating',
            ratingValue: audit.visibility_score,
            bestRating: 100,
            worstRating: 0,
          },
        },
      ];

      if (benchmarkEligible) {
        structuredData.push(
          {
            '@context': 'https://schema.org',
            '@type': 'Dataset',
            '@id': `${pageUrl}#dataset`,
            name: `AiVIS Cite Ledger Audit Dataset Snapshot: ${domain}`,
            description:
              'Evidence-backed public audit snapshot with benchmark framing, case-study context, and citation-readiness signals from a completed live audit.',
            url: pageUrl,
            creator: {
              '@type': 'Organization',
              name: 'AiVIS Cite Ledger',
              url: 'https://aivis.biz',
            },
            publisher: {
              '@type': 'Organization',
              name: 'AiVIS Cite Ledger',
              url: 'https://aivis.biz',
            },
            dateModified: audit.created_at,
            isAccessibleForFree: true,
            measurementMethod:
              'Completed live AiVIS Cite Ledger audit using BRAG validation, platform query execution, and evidence-linked score derivation.',
            variableMeasured: [
              'AI visibility score',
              'Platform citation readiness scores',
              'BRAG validation deductions',
              'Recommendation evidence coverage',
            ],
            includedInDataCatalog: {
              '@type': 'DataCatalog',
              name: 'AiVIS Cite Ledger Public Audit Share Feed',
              url: 'https://aivis.biz/share/audits',
            },
          },
          {
            '@context': 'https://schema.org',
            '@type': 'CreativeWork',
            '@id': `${pageUrl}#case-study`,
            name: `AI Visibility Case Study Snapshot: ${domain}`,
            url: pageUrl,
            datePublished: audit.created_at,
            creator: {
              '@type': 'Organization',
              name: 'AiVIS Cite Ledger',
              url: 'https://aivis.biz',
            },
            about: audit.url,
            keywords: ['ai visibility', 'audit dataset', 'benchmark', 'case study', 'evidence'],
            isBasedOn: { '@id': reviewId },
          }
        );
      }

      return {
        title: `Report: ${domain} - Score ${audit.visibility_score}`,
        description: benchmarkEligible
          ? `Evidence-backed AI visibility audit for ${domain} - scored ${audit.visibility_score}/100 and published as a benchmark-ready public snapshot on ${new Date(audit.created_at).toLocaleDateString()}.`
          : `AI Visibility audit for ${domain} - scored ${audit.visibility_score}/100 on ${new Date(audit.created_at).toLocaleDateString()}.`,
        path: basePath,
        ogTitle: `AI Visibility Report: ${domain} - ${audit.visibility_score}/100`,
        ogDescription: benchmarkEligible
          ? `Evidence-backed audit dataset snapshot for ${domain}, generated by AiVIS Cite Ledger.`
          : `Evidence-backed AI visibility audit for ${domain}, generated by AiVIS Cite Ledger.`,
        ogImage: buildPublicReportOgImageUrl(domain, audit.visibility_score, shareId || audit.id),
        shareImageAlt: `${domain} AiVIS Cite Ledger visibility score ${audit.visibility_score} out of 100`,
        ogType: 'article' as const,
        structuredData,
      };
    }
    return {
      title: 'Shared Report',
      description:
        'View a shared historical AI visibility audit report generated by AiVIS Cite Ledger.',
      path: basePath,
      ogTitle: 'Shared AI Visibility Report',
    };
  }, [audit, entitySlug, shareId, isAuditRoute, location.pathname]);

  usePageMeta(pageMeta);

  useEffect(() => {
    if (!shareId) {
      setError('Missing report token');
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    (async () => {
      try {
        setLoading(true);
        setError(null);
        setLastStatusCode(null);
        setPayloadIncomplete(false);

        // UUID-pattern IDs (from /audits/:id share links) use the by-id endpoint;
        // opaque tokens (JWT share links) use the token endpoint.
        const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
        const isDirectId = uuidRe.test(shareId);
        const tokenPath = isDirectId
          ? `/api/public/audits/id/${encodeURIComponent(shareId)}`
          : `/api/public/audits/${encodeURIComponent(shareId)}`;
        // API origin first: aivis.biz does not proxy /api, so the relative path 404s.
        const candidates = [`${API_URL}${tokenPath}`, tokenPath].filter(
          (value, index, arr) => arr.indexOf(value) === index
        );

        let lastError = 'Failed to load shared report';
        let seenPayloadIncomplete = false;
        let seenStatusCode: number | null = null;
        for (const endpoint of candidates) {
          const res = await fetch(endpoint, { signal: controller.signal });
          const contentType = String(res.headers.get('content-type') || '').toLowerCase();
          if (!res.ok) {
            seenStatusCode = res.status;
            if (contentType.includes('application/json')) {
              const payload = await res.json().catch(() => ({}));
              lastError = payload?.error || `Could not load shared report (${res.status})`;
            } else {
              lastError = `Could not load shared report (${res.status})`;
            }
            continue;
          }

          if (!contentType.includes('application/json')) {
            lastError = 'Shared report endpoint returned non-JSON content';
            continue;
          }

          const data = (await res.json()) as PublicAuditResponse;
          if (data?.result) {
            setLastStatusCode(200);
            setAudit(data);
            return;
          }
          seenPayloadIncomplete = true;
          lastError = 'Shared report payload was incomplete (missing evidence chain)';
        }

        setLastStatusCode(seenStatusCode);
        setPayloadIncomplete(seenPayloadIncomplete);
        throw new Error(lastError);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'Failed to load shared report');
      } finally {
        setLoading(false);
      }
    })();

    return () => controller.abort();
  }, [shareId]);

  // Answer presence and the live AI probe finish after the audit is shared.
  // Re-fetch the report until both settle (~3 minutes max) so it updates itself.
  const liveChecksPending =
    audit?.result?.answer_presence_status === 'pending' ||
    audit?.result?.citation_measurement_status === 'running';
  const livePolls = useRef(0);
  useEffect(() => {
    if (!shareId || !liveChecksPending || livePolls.current >= 30) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const path = uuidRe.test(shareId)
      ? `/api/public/audits/id/${encodeURIComponent(shareId)}`
      : `/api/public/audits/${encodeURIComponent(shareId)}`;
    const tick = async () => {
      livePolls.current += 1;
      try {
        // Query param keeps edge caches from serving the pending copy again.
        const res = await fetch(`${API_URL}${path}?live=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as PublicAuditResponse;
          if (cancelled) return;
          if (data?.result) {
            setAudit(data);
            return; // the effect re-runs if still pending
          }
        }
      } catch {
        /* keep polling */
      }
      if (!cancelled && livePolls.current < 30) timer = setTimeout(tick, 8000);
    };
    timer = setTimeout(tick, 8000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [shareId, liveChecksPending, audit]);

  const reportResult = useMemo(() => audit?.result ?? null, [audit]);
  const publicAuditState = useMemo<PublicAuditState>(() => {
    if (loading) return 'loading';
    if (audit && reportResult) return 'audit_found';

    const message = String(error || '').toLowerCase();
    if (
      payloadIncomplete ||
      /missing evidence chain|payload was incomplete|incomplete/i.test(message)
    ) {
      return 'audit_missing_evidence_chain';
    }
    if (
      lastStatusCode === 401 ||
      lastStatusCode === 403 ||
      /private|expired public report token|invalid public report token|invalid or expired public report token/i.test(
        message
      )
    ) {
      return 'audit_private';
    }
    if (
      lastStatusCode === 202 ||
      lastStatusCode === 423 ||
      lastStatusCode === 425 ||
      lastStatusCode === 429 ||
      /processing|in progress|pending|not published yet/i.test(message)
    ) {
      return 'audit_processing';
    }
    return 'audit_unavailable';
  }, [loading, audit, reportResult, payloadIncomplete, error, lastStatusCode]);
  const evidenceTeaser = useMemo<EvidenceTeaserItem[]>(() => {
    const raw = (reportResult as any)?.evidence_teaser;
    return Array.isArray(raw) ? raw : [];
  }, [reportResult]);
  const topBlocker = useMemo(
    () =>
      reportResult?.recommendations && reportResult.recommendations.length > 0
        ? reportResult.recommendations[0]?.title
        : null,
    [reportResult]
  );

  // Platform citation readiness average
  const platformScores = useMemo(() => {
    const ps = reportResult?.ai_platform_scores;
    if (!ps) return null;
    const scores = [
      typeof ps.chatgpt === 'number' && ps.chatgpt >= 0 ? ps.chatgpt : null,
      typeof ps.perplexity === 'number' && ps.perplexity >= 0 ? ps.perplexity : null,
      typeof ps.google_ai === 'number' && ps.google_ai >= 0 ? ps.google_ai : null,
      typeof ps.claude === 'number' && ps.claude >= 0 ? ps.claude : null,
    ];
    const present = scores.filter((s): s is number => s !== null);
    const average =
      present.length > 0 ? Math.round(present.reduce((a, b) => a + b, 0) / present.length) : null;
    return {
      chatgpt: ps.chatgpt,
      perplexity: ps.perplexity,
      google_ai: ps.google_ai,
      claude: ps.claude,
      average,
    };
  }, [reportResult]);

  // Category grade average (what the module cards show)
  const categoryAvg = useMemo(() => {
    const grades = reportResult?.category_grades;
    if (!Array.isArray(grades) || grades.length === 0) return null;
    const sum = grades.reduce((acc, g) => acc + (g.score ?? 0), 0);
    return Math.round(sum / grades.length);
  }, [reportResult]);

  // Delta between module display average and actual final score
  const scoreDelta = useMemo(() => {
    if (categoryAvg == null || !audit) return null;
    return categoryAvg - audit.visibility_score;
  }, [categoryAvg, audit]);

  // Top BRAG blocker title (highest severity finding)
  const topBragBlocker = useMemo(() => {
    const findings = reportResult?.brag_validation?.findings;
    if (!Array.isArray(findings) || findings.length === 0) return null;
    const severityOrder = ['critical', 'high', 'medium', 'low', 'info'];
    const sorted = [...findings].sort(
      (a, b) => severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity)
    );
    return sorted[0] ?? null;
  }, [reportResult]);

  // BRAG deduction breakdown, maps severity → points
  const BRAG_SEVERITY_WEIGHTS: Record<string, number> = {
    critical: 15,
    high: 8,
    medium: 4,
    low: 1.5,
    info: 0,
  };

  const bragDeductions = useMemo(() => {
    const findings = reportResult?.brag_validation?.findings;
    if (!Array.isArray(findings) || findings.length === 0) return null;
    const rows = findings
      .filter((f) => (BRAG_SEVERITY_WEIGHTS[f.severity] ?? 0) > 0)
      .map((f) => ({
        title: f.title,
        severity: f.severity,
        points: BRAG_SEVERITY_WEIGHTS[f.severity] ?? 0,
        is_hard_blocker: f.is_hard_blocker,
      }))
      .sort((a, b) => b.points - a.points);
    const totalDeducted = rows.reduce((s, r) => s + r.points, 0);
    return { rows, totalDeducted };
  }, [reportResult]);

  // Deterministic fallback mode detection
  const isDeterministicFallback =
    reportResult?.analysis_integrity?.mode === 'deterministic-fallback';
  const integrityWarnings = reportResult?.analysis_integrity?.warnings ?? [];
  const analysisMode = reportResult?.analysis_integrity?.mode ?? null;
  const benchmarkEligible = useMemo(() => isBenchmarkEligibleAudit(reportResult), [reportResult]);
  const scoringFamilyDiagnostics = useMemo(() => {
    // Canonical avs-v3 dimension metadata from shared-types.
    // The actual per-dimension scores come from category_grades / domain_intelligence,
    // not from this label mapping. This array defines the 10 canonical families.
    return CANONICAL_DIMENSION_META.map((meta) => ({
      label: meta.label,
      value: (() => {
        const grades = Array.isArray(reportResult?.category_grades)
          ? reportResult.category_grades
          : [];
        const clampScore = (n: unknown): number | null =>
          typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : null;
        // Audits write category_grades with the canonical avs-v3 labels (see
        // promptRegistry REQUIRED_CATEGORY_LABELS); `category` is optional and
        // usually absent. Matching only on `category` left all ten cells "—"
        // on public reports (appscout.co, 16 Dec 2026).
        const exact = grades.find(
          (grade) =>
            String(grade.category || '') === meta.key ||
            String(grade.label || '')
              .trim()
              .toLowerCase() === meta.label.toLowerCase()
        );
        const exactScore = clampScore(exact?.score);
        if (exactScore !== null) return exactScore;
        const findGrade = (matcher: RegExp): number | null => {
          const hit = grades.find((grade) =>
            matcher.test(String(grade.category || grade.label || ''))
          );
          return clampScore(hit?.score);
        };
        // Older audits: map canonical dimension keys to the closest grade matcher.
        const key = meta.key;
        if (key === 'schema_structured_data') {
          return findGrade(/retrieval|authority|crawl|index|access/i) ?? null;
        }
        if (key === 'entity_heading_signals') {
          const det = Number(
            (reportResult as { domain_intelligence?: { entity_clarity_score?: number } })
              ?.domain_intelligence?.entity_clarity_score
          );
          if (Number.isFinite(det) && det > 0) return Math.max(0, Math.min(100, det));
          return findGrade(/entity|identity|consistency|disambiguation/i) ?? null;
        }
        if (key === 'authority_eeat') {
          return findGrade(/authority|eeat|trust/i) ?? null;
        }
        if (key === 'meta_tags_open_graph') {
          return findGrade(/meta|open.?graph|social/i) ?? null;
        }
        if (key === 'content_depth') {
          return findGrade(/semantic|content|summary|compression|readability/i) ?? null;
        }
        if (key === 'crawlability_bot_access') {
          return findGrade(/retrieval|authority|crawl|index|access/i) ?? null;
        }
        if (key === 'renderability_page_speed') {
          return findGrade(/render|speed|performance/i) ?? null;
        }
        if (key === 'citation_signal_quality') {
          return findGrade(/citation|reference|proof|trust/i) ?? null;
        }
        if (key === 'indexability_link_graph') {
          return findGrade(/stability|consistency|interpretation|drift|citation/i) ?? null;
        }
        if (key === 'security_trust_signals') {
          return findGrade(/security|trust|https|contact/i) ?? null;
        }
        return null;
      })(),
    }));
  }, [audit?.visibility_score, reportResult?.category_grades]);

  // Grounded, value-bearing findings derived from the page's ACTUAL scraped
  // evidence (deterministic, target-specific). Present on new audits.
  const groundedFindings = useMemo(() => {
    const di = (
      reportResult as {
        domain_intelligence?: {
          grounded_findings?: Array<{
            dimensionLabel?: string;
            status?: string;
            statement?: string;
          }>;
        };
      }
    )?.domain_intelligence;
    return Array.isArray(di?.grounded_findings)
      ? di!.grounded_findings!.filter((f) => typeof f?.statement === 'string')
      : [];
  }, [reportResult]);
  const groundedSummaryRaw = useMemo(() => {
    const di = (reportResult as { domain_intelligence?: { grounded_summary?: string } })
      ?.domain_intelligence;
    return typeof di?.grounded_summary === 'string' ? di.grounded_summary : null;
  }, [reportResult]);

  // The findings list comes from page-level evidence checks, while the score
  // tiles above come from the category scores. They were coloured separately,
  // so a dimension could show 29/100 next to a green "passes 3 of 3 checks"
  // dot, or 63/100 next to "exposes no signals" (aivis.biz, 18 Dec 2026).
  // Colour each finding and count "needs work" from the same score the tile
  // shows; the evidence sentence stays as the explanation.
  const scoreByDimensionLabel = useMemo(() => {
    const map = new Map<string, number>();
    for (const metric of scoringFamilyDiagnostics) {
      if (typeof metric.value === 'number') map.set(metric.label.toLowerCase(), metric.value);
    }
    return map;
  }, [scoringFamilyDiagnostics]);

  const findingsWithScores = useMemo(
    () =>
      groundedFindings.map((f) => {
        const score = scoreByDimensionLabel.get(
          String(f.dimensionLabel || '')
            .trim()
            .toLowerCase()
        );
        const band: 'good' | 'partial' | 'weak' =
          typeof score === 'number'
            ? score >= 70
              ? 'good'
              : score >= 50
                ? 'partial'
                : 'weak'
            : f.status === 'missing'
              ? 'weak'
              : f.status === 'partial'
                ? 'partial'
                : 'good';
        let statement = String(f.statement || '');
        // "No signals" is wrong when the audit did score the dimension.
        if (typeof score === 'number' && /exposes no signals for this dimension/i.test(statement)) {
          statement = statement.replace(
            /exposes no signals for this dimension/i,
            'has no page-level checks recorded for this dimension; the score comes from the other audit signals'
          );
        }
        return { ...f, statement, score: typeof score === 'number' ? score : null, band };
      }),
    [groundedFindings, scoreByDimensionLabel]
  );

  const groundedSummary = useMemo(() => {
    if (!groundedSummaryRaw) return null;
    const scored = findingsWithScores.filter((f) => f.score !== null);
    if (scored.length === 0) return groundedSummaryRaw;
    const weak = scored.filter((f) => (f.score as number) < 70);
    const lead = /^Audit of ([^:]+):/.exec(groundedSummaryRaw)?.[1];
    return `${lead ? `Audit of ${lead}: ` : ''}${weak.length} of ${scored.length} dimensions score below 70${
      weak.length
        ? ` (${weak
            .sort((a, b) => (a.score as number) - (b.score as number))
            .map((f) => `${f.dimensionLabel} ${f.score}`)
            .join(', ')})`
        : ''
    }.`;
  }, [groundedSummaryRaw, findingsWithScores]);

  const entityProfile = useMemo(() => {
    const intelligence = reportResult?.domain_intelligence;
    if (!intelligence) return null;
    return {
      name: reportResult?.answer_presence?.primary_entity || intelligence.domain,
      description: intelligence.page_description?.trim() || null,
      pageTitle: intelligence.page_title?.trim() || null,
      canonicalUrl: intelligence.canonical_url?.trim() || null,
      clarityScore:
        typeof intelligence.entity_clarity_score === 'number'
          ? Math.max(0, Math.min(100, intelligence.entity_clarity_score))
          : null,
      clarityExcerpt: intelligence.entity_clarity_excerpt?.trim() || null,
    };
  }, [reportResult]);

  const citationTest = reportResult?.answer_presence ?? null;
  const auditLifecycle = reportResult?.audit_lifecycle;

  // Real extracted page facts (surfaces the scraped numbers, word count, headings,
  // links, images, so the audit shows the data it actually measured).
  const pageFacts = useMemo(() => {
    const ca = (reportResult as unknown as { content_analysis?: Record<string, unknown> })
      ?.content_analysis;
    const ts = (reportResult as unknown as { technical_signals?: Record<string, unknown> })
      ?.technical_signals;
    if (!ca && !ts) return null;
    const h = (ca?.headings ?? {}) as { h1?: number; h2?: number; h3?: number };
    return {
      wordCount: Number(ca?.word_count ?? 0),
      h1: Number(h.h1 ?? 0),
      h2: Number(h.h2 ?? 0),
      h3: Number(h.h3 ?? 0),
      links: Number(ts?.link_count ?? 0),
      images: Number(ts?.image_count ?? 0),
      https: Boolean(ts?.https_enabled),
      loadMs: Number(ts?.response_time_ms ?? (ca as { lcp_ms?: number })?.lcp_ms ?? 0),
    };
  }, [reportResult]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('aivis_public_evidence_lead_email');
      if (saved && /.+@.+\..+/.test(saved)) {
        setLeadEmail(saved);
        setLeadCaptured(true);
      }
    } catch {
      // no-op
    }
  }, []);

  const openEvidenceTrace = (item: EvidenceTeaserItem) => {
    setSelectedEvidence(item);
    if (leadCaptured) return;
    setSoftGateOpen(true);
  };

  const submitLeadGate = () => {
    const email = leadEmail.trim().toLowerCase();
    if (!/.+@.+\..+/.test(email)) return;
    try {
      window.localStorage.setItem('aivis_public_evidence_lead_email', email);
    } catch {
      // no-op
    }
    setLeadCaptured(true);
    setSoftGateOpen(false);
  };

  return (
    <div className="text-white">
      {/* Top navigation bar */}
      <nav className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-2 flex items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to AiVIS Cite Ledger
        </Link>
        <Link
          to="/app/analyze"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#6A911E]/40 bg-[#6A911E]/10 px-3 py-1.5 text-xs font-semibold text-[#6A911E] hover:bg-[#6A911E]/20 transition-colors"
        >
          <Home className="w-3.5 h-3.5" />
          Run your own audit
        </Link>
      </nav>
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        <header className="rounded-2xl border border-white/10/70 bg-charcoal-deep p-6">
          <div className="flex items-center gap-2 text-[#6A911E] mb-2">
            <FileText className="w-5 h-5" />
            <p className="text-sm font-semibold uppercase tracking-wide">Public Shared Report</p>
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-300 to-indigo-400">
            {audit ? 'AiVIS Cite Ledger Audit Report' : 'Audit data unavailable'}
          </h1>
          <p className="text-white/55 mt-2 text-sm">
            {audit
              ? 'This report models retrieval visibility and citation probability using evidence-backed diagnostics.'
              : 'The public audit shell loaded, but the scan payload could not be resolved.'}
          </p>
          {resolvedEntitySlug && (
            <div className="mt-3">
              <Link
                to={`/entity/${resolvedEntitySlug}`}
                className="inline-flex items-center gap-2 text-xs text-cyan-200 hover:text-cyan-100 transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                Open canonical entity node
              </Link>
            </div>
          )}
          {audit?.analysis_tier_display && (
            <div className="mt-3 flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                  audit.redacted
                    ? 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                    : 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                }`}
              >
                {audit.redacted ? (
                  <Lock className="w-3 h-3" />
                ) : (
                  <ShieldCheck className="w-3 h-3" />
                )}
                {audit.analysis_tier_display}
              </span>
              <span className="text-xs text-white/45">
                {audit.redacted
                  ? 'Redacted preview - some sections limited'
                  : 'Full audit - all sections included'}
              </span>
            </div>
          )}
          {audit && auditLifecycle && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="text-white/45">Evidence state:</span>
              <span
                className={`rounded-full border px-2.5 py-1 font-semibold ${
                  auditLifecycle.status === 'ready' && !auditLifecycle.degraded
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                    : auditLifecycle.status === 'failed'
                      ? 'border-red-500/25 bg-red-500/10 text-red-300'
                      : 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                }`}
              >
                {auditLifecycle.status}
              </span>
              <span className="text-white/45">
                Basis: {auditLifecycle.citation_basis.replaceAll('_', ' ')}
              </span>
              {auditLifecycle.degraded && <span className="text-amber-300/80">degraded</span>}
            </div>
          )}
          {audit ? (
            <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4 space-y-2">
              <p className="text-sm leading-7 text-white/70">
                Score: <span className="font-semibold text-white">{audit.visibility_score}</span>
                {platformScores && (
                  <>
                    {' '}
                    · Platform avg:{' '}
                    <span className="font-semibold text-white">{platformScores.average}</span>
                  </>
                )}{' '}
                · Top blocker:{' '}
                <span className="font-semibold text-white">
                  {topBlocker || 'Entity clarity and trust structure'}
                </span>
              </p>
              <p className="text-xs text-white/45">
                This report summarizes an AiVIS audit for the listed URL. Scores are directional and
                evidence-based, not a guarantee of placement in any AI answer system.
              </p>
            </div>
          ) : (
            <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
              <p className="text-sm text-amber-200/90 font-medium">Possible causes</p>
              <ul className="mt-2 space-y-1 text-xs text-white/65">
                <li>Audit is private or the share record is missing.</li>
                <li>Scan is still processing and payload is not published yet.</li>
                <li>The share slug does not map to an existing public scan.</li>
                <li>The public payload expired or failed to generate.</li>
              </ul>
            </div>
          )}
        </header>

        {publicAuditState === 'loading' && (
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-8 flex items-center gap-3 text-white/75">
            <Loader2 className="w-5 h-5 animate-spin text-[#6A911E]" />
            Loading audit evidence trace...
          </div>
        )}

        {publicAuditState !== 'loading' && publicAuditState !== 'audit_found' && (
          <div className="rounded-2xl border border-white/10 bg-charcoal p-6">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-white/80 mt-0.5" />
              <div>
                <p className="text-white/80 font-semibold">
                  {publicAuditState === 'audit_private' && 'Audit private'}
                  {publicAuditState === 'audit_processing' && 'Audit processing'}
                  {publicAuditState === 'audit_missing_evidence_chain' &&
                    'Audit missing evidence chain'}
                  {publicAuditState === 'audit_unavailable' &&
                    (isAuditRoute ? 'Audit unavailable' : 'Shared audit unavailable')}
                </p>
                <p className="text-white/80 text-sm mt-1">
                  {publicAuditState === 'audit_private' &&
                    'The audit exists but is not publicly readable for this share reference.'}
                  {publicAuditState === 'audit_processing' &&
                    'The audit request is still processing. Reopen this public URL once processing completes.'}
                  {publicAuditState === 'audit_missing_evidence_chain' &&
                    'The public shell resolved, but the evidence chain payload was incomplete.'}
                  {publicAuditState === 'audit_unavailable' &&
                    'No public audit record was resolved for this identifier.'}
                </p>
                {error && <p className="text-white/55 text-xs mt-2">Diagnostic: {error}</p>}
              </div>
            </div>
          </div>
        )}

        {publicAuditState === 'audit_found' && audit && reportResult && (
          <>
            <SyntheticResultBanner result={reportResult} subject="audit" />
            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5 text-sm text-white/75 flex flex-col gap-2">
              <p>
                URL:{' '}
                <a
                  href={toSafeHref(audit.url) || undefined}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#6A911E] hover:text-[#5A8018]"
                >
                  {audit.url}
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </p>
              <p>Analyzed: {new Date(audit.created_at).toLocaleString()}</p>
              <p>
                Visibility Score:{' '}
                <span className="font-semibold text-white">{audit.visibility_score}</span>
              </p>
              <div className="rounded-xl border border-white/10 bg-black/20 p-3 mt-1">
                <p className="text-[11px] uppercase tracking-wide text-white/45 mb-2">
                  Share this public result
                </p>
                <ShareButtons
                  url={audit.url}
                  score={audit.visibility_score}
                  analyzedAt={audit.result?.analyzed_at || audit.created_at}
                  auditId={audit.id}
                  title={`AiVIS Cite Ledger public report for ${audit.url}`}
                />
              </div>
              <div
                className={`rounded-xl border p-4 mt-1 ${
                  benchmarkEligible
                    ? 'border-emerald-500/25 bg-emerald-500/8'
                    : 'border-amber-500/20 bg-amber-500/5'
                }`}
              >
                <h2 className="text-sm font-semibold text-white">
                  {benchmarkEligible
                    ? 'Context-audit-aware evidence snapshot'
                    : 'Public snapshot context'}
                </h2>
                <p className="mt-1 text-xs leading-6 text-white/65">
                  {benchmarkEligible
                    ? 'This public URL resolves the exact analyzed target, timestamp, evidence-backed score, and benchmark framing from a completed live audit. It is the citable version to reference in audit datasets, benchmark comparisons, and case-study evidence.'
                    : 'This public URL is semantic and searchable, but it should not be treated as a benchmark or case-study citation target unless the audit completed in live mode without timeout fallback.'}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                  <a
                    href="/share/audits"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-white/75 hover:bg-white/10"
                  >
                    Public feed
                  </a>
                  {benchmarkEligible && (
                    <a
                      href="/api/public/audit-share-feed?format=dataset"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 hover:bg-emerald-500/15"
                    >
                      Dataset JSON
                    </a>
                  )}
                  {analysisMode && (
                    <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-white/55">
                      Mode: {analysisMode}
                    </span>
                  )}
                </div>
              </div>
              {audit.redacted && (
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 mt-1">
                  <div className="flex items-start gap-2">
                    <Lock className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                    <div>
                      <p className="text-sm font-medium text-amber-300">
                        {audit.redaction_note ||
                          'This public snapshot is redacted for free plan sharing.'}
                      </p>
                      <p className="text-xs text-white/50 mt-1">
                        Only 3 recommendations shown with limited detail. Upgrade to Alignment or
                        higher for full public reports with all recommendations, implementation
                        guidance, and evidence artifacts.
                      </p>
                      <Link
                        to="/pricing"
                        className="inline-flex items-center gap-1 text-xs text-[#6A911E] hover:text-[#5A8018] mt-2 font-medium"
                      >
                        View plans →
                      </Link>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ── PROMINENT SCORE HEADER (MOVED TO TOP) ── */}
            <div className="rounded-3xl border-2 border-emerald-500/40 bg-gradient-to-br from-emerald-500/15 to-emerald-600/10 p-8 mb-6">
              <p className="text-xs uppercase tracking-widest text-emerald-200/70 mb-3">
                AI Citation Readiness Score
              </p>
              <div className="flex items-baseline gap-4 mb-4">
                <span className="text-7xl font-bold text-white">{audit.visibility_score}</span>
                <span className="text-2xl text-emerald-300/80">/100</span>
                {(reportResult as { visibility_score_is_preliminary?: boolean } | null)
                  ?.visibility_score_is_preliminary === true && (
                  <span
                    className="self-center rounded-full border border-amber-300/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-200"
                    title="Some evidence stages did not finish, so this score may change on a full re-audit."
                  >
                    Preliminary
                  </span>
                )}
              </div>
              <p className="text-sm text-white/70">{audit.url}</p>
              <ScoringCoverageNote
                coverage={(reportResult as { scoring_coverage?: ScoringCoverageInput } | null)?.scoring_coverage}
              />
              {audit.result?.geekflare?.lighthouse && (
                <div className="mt-4 pt-4 border-t border-emerald-400/20">
                  <p className="text-xs uppercase tracking-wide text-emerald-200/70 mb-3">
                    Lighthouse Metrics
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    {audit.result.geekflare.lighthouse.performance !== undefined && (
                      <div className="rounded-lg bg-black/30 p-3">
                        <p className="text-xs text-white/50 uppercase tracking-wide">Performance</p>
                        <p
                          className={`text-2xl font-bold mt-1 ${(audit.result.geekflare.lighthouse.performance ?? 0) >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}
                        >
                          {audit.result.geekflare.lighthouse.performance ?? '—'}
                        </p>
                      </div>
                    )}
                    {audit.result.geekflare.lighthouse.seo !== undefined && (
                      <div className="rounded-lg bg-black/30 p-3">
                        <p className="text-xs text-white/50 uppercase tracking-wide">SEO</p>
                        <p
                          className={`text-2xl font-bold mt-1 ${(audit.result.geekflare.lighthouse.seo ?? 0) >= 70 ? 'text-emerald-400' : 'text-amber-400'}`}
                        >
                          {audit.result.geekflare.lighthouse.seo ?? '—'}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* ── Score Intelligence Panel ── */}
            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5 space-y-4">
              <h2 className="text-base font-semibold text-white/90">
                Why this score is {audit.visibility_score}
              </h2>
              <div className="rounded-xl border border-cyan-400/25 bg-cyan-500/10 p-4">
                <p className="text-xs uppercase tracking-wide text-cyan-200/80 mb-2">
                  Ten diagnostic family indicators
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {scoringFamilyDiagnostics.map((metric) => (
                    <div
                      key={metric.label}
                      className="rounded-lg border border-white/10 bg-black/20 p-3"
                    >
                      <p className="text-[11px] text-white/55 uppercase tracking-wide">
                        {metric.label}
                      </p>
                      <p className="text-xl font-semibold text-white mt-0.5">
                        {metric.value !== null ? Math.round(metric.value) : '—'}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-white/55 mt-3">
                  These values are modeled diagnostic indicators from observable retrieval and page
                  evidence. They are not private telemetry from ChatGPT, Perplexity, Claude, Gemini,
                  or Google AI Overviews.
                </p>
              </div>

              {/* Real extracted page facts, the numbers the audit actually measured */}
              {pageFacts && (
                <div className="rounded-xl border border-white/10 bg-black/20 p-4">
                  <p className="mb-2 text-xs uppercase tracking-wide text-white/45">
                    What we measured on this page
                  </p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {[
                      { label: 'Words', value: pageFacts.wordCount.toLocaleString() },
                      { label: 'H1', value: pageFacts.h1 },
                      { label: 'H2', value: pageFacts.h2 },
                      { label: 'H3', value: pageFacts.h3 },
                      { label: 'Links', value: pageFacts.links },
                      { label: 'Images', value: pageFacts.images },
                      ...(pageFacts.loadMs > 0
                        ? [{ label: 'Load', value: `${(pageFacts.loadMs / 1000).toFixed(1)}s` }]
                        : []),
                      { label: 'HTTPS', value: pageFacts.https ? 'Yes' : 'No' },
                    ].map((f) => (
                      <div
                        key={f.label}
                        className="rounded-lg border border-white/8 bg-black/20 px-2 py-2 text-center"
                      >
                        <p className="text-[10px] uppercase tracking-wide text-white/40">
                          {f.label}
                        </p>
                        <p className="mt-0.5 text-lg font-semibold text-white">{f.value}</p>
                      </div>
                    ))}
                  </div>
                  {pageFacts.wordCount === 0 && (
                    <p className="mt-2 text-xs text-amber-300/80">
                      0 words extracted, this page likely renders its content with JavaScript that
                      AI crawlers don't execute. Server-render or pre-render the page so AI can read
                      it.
                    </p>
                  )}
                </div>
              )}

              {/* Detailed findings, derived from the page's actual scraped content */}
              {groundedFindings.length > 0 && (
                <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/5 p-4 space-y-3">
                  <p className="text-xs uppercase tracking-wide text-emerald-200/80">
                    Detailed findings, from your page's actual content
                  </p>
                  {groundedSummary && (
                    // The summary's first line is the lead; the bullets after it
                    // repeat the first findings, which the list below shows in full.
                    <p className="text-sm text-white/70">{groundedSummary.split('\n')[0]}</p>
                  )}
                  <ul className="space-y-2">
                    {findingsWithScores.map((f, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm">
                        <span
                          className={
                            f.band === 'weak'
                              ? 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-400'
                              : f.band === 'partial'
                                ? 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-400'
                                : 'mt-1.5 h-2 w-2 shrink-0 rounded-full bg-emerald-400'
                          }
                          aria-hidden="true"
                        />
                        <span className="text-white/80">
                          {f.score !== null && (
                            <span className="mr-1.5 font-mono text-xs text-white/55 tabular-nums">
                              {f.score}/100
                            </span>
                          )}
                          {f.statement}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-white/45">
                    Dot colour follows the dimension score shown above (green 70+, amber 50 to 69,
                    red below 50). The sentence lists the page checks behind it.
                  </p>
                </div>
              )}

              {reportResult?.entity_profile ? (
                <EntityProfilePanel profile={reportResult.entity_profile} />
              ) : (
                <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs uppercase tracking-wide text-cyan-200/80">
                        Entity profile
                      </p>
                      <h3 className="mt-1 text-base font-semibold text-white">
                        {entityProfile?.name || 'Entity description'}
                      </h3>
                    </div>
                    {entityProfile?.clarityScore != null && (
                      <span className="shrink-0 text-sm font-semibold text-cyan-200">
                        {Math.round(entityProfile.clarityScore)}/100 clarity
                      </span>
                    )}
                  </div>
                  {entityProfile?.description ? (
                    <p className="text-sm leading-6 text-white/80">{entityProfile.description}</p>
                  ) : (
                    <p className="text-sm leading-6 text-amber-200/80">
                      No page description was extracted from the audited URL. AI systems have less
                      reliable entity context when the page does not state what the entity is.
                    </p>
                  )}
                  {entityProfile?.clarityExcerpt &&
                    entityProfile.clarityExcerpt !== entityProfile.description && (
                      <p className="border-l-2 border-cyan-300/30 pl-3 text-xs leading-5 text-white/55">
                        Extracted entity signal: {entityProfile.clarityExcerpt}
                      </p>
                    )}
                  <div className="grid gap-2 text-xs text-white/55 sm:grid-cols-2">
                    {entityProfile?.pageTitle && (
                      <p>
                        Page title: <span className="text-white/75">{entityProfile.pageTitle}</span>
                      </p>
                    )}
                    {entityProfile?.canonicalUrl && (
                      <p>
                        Canonical:{' '}
                        <span className="text-white/75 break-all">
                          {entityProfile.canonicalUrl}
                        </span>
                      </p>
                    )}
                  </div>
                </div>
              )}

              <ScrapedHeadingsPanel records={reportResult?.evidence_records} />

              <LiveProbePanel
                measurement={reportResult?.citation_measurement}
                status={reportResult?.citation_measurement_status}
              />

              <div className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-amber-200/80">
                      Citation test
                    </p>
                    <p className="mt-1 text-sm text-white/70">
                      Query evidence showing where the entity appeared or was absent.
                    </p>
                  </div>
                  {citationTest && (
                    <span className="shrink-0 text-sm font-semibold text-amber-200">
                      {Math.round(citationTest.citation_coverage_score)}/100 coverage
                    </span>
                  )}
                </div>
                {citationTest ? (
                  <>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {[
                        { label: 'Queries tested', value: citationTest.queries_tested },
                        { label: 'Mentions found', value: citationTest.mentions_found },
                        {
                          label: 'Entity clarity',
                          value: `${Math.round(citationTest.entity_clarity_score)}/100`,
                        },
                        {
                          label: 'Authority alignment',
                          value: `${Math.round(citationTest.authority_alignment_score)}/100`,
                        },
                      ].map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-lg border border-white/10 bg-black/20 px-2 py-2 text-center"
                        >
                          <p className="text-[10px] uppercase tracking-wide text-white/40">
                            {metric.label}
                          </p>
                          <p className="mt-0.5 text-lg font-semibold text-white">{metric.value}</p>
                        </div>
                      ))}
                    </div>
                    {citationTest.evidence.length > 0 ? (
                      <div className="space-y-2">
                        {citationTest.evidence.slice(0, 8).map((evidence, index) => (
                          <div
                            key={`${evidence.query}-${evidence.source}-${index}`}
                            className="rounded-lg border border-white/10 bg-black/20 p-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span
                                className={
                                  evidence.mentioned ? 'text-emerald-300' : 'text-rose-300'
                                }
                              >
                                {evidence.mentioned ? 'Mention found' : 'Not mentioned'}
                              </span>
                              <span className="text-white/45">{evidence.source}</span>
                            </div>
                            <p className="mt-1 text-xs text-white/80">{evidence.query}</p>
                            {evidence.snippet && (
                              <p className="mt-1 text-xs leading-5 text-white/55">
                                {evidence.snippet}
                              </p>
                            )}
                          </div>
                        ))}
                        {citationTest.evidence.length > 8 && (
                          <p className="text-xs text-white/45">
                            Showing 8 of {citationTest.evidence.length} tested queries.
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-amber-200/80">
                        The citation test summary exists, but no per-query evidence was published.
                      </p>
                    )}
                    {citationTest.gaps.length > 0 && (
                      <div className="border-t border-white/10 pt-3">
                        <p className="text-xs uppercase tracking-wide text-white/45">
                          Detected citation gaps
                        </p>
                        <ul className="mt-2 space-y-1 text-xs text-white/70">
                          {citationTest.gaps.slice(0, 5).map((gap, index) => (
                            <li key={`${gap.description}-${index}`}>• {gap.description}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-sm leading-6 text-amber-200/80">
                    No citation test was published for this audit. The score shown above is based on
                    page evidence and cannot be treated as a live citation result.
                  </p>
                )}
              </div>

              {/* Deterministic fallback warning */}
              {isDeterministicFallback && (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/8 px-4 py-3 flex items-start gap-3">
                  <span className="text-amber-400 text-base mt-0.5">⚠</span>
                  <div>
                    <p className="text-sm font-medium text-amber-300">
                      Provider scoring timed out, deterministic fallback active
                    </p>
                    <p className="text-xs text-white/55 mt-1">
                      Conservative scoring can produce a result 10–20 points below what a live AI
                      run would return. Re-audit when the pipeline is healthy to get a
                      model-grounded score.
                    </p>
                  </div>
                </div>
              )}
              {!isDeterministicFallback && analysisMode && (
                <p className="text-xs text-white/40 uppercase tracking-wide">
                  Scoring mode: {analysisMode}
                </p>
              )}

              {/* Extra integrity warnings */}
              {integrityWarnings.length > 0 && (
                <ul className="space-y-1">
                  {integrityWarnings.map((w, i) => (
                    <li key={i} className="text-xs text-amber-200/70 flex items-start gap-2">
                      <span className="text-amber-400 shrink-0">›</span>
                      {w}
                    </li>
                  ))}
                </ul>
              )}

              {/* Module average vs final score delta */}
              {scoreDelta != null && Math.abs(scoreDelta) >= 10 && (
                <div className="rounded-xl border border-violet-400/20 bg-violet-500/8 px-4 py-3">
                  <p className="text-sm font-medium text-violet-200">
                    Module average ({categoryAvg}) vs final score ({audit.visibility_score}),{' '}
                    {Math.abs(scoreDelta)}-point gap
                  </p>
                  <p className="text-xs text-white/55 mt-1">
                    The category cards measure sub-signal quality in isolation using a weighted
                    formula. The final score is calculated separately by the BRAG gate: it starts at
                    100 and subtracts points for every validated finding. Those are two different
                    scoring systems. High module scores do not cancel BRAG deductions.
                  </p>
                </div>
              )}

              {/* BRAG deduction breakdown */}
              {bragDeductions && bragDeductions.rows.length > 0 && (
                <div>
                  <p className="text-xs uppercase tracking-wide text-white/40 mb-2">
                    {Math.round(100 - bragDeductions.totalDeducted) ===
                    Math.round(audit.visibility_score)
                      ? `BRAG gate deductions, 100 − ${Math.round(bragDeductions.totalDeducted)} = ${audit.visibility_score}`
                      : `BRAG gate deductions, −${Math.round(bragDeductions.totalDeducted)} points`}
                  </p>
                  {Math.round(100 - bragDeductions.totalDeducted) !==
                    Math.round(audit.visibility_score) && (
                    <p className="text-xs text-white/50 mb-2">
                      These findings take off {Math.round(bragDeductions.totalDeducted)} points.
                      Other scoring factors set the rest of the final score of{' '}
                      {audit.visibility_score}, so it is not just 100 minus this total.
                    </p>
                  )}
                  <div className="rounded-xl border border-white/8 overflow-hidden">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-white/8 bg-white/3">
                          <th className="text-left px-3 py-2 text-[10px] uppercase tracking-wide text-white/40 font-medium">
                            Finding
                          </th>
                          <th className="text-center px-3 py-2 text-[10px] uppercase tracking-wide text-white/40 font-medium w-20">
                            Severity
                          </th>
                          <th className="text-right px-3 py-2 text-[10px] uppercase tracking-wide text-white/40 font-medium w-16">
                            −pts
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {bragDeductions.rows.map((row, i) => {
                          const severityColor =
                            row.severity === 'critical'
                              ? 'text-red-400'
                              : row.severity === 'high'
                                ? 'text-orange-300'
                                : row.severity === 'medium'
                                  ? 'text-amber-300'
                                  : 'text-white/40';
                          return (
                            <tr key={i} className="border-b border-white/5 last:border-0">
                              <td className="px-3 py-2.5 text-white/75 text-xs leading-snug">
                                {row.title}
                                {row.is_hard_blocker && (
                                  <span className="ml-2 text-[9px] uppercase tracking-wide text-red-400/80 border border-red-500/20 rounded px-1">
                                    blocker
                                  </span>
                                )}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-center text-[11px] font-semibold ${severityColor}`}
                              >
                                {row.severity}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-sm text-red-300/90 font-semibold">
                                −{row.points}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-white/10 bg-white/3">
                          <td colSpan={2} className="px-3 py-2 text-xs text-white/50">
                            Total deducted
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-sm text-red-300 font-bold">
                            −{Math.round(bragDeductions.totalDeducted)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <p className="text-xs text-white/35 mt-2">
                    Fix any finding above to recover those points. Critical findings = 15 pts each,
                    High = 8, Medium = 4.
                  </p>
                </div>
              )}

              {/* Platform citation readiness */}
              {platformScores && (
                <div>
                  <p className="text-xs uppercase tracking-wide text-white/40 mb-2">
                    Per-model citation readiness
                  </p>
                  <p className="mb-2 text-xs leading-relaxed text-white/50">
                    These are <strong className="text-white/70">different</strong> from your{' '}
                    {audit.visibility_score}/100 score above. The score measures your page's{' '}
                    <em>structural</em> readiness (schema, metadata, content, crawlability). The
                    numbers below estimate how likely <em>each</em> AI engine is to cite you given
                    that structure plus how each model retrieves. A strong structure can still score
                    lower on a model that relies more on training data than live retrieval, that's
                    expected, not an error.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
                    {(
                      [
                        { key: 'chatgpt', label: 'ChatGPT' },
                        { key: 'perplexity', label: 'Perplexity' },
                        { key: 'google_ai', label: 'Google AI' },
                        { key: 'claude', label: 'Claude' },
                      ] as const
                    ).map(({ key, label }) => {
                      const s = platformScores[key];
                      const color =
                        s >= 70 ? 'text-emerald-300' : s >= 50 ? 'text-amber-300' : 'text-red-300';
                      return (
                        <div
                          key={key}
                          className="rounded-lg border border-white/8 bg-black/20 px-3 py-2 text-center"
                        >
                          <p className="text-[10px] text-white/45 uppercase tracking-wide">
                            {label}
                          </p>
                          <p className={`text-xl font-bold mt-0.5 ${color}`}>{s}</p>
                        </div>
                      );
                    })}
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 flex items-center justify-between">
                    <span className="text-xs text-white/55">Platform average</span>
                    <span className="text-sm font-semibold text-white">
                      {platformScores.average}/100
                    </span>
                  </div>
                </div>
              )}

              {/* Pages analyzed */}
              <div className="rounded-xl border border-white/8 bg-white/3 px-4 py-3">
                <p className="text-xs uppercase tracking-wide text-white/40 mb-1">Pages analyzed</p>
                <p className="text-sm text-white/80 font-medium break-all">{audit.url}</p>
                <p className="text-xs text-white/40 mt-1">
                  1 page · submitted URL only. AiVIS Cite Ledger analyzes the exact URL you submit.
                  For multi-page coverage, re-submit each target page individually.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-violet-400/20 bg-violet-500/10 p-5">
              <h2 className="text-lg font-semibold text-white">Your visibility score</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-black/20 p-3">
                  <p className="text-xs uppercase tracking-wide text-white/50">Current score</p>
                  <p className="text-2xl font-bold text-white mt-1">{audit.visibility_score}</p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5 space-y-3">
              <h2 className="text-lg font-semibold text-white">Direct next steps</h2>
              <p className="text-sm text-white/65">
                Keep this simple: measure, fix, re-check, then publish the improved audit.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                <Link
                  to="/methodology"
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                >
                  Methodology and scoring model
                </Link>
                <Link
                  to="/guide"
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                >
                  Practical implementation guides
                </Link>
                <Link
                  to="/app/scan"
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                >
                  Run a fresh audit now
                </Link>
                <Link
                  to="/pricing"
                  className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/80 hover:bg-white/10"
                >
                  View plans and pricing
                </Link>
              </div>
            </div>

            <PlatformProofLoopCard
              url={audit.url}
              score={audit.visibility_score}
              title="Turn snapshot into action"
              subtitle="The real platform loop is baseline, fix, validate, and share. Use this URL as the same-target starting point."
            />

            <div className="rounded-2xl border border-cyan-400/25 bg-cyan-500/10 p-5">
              <h3 className="text-lg font-semibold text-white">
                Want to see if your site is being ignored too?
              </h3>
              <p className="mt-2 text-sm text-white/75">
                Run your own audit in under 60 seconds and find what AI cannot verify.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  to="/app/analyze"
                  className="inline-flex items-center gap-1 rounded-xl border border-cyan-300/30 bg-cyan-400/15 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-400/20"
                >
                  Run your audit
                </Link>
                <Link
                  to="/pricing"
                  className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white/90 hover:bg-white/15"
                >
                  See why they win
                </Link>
              </div>
            </div>

            {reportResult.text_summary && (
              <TextSummaryView
                summary={reportResult.text_summary}
                score={audit.visibility_score}
                url={audit.url}
                isObserver={audit.redacted}
              />
            )}

            {evidenceTeaser.length > 0 && (
              <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-300 to-indigo-400">
                      Citation Ledger Teaser
                    </h2>
                    <p className="mt-1 text-sm text-white/55">
                      Evidence is free to inspect. Remediation payloads and full BRAG trace history
                      stay behind paid workspace tiers.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full border border-amber-500/25 bg-amber-500/10 text-[11px] text-amber-300">
                    <Lock className="w-3 h-3" />
                    Remediation gated
                  </span>
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  {evidenceTeaser.map((item) => {
                    const status = String(item.status || '').toLowerCase();
                    const statusClass =
                      status.includes('fail') || status.includes('missing')
                        ? 'border-red-500/30 text-red-300'
                        : status.includes('warn') ||
                            status.includes('partial') ||
                            status.includes('weak')
                          ? 'border-amber-500/30 text-amber-300'
                          : 'border-emerald-500/30 text-emerald-300';

                    return (
                      <button
                        key={item.evidence_id}
                        onClick={() => openEvidenceTrace(item)}
                        className="text-left rounded-xl border border-white/10 bg-black/20 p-4 hover:border-white/20 transition-colors"
                        type="button"
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[11px] uppercase tracking-wide ${statusClass}`}
                          >
                            {status || 'signal'}
                          </span>
                          <span className="text-[10px] text-white/40 font-mono">
                            {item.evidence_id}
                          </span>
                        </div>
                        <p className="text-sm text-white/85 font-medium">{item.title}</p>
                        <p className="mt-2 text-xs text-white/45 line-clamp-2">
                          {item.preview_excerpt || 'Trace context available after email unlock.'}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {selectedEvidence && leadCaptured && (
                  <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-4">
                    <p className="text-xs uppercase tracking-wide text-cyan-200/80">
                      Trace context unlocked
                    </p>
                    <p className="mt-1 text-sm text-white/85 font-medium">
                      {selectedEvidence.title}
                    </p>
                    <p className="mt-2 text-xs text-white/60">
                      {selectedEvidence.preview_excerpt ||
                        'No excerpt available on public snapshots.'}
                    </p>
                    <p className="mt-3 text-xs text-white/50">
                      Upgrade to Alignment to generate JSON-LD remediation payloads tied to this
                      BRAG-linked evidence and track citation velocity over time.
                    </p>
                    <Link
                      to="/pricing"
                      className="inline-flex mt-3 items-center gap-1 text-xs text-cyan-200 hover:text-cyan-100"
                    >
                      Unlock remediation context →
                    </Link>
                  </div>
                )}
              </section>
            )}

            <AuditReportCard result={reportResult} hideHero hideGrades />

            {Array.isArray(reportResult.recommendations) &&
              reportResult.recommendations.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-blue-300 to-indigo-400">
                      Recommended Fixes
                    </h2>
                    <button
                      onClick={() => setShowOnlyNonAivis(!showOnlyNonAivis)}
                      className={`text-xs px-3 py-1 rounded-lg border transition-colors ${
                        showOnlyNonAivis
                          ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-300 hover:bg-cyan-500/30'
                          : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10'
                      }`}
                    >
                      {showOnlyNonAivis ? '✓ Real Results Only' : 'Show All'}
                    </button>
                  </div>
                  <RecommendationList
                    evidenceRecords={reportResult.evidence_records}
                    recommendations={reportResult.recommendations.filter(
                      (rec) =>
                        !showOnlyNonAivis ||
                        !String(rec?.title || '')
                          .toLowerCase()
                          .includes('aivis')
                    )}
                  />
                  {showOnlyNonAivis &&
                    reportResult.recommendations.filter(
                      (rec) =>
                        !String(rec?.title || '')
                          .toLowerCase()
                          .includes('aivis')
                    ).length === 0 && (
                      <p className="text-sm text-white/50 py-4 text-center">
                        All recommendations are from the AiVIS audit methodology. No external tools
                        detected.
                      </p>
                    )}
                </div>
              )}

            <AuditReportCard result={reportResult} hideHero hideHighlights />
          </>
        )}

        <div className="pt-3 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm text-white/60 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to AiVIS Cite Ledger
          </Link>
          <Link
            to="/app/analyze"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#6A911E]/40 bg-[#6A911E]/10 px-3 py-1.5 text-xs font-semibold text-[#6A911E] hover:bg-[#6A911E]/20 transition-colors"
          >
            Run your own audit →
          </Link>
        </div>

        {softGateOpen && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md rounded-2xl border border-white/15 bg-charcoal-deep p-5">
              <h3 className="text-lg font-semibold text-white">BRAG Trace Context</h3>
              <p className="mt-2 text-sm text-white/60">
                Enter your email to access deeper evidence context. Fixpack payloads remain gated to
                paid tiers.
              </p>
              <input
                type="email"
                value={leadEmail}
                onChange={(e) => setLeadEmail(e.target.value)}
                placeholder="you@company.com"
                className="mt-4 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/35"
              />
              <div className="mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSoftGateOpen(false)}
                  className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/70 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submitLeadGate}
                  disabled={!/.+@.+\..+/.test(leadEmail.trim())}
                  className="rounded-lg bg-gradient-to-r from-cyan-500/80 to-blue-500/80 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
