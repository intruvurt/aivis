/**
 * entityProfile.ts, deterministic entity-profile builder (no AI).
 *
 * Reasons from a website's own copy, title, meta description, body, /about page,
 * and any known topic/keyword seeds, to derive the real niche + ranked topic
 * phrases that ground natural, entity-based query generation.
 *
 * Single source of truth shared by:
 *   - existenceMapper.ts  → existence.typed_query_pack (typed, per-entity queries)
 *   - queryGenerator.ts   → citations.query_pack (8-group citation test pack)
 *
 * Fully deterministic and network-bounded, so it runs even when AI providers
 * are unavailable.
 */

const TOPIC_STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'with', 'at', 'by', 'from',
  'up', 'about', 'into', 'over', 'after', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'do', 'does', 'did', 'have', 'has', 'had', 'can', 'could', 'will', 'would', 'should', 'may',
  'might', 'must', 'shall', 'this', 'subscribe', 'connect', 'that', 'these', 'those', 'it', 'its', 'we', 'you', 'your',
  'our', 'their', 'they', 'them', 'us', 'as', 'if', 'then', 'than', 'so', 'such', 'no', 'not',
  'all', 'any', 'each', 'more', 'most', 'other', 'some', 'what', 'which', 'who', 'when', 'where',
  'why', 'how', 'here', 'there', 'also', 'just', 'only', 'home', 'page', 'contact', 'privacy',
  'terms', 'login', 'sign', 'menu', 'search', 'click', 'read', 'learn', 'get', 'new', 'best',
  // Web/marketing noise that frequently pollutes topic phrases
  'cookie', 'banner', 'update', 'newsletter', 'blog', 'story', 'stories', 'latest', 'trending',
  // Contractions and site-chrome words ("let's build", "reload to refresh")
  'let', 'lets', 'reload', 'refresh', 'session', 'tab', 'window', 'skip', 'toggle', 'navigation',
]);

function tokenizeForTopics(text: string): string[] {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && w.length < 24 && !/^\d+$/.test(w));
}

/** Rank real multi-word topic phrases from copy, weighting headings higher. */
export function extractTopicPhrases(text: string, headings: string[] = [], max = 10): string[] {
  const tokens = tokenizeForTopics(text);
  const counts = new Map<string, number>();
  const add = (phrase: string, weight = 1) => counts.set(phrase, (counts.get(phrase) ?? 0) + weight);

  for (let i = 0; i < tokens.length - 1; i++) {
    const a = tokens[i];
    const b = tokens[i + 1];
    if (TOPIC_STOPWORDS.has(a) || TOPIC_STOPWORDS.has(b)) continue;
    add(`${a} ${b}`);
    const c = tokens[i + 2];
    if (c && !TOPIC_STOPWORDS.has(c)) add(`${a} ${b} ${c}`);
  }
  for (const h of headings) {
    const ht = tokenizeForTopics(h).filter((w) => !TOPIC_STOPWORDS.has(w));
    for (let i = 0; i < ht.length - 1; i++) add(`${ht[i]} ${ht[i + 1]}`, 3);
  }

  // Lower frequency floor on thin pages to avoid returning nothing on sparse copy
  const minCount = tokens.length < 300 ? 1 : 2;
  return [...counts.entries()]
    .filter(([, c]) => c >= minCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([phrase]) => phrase);
}

/** Derive a concise niche string from the strongest evidenced signals. */
export function deriveNiche(
  metaDesc: string,
  topics: string[],
  schemaTypes: string[] = [],
): string | undefined {
  if (topics.length > 0) return topics.slice(0, 2).join(', ');
  const desc = String(metaDesc || '').trim();
  if (desc) {
    const firstClause = desc.split(/[.|–,:;]/)[0].trim();
    if (firstClause.length >= 8) return firstClause.slice(0, 90);
  }
  const bizType = schemaTypes.find((t) => /organization|business|product|service|software/i.test(t));
  return bizType || undefined;
}

const UI_BOILERPLATE_PATTERNS: RegExp[] = [
  /you signed (in|out) (with|in) another tab or window\.?/gi,
  /you switched accounts on another tab or window\.?/gi,
  /reload to refresh your session\.?/gi,
  /skip to (main )?content/gi,
  /toggle navigation/gi,
  /dismiss alert/gi,
  /we use cookies[^.]*\./gi,
  /accept (all )?cookies/gi,
  /enable javascript[^.]*\./gi,
];

/**
 * Page text without site chrome. Navigation menus, headers, footers, banners
 * and "reload your session" notices are the same on every page of a site and
 * used to win the topic ranking (e.g. GitHub's /about produced "another tab
 * window reload"). Prefer <main>/<article> when the page has one.
 */
export function extractMainContentText(html: string): string {
  let body = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<template[\s\S]*?<\/template>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');
  const main = body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || body.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  if (main && main.replace(/<[^>]+>/g, ' ').trim().length > 200) body = main;
  body = body
    .replace(/<(nav|header|footer|aside|form|dialog)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (_m, code: string) => {
      const n = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      return Number.isFinite(n) && n > 31 && n < 0x10ffff ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&[a-z]+;/gi, ' ');
  for (const pattern of UI_BOILERPLATE_PATTERNS) body = body.replace(pattern, ' ');
  return body.replace(/\s+/g, ' ').trim();
}

/** Best-effort, bounded, parallel fetch of the /about page text. Non-fatal → ''. */
export async function fetchAboutPageText(url: string): Promise<string> {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return '';
  }
  const candidates = [`${origin}/about`, `${origin}/about-us`, `${origin}/company`, `${origin}/team`];

  const fetchOne = async (target: string): Promise<string> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(target, {
        signal: controller.signal,
        redirect: 'follow',
        headers: { 'user-agent': 'AiVIS-EntityProfile/1.0', accept: 'text/html' },
      });
      if (!res.ok) return '';
      const html = await res.text();
      const text = extractMainContentText(html);
      return text.length > 200 ? text.slice(0, 4000) : '';
    } catch {
      return '';
    } finally {
      clearTimeout(timer);
    }
  };

  const settled = await Promise.allSettled(candidates.map(fetchOne));
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) return r.value;
  }
  return '';
}

export interface EntityProfile {
  niche?: string;
  topics: string[];
  description?: string;
  /**
   * 0–1 composite confidence in the entity profile.
   * Computed deterministically from evidence signal density.
   * Gate: query generation should not proceed below 0.30.
   */
  confidenceScore: number;
  /**
   * Claims sourced from schema.org types, about-page text, and structured data.
   * These are relatively trustworthy and may ground query generation.
   */
  verifiedFacts: string[];
  /**
   * Claims sourced from homepage/landing copy (meta desc, hero text).
   * These are marketing assertions — do NOT use as entity facts in query prompts.
   */
  claimSignals: string[];
}

export interface EntityProfileInput {
  url: string;
  title?: string;
  metaDescription?: string;
  /** Rendered body text, when available (audit/scrape path). */
  body?: string;
  /** Heading texts (H1/H2), weighted higher in topic ranking. */
  headings?: string[];
  /** schema.org @type values, used as a niche fallback. */
  schemaTypes?: string[];
  /** Known topic/keyword/entity seeds folded into ranking and preserved. */
  seedTopics?: string[];
  /** Pre-fetched about text, to skip the network fetch. */
  aboutText?: string;
  /** Fetch /about when aboutText is not supplied. Default true. */
  fetchAbout?: boolean;
}

/**
 * Build the entity profile that grounds natural query generation: a real niche
 * + ranked topic phrases + best description, reasoned from the supplied copy
 * and (optionally) the /about page.
 */
// Words that indicate a marketing tagline, not a technical topic.
// A heading dominated by these words is not usable as a product category.
const MARKETING_TAGLINE_WORDS = new Set([
  'weekend', 'million', 'millions', 'billion', 'faster', 'smarter', 'easier',
  'imagine', 'dream', 'future', 'transform', 'revolution', 'revolutionize',
  'scale', 'build', 'launch', 'ship', 'grow', 'succeed', 'love',
  'welcome', 'hello', 'introducing', 'meet', 'discover', 'join', 'sign',
  'start', 'today', 'now', 'free', 'save', 'unlimited', 'powerful',
  'simple', 'easy', 'fast', 'instant', 'never', 'always', 'every',
  'everything', 'anything', 'world', 'change', 'changed', 'changing',
  // AI-tool / SaaS fluff terms that pollute niche headings
  'innovation', 'innovate', 'impact', 'next', 'generation', 'intelligent', 'smart',
]);

function isMarketingTagline(text: string): boolean {
  if (!text) return false;
  const words = text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 3) return false; // short headings are probably product names
  const marketingCount = words.filter(w => MARKETING_TAGLINE_WORDS.has(w)).length;
  // If >25% of words are marketing buzzwords, treat as tagline.
  // Lowered from 0.3: SaaS headings commonly blend product name + 1-2 buzzwords
  // which crosses 30% on short phrases but is still a tagline, not a category.
  return (marketingCount / words.length) > 0.25;
}

/** Truncate text to `max` chars, cutting at the last sentence boundary to avoid mid-sentence clips. */
function bestEffortSnippet(text: string, max = 220): string | undefined {
  const trimmed = String(text || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= max) return trimmed;
  const slice = trimmed.slice(0, max);
  const lastPeriod = slice.lastIndexOf('.');
  return (lastPeriod > 40 ? slice.slice(0, lastPeriod + 1) : slice).trim();
}

export async function buildEntityProfile(input: EntityProfileInput): Promise<EntityProfile> {
  const metaDesc = (input.metaDescription ?? '').trim();
  const seedTopics = (input.seedTopics ?? []).map((s) => String(s || '').trim()).filter(Boolean);
  const aboutText =
    input.aboutText ?? (input.fetchAbout === false ? '' : await fetchAboutPageText(input.url));

  const corpus = [
    input.title ?? '',
    metaDesc,
    (input.body ?? '').slice(0, 8000),
    seedTopics.join(' '),
    aboutText,
  ].join(' \n ');

  // Filter out marketing taglines from headings — they produce garbage topics like
  // "build weekend", "scale millions" that pollute every generated query.
  const filteredHeadings = (input.headings ?? []).filter(h => !isMarketingTagline(h));
  const headings = [...filteredHeadings, ...seedTopics];
  const ranked = extractTopicPhrases(corpus, headings);

  // Preserve multi-word seed topics even if they fall below the frequency floor.
  const topics = [...ranked];
  for (const seed of seedTopics) {
    const s = seed.toLowerCase();
    if (s.includes(' ') && s.length > 4 && !topics.includes(s)) topics.push(s);
  }

  // Strip person-name phrases that originate from /about page bios and would
  // otherwise seed queries like "who is Ryan Mason".
  // Topics are lowercased by extractTopicPhrases. We match a known first-name list
  // against the first word so we don't accidentally strip product/tech phrases.
  const COMMON_FIRST_NAMES = new Set([
    'james', 'john', 'robert', 'michael', 'william', 'david', 'richard', 'joseph', 'thomas', 'charles',
    'christopher', 'daniel', 'matthew', 'anthony', 'mark', 'donald', 'steven', 'paul', 'andrew', 'joshua',
    'kenneth', 'kevin', 'brian', 'george', 'timothy', 'ronald', 'edward', 'jason', 'jeffrey', 'ryan',
    'jacob', 'gary', 'nicholas', 'eric', 'jonathan', 'stephen', 'larry', 'justin', 'scott', 'brandon',
    'benjamin', 'samuel', 'raymond', 'frank', 'gregory', 'alexander', 'patrick', 'jack', 'dennis', 'tyler',
    'mary', 'patricia', 'jennifer', 'linda', 'barbara', 'elizabeth', 'susan', 'jessica', 'sarah', 'karen',
    'lisa', 'nancy', 'betty', 'margaret', 'sandra', 'ashley', 'dorothy', 'kimberly', 'emily', 'donna',
    'michelle', 'carol', 'amanda', 'melissa', 'deborah', 'stephanie', 'rebecca', 'sharon', 'laura', 'cynthia',
    'kathleen', 'amy', 'angela', 'shirley', 'anna', 'brenda', 'pamela', 'emma', 'nicole', 'helen', 'samantha',
    'ryan', 'mason', 'taylor', 'jordan', 'morgan', 'casey', 'riley', 'jamie', 'alex', 'drew',
  ]);
  const looksLikePersonName = (phrase: string): boolean => {
    const parts = phrase.trim().split(/\s+/);
    if (parts.length !== 2) return false;
    const [first, last] = parts;
    return COMMON_FIRST_NAMES.has(first) && /^[a-z]{2,15}$/.test(last);
  };

  const trimmedTopics = topics.filter((t) => !looksLikePersonName(t)).slice(0, 8);
  const niche = deriveNiche(metaDesc, trimmedTopics, input.schemaTypes ?? []);
  const description = bestEffortSnippet(metaDesc || (input.body ?? ''));

  // ── Evidence confidence scoring (deterministic, no AI) ──────────────────
  // Score reflects how much real evidence exists to ground query generation.
  // Any individual site can score 0–1; gate threshold is 0.30.
  let confidenceScore = 0;
  if (trimmedTopics.length >= 3) confidenceScore += 0.25;
  else if (trimmedTopics.length >= 1) confidenceScore += 0.10;
  // niche resolved from topics (strong signal) vs meta-desc fallback (weak)
  if (niche && trimmedTopics.length > 0) confidenceScore += 0.20;
  if ((input.schemaTypes ?? []).length > 0) confidenceScore += 0.20;
  if (aboutText.length > 100) confidenceScore += 0.15;
  if (description) confidenceScore += 0.10;
  if ((input.seedTopics ?? []).length > 0) confidenceScore += 0.10;
  confidenceScore = Math.min(1, Math.round(confidenceScore * 100) / 100);

  // ── Claims vs verified facts separation ─────────────────────────────────
  // verifiedFacts: from schema types + about page (more trustworthy)
  // claimSignals:  from homepage copy / meta description (marketing assertions)
  const verifiedFacts: string[] = [
    ...(input.schemaTypes ?? []).map((t) => `schema:${t}`),
    ...(aboutText.length > 100 ? [`about_page:present`] : []),
  ];
  const claimSignals: string[] = [
    ...(metaDesc ? [`meta_desc:${metaDesc.slice(0, 120)}`] : []),
    ...(filteredHeadings.slice(0, 4).map((h) => `heading:${h.slice(0, 80)}`)),
  ];

  return { niche, topics: trimmedTopics, description, confidenceScore, verifiedFacts, claimSignals };
}
