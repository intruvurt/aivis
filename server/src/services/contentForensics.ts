/**
 * contentForensics.ts — Deep parse of the actual scraped content.
 *
 * Where evidenceExtractor checks that signals EXIST (title present, schema
 * present), this module reads what the page actually SAYS and grades it:
 *
 *   depth-gauge    content length & substance vs thin-content thresholds
 *   plain-read     readability of the real body text (sentence load, word load)
 *   promise-match  does the body deliver what the meta description promises?
 *   echo-lines     duplicated sentences that no human would write twice
 *   stuffing-gauge unnatural term repetition (reads like a machine wrote it)
 *   title-thread   title / H1 / OG title telling the same story
 *
 * Every record is REPLAYABLE: it carries the SHA-256 of the exact text slice
 * analyzed, the measured values, the fixed thresholds, and plain-language
 * replay steps. Same input → same record, byte for byte (no AI calls, no
 * randomness, no timestamps inside verdicts). No-drift safe.
 *
 * Storage: the report rides inside the persisted audit result, so it is
 * pullable through the existing audit fetch + JSON export paths and is covered
 * by the same immutability guarantees as the rest of the audit record.
 */

import { createHash } from 'crypto';
import type { ScrapeResult } from './scraper.js';
import type {
  ContentForensicsReport,
  ForensicRecord,
  ForensicVerdict,
} from '../../../shared/types.js';

export type { ContentForensicsReport, ForensicRecord, ForensicVerdict };

const VERSION = 'forensics-v1';
const MAX_EXCERPTS = 4;
const MAX_EXCERPT_CHARS = 160;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function clip(text: string): string {
  const t = text.trim();
  return t.length > MAX_EXCERPT_CHARS ? `${t.slice(0, MAX_EXCERPT_CHARS - 1)}…` : t;
}

/** Split body text into sentences. Deterministic, no NLP dependency. */
function splitSentences(body: string): string[] {
  return body
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 20 && /[a-z]/i.test(s));
}

/** Normalize a sentence for duplicate comparison. */
function normalizeSentence(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z][a-z'-]{1,}/g) || [];
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'all', 'can', 'her', 'was',
  'one', 'our', 'out', 'has', 'have', 'this', 'that', 'with', 'they', 'from',
  'will', 'what', 'when', 'your', 'their', 'there', 'been', 'more', 'into',
  'than', 'them', 'then', 'were', 'which', 'while', 'about', 'after', 'also',
  'because', 'between', 'both', 'each', 'how', 'its', 'most', 'other', 'over',
  'some', 'such', 'these', 'those', 'through', 'under', 'very', 'where', 'who',
  'why', 'would', 'should', 'could', 'does', 'doing', 'just', 'like', 'only',
]);

function contentTokens(text: string): string[] {
  return tokenize(text).filter((t) => t.length >= 4 && !STOPWORDS.has(t));
}

/** Count syllables for Flesch — heuristic vowel-group counter. */
function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/e$/, '');
  const groups = w.match(/[aeiouy]+/g);
  return Math.max(1, groups ? groups.length : 1);
}

// ─── Checks ──────────────────────────────────────────────────────────────────

function checkDepthGauge(body: string, wordCount: number): ForensicRecord {
  const sentences = splitSentences(body);
  const paragraphs = body.split(/\n\s*\n/).filter((p) => p.trim().length > 40);
  const verdict: ForensicVerdict = wordCount >= 600 ? 'clear' : wordCount >= 250 ? 'caution' : 'flag';

  return {
    id: 'depth-gauge',
    name: 'Depth Gauge',
    verdict,
    measured: {
      words: wordCount,
      sentences: sentences.length,
      paragraphs: paragraphs.length,
    },
    threshold: 'clear at 600+ words, caution at 250–599, flag under 250',
    explanation:
      verdict === 'clear'
        ? `The page carries ${wordCount} words of extractable text across ${sentences.length} sentences — enough substance for an AI system to quote it rather than summarize around it.`
        : verdict === 'caution'
          ? `Only ${wordCount} words of extractable text. AI systems can read the page, but there is little here to quote; answers will lean on other sources.`
          : `${wordCount} words is thin-content territory. There is almost nothing for an answer engine to extract, so the page contributes near-zero citable material.`,
    replay: 'View the rendered page source, strip tags/scripts/styles, and count whitespace-separated words in the remaining text.',
    input_sha256: sha256(body),
  };
}

function checkPlainRead(body: string): ForensicRecord {
  const sentences = splitSentences(body);
  const words = tokenize(body);
  const inputHash = sha256(body);

  if (sentences.length < 3 || words.length < 50) {
    return {
      id: 'plain-read',
      name: 'Plain Read',
      verdict: 'caution',
      measured: { sentences: sentences.length, words: words.length },
      threshold: 'needs at least 3 sentences and 50 words to grade readability',
      explanation: 'Too little prose on the page to grade how it reads. That itself is a signal: there is no narrative for an AI system to follow.',
      replay: 'Strip the page to its visible text and confirm fewer than 3 full sentences remain.',
      input_sha256: inputHash,
    };
  }

  const avgSentenceLen = words.length / sentences.length;
  const syllables = words.reduce((acc, w) => acc + countSyllables(w), 0);
  const avgSyllables = syllables / words.length;
  // Flesch Reading Ease, standard coefficients
  const flesch = Math.round(206.835 - 1.015 * avgSentenceLen - 84.6 * avgSyllables);
  const longSentences = sentences.filter((s) => tokenize(s).length > 35);

  const verdict: ForensicVerdict = flesch >= 50 ? 'clear' : flesch >= 30 ? 'caution' : 'flag';

  return {
    id: 'plain-read',
    name: 'Plain Read',
    verdict,
    measured: {
      flesch_reading_ease: flesch,
      avg_sentence_words: Math.round(avgSentenceLen * 10) / 10,
      sentences_over_35_words: longSentences.length,
    },
    threshold: 'clear at Flesch 50+, caution at 30–49, flag under 30',
    explanation:
      verdict === 'clear'
        ? `Flesch ${flesch}: the prose reads cleanly. Sentences average ${Math.round(avgSentenceLen)} words, which extraction models segment without losing meaning.`
        : verdict === 'caution'
          ? `Flesch ${flesch}: dense reading. ${longSentences.length} sentence(s) run past 35 words — extraction models tend to truncate or misattribute clauses at that length.`
          : `Flesch ${flesch}: this text is hard going for humans and harder for extractors. Long, clause-heavy sentences get split mid-thought when AI systems quote them.`,
    replay: 'Compute Flesch Reading Ease (206.835 − 1.015×avg sentence length − 84.6×avg syllables per word) over the visible body text.',
    input_sha256: inputHash,
    excerpts: longSentences.slice(0, 2).map(clip),
  };
}

function checkPromiseMatch(metaDescription: string, body: string): ForensicRecord {
  const desc = (metaDescription || '').trim();
  const inputHash = sha256(`${desc}\n---\n${body}`);

  if (!desc) {
    return {
      id: 'promise-match',
      name: 'Promise Match',
      verdict: 'flag',
      measured: { description_terms: 0, terms_found_in_body: 0, coverage_pct: 0 },
      threshold: 'clear at 60%+ of description terms delivered in the body',
      explanation: 'No meta description to hold the page against. The page makes no promise, so search and AI surfaces write their own — usually worse — summary of it.',
      replay: 'Check the page head for <meta name="description">; confirm it is absent or empty.',
      input_sha256: inputHash,
    };
  }

  const promiseTerms = Array.from(new Set(contentTokens(desc)));
  const bodyTokenSet = new Set(contentTokens(body));
  const delivered = promiseTerms.filter((t) => bodyTokenSet.has(t));
  const missing = promiseTerms.filter((t) => !bodyTokenSet.has(t));
  const coverage = promiseTerms.length > 0 ? Math.round((delivered.length / promiseTerms.length) * 100) : 0;

  const verdict: ForensicVerdict = coverage >= 60 ? 'clear' : coverage >= 35 ? 'caution' : 'flag';

  return {
    id: 'promise-match',
    name: 'Promise Match',
    verdict,
    measured: {
      description_terms: promiseTerms.length,
      terms_found_in_body: delivered.length,
      coverage_pct: coverage,
    },
    threshold: 'clear at 60%+ of description terms delivered in the body, caution at 35–59%, flag under 35%',
    explanation:
      verdict === 'clear'
        ? `The body delivers ${coverage}% of the terms the meta description promises. The page says what its summary claims it says — the intent thread holds.`
        : `The meta description promises ${promiseTerms.length} substantive terms; the body only delivers ${delivered.length} (${coverage}%). ${missing.length > 0 ? `Missing from the copy: ${missing.slice(0, 6).join(', ')}.` : ''} When the summary and the page disagree, AI systems trust neither.`,
    replay: 'Take the substantive words (4+ letters, non-stopword) from the meta description and check each one for presence in the visible body text.',
    input_sha256: inputHash,
    excerpts: [clip(desc)],
  };
}

function checkEchoLines(body: string): ForensicRecord {
  const sentences = splitSentences(body);
  const inputHash = sha256(body);
  const seen = new Map<string, { text: string; count: number }>();

  for (const s of sentences) {
    const norm = normalizeSentence(s);
    if (norm.length < 25) continue; // short fragments repeat legitimately
    const entry = seen.get(norm);
    if (entry) entry.count++;
    else seen.set(norm, { text: s, count: 1 });
  }

  const echoes = Array.from(seen.values())
    .filter((e) => e.count >= 2)
    .sort((a, b) => b.count - a.count);
  const echoedSentenceTotal = echoes.reduce((acc, e) => acc + e.count, 0);
  const echoRatio = sentences.length > 0 ? echoedSentenceTotal / sentences.length : 0;

  const verdict: ForensicVerdict = echoes.length === 0 ? 'clear' : echoRatio <= 0.1 ? 'caution' : 'flag';

  return {
    id: 'echo-lines',
    name: 'Echo Lines',
    verdict,
    measured: {
      distinct_repeated_sentences: echoes.length,
      total_echoed_occurrences: echoedSentenceTotal,
      echo_ratio_pct: Math.round(echoRatio * 100),
    },
    threshold: 'clear at zero repeats, caution when echoes are ≤10% of sentences, flag above 10%',
    explanation:
      verdict === 'clear'
        ? 'No sentence appears twice. The copy reads as written-once human language, which is exactly what extraction models reward.'
        : verdict === 'caution'
          ? `${echoes.length} sentence(s) repeat verbatim — likely template or component boilerplate bleeding into the content. Humans do not write the same sentence twice; extractors notice.`
          : `${Math.round(echoRatio * 100)}% of the page's sentences are verbatim repeats. That pattern reads as generated or templated text, and AI systems discount pages that echo themselves.`,
    replay: 'Split the visible body text into sentences, normalize case and punctuation, and count any sentence of 25+ characters that occurs more than once.',
    input_sha256: inputHash,
    excerpts: echoes.slice(0, MAX_EXCERPTS).map((e) => `×${e.count}: ${clip(e.text)}`),
  };
}

function checkStuffingGauge(body: string): ForensicRecord {
  const tokens = contentTokens(body);
  const inputHash = sha256(body);

  if (tokens.length < 80) {
    return {
      id: 'stuffing-gauge',
      name: 'Stuffing Gauge',
      verdict: 'clear',
      measured: { content_words: tokens.length },
      threshold: 'needs 80+ content words to grade term repetition',
      explanation: 'Not enough content words to measure repetition patterns. No stuffing verdict issued.',
      replay: 'Count non-stopword words of 4+ letters in the visible body text; confirm fewer than 80.',
      input_sha256: inputHash,
    };
  }

  const freq = new Map<string, number>();
  for (const t of tokens) freq.set(t, (freq.get(t) || 0) + 1);
  const sorted = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]);
  const [topTerm, topCount] = sorted[0];
  const topRatio = topCount / tokens.length;
  const top3Ratio = sorted.slice(0, 3).reduce((acc, [, c]) => acc + c, 0) / tokens.length;

  const verdict: ForensicVerdict = topRatio <= 0.04 ? 'clear' : topRatio <= 0.07 ? 'caution' : 'flag';

  return {
    id: 'stuffing-gauge',
    name: 'Stuffing Gauge',
    verdict,
    measured: {
      content_words: tokens.length,
      top_term: topTerm,
      top_term_count: topCount,
      top_term_pct: Math.round(topRatio * 1000) / 10,
      top_3_terms_pct: Math.round(top3Ratio * 1000) / 10,
    },
    threshold: 'clear when the top term is ≤4% of content words, caution at 4–7%, flag above 7%',
    explanation:
      verdict === 'clear'
        ? `Term distribution looks like natural writing — the most-used content word ("${topTerm}") is only ${Math.round(topRatio * 1000) / 10}% of the text.`
        : verdict === 'caution'
          ? `"${topTerm}" appears ${topCount} times (${Math.round(topRatio * 1000) / 10}% of content words). That is heavier than natural prose; one more push and it reads as keyword targeting.`
          : `"${topTerm}" is ${Math.round(topRatio * 1000) / 10}% of all content words — no human writes like that. Stuffed copy gets classified as low-quality by the same models you want citing you.`,
    replay: 'Count non-stopword words of 4+ letters in the visible body text and divide the most frequent term’s count by the total.',
    input_sha256: inputHash,
  };
}

function checkTitleThread(title: string, h1: string, ogTitle: string): ForensicRecord {
  const inputHash = sha256(`${title}\n${h1}\n${ogTitle}`);
  const present = [
    ['title', title],
    ['h1', h1],
    ['og:title', ogTitle],
  ].filter(([, v]) => (v || '').trim().length > 0) as Array<[string, string]>;

  if (present.length < 2) {
    return {
      id: 'title-thread',
      name: 'Title Thread',
      verdict: 'flag',
      measured: { surfaces_present: present.length },
      threshold: 'needs at least 2 of title / H1 / og:title to compare; all 3 should share terms',
      explanation: `Only ${present.length} of the three naming surfaces (title tag, H1, og:title) exists. The page cannot tell a consistent story about itself with the surfaces missing.`,
      replay: 'Check the page for <title>, the first <h1>, and <meta property="og:title">; confirm which are absent.',
      input_sha256: inputHash,
    };
  }

  // Pairwise term overlap between the naming surfaces
  const sets = present.map(([name, v]) => [name, new Set(contentTokens(v))] as const);
  let worstOverlap = 1;
  let worstPair = '';
  for (let i = 0; i < sets.length; i++) {
    for (let j = i + 1; j < sets.length; j++) {
      const [nameA, a] = sets[i];
      const [nameB, b] = sets[j];
      if (a.size === 0 || b.size === 0) continue;
      const shared = Array.from(a).filter((t) => b.has(t)).length;
      const overlap = shared / Math.min(a.size, b.size);
      if (overlap < worstOverlap) {
        worstOverlap = overlap;
        worstPair = `${nameA} vs ${nameB}`;
      }
    }
  }

  const pct = Math.round(worstOverlap * 100);
  const verdict: ForensicVerdict = pct >= 50 ? 'clear' : pct >= 25 ? 'caution' : 'flag';

  return {
    id: 'title-thread',
    name: 'Title Thread',
    verdict,
    measured: { surfaces_present: present.length, weakest_pair: worstPair || 'n/a', weakest_overlap_pct: pct },
    threshold: 'clear when every pair of naming surfaces shares 50%+ of terms, caution at 25–49%, flag under 25%',
    explanation:
      verdict === 'clear'
        ? 'Title, H1, and og:title share their core terms — one entity, one story, on every surface a machine reads first.'
        : `The weakest pair (${worstPair}) shares only ${pct}% of its terms. When the tab title, the page heading, and the share card describe different things, AI systems treat them as conflicting identity claims.`,
    replay: 'Compare the substantive words of the title tag, first H1, and og:title pairwise; report the lowest shared-term percentage.',
    input_sha256: inputHash,
    excerpts: present.map(([name, v]) => `${name}: ${clip(v)}`),
  };
}

// ─── Entry point ─────────────────────────────────────────────────────────────

export function runContentForensics(scrape: ScrapeResult): ContentForensicsReport {
  const d = scrape.data;
  const body = (d.body || '').trim();
  const wordCount = d.wordCount || tokenize(body).length;

  const records: ForensicRecord[] = [
    checkDepthGauge(body, wordCount),
    checkPlainRead(body),
    checkPromiseMatch(d.meta?.description || '', body),
    checkEchoLines(body),
    checkStuffingGauge(body),
    checkTitleThread(d.title || '', d.headings?.h1?.[0] || '', d.meta?.ogTitle || ''),
  ];

  const summary = { clear: 0, caution: 0, flag: 0 };
  for (const r of records) summary[r.verdict]++;

  return {
    version: VERSION,
    url: scrape.url,
    body_sha256: sha256(body),
    records,
    summary,
  };
}
