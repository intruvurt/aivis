/**
 * Entity profile assessment: "what the model says" vs "what the code and
 * schema show", as key points under the entity profile.
 *
 * No-guessing design:
 *   - Code/schema checks are computed here from the scrape and the collected
 *     pages. Their text is written by code, never by a model.
 *   - The model only maps sentences of the profile it already wrote to those
 *     checks. It must return an exact quote from the profile and check IDs
 *     that exist; anything else is dropped. The model writes no free text
 *     that reaches the report.
 *   - Checks the profile never mentions and that found a problem become
 *     "code only" points, so gaps are shown even when the model skipped them.
 */

import type { ScrapeResult } from './scraper.js';
import { extractJsonValue } from '../lib/jsonUtils.js';

export type EntityCheckStatus = 'pass' | 'warn' | 'fail' | 'info';

export interface EntityCodeCheck {
  id: string;
  label: string;
  status: EntityCheckStatus;
  detail: string;
  evidence_ids: string[];
}

export type EntityPointRelation = 'supported' | 'contradicted' | 'page_text_only' | 'code_only';

export interface EntityAssessmentPoint {
  relation: EntityPointRelation;
  /** Exact quote from the profile summary. Empty for code_only points. */
  profile_quote: string;
  check_ids: string[];
  evidence_ids: string[];
}

export interface EntityProfileAssessment {
  method: 'model_mapped' | 'code_only';
  model?: string;
  headline: string;
  checks: EntityCodeCheck[];
  points: EntityAssessmentPoint[];
}

interface ProfileLike {
  summary: string;
  method: string;
  facts: {
    name?: string;
    legal_name?: string;
    description?: string;
    founding_date?: string;
    location?: string;
    jurisdiction?: string;
    same_as: string[];
    legal_last_updated?: string;
  };
  sources: Array<{ evidence_id: string; kind: string; url: string }>;
  missing: string[];
}

const ORG_RE = /organization|corporation|localbusiness|onlinebusiness|store|ngo|educationalorganization/i;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const lc = (s: string) => norm(s).toLowerCase();

function jsonLdTypes(scrape: ScrapeResult): string[] {
  const raw = Array.isArray((scrape.data as any)?.structuredData?.raw) ? (scrape.data as any).structuredData.raw : [];
  const out = new Set<string>();
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const t = n['@type'];
    (Array.isArray(t) ? t : t ? [t] : []).forEach((x: unknown) => typeof x === 'string' && out.add(x));
    if (Array.isArray(n['@graph'])) n['@graph'].forEach(walk);
  };
  raw.forEach(walk);
  return [...out];
}

export function buildEntityCodeChecks(profile: ProfileLike, scrape: ScrapeResult): EntityCodeCheck[] {
  const d: any = scrape.data || {};
  const ev = (kind: string) => profile.sources.filter((s) => s.kind === kind).map((s) => s.evidence_id);
  const homeEv = ev('homepage');
  const schemaEv = ev('structured_data');
  const legalEv = [...ev('privacy'), ...ev('terms'), ...ev('imprint')];
  const f = profile.facts;
  const title = norm(String(d.title || ''));
  const metaDesc = norm(String(d.meta?.description || ''));
  const siteName = norm(String(d.meta?.ogSiteName || ''));
  const h1s: string[] = Array.isArray(d.headings?.h1) ? d.headings.h1.map((h: unknown) => norm(String(h))) : [];
  const types = jsonLdTypes(scrape);
  const orgTypes = types.filter((t) => ORG_RE.test(t));
  const checks: EntityCodeCheck[] = [];

  checks.push(
    orgTypes.length
      ? { id: 'schema_org', label: 'Organization schema', status: 'pass', detail: `JSON-LD declares ${orgTypes.join(', ')}.`, evidence_ids: schemaEv.length ? schemaEv : homeEv }
      : types.length
        ? { id: 'schema_org', label: 'Organization schema', status: 'warn', detail: `JSON-LD found (${types.slice(0, 6).join(', ')}) but no Organization-type node, so AI systems get no machine-readable identity.`, evidence_ids: homeEv }
        : { id: 'schema_org', label: 'Organization schema', status: 'fail', detail: 'No JSON-LD found on the page.', evidence_ids: homeEv },
  );

  if (f.name) {
    const inTitle = title && lc(title).includes(lc(f.name));
    const inH1 = h1s.some((h) => lc(h).includes(lc(f.name!)));
    checks.push({
      id: 'name_consistency',
      label: 'Name consistency',
      status: inTitle || inH1 ? 'pass' : 'warn',
      detail: inTitle || inH1
        ? `Declared name "${f.name}" also appears in the ${inTitle ? 'page title' : 'H1'}.`
        : `Declared name "${f.name}" does not appear in the page title${title ? ` ("${title.slice(0, 80)}")` : ''} or H1.`,
      evidence_ids: [...schemaEv, ...homeEv],
    });
  } else {
    checks.push({ id: 'name_consistency', label: 'Name consistency', status: 'fail', detail: 'No entity name declared in schema or og:site_name.', evidence_ids: homeEv });
  }

  checks.push(
    metaDesc
      ? { id: 'meta_description', label: 'Meta description', status: 'pass', detail: `Present (${metaDesc.split(' ').length} words).`, evidence_ids: homeEv }
      : { id: 'meta_description', label: 'Meta description', status: 'fail', detail: 'No meta description.', evidence_ids: homeEv },
  );

  checks.push(
    f.description
      ? { id: 'schema_description', label: 'Schema description', status: 'pass', detail: 'Organization schema includes a description.', evidence_ids: schemaEv }
      : { id: 'schema_description', label: 'Schema description', status: orgTypes.length ? 'warn' : 'info', detail: 'No description in the Organization schema.', evidence_ids: schemaEv.length ? schemaEv : homeEv },
  );

  checks.push({
    id: 'h1',
    label: 'H1',
    status: h1s.length === 1 ? 'pass' : h1s.length === 0 ? 'fail' : 'warn',
    detail: h1s.length === 0 ? 'No H1 on the page.' : h1s.length === 1 ? `One H1: "${h1s[0].slice(0, 80)}".` : `${h1s.length} H1s on the page.`,
    evidence_ids: homeEv,
  });

  checks.push(
    f.legal_name
      ? { id: 'legal_entity', label: 'Legal entity', status: 'pass', detail: `Operating entity named as ${f.legal_name}${f.jurisdiction ? ` (laws of ${f.jurisdiction})` : ''}.`, evidence_ids: legalEv.length ? legalEv : schemaEv }
      : { id: 'legal_entity', label: 'Legal entity', status: 'warn', detail: legalEv.length ? 'Legal pages were collected but name no company (Inc., LLC, Ltd, GmbH, ...).' : 'No legal entity found: no legalName in schema and no legal page collected.', evidence_ids: legalEv },
  );

  checks.push(
    f.same_as.length
      ? { id: 'same_as', label: 'sameAs profiles', status: 'pass', detail: `${f.same_as.length} external profile link(s) in schema sameAs.`, evidence_ids: schemaEv }
      : { id: 'same_as', label: 'sameAs profiles', status: 'warn', detail: "No sameAs links on the site's own organization or product node, so AI systems cannot cross-check it against other profiles.", evidence_ids: schemaEv.length ? schemaEv : homeEv },
  );

  const missing = profile.missing || [];
  checks.push({
    id: 'trust_pages',
    label: 'About and legal pages',
    status: missing.length === 0 ? 'pass' : missing.length >= 3 ? 'fail' : 'warn',
    detail: missing.length === 0 ? 'About, privacy and terms pages were all collected.' : `Not collected in this audit: ${missing.join(', ')} (the site may still have them).`,
    evidence_ids: [...ev('about'), ...legalEv],
  });

  if (f.location || f.founding_date) {
    checks.push({
      id: 'identity_details',
      label: 'Location and founding date',
      status: 'info',
      detail: [f.location && `Location: ${f.location}.`, f.founding_date && `Founded: ${f.founding_date}.`].filter(Boolean).join(' '),
      evidence_ids: schemaEv,
    });
  }

  if (siteName && f.name && lc(siteName) !== lc(f.name)) {
    checks.push({ id: 'site_name_mismatch', label: 'og:site_name', status: 'warn', detail: `og:site_name "${siteName}" differs from the declared name "${f.name}".`, evidence_ids: homeEv });
  }
  return checks;
}

const MAP_SYSTEM = `You compare an entity profile (written earlier from the site's own pages) with code/schema checks.
Return JSON only: {"points":[{"profile_quote":"...","check_ids":["..."],"relation":"supported|contradicted|page_text_only"}]}
Rules:
- profile_quote MUST be copied exactly, word for word, from PROFILE (one claim, 4 to 30 words).
- check_ids MUST be ids from CHECKS. Use [] only with relation "page_text_only".
- supported: the cited check confirms the quoted claim. contradicted: the cited check shows the claim is wrong or unbacked in code/schema. page_text_only: no check covers it; it rests on page text only.
- Cover each distinct factual claim in PROFILE once, at most 8 points. Add nothing else.`;

function validPoints(raw: unknown, summary: string, checks: EntityCodeCheck[]): EntityAssessmentPoint[] {
  const obj = raw && typeof raw === 'object' ? (raw as any) : {};
  const list: any[] = Array.isArray(obj) ? obj : Array.isArray(obj.points) ? obj.points : [];
  const hay = lc(summary);
  const byId = new Map(checks.map((c) => [c.id, c]));
  const out: EntityAssessmentPoint[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    const quote = norm(String(p?.profile_quote || '')).replace(/^["']|["']$/g, '');
    const relation = String(p?.relation || '');
    if (quote.length < 8 || !hay.includes(lc(quote)) || seen.has(lc(quote))) continue;
    if (!['supported', 'contradicted', 'page_text_only'].includes(relation)) continue;
    const ids = (Array.isArray(p?.check_ids) ? p.check_ids : []).map(String).filter((id: string) => byId.has(id));
    if (relation !== 'page_text_only' && ids.length === 0) continue;
    seen.add(lc(quote));
    out.push({
      relation: relation as EntityPointRelation,
      profile_quote: quote,
      check_ids: relation === 'page_text_only' ? [] : ids,
      evidence_ids: [...new Set<string>(ids.flatMap((id: string) => byId.get(id)!.evidence_ids))],
    });
    if (out.length >= 8) break;
  }
  return out;
}

function headline(points: EntityAssessmentPoint[], checks: EntityCodeCheck[], mapped: boolean): string {
  const n = (r: EntityPointRelation) => points.filter((p) => p.relation === r).length;
  const problems = checks.filter((c) => c.status === 'fail' || c.status === 'warn').length;
  const passed = checks.filter((c) => c.status === 'pass').length;
  const codePart = `Code and schema: ${passed} of ${checks.length} checks pass, ${problems} need attention.`;
  if (!mapped) return codePart;
  const claims = n('supported') + n('contradicted') + n('page_text_only');
  return `Of ${claims} profile statement${claims === 1 ? '' : 's'}: ${n('supported')} backed by code/schema, ${n('contradicted')} contradicted, ${n('page_text_only')} resting on page text only. ${codePart}`;
}

export async function assessEntityProfile(
  profile: ProfileLike,
  scrape: ScrapeResult,
  mapper?: (prompt: string, system: string) => Promise<string>,
  modelName?: string,
): Promise<EntityProfileAssessment> {
  const checks = buildEntityCodeChecks(profile, scrape);
  let points: EntityAssessmentPoint[] = [];
  let mapped = false;

  if (mapper && profile.method === 'llm_grounded' && profile.summary) {
    const prompt = [
      `PROFILE:\n${profile.summary}`,
      `CHECKS:\n${JSON.stringify(checks.map(({ id, label, status, detail }) => ({ id, label, status, detail })))}`,
    ].join('\n\n');
    try {
      points = validPoints(extractJsonValue(await mapper(prompt, MAP_SYSTEM)), profile.summary, checks);
      mapped = points.length > 0;
    } catch (err: any) {
      console.warn('[EntityProfile] assessment mapping failed; showing code checks only', { reason: err?.message || String(err) });
    }
  }

  const referenced = new Set(points.flatMap((p) => p.check_ids));
  for (const c of checks) {
    if (referenced.has(c.id) || (c.status !== 'fail' && c.status !== 'warn')) continue;
    points.push({ relation: 'code_only', profile_quote: '', check_ids: [c.id], evidence_ids: c.evidence_ids });
  }

  return {
    method: mapped ? 'model_mapped' : 'code_only',
    model: mapped ? modelName : undefined,
    headline: headline(points, checks, mapped),
    checks,
    points,
  };
}
