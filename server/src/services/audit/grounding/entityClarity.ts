/**
 * Deterministic Entity Clarity scorer.
 *
 * Computes a 0–100 entity-clarity score from the TARGET's real scraped evidence
 * — Organization schema, author/Person entity, sameAs links (and whether they
 * include a Wikidata anchor), and overall structured-data presence. This is a
 * per-page deterministic measure: a bare site with no entity signals scores low,
 * a fully-anchored site scores high. It replaces the prior behavior where the
 * report's entity number was a fallback off the overall score (or a constant).
 *
 * Identical evidence → identical score (reproducible, no model input).
 */

import type { SSFREvidenceItem } from '../../../../../shared/types.js';

export interface EntityClarityResult {
  score: number; // 0–100
  signals: {
    organizationSchema: boolean;
    authorEntity: boolean;
    sameAsCount: number;
    hasWikidata: boolean;
    structuredData: boolean;
  };
  /** Deterministic, value-bearing statement for the target. */
  statement: string;
  /** Evidence keys this score is anchored to. */
  evidenceKeys: string[];
}

function getItem(evidence: SSFREvidenceItem[], key: string): SSFREvidenceItem | undefined {
  return evidence.find((e) => e.evidence_key === key);
}

function isPresent(item: SSFREvidenceItem | undefined): boolean {
  return item?.status === 'present';
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Weights (sum to 100 at full anchoring):
 *  - Organization/LocalBusiness schema present:          30
 *  - author/Person entity present:                       15
 *  - sameAs links: 1–2 → 10, 3–4 → 20, 5+ → 25           up to 25
 *  - sameAs includes a Wikidata anchor:                  20
 *  - any JSON-LD structured data present:                10
 */
export function computeEntityClarity(
  targetUrl: string,
  evidence: SSFREvidenceItem[],
): EntityClarityResult {
  const orgItem = getItem(evidence, 'organization_schema');
  const authorItem = getItem(evidence, 'author_entity');
  const sameAsItem = getItem(evidence, 'same_as_links');
  const jsonLdItem = getItem(evidence, 'json_ld_schemas');

  const organizationSchema = isPresent(orgItem);
  const authorEntity = isPresent(authorItem);
  const structuredData = isPresent(jsonLdItem);

  const sameAsLinks = Array.isArray(sameAsItem?.value) ? (sameAsItem!.value as unknown[]).map(String) : [];
  const sameAsCount = sameAsLinks.length;
  const hasWikidata = sameAsLinks.some((u) => /wikidata\.org/i.test(u));

  let score = 0;
  if (organizationSchema) score += 30;
  if (authorEntity) score += 15;
  if (sameAsCount >= 5) score += 25;
  else if (sameAsCount >= 3) score += 20;
  else if (sameAsCount >= 1) score += 10;
  if (hasWikidata) score += 20;
  if (structuredData) score += 10;
  score = Math.max(0, Math.min(100, score));

  const host = hostOf(targetUrl);
  const haves: string[] = [];
  const gaps: string[] = [];
  if (organizationSchema) haves.push('Organization schema'); else gaps.push('no Organization schema');
  if (authorEntity) haves.push('an author/Person entity'); else gaps.push('no author entity');
  if (sameAsCount > 0) haves.push(`${sameAsCount} sameAs link${sameAsCount === 1 ? '' : 's'}${hasWikidata ? ' (incl. Wikidata)' : ''}`);
  else gaps.push('no sameAs entity links');
  if (!structuredData) gaps.push('no JSON-LD structured data');

  const statement =
    `Entity Clarity , ${host} scores ${score}/100 for entity resolution: ` +
    `${haves.length ? `has ${haves.join(', ')}` : 'no entity signals detected'}` +
    `${gaps.length ? `. Gaps: ${gaps.join('; ')}.` : '.'}`;

  return {
    score,
    signals: { organizationSchema, authorEntity, sameAsCount, hasWikidata, structuredData },
    statement,
    evidenceKeys: ['organization_schema', 'author_entity', 'same_as_links', 'json_ld_schemas'],
  };
}
