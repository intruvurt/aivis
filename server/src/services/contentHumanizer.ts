/**
 * contentHumanizer.ts
 *
 * Two-pass pipeline that removes AI writing patterns and injects human voice.
 *
 * Pass 1 — Deterministic (no AI, no cost, always runs):
 *   Mechanical pattern removal: curly quotes, emoji in headings, title-case headings,
 *   excessive bold, excessive em dashes, filler phrases, knowledge-cutoff disclaimers,
 *   chatbot communication artifacts, "In conclusion" / "To summarize" endings.
 *
 * Pass 2 — AI semantic rewrite (uses provider chain, gracefully degrades):
 *   Semantic AI pattern removal: AI vocabulary words, inflated significance language,
 *   promotional tone, vague attributions, -ing superficial analyses, negative parallelisms,
 *   rule-of-three overuse, elegant variation, generic conclusions, sycophancy.
 *   Also injects actual voice: opinions, rhythm variation, specific feelings, first person.
 *
 * Based on Wikipedia's "Signs of AI writing" (WikiProject AI Cleanup).
 */

import { callAIProvider, PROVIDERS } from './aiProviders.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface HumanizerOptions {
  /** Pass a hint about the intended tone so the AI pass matches it. */
  tone?: 'technical' | 'casual' | 'professional' | 'narrative';
  /** Skip the AI semantic pass (faster, cheaper, mechanical fixes only). */
  mechanicalOnly?: boolean;
  /** Max milliseconds to wait for the AI pass before falling back. */
  timeoutMs?: number;
}

export interface HumanizerResult {
  text: string;
  mechanicalChanges: string[];
  semanticRewritten: boolean;
  error?: string;
}

// ─── Pattern constants ────────────────────────────────────────────────────────

// Words that appear at dramatically higher rates in post-2023 AI text.
// Source: Wikipedia "Signs of AI writing" — Pattern 7.
const AI_VOCAB_WORDS = [
  'additionally', 'align with', 'crucial', 'delve', 'emphasizing', 'enduring',
  'enhance', 'fostering', 'garner', 'highlight', 'interplay', 'intricate',
  'intricacies', 'pivotal', 'showcase', 'tapestry', 'testament', 'underscore',
  'valuable', 'vibrant', 'landscape', 'foundational', 'comprehensive',
  'groundbreaking', 'nestled', 'renowned', 'breathtaking', 'transformative',
  'revolutionary', 'innovative', 'cutting-edge', 'synergy', 'leverage',
  'game-changer', 'disruptive', 'seamless', 'holistic', 'robust', 'dynamic',
];

// Phrases signalling inflated significance — Pattern 1.
const SIGNIFICANCE_PHRASES = [
  /stands?\s+as\s+a/gi,
  /serves?\s+as\s+a/gi,
  /marks?\s+a\s+(pivotal|key|crucial|significant|vital)/gi,
  /represents?\s+a\s+(pivotal|key|shift|turning point)/gi,
  /is\s+a\s+testament\s+to/gi,
  /is\s+a\s+reminder\s+of/gi,
  /setting\s+the\s+stage\s+for/gi,
  /reflecting\s+broader/gi,
  /contributes?\s+to\s+the/gi,
  /symbolizing\s+its\s+(ongoing|enduring|lasting)/gi,
  /indelible\s+mark/gi,
  /deeply\s+rooted/gi,
  /evolving\s+landscape/gi,
  /focal\s+point/gi,
];

// Filler phrases to strip — Pattern 22.
const FILLER_MAP: [RegExp, string][] = [
  [/\bin order to\b/gi, 'to'],
  [/\bdue to the fact that\b/gi, 'because'],
  [/\bat this point in time\b/gi, 'now'],
  [/\bin the event that\b/gi, 'if'],
  [/\bhas the ability to\b/gi, 'can'],
  [/\bit is important to note that\b/gi, ''],
  [/\bit should be noted that\b/gi, ''],
  [/\bplease note that\b/gi, ''],
  [/\bworthwhile to\b/gi, 'worth'],
  [/\bwith that said,?\s*/gi, ''],
  [/\bthat being said,?\s*/gi, ''],
  [/\bwithout further ado,?\s*/gi, ''],
];

// Chatbot communication artifacts — Pattern 19.
const CHATBOT_ARTIFACTS = [
  /^(Of course!?|Certainly!?|Absolutely!?|Sure!?|Great question!?)[,\s]*/gim,
  /^(I hope this helps\.?|Let me know if you.{0,50}|Would you like me to.{0,100})/gim,
  /^Here is (a|an|the) .{0,60}:/gim,
];

// Knowledge-cutoff disclaimers — Pattern 20.
const KNOWLEDGE_CUTOFF_PATTERNS = [
  /as of my (last |training |knowledge )?(cutoff|update|data)[^.]*\./gi,
  /up to my (last )?training (update|data)[^.]*\./gi,
  /while specific details (are|remain) (limited|scarce|unavailable)[^.]*\./gi,
  /based on available information[^.]*\./gi,
  /as of \[?date\]?[^.]*\./gi,
];

// Generic positive conclusions — Pattern 24.
const CONCLUSION_PATTERNS = [
  /the future (looks|is|remains) (bright|promising|exciting)[^.]*\./gi,
  /exciting times (lie|are) ahead[^.]*\./gi,
  /this represents a (major|significant|key) step in the right direction[^.]*\./gi,
  /continue(s|ing)? (their|its|the) journey toward excellence[^.]*\./gi,
];

// ─── Pass 1: Deterministic mechanical fixes ───────────────────────────────────

export function mechanicalHumanize(text: string): { text: string; changes: string[] } {
  const changes: string[] = [];
  let out = text;

  // Pattern 18 — Curly quotes → straight quotes
  const beforeQuotes = out;
  out = out.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  if (out !== beforeQuotes) changes.push('Replaced curly quotes with straight quotes');

  // Pattern 17 — Strip emojis from headings and bullet points
  const emojiRe = /[\u{1F000}-\u{1FFFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu;
  out = out.replace(/^(#{1,6}\s*)(.+)$/gm, (_, hashes, content) => {
    const clean = content.replace(emojiRe, '').trim();
    return clean !== content ? `${hashes}${clean}` : _;
  });
  out = out.replace(/^(\s*[-*+]\s*)(.+)$/gm, (_, bullet, content) => {
    const clean = content.replace(emojiRe, '').trim();
    return clean !== content ? `${bullet}${clean}` : _;
  });
  if (out !== text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')) {
    changes.push('Removed emojis from headings and list items');
  }

  // Pattern 16 — Title Case headings → sentence case
  const beforeHeadings = out;
  out = out.replace(/^(#{1,6}\s+)(.+)$/gm, (_, hashes, title) => {
    // Skip if already lowercase or is a proper noun (all-caps word count ≤ 1)
    const words = title.trim().split(/\s+/);
    const titleCaseCount = words.filter((w: string) => w.length > 3 && w[0] === w[0].toUpperCase() && w[0] !== w[0].toLowerCase()).length;
    if (titleCaseCount >= 2) {
      // Convert to sentence case: uppercase first word, lowercase the rest (preserve proper nouns heuristically)
      const sentenceCase = words.map((w: string, i: number) => {
        if (i === 0) return w; // Keep first word capitalisation
        // Keep words that look like proper nouns (all caps, or known acronyms pattern)
        if (/^[A-Z]{2,}$/.test(w)) return w; // Acronyms
        return w.toLowerCase();
      }).join(' ');
      return `${hashes}${sentenceCase}`;
    }
    return _;
  });
  if (out !== beforeHeadings) changes.push('Converted title-case headings to sentence case');

  // Pattern 14 — Reduce mechanical bold overuse (bold phrases > 6 words are rarely justified)
  const beforeBold = out;
  out = out.replace(/\*\*([^*]{40,})\*\*/g, '$1');
  if (out !== beforeBold) changes.push('Removed bold on overly long phrases (>40 chars)');

  // Pattern 13 — Em dash overuse: replace non-range em dashes with commas or parens
  // Keep em dashes that represent ranges (e.g. 2020—2024) or markdown-formatted ranges
  const beforeEmDash = out;
  out = out.replace(/(\w)\s*—\s*(\w)/g, (match, before, after) => {
    // If both sides are numbers, it's a range — keep it
    if (/\d/.test(before) && /\d/.test(after)) return match;
    return `${before}, ${after}`;
  });
  // Replace sentence-breaking em dashes (em dash at sentence boundaries)
  out = out.replace(/([.!?])\s*—\s*/g, '$1 ');
  out = out.replace(/\s*—\s*([A-Z])/g, '. $1');
  if (out !== beforeEmDash) changes.push('Reduced em dash overuse (replaced with commas/periods)');

  // Pattern 22 — Filler phrases
  const beforeFiller = out;
  for (const [pattern, replacement] of FILLER_MAP) {
    out = out.replace(pattern, replacement);
  }
  // Collapse double spaces left by empty replacements
  out = out.replace(/  +/g, ' ').replace(/ \./g, '.');
  if (out !== beforeFiller) changes.push('Removed filler phrases');

  // Pattern 20 — Knowledge-cutoff disclaimers
  const beforeCutoff = out;
  for (const pattern of KNOWLEDGE_CUTOFF_PATTERNS) {
    out = out.replace(pattern, '');
  }
  if (out !== beforeCutoff) changes.push('Removed AI knowledge-cutoff disclaimers');

  // Pattern 19 — Chatbot communication artifacts
  const beforeArtifacts = out;
  for (const pattern of CHATBOT_ARTIFACTS) {
    out = out.replace(pattern, '');
  }
  if (out !== beforeArtifacts) changes.push('Removed chatbot communication artifacts (e.g. "I hope this helps")');

  // Pattern 24 — Generic positive conclusions
  const beforeConclusions = out;
  for (const pattern of CONCLUSION_PATTERNS) {
    out = out.replace(pattern, '');
  }
  if (out !== beforeConclusions) changes.push('Removed generic positive conclusion phrases');

  // Significance phrase strip — Pattern 1 (partial: mechanical ones only)
  const beforeSig = out;
  for (const pattern of SIGNIFICANCE_PHRASES) {
    // Replace full phrase with a simple "is" where possible
    out = out.replace(pattern, (match) => {
      if (/stands?\s+as\s+a/i.test(match)) return 'is a';
      if (/serves?\s+as\s+a/i.test(match)) return 'is a';
      if (/marks?\s+a/i.test(match)) return 'was a';
      if (/represents?\s+a/i.test(match)) return 'is a';
      return '';
    });
  }
  if (out !== beforeSig) changes.push('Replaced inflated significance language (stands as / serves as / testament)');

  // Pattern 15 — Inline-header vertical lists: "**Label:** description" → prose
  // Flag but don't auto-fix (requires semantic understanding of the list items)
  const hasInlineHeaders = /^\*\*[A-Z][^:*]{1,40}:\*\*/m.test(out);
  if (hasInlineHeaders) changes.push('[NEEDS AI] Detected inline-header vertical list pattern — flagged for semantic pass');

  // Tidy up trailing whitespace and multiple blank lines
  out = out.replace(/[ \t]+$/gm, '');
  out = out.replace(/\n{3,}/g, '\n\n');

  return { text: out.trim(), changes };
}

// ─── Pass 2: AI semantic rewrite system prompt ────────────────────────────────

function buildHumanizerPrompt(text: string, tone: string): string {
  return `You are a writing editor. Your job is to rewrite the text below to sound like it was written by a thoughtful human expert, not an AI.

TONE: ${tone}

THE 24 AI WRITING PATTERNS TO FIX (remove all of them):

CONTENT PATTERNS:
1. INFLATED SIGNIFICANCE — Remove "stands as a", "serves as a testament to", "marks a pivotal moment", "reflects broader", "setting the stage for", "evolving landscape", "indelible mark". Replace with direct statements. Before: "This marks a pivotal moment in regional statistics." After: "This changed how regional statistics were collected."
2. NOTABILITY CLAIMS — Remove vague claims of importance. Before: "cited in leading publications with 500K followers." After: "In a 2024 NYT interview, she argued..."
3. SUPERFICIAL -ING PHRASES — Remove trailing "-ing" phrases bolted on for fake depth. Before: "The colors resonate, symbolizing the landscape, reflecting community connection." After: "The colors reference local bluebonnets and the Gulf coast."
4. PROMOTIONAL LANGUAGE — Remove: vibrant, rich (figurative), profound, nestled, breathtaking, groundbreaking, renowned, boasts, showcasing, commitment to. Be neutral and specific.
5. VAGUE ATTRIBUTIONS — Replace "Experts argue", "Observers believe", "Industry reports suggest" with specific sources. If no source is known, say "no source" rather than inventing one.
6. CHALLENGES/FUTURE SECTIONS — Replace formulaic "Despite challenges... future outlook..." with specific facts.

LANGUAGE PATTERNS:
7. AI VOCABULARY — Remove or replace: additionally, align with, crucial, delve, emphasizing, enduring, enhance, fostering, garner, highlight (verb), interplay, intricate/intricacies, pivotal, showcase, tapestry, testament, underscore, valuable, vibrant, landscape (abstract), comprehensive, groundbreaking, seamless, holistic, robust, dynamic, transformative, revolutionary, synergy, leverage, game-changer.
8. COPULA AVOIDANCE — Replace "serves as", "stands as", "boasts", "features" with simple "is", "has", "are".
9. NEGATIVE PARALLELISMS — Remove "It's not just about X, it's Y" and "Not only X, but Y" constructions. Say the thing directly.
10. RULE OF THREE — Break up forced triads. "innovation, inspiration, and industry insights" → pick the most important one.
11. ELEGANT VARIATION — Stop cycling synonyms. Use one word for one thing.
12. FALSE RANGES — Remove "from X to Y" where X and Y aren't on a meaningful scale.

STYLE PATTERNS:
13. EM DASH OVERUSE — (already partially fixed; check for remaining em dashes that aren't number ranges)
14. BOLD OVERUSE — Remove bold from phrases that don't genuinely need emphasis.
15. INLINE-HEADER LISTS — Convert "**Label:** Description" bullet lists to flowing prose.
16. TITLE CASE HEADINGS — (already fixed; verify no new ones crept in)
17. EMOJIS — (already fixed; verify none remain in headings/bullets)

COMMUNICATION PATTERNS:
19. CHATBOT ARTIFACTS — Remove "I hope this helps", "Of course!", "Would you like me to..."
20. KNOWLEDGE-CUTOFF DISCLAIMERS — Remove "As of my training data...", "While specific details are scarce..."
21. SYCOPHANTIC TONE — Remove "Great question!", "You're absolutely right!", "Excellent point."

FILLER AND HEDGING:
22. FILLER — "in order to" → "to", "due to the fact that" → "because", "it is important to note that" → remove it.
23. EXCESSIVE HEDGING — Remove double-qualifiers: "could potentially possibly", "might arguably". One qualifier maximum.
24. GENERIC CONCLUSIONS — Remove "The future looks bright", "Exciting times lie ahead", "journey toward excellence".

ADDING HUMAN VOICE (required — not optional):
- Have opinions. React to facts. "I genuinely don't know how to feel about this" beats neutral reporting.
- Vary sentence rhythm. Short punchy sentence. Then a longer one that takes its time getting where it's going.
- Acknowledge complexity and mixed feelings where appropriate.
- Use "I" when it fits the tone.
- Be specific about feelings: not "this is concerning" but "there's something unsettling about..."
- Let some mess in. Perfect structure feels algorithmic.

RULES:
- Preserve ALL specific facts, numbers, names, dates, URLs. Never invent new facts.
- Preserve the document structure (headings, lists) unless the structure itself is the problem.
- If a section has no AI patterns, leave it alone. Do not rewrite healthy prose.
- Return ONLY the rewritten text. No preamble, no explanation, no "Here is the rewritten version:".

---

TEXT TO REWRITE:

${text}`;
}

// ─── Main export ──────────────────────────────────────────────────────────────

export async function humanizeContent(
  text: string,
  opts: HumanizerOptions = {},
): Promise<HumanizerResult> {
  const { tone = 'professional', mechanicalOnly = false, timeoutMs = 45_000 } = opts;

  if (!text || text.trim().length === 0) {
    return { text, mechanicalChanges: [], semanticRewritten: false, error: 'Empty input' };
  }

  // ── Pass 1: Deterministic ─────────────────────────────────────────────────
  const { text: pass1Text, changes } = mechanicalHumanize(text);

  if (mechanicalOnly || PROVIDERS.length === 0) {
    return { text: pass1Text, mechanicalChanges: changes, semanticRewritten: false };
  }

  // ── Pass 2: AI semantic rewrite ───────────────────────────────────────────
  const prompt = buildHumanizerPrompt(pass1Text, tone);

  // We don't need the most powerful model for this — any competent model works.
  // Use the provider chain in order; stop at the first success.
  // Each provider gets its own deadline so a slow first provider doesn't starve later ones.
  for (const provider of PROVIDERS.slice(0, 4)) {
    const deadline = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
    try {
      const aiResult = await Promise.race([
        callAIProvider({
          provider: provider.provider,
          model: provider.model,
          prompt,
          apiKey: process.env.OPENROUTER_API_KEY || '',
          opts: {
            temperature: 0.45, // Low enough to stay faithful, high enough to vary phrasing
            max_tokens: Math.min(8000, Math.ceil(pass1Text.length * 2)),
            responseFormat: 'text',
          },
        }),
        deadline,
      ]);

      if (!aiResult) continue; // Timed out or empty

      const rewritten = String(aiResult).trim();

      // Sanity check: result should be at least 50% the length of input
      if (rewritten.length < pass1Text.length * 0.5) {
        console.warn('[Humanizer] AI pass returned suspiciously short output — skipping');
        continue;
      }

      // Run mechanical pass again on AI output to catch any patterns the model reintroduced
      const { text: finalText, changes: pass2Changes } = mechanicalHumanize(rewritten);
      const allChanges = [...changes];
      if (pass2Changes.length) allChanges.push(`[post-AI cleanup] ${pass2Changes.join('; ')}`);

      return { text: finalText, mechanicalChanges: allChanges, semanticRewritten: true };
    } catch (err) {
      console.warn(`[Humanizer] Provider ${provider.model} failed:`, (err as Error)?.message || err);
    }
  }

  // All providers failed — return mechanical-only result
  return {
    text: pass1Text,
    mechanicalChanges: changes,
    semanticRewritten: false,
    error: 'AI semantic pass failed (all providers exhausted); mechanical fixes applied',
  };
}

// ─── Quick pattern audit (no rewrite — just flags what's wrong) ──────────────

export function auditAiPatterns(text: string): {
  score: number; // 0 (very AI) to 100 (clean)
  flags: string[];
} {
  const flags: string[] = [];
  const lower = text.toLowerCase();

  // AI vocabulary density
  const aiWordCount = AI_VOCAB_WORDS.filter(w => lower.includes(w)).length;
  if (aiWordCount >= 5) flags.push(`Heavy AI vocabulary (${aiWordCount} words: ${AI_VOCAB_WORDS.filter(w => lower.includes(w)).slice(0, 5).join(', ')}...)`);
  else if (aiWordCount >= 2) flags.push(`Moderate AI vocabulary (${AI_VOCAB_WORDS.filter(w => lower.includes(w)).join(', ')})`);

  // Significance language
  const sigMatches = SIGNIFICANCE_PHRASES.filter(p => p.test(text));
  sigMatches.forEach(p => p.lastIndex = 0); // Reset stateful regexes
  if (sigMatches.length) flags.push(`Inflated significance language (${sigMatches.length} patterns)`);

  // Em dashes
  const emDashCount = (text.match(/—/g) || []).length;
  if (emDashCount > 3) flags.push(`Em dash overuse (${emDashCount} instances)`);

  // Bold overuse
  const boldCount = (text.match(/\*\*[^*]+\*\*/g) || []).length;
  if (boldCount > 5) flags.push(`Bold overuse (${boldCount} bolded phrases)`);

  // Title case headings
  const titleCaseHeadings = (text.match(/^#{1,6}\s+([A-Z][a-z]+ [A-Z])/gm) || []).length;
  if (titleCaseHeadings > 0) flags.push(`Title case headings (${titleCaseHeadings})`);

  // Rule of three
  const ruleOfThree = (text.match(/\w+,\s+\w+,\s+and\s+\w+/g) || []).length;
  if (ruleOfThree > 3) flags.push(`Rule of three overuse (${ruleOfThree} instances)`);

  // Negative parallelism
  if (/it'?s not (just|merely|only).*it'?s/i.test(text)) flags.push("Negative parallelism (\"It's not just X, it's Y\")");

  // Filler
  const fillerFound = FILLER_MAP.filter(([p]) => p.test(text)).map(([p]) => { p.lastIndex = 0; return p.source.replace(/\\b/g, ''); });
  if (fillerFound.length) flags.push(`Filler phrases: ${fillerFound.slice(0, 3).join(', ')}`);

  // Curly quotes
  if (/[‘’“”]/.test(text)) flags.push('Curly quotes');

  // Emojis in headings
  if (/^#{1,6}.*[\u{1F000}-\u{1FFFF}]/mu.test(text)) flags.push('Emojis in headings');

  // Generic conclusions
  if (CONCLUSION_PATTERNS.some(p => p.test(text))) {
    CONCLUSION_PATTERNS.forEach(p => p.lastIndex = 0);
    flags.push('Generic positive conclusion');
  }

  // Knowledge cutoff
  if (KNOWLEDGE_CUTOFF_PATTERNS.some(p => p.test(text))) {
    KNOWLEDGE_CUTOFF_PATTERNS.forEach(p => p.lastIndex = 0);
    flags.push('Knowledge-cutoff disclaimer present');
  }

  // Sycophancy
  if (/great question|you're absolutely right|excellent point/i.test(text)) flags.push('Sycophantic phrasing');

  // Sentence structure monotony (all sentences similar length)
  const sentences = text.match(/[^.!?]+[.!?]/g) || [];
  if (sentences.length >= 6) {
    const lengths = sentences.map(s => s.split(/\s+/).length);
    const avg = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance = lengths.reduce((sum, l) => sum + Math.pow(l - avg, 2), 0) / lengths.length;
    if (variance < 8) flags.push('Monotone sentence rhythm (low variance in sentence length)');
  }

  // Score: 100 minus 8 per flag, minimum 0
  const score = Math.max(0, 100 - flags.length * 8);

  return { score, flags };
}
