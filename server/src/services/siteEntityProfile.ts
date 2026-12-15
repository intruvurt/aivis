/**
 * Site entity profile: a short (<= 200 words) plain-language description of
 * what a site is and how an AI system is likely to perceive it, built ONLY
 * from content collected during the audit:
 *
 *   - page title, meta description, OG tags, H1        (from the scrape)
 *   - JSON-LD Organization / WebSite / LocalBusiness     (from the scrape)
 *   - the site's About page                              (fetched here)
 *   - legal documents: privacy, terms, imprint            (fetched here)
 *
 * Every source carries an evidence ID (EV-{sha256}) and its URL, so each
 * sentence of the summary can be traced to a collected page. If too little
 * was collected, the summary is "Insufficient validated evidence collected."
 * instead of a guess (AGENTS.md: Evidence Before Intelligence).
 *
 * Summary text comes from one OpenRouter model call that is given only the
 * collected excerpts. If the call fails, a deterministic summary is built from
 * the extracted facts. `method` records which one produced the text.
 */

import { createHash } from 'crypto';
import { isSafeExternalUrl } from '../middleware/securityMiddleware.js';
import { callAIProvider } from './aiProviders.js';
import { getOpenRouterKey } from '../lib/openRouterChat.js';
import { assessEntityProfile, type EntityProfileAssessment } from './entityProfileAssessment.js';
import { fetchSameSiteFollow, type ScrapeResult } from './scraper.js';

export const ENTITY_PROFILE_MAX_WORDS = 200;
export const INSUFFICIENT_EVIDENCE = 'Insufficient validated evidence collected.';
const PROFILE_MODEL = process.env.ENTITY_PROFILE_MODEL || 'google/gemini-2.5-flash-lite';
const FETCH_TIMEOUT_MS = 6_000;
const MAX_PAGE_CHARS = 4_000;

export type EntitySourceKind = 'homepage' | 'structured_data' | 'about' | 'privacy' | 'terms' | 'imprint';

export interface EntitySource {
  evidence_id: string;
  kind: EntitySourceKind;
  url: string;
  title?: string;
  excerpt: string;
}

export interface EntityFacts {
  name?: string;
  legal_name?: string;
  description?: string;
  founding_date?: string;
  location?: string;
  jurisdiction?: string;
  same_as: string[];
  legal_last_updated?: string;
}

export interface SiteEntityProfile {
  summary: string;
  word_count: number;
  method: 'llm_grounded' | 'deterministic' | 'insufficient_evidence';
  model?: string;
  facts: EntityFacts;
  sources: EntitySource[];
  missing: EntitySourceKind[];
  generated_at: string;
  /** Model view vs code/schema checks, shown as key points under the profile. */
  assessment?: EntityProfileAssessment;
}

// ── helpers ──────────────────────────────────────────────────────────────────

export function evidenceIdFor(auditRunId: string, kind: string, url: string): string {
  return `EV-${createHash('sha256').update(`${auditRunId}:entity_profile:${kind}:${url}`).digest('hex').slice(0, 12)}`;
}

export function htmlToText(html: string): { title?: string; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim();
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(nav|header|footer)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
  return { title, text };
}

export function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function capWords(text: string, max = ENTITY_PROFILE_MAX_WORDS): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= max) return text.trim();
  const cut = words.slice(0, max).join(' ');
  const lastStop = cut.lastIndexOf('.');
  return lastStop > cut.length * 0.6 ? cut.slice(0, lastStop + 1) : `${cut}…`;
}

const PATTERNS: Record<'about' | 'privacy' | 'terms' | 'imprint', { href: RegExp; text: RegExp; fallback: string[] }> = {
  // about.<site> counts only at its root (or a locale root): about.nike.com/en/magazine/... is an article.
  about: { href: /(\/(about|about-us|company|who-we-are|our-story)(\/|$|\?|\.html)|^https?:\/\/about\.[^/]+\/?([a-z]{2}([-_][a-z]{2})?\/?)?$)/i, text: /^(about|about us|about [\w&.'-]+( [\w&.'-]+)?|our story|our company|company|who we are)$/i, fallback: ['/about', '/about-us', '/company'] },
  privacy: { href: /privacy/i, text: /privacy/i, fallback: ['/privacy', '/privacy-policy'] },
  // Match the policy itself, not any link containing "conditions" (Nike's "All Conditions Gear" = /acg).
  terms: { href: /(terms|\/tos(\/|$|\.|\?)|conditions-of-(use|sale)|agreementtype=termsofuse)/i, text: /^(terms|terms of (use|service|sale)|terms (&|and) conditions|conditions of (use|sale)|terms (&|and) policies|legal)$/i, fallback: ['/terms', '/terms-of-service', '/terms-and-conditions'] },
  imprint: { href: /(imprint|impressum|legal-notice|legal$)/i, text: /(imprint|impressum|legal notice)/i, fallback: [] },
};

/** Host without a leading "www.", so nike.com and www.nike.com count as one site. */
function siteKey(host: string): string {
  return String(host || '').toLowerCase().replace(/^www\./, '');
}

/**
 * Same site: same host ignoring www, or a subdomain of the audited host
 * (about.nike.com, agreementservice.svs.nike.com for nike.com), over http(s).
 */
export function isSameSite(candidate: URL, base: URL): boolean {
  if (!/^https?:$/.test(candidate.protocol) || !/^https?:$/.test(base.protocol)) return false;
  const c = siteKey(candidate.hostname);
  const b = siteKey(base.hostname);
  return c === b || (b.includes('.') && c.endsWith(`.${b}`));
}

/** Decode the entities that appear in raw href attributes (&amp; and numeric forms). */
export function decodeHtmlEntities(v: string): string {
  let out = String(v || '');
  for (let i = 0; i < 3 && /&(amp|#38|#x26);/i.test(out); i++) out = out.replace(/&(amp|#38|#x26);/gi, '&');
  return out
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x2f;|&#47;/gi, '/');
}

const ANCHOR_RE = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

/** All anchors from raw HTML; used when an older cached scrape has no identityAnchors. */
function anchorsFromHtml(html: string): Array<{ href: string; text: string }> {
  const out: Array<{ href: string; text: string }> = [];
  let m: RegExpExecArray | null;
  ANCHOR_RE.lastIndex = 0;
  while ((m = ANCHOR_RE.exec(html)) !== null && out.length < 2000) {
    out.push({ href: m[1], text: m[2].replace(/<[^>]+>/g, '').trim().slice(0, 120) });
  }
  return out;
}

/** Candidate URLs per kind: links found on the page first, then common paths. */
export function findCandidateUrls(scrape: ScrapeResult, kind: keyof typeof PATTERNS): string[] {
  let base: URL;
  try {
    base = new URL(scrape.url);
  } catch {
    return [];
  }
  const origin = base.origin;
  const p = PATTERNS[kind];
  const links = scrape.data?.links;
  const anchors: Array<{ href: string; text?: string }> = [
    ...(links?.internalAnchors || []),
    ...(links?.identityAnchors || (typeof scrape.data?.html === 'string' ? anchorsFromHtml(scrape.data.html) : [])),
  ];
  // Rank: link text naming the page beats an href match; promotion or
  // campaign terms ("birthday-promo-terms") rank last.
  const found: Array<{ url: string; rank: number }> = [];
  anchors.forEach((a, i) => {
    if (!a?.href) return;
    const href = decodeHtmlEntities(a.href);
    const textMatch = p.text.test(String(a.text || '').trim());
    if (!textMatch && !p.href.test(href)) return;
    try {
      const abs = new URL(href, origin);
      if (!isSameSite(abs, base)) return;
      const promo = /(promo|campaign|offer|sweepstake|contest|giveaway|reward|gift-?card|birthday)/i.test(href);
      found.push({ url: abs.toString().split('#')[0], rank: (textMatch ? 0 : 1000) + (promo ? 5000 : 0) + i });
    } catch { /* skip malformed */ }
  });
  found.sort((x, y) => x.rank - y.rank);
  const all = [...found.map((f) => f.url), ...p.fallback.map((path) => origin + path)];
  return [...new Set(all)].slice(0, 3);
}

type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; html: string; finalUrl: string }>;

const defaultFetcher: Fetcher = async (url) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    // Follows apex <-> www and http -> https only; never another host or a
    // private address (a plain redirect:'follow' would allow both).
    const res = await fetchSameSiteFollow(url, {
      signal: controller.signal,
      headers: { 'user-agent': 'AiVIS-EntityProfile/1.1 (+https://aivis.biz)', accept: 'text/html' },
    });
    const type = res.headers.get('content-type') || '';
    const html = res.ok && /html|text/i.test(type) ? (await res.text()).slice(0, 400_000) : '';
    return { ok: res.ok, status: res.status, html, finalUrl: res.url || url };
  } finally {
    clearTimeout(timer);
  }
};

async function fetchFirst(
  urls: string[],
  origin: string,
  fetcher: Fetcher,
): Promise<{ url: string; title?: string; text: string } | null> {
  for (const url of urls) {
    if (!isSafeExternalUrl(url)) continue;
    try {
      const res = await fetcher(url);
      if (!res.ok || !res.html) continue;
      // A redirect to the homepage or another site is not the page we asked for.
      // nike.com/privacy -> www.nike.com/privacy is the same site and is kept.
      const final = new URL(res.finalUrl);
      const base = new URL(origin);
      const isHome = (final.pathname === '/' || final.pathname === '') && siteKey(final.hostname) === siteKey(base.hostname);
      if (!isSameSite(final, base) || isHome) continue;
      const { title, text } = htmlToText(res.html);
      if (text.length < 200) continue;
      return { url: res.finalUrl, title, text: text.slice(0, MAX_PAGE_CHARS) };
    } catch {
      /* try the next candidate */
    }
  }
  return null;
}

const ORG_TYPES = /organization|corporation|localbusiness|onlinebusiness|store|website|brand|ngo|educationalorganization/i;

export function extractFacts(scrape: ScrapeResult, legalTexts: string[]): EntityFacts {
  const facts: EntityFacts = { same_as: [] };
  const raw = Array.isArray(scrape.data?.structuredData?.raw) ? scrape.data.structuredData.raw : [];
  const nodes: any[] = [];
  const walk = (n: any) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    nodes.push(n);
    if (Array.isArray(n['@graph'])) n['@graph'].forEach(walk);
  };
  raw.forEach(walk);
  const typeOf = (n: any) => (Array.isArray(n['@type']) ? n['@type'].join(' ') : String(n['@type'] || ''));
  const org = nodes.find((n) => /organization|corporation|localbusiness|onlinebusiness/i.test(typeOf(n)))
    || nodes.find((n) => ORG_TYPES.test(typeOf(n)));
  if (org) {
    if (typeof org.name === 'string') facts.name = org.name.trim();
    if (typeof org.legalName === 'string') facts.legal_name = org.legalName.trim();
    if (typeof org.description === 'string') facts.description = org.description.trim().slice(0, 400);
    if (typeof org.foundingDate === 'string') facts.founding_date = org.foundingDate;
    const addr = org.address;
    if (addr && typeof addr === 'object') {
      facts.location = [addr.addressLocality, addr.addressRegion, addr.addressCountry?.name || addr.addressCountry]
        .filter((v: unknown) => typeof v === 'string' && v)
        .join(', ') || undefined;
    }
    const sameAs = Array.isArray(org.sameAs) ? org.sameAs : org.sameAs ? [org.sameAs] : [];
    facts.same_as = sameAs.filter((s: unknown): s is string => typeof s === 'string').slice(0, 8);
  }
  if (!facts.name) {
    const site = String((scrape.data?.meta as Record<string, unknown> | undefined)?.ogSiteName || '').trim();
    if (site) facts.name = site;
  }

  const legal = legalTexts.join(' ');
  if (!facts.legal_name) {
    const m = legal.match(/\b([A-Z][A-Za-z0-9&.,' -]{1,60}?\s(?:Inc\.?|LLC|L\.L\.C\.|Ltd\.?|Limited|GmbH|S\.A\.|SAS|B\.V\.|Pty Ltd|Corp\.?|Corporation|PLC|AG|SRL|S\.r\.l\.))(?=[\s,.;)])/);
    if (m) facts.legal_name = m[1].replace(/^(?:by|of|and|the)\s+/i, '').trim();
  }
  const juris = legal.match(/governed by (?:and construed in accordance with )?the laws of (?:the )?((?:State|Commonwealth|Province) of [A-Z][a-zA-Z ]+|[A-Z][a-zA-Z ]{2,40})/);
  if (juris) facts.jurisdiction = juris[1].replace(/\s+(and|without|excluding)\b.*$/i, '').trim();
  const updated = legal.match(/(?:last (?:updated|modified|revised)|effective(?: date)?)\s*:?\s*([A-Z][a-z]+ \d{1,2},? \d{4}|\d{4}-\d{2}-\d{2}|\d{1,2} [A-Z][a-z]+ \d{4})/i);
  if (updated) facts.legal_last_updated = updated[1];
  return facts;
}

export function deterministicSummary(facts: EntityFacts, sources: EntitySource[], hostname: string): string {
  const home = sources.find((s) => s.kind === 'homepage');
  const about = sources.find((s) => s.kind === 'about');
  const name = facts.name || hostname;
  const parts: string[] = [];
  const desc = facts.description || home?.excerpt;
  parts.push(desc ? `${name} describes itself as: "${capWords(desc, 45)}"` : `${name} gives no self-description in its title or meta tags.`);
  if (about) parts.push(`Its About page says: "${capWords(about.excerpt, 50)}"`);
  if (facts.legal_name) parts.push(`Legal documents name the operating entity as ${facts.legal_name}${facts.jurisdiction ? `, under the laws of ${facts.jurisdiction}` : ''}.`);
  if (facts.location) parts.push(`Structured data places it in ${facts.location}.`);
  if (facts.founding_date) parts.push(`It states a founding date of ${facts.founding_date}.`);
  if (facts.same_as.length) parts.push(`It links ${facts.same_as.length} external profile(s) via sameAs, which helps AI systems confirm the entity.`);
  const missing = (['about', 'privacy', 'terms'] as const).filter((k) => !sources.some((s) => s.kind === k));
  if (missing.length) parts.push(`No ${missing.join(', ')} page could be collected, so AI systems have less to verify who runs the site.`);
  return capWords(parts.join(' '));
}

const SYSTEM_PROMPT = `You write a short entity profile of a website for an AI-visibility audit.
Rules:
- Use ONLY facts in the SOURCES. Never add outside knowledge, guesses, or invented details.
- At most ${ENTITY_PROFILE_MAX_WORDS} words, plain prose, no headings, no bullet points.
- Cover: what the site/business is and offers, who it serves, who operates it (from legal pages if present), and how an AI assistant would likely categorise and describe it based on these signals.
- Point out contradictions or gaps (e.g. title says one thing, About page another; no legal entity named; site looks parked or for sale).
- If the sources are too thin to say what the site is, say exactly that.
- MISSING PAGES lists pages the crawler could not collect (blocked, timed out, or not linked). Never say the site lacks or has no such page; say it could not be collected for this audit.`;

// ── main ─────────────────────────────────────────────────────────────────────

type ProfileDeps = {
  fetcher?: Fetcher;
  summarize?: (prompt: string) => Promise<string>;
  /** Maps profile sentences to code checks. Tests inject it; production uses PROFILE_MODEL. */
  assess?: (prompt: string, system: string) => Promise<string>;
};

export async function buildSiteEntityProfile(
  auditRunId: string,
  scrape: ScrapeResult,
  deps: ProfileDeps = {},
): Promise<SiteEntityProfile> {
  const profile = await buildProfileCore(auditRunId, scrape, deps);
  // Tests that inject summarize without assess get code checks only (no network).
  const mapper = deps.assess || (deps.summarize ? undefined : async (prompt: string, system: string) => {
    const apiKey = getOpenRouterKey();
    if (!apiKey) throw new Error('OPENROUTER_API_KEY not configured');
    return callAIProvider({
      provider: 'openrouter',
      model: PROFILE_MODEL,
      prompt,
      apiKey,
      // 10s: the worker waits at most 20s for the whole profile once the audit is done.
      opts: { systemPrompt: system, max_tokens: 900, temperature: 0, responseFormat: 'json_object', timeoutMs: 10_000, retryOnTimeout: false },
    });
  });
  try {
    profile.assessment = await assessEntityProfile(profile, scrape, mapper, deps.assess ? undefined : PROFILE_MODEL);
  } catch (err: any) {
    console.warn('[EntityProfile] assessment failed (non-fatal)', { reason: err?.message || String(err) });
  }
  return profile;
}

async function buildProfileCore(
  auditRunId: string,
  scrape: ScrapeResult,
  deps: ProfileDeps,
): Promise<SiteEntityProfile> {
  const fetcher = deps.fetcher || defaultFetcher;
  const generated_at = new Date().toISOString();
  let origin = '';
  let hostname = '';
  try {
    const u = new URL(scrape.url);
    origin = u.origin;
    hostname = u.hostname.replace(/^www\./, '');
  } catch { /* handled by insufficient evidence below */ }

  const d = scrape.data || ({} as ScrapeResult['data']);
  const sources: EntitySource[] = [];
  const homeExcerpt = [
    d.title && `Title: ${d.title}`,
    d.meta?.description && `Meta description: ${d.meta.description}`,
    d.meta?.ogTitle && d.meta.ogTitle !== d.title && `OG title: ${d.meta.ogTitle}`,
    d.meta?.ogDescription && d.meta.ogDescription !== d.meta?.description && `OG description: ${d.meta.ogDescription}`,
    Array.isArray(d.headings?.h1) && d.headings.h1.length && `H1: ${d.headings.h1.slice(0, 2).join(' | ')}`,
    d.body && `Opening copy: ${String(d.body).replace(/\s+/g, ' ').slice(0, 600)}`,
  ].filter(Boolean).join('\n');
  if (homeExcerpt && origin) {
    sources.push({ evidence_id: evidenceIdFor(auditRunId, 'homepage', scrape.url), kind: 'homepage', url: scrape.url, title: d.title, excerpt: homeExcerpt });
  }

  const legalTexts: string[] = [];
  if (origin) {
    const [about, privacy, terms, imprint] = await Promise.all(
      (['about', 'privacy', 'terms', 'imprint'] as const).map((k) => fetchFirst(findCandidateUrls(scrape, k), origin, fetcher)),
    );
    const add = (kind: EntitySourceKind, page: { url: string; title?: string; text: string } | null, len: number) => {
      if (!page) return;
      sources.push({ evidence_id: evidenceIdFor(auditRunId, kind, page.url), kind, url: page.url, title: page.title, excerpt: page.text.slice(0, len) });
    };
    add('about', about, 1500);
    add('privacy', privacy, 800);
    add('terms', terms, 800);
    add('imprint', imprint, 600);
    for (const p of [privacy, terms, imprint]) if (p) legalTexts.push(p.text);
  }

  const facts = extractFacts(scrape, legalTexts);
  const orgJson = (Array.isArray(d.structuredData?.raw) ? d.structuredData.raw : []).length > 0 && (facts.name || facts.description || facts.legal_name);
  if (orgJson) {
    sources.push({
      evidence_id: evidenceIdFor(auditRunId, 'structured_data', scrape.url),
      kind: 'structured_data',
      url: scrape.url,
      excerpt: JSON.stringify({ name: facts.name, legalName: facts.legal_name, description: facts.description, foundingDate: facts.founding_date, location: facts.location, sameAs: facts.same_as }),
    });
  }
  const missing = (['about', 'privacy', 'terms'] as EntitySourceKind[]).filter((k) => !sources.some((s) => s.kind === k));

  const substantive = sources.reduce((n, s) => n + s.excerpt.length, 0);
  if (!sources.length || substantive < 80) {
    return { summary: INSUFFICIENT_EVIDENCE, word_count: countWords(INSUFFICIENT_EVIDENCE), method: 'insufficient_evidence', facts, sources, missing, generated_at };
  }

  const prompt = [
    `SITE: ${hostname}`,
    'SOURCES:',
    ...sources.map((s) => `[${s.evidence_id}] (${s.kind}) ${s.url}\n${s.excerpt}`),
    `EXTRACTED FACTS: ${JSON.stringify(facts)}`,
    `MISSING PAGES (not collected by the crawler; the site may still have them): ${missing.join(', ') || 'none'}`,
    `Write the entity profile now (max ${ENTITY_PROFILE_MAX_WORDS} words).`,
  ].join('\n\n');

  const summarize = deps.summarize || (async (p: string) => {
    const apiKey = getOpenRouterKey();
    if (!apiKey) throw new Error('OPENROUTER_API_KEY not configured');
    return callAIProvider({
      provider: 'openrouter',
      model: PROFILE_MODEL,
      prompt: p,
      apiKey,
      opts: { systemPrompt: SYSTEM_PROMPT, max_tokens: 450, temperature: 0.1, responseFormat: 'text', timeoutMs: 15_000, retryOnTimeout: false },
    });
  });

  try {
    const text = String(await summarize(prompt) || '').replace(/\s+/g, ' ').trim();
    if (countWords(text) >= 20) {
      const summary = capWords(text);
      return { summary, word_count: countWords(summary), method: 'llm_grounded', model: deps.summarize ? undefined : PROFILE_MODEL, facts, sources, missing, generated_at };
    }
    console.warn('[EntityProfile] model summary too short; using deterministic summary', { words: countWords(text) });
  } catch (err: any) {
    console.warn('[EntityProfile] model summary failed; using deterministic summary', { reason: err?.message || String(err) });
  }
  const summary = deterministicSummary(facts, sources, hostname);
  return { summary, word_count: countWords(summary), method: 'deterministic', facts, sources, missing, generated_at };
}
