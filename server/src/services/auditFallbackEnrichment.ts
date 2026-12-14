/**
 * Deterministic helpers that keep audits from shipping thin or misleading
 * output when provider-backed scoring is missing or truncated.
 *
 * Everything here is derived from scraped page evidence only. Nothing is
 * inferred, so it is safe to show next to (or in place of) model output.
 */

const STOPWORDS = new Set(
  (
    'a an and are as at be by can for from has have how in into is it its of on or our ' +
    'that the their this to we what when where which who why will with you your more ' +
    'about all also any but do does get just like make most new not now one only out ' +
    'over so than then there these they us use using was were how-to vs via best top ' +
    'home page welcome learn read click here menu login sign up free'
  ).split(/\s+/),
);

const NEGATIVE_REASON =
  /\b(missing|no |none|not |lack|lacks|absent|thin|weak|low|too |only|insufficient|poor|broken|fails?|failed|without|limited|unclear|duplicate|blocked|noindex|slow|short|long)\b/i;

/** True when a scoring-bound reason describes a problem rather than a strength. */
export function isNegativeReason(reason: string): boolean {
  return NEGATIVE_REASON.test(` ${String(reason || '')} `);
}

/** Split evidence-bound reasons into strengths and improvements by their wording. */
export function classifyReasons(reasons: string[]): {
  strengths: string[];
  improvements: string[];
} {
  const strengths: string[] = [];
  const improvements: string[] = [];
  for (const r of reasons || []) {
    const text = String(r || '').trim();
    if (!text) continue;
    (isNegativeReason(text) ? improvements : strengths).push(text);
  }
  return { strengths, improvements };
}

function cleanText(s: unknown): string {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map(cleanText).filter(Boolean);
}

/**
 * Topical keywords from title, H1, H2 and meta description.
 * Returns 1-3 word phrases ranked by how many of those sources use them.
 */
export function extractDeterministicKeywords(sd: any, max = 10): string[] {
  const sources: Array<{ text: string; weight: number }> = [
    { text: cleanText(sd?.title), weight: 3 },
    ...asStringArray(sd?.headings?.h1).map((t) => ({ text: t, weight: 3 })),
    ...asStringArray(sd?.headings?.h2).slice(0, 20).map((t) => ({ text: t, weight: 2 })),
    { text: cleanText(sd?.meta?.description), weight: 2 },
  ].filter((s) => s.text.length > 0);

  const scores = new Map<string, number>();
  for (const { text, weight } of sources) {
    const tokens = text
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1);
    const seen = new Set<string>();
    for (let n = 1; n <= 3; n++) {
      for (let i = 0; i + n <= tokens.length; i++) {
        const gram = tokens.slice(i, i + n);
        if (STOPWORDS.has(gram[0]) || STOPWORDS.has(gram[gram.length - 1])) continue;
        if (n === 1 && (gram[0].length < 4 || /^\d+$/.test(gram[0]))) continue;
        const phrase = gram.join(' ');
        if (seen.has(phrase)) continue;
        seen.add(phrase);
        // Multi-word phrases are more specific, so they get a small bonus.
        scores.set(phrase, (scores.get(phrase) || 0) + weight + (n - 1) * 0.5);
      }
    }
  }

  const ranked = [...scores.entries()]
    .filter(([, score]) => score >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);

  const out: string[] = [];
  for (const [phrase] of ranked) {
    // Skip phrases fully contained in an already chosen, longer phrase.
    if (out.some((p) => p.includes(phrase))) continue;
    out.push(phrase);
    if (out.length >= max) break;
  }
  return out;
}

/** Collect `name` values for entity-like JSON-LD nodes. */
function collectJsonLdNames(node: any, out: Set<string>, depth = 0): void {
  if (!node || depth > 6) return;
  if (Array.isArray(node)) {
    node.forEach((n) => collectJsonLdNames(n, out, depth + 1));
    return;
  }
  if (typeof node !== 'object') return;
  const type = Array.isArray(node['@type']) ? node['@type'].join(' ') : String(node['@type'] || '');
  if (
    typeof node.name === 'string' &&
    /Organization|Corporation|LocalBusiness|Brand|Product|SoftwareApplication|Person|Service|WebSite/i.test(type)
  ) {
    const name = cleanText(node.name);
    if (name && name.length <= 80) out.add(name);
  }
  for (const key of ['@graph', 'publisher', 'author', 'brand', 'provider', 'creator', 'manufacturer', 'offers', 'itemListElement']) {
    if (node[key]) collectJsonLdNames(node[key], out, depth + 1);
  }
}

/**
 * Brand and entity names declared on the page: JSON-LD names, og:site_name,
 * and the brand segment of the title ("Page | Brand").
 */
export function extractDeterministicEntities(sd: any, host: string, max = 8): string[] {
  const names = new Set<string>();
  const html = String(sd?.html || '');

  const ldBlocks = html.match(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of ldBlocks.slice(0, 20)) {
    const body = block.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
    try {
      collectJsonLdNames(JSON.parse(body), names);
    } catch {
      /* invalid JSON-LD is reported elsewhere */
    }
  }

  const ogSite =
    html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i)?.[1];
  if (ogSite) names.add(cleanText(ogSite));

  const title = cleanText(sd?.title);
  const parts = title.split(/\s[|\-–—·:]\s/).map(cleanText).filter(Boolean);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (last.length <= 40) names.add(last);
  }

  const out = [...names].filter((n) => n.length >= 2);
  if (out.length === 0 && host) {
    const bare = host.replace(/^www\./, '').split('.')[0];
    if (bare) out.push(bare);
  }
  return out.slice(0, max);
}

export interface AnalysisGapReport {
  filled: string[];
  thinFields: string[];
}

/**
 * Fill fields that a truncated or incomplete provider payload left empty,
 * using the deterministic analysis for the same crawl. Provider values are
 * never overwritten; only missing or near-empty fields are backfilled.
 */
export function backfillAnalysisGaps(ai: any, deterministic: any): AnalysisGapReport {
  const filled: string[] = [];
  const thinFields: string[] = [];
  if (!ai || typeof ai !== 'object' || !deterministic) return { filled, thinFields };

  const arr = (v: unknown) => (Array.isArray(v) ? v : []);

  if (arr(ai.topical_keywords).length === 0 && arr(deterministic.topical_keywords).length > 0) {
    ai.topical_keywords = deterministic.topical_keywords;
    filled.push('topical_keywords');
  }
  if (arr(ai.brand_entities).length === 0 && arr(deterministic.brand_entities).length > 0) {
    ai.brand_entities = deterministic.brand_entities;
    filled.push('brand_entities');
  }
  if (arr(ai.content_highlights).length === 0 && arr(deterministic.content_highlights).length > 0) {
    ai.content_highlights = deterministic.content_highlights;
    filled.push('content_highlights');
  }
  if (arr(ai.key_takeaways).length === 0) {
    thinFields.push('key_takeaways');
  }

  const recs = arr(ai.recommendations);
  if (recs.length < 3) {
    const seen = new Set(recs.map((r: any) => cleanText(r?.title).toLowerCase()));
    const extra = arr(deterministic.recommendations).filter(
      (r: any) => !seen.has(cleanText(r?.title).toLowerCase()),
    );
    if (extra.length > 0) {
      ai.recommendations = [...recs, ...extra.slice(0, 6 - recs.length)];
      filled.push('recommendations');
    }
  }

  // Category grades: add any required category the provider dropped.
  const grades = arr(ai.category_grades);
  const have = new Set(grades.map((g: any) => cleanText(g?.label)));
  const missing = arr(deterministic.category_grades).filter((g: any) => !have.has(cleanText(g?.label)));
  if (missing.length > 0) {
    ai.category_grades = [...grades, ...missing];
    filled.push('category_grades');
  }

  return { filled, thinFields };
}
