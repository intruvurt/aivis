/**
 * Live Competitor Comparison , scans your site + competitor URLs on the fly
 * (no pre-stored audits required) and returns a real, deterministic side-by-side
 * comparison. Reuses the single-page chain: scrapeWebsite → extractEvidenceFromScrape
 * → scoreEvidence → computeEntityClarity. Never throws; bad sites become ok:false rows.
 */

import { scrapeWebsite } from '../scraper.js';
import { extractEvidenceFromScrape } from '../evidenceExtractor.js';
import { scoreEvidence } from '../scoringEngine.js';
import { computeEntityClarity } from '../audit/grounding/index.js';
import type {
  LiveComparisonSite,
  LiveComparisonRow,
  LiveComparisonResult,
  SSFREvidenceItem,
} from '../../../../shared/types.js';

function hostOf(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function evPresent(evidence: SSFREvidenceItem[], key: string): boolean {
  return evidence.find((e) => e.evidence_key === key)?.status === 'present';
}

async function scanSite(url: string): Promise<LiveComparisonSite> {
  const host = hostOf(url);
  try {
    const scrape = await scrapeWebsite(url);
    const evidence = extractEvidenceFromScrape(scrape);
    const scoring = scoreEvidence(evidence);
    const entity = computeEntityClarity(url, evidence);
    const jsonLd = evidence.find((e) => e.evidence_key === 'json_ld_schemas');
    const schemaTypes = Array.isArray(jsonLd?.value) ? (jsonLd!.value as unknown[]).length : 0;

    return {
      url,
      host,
      ok: true,
      visibilityScore: scoring.overall_score,
      entityClarity: entity.score,
      schemaTypes,
      hasOrganization: entity.signals.organizationSchema,
      sameAsCount: entity.signals.sameAsCount,
      hasLlmsTxt: evPresent(evidence, 'llms_txt'),
      hasAiTxt: evPresent(evidence, 'ai_txt'),
      hasRobots: evPresent(evidence, 'robots_txt'),
    };
  } catch (err) {
    return {
      url,
      host,
      ok: false,
      visibilityScore: 0,
      entityClarity: 0,
      schemaTypes: 0,
      hasOrganization: false,
      sameAsCount: 0,
      hasLlmsTxt: false,
      hasAiTxt: false,
      hasRobots: false,
      error: (err as Error)?.message?.slice(0, 200) || 'Could not scan this site',
    };
  }
}

function band(score: number): string {
  return score >= 85 ? 'Excellent' : score >= 70 ? 'Strong' : score >= 50 ? 'Fair' : score >= 30 ? 'Weak' : 'Very weak';
}

function maxIndex(values: number[]): number {
  let best = -1;
  let bestVal = -Infinity;
  let tie = false;
  values.forEach((v, i) => {
    if (v > bestVal) {
      bestVal = v;
      best = i;
      tie = false;
    } else if (v === bestVal) {
      tie = true;
    }
  });
  return tie ? -1 : best;
}

export async function runLiveComparison(
  yourUrl: string,
  competitorUrls: string[],
): Promise<LiveComparisonResult> {
  const all = [yourUrl, ...competitorUrls];
  const sites = await Promise.all(all.map(scanSite));
  const yourSite = sites[0];
  const competitors = sites.slice(1);

  const num = (fn: (s: LiveComparisonSite) => number): number[] => sites.map(fn);
  const yesNo = (b: boolean): string => (b ? 'Yes' : 'No');

  const rows: LiveComparisonRow[] = [
    {
      feature: 'Overall Visibility Score',
      values: sites.map((s) => (s.ok ? `${s.visibilityScore}/100` : 'error')),
      winnerIndex: maxIndex(num((s) => s.visibilityScore)),
      tip: 'Raise your weakest dimension first , schema and entity signals move this fastest.',
    },
    {
      feature: 'AI Citation Strength',
      values: sites.map((s) => (s.ok ? band(s.visibilityScore) : '—')),
      winnerIndex: maxIndex(num((s) => s.visibilityScore)),
      tip: 'Add extractable answer blocks and FAQ schema so AI can quote you directly.',
    },
    {
      feature: 'Brand / Entity Clarity',
      values: sites.map((s) => (s.ok ? `${s.entityClarity}/100` : '—')),
      winnerIndex: maxIndex(num((s) => s.entityClarity)),
      tip: 'Add consistent Organization + Person schema with sameAs (incl. Wikidata) on every page.',
    },
    {
      feature: 'Structured Data (JSON-LD types)',
      values: sites.map((s) => (s.ok ? String(s.schemaTypes) : '—')),
      winnerIndex: maxIndex(num((s) => s.schemaTypes)),
      tip: 'Add Organization, WebSite, and Article/FAQ schema with shared @id values.',
    },
    {
      feature: 'sameAs Entity Links',
      values: sites.map((s) => (s.ok ? String(s.sameAsCount) : '—')),
      winnerIndex: maxIndex(num((s) => s.sameAsCount)),
      tip: 'Link your verified profiles (LinkedIn, X, GitHub, Wikidata) via sameAs.',
    },
    {
      feature: 'AI Files (llms.txt)',
      values: sites.map((s) => (s.ok ? yesNo(s.hasLlmsTxt) : '—')),
      winnerIndex: maxIndex(num((s) => (s.hasLlmsTxt ? 1 : 0))),
      tip: 'Publish an llms.txt at your site root to guide AI retrieval to your best pages.',
    },
    {
      feature: 'AI Policy (ai.txt)',
      values: sites.map((s) => (s.ok ? yesNo(s.hasAiTxt) : '—')),
      winnerIndex: maxIndex(num((s) => (s.hasAiTxt ? 1 : 0))),
      tip: 'Declare AI usage permissions in ai.txt to stay citation-eligible.',
    },
  ];

  // Deterministic plain-language insight.
  const ranked = sites
    .filter((s) => s.ok)
    .sort((a, b) => b.visibilityScore - a.visibilityScore);
  const leader = ranked[0];
  const yourRank = ranked.findIndex((s) => s.url === yourSite.url) + 1;
  const insights = !yourSite.ok
    ? `We could not scan ${yourSite.host}. Check the URL and try again.`
    : ranked.length <= 1
      ? `${yourSite.host} scored ${yourSite.visibilityScore}/100. Add competitors to compare.`
      : leader.url === yourSite.url
        ? `${yourSite.host} leads at ${yourSite.visibilityScore}/100. Keep your edge by closing any "No" cells above , especially structured data and AI files.`
        : `${yourSite.host} ranks #${yourRank} of ${ranked.length} at ${yourSite.visibilityScore}/100; ${leader.host} leads at ${leader.visibilityScore}/100. The biggest gaps are usually structured data and entity (sameAs/Wikidata) , start there.`;

  return { yourSite, competitors, rows, insights };
}
