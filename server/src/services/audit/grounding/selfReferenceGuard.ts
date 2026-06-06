/**
 * Self-Reference Guard (anti-contamination)
 *
 * When the audit target is NOT aivis.biz, no finding/summary should describe
 * the AiVIS entity. The deterministic finding generator cannot produce this
 * (it interpolates only target scrape values), so this guard is the safety net
 * for any LLM-polished narrative and the validation gate.
 *
 * When the target IS aivis.biz (dogfood), AiVIS self-references are expected
 * and allowed — that path can be verified against the canonical self-facts in
 * server/src/agents/brandIntegrity/aivisEntityAuthorityFacts.ts.
 */

// Distinctive AiVIS-entity tokens. Methodology nouns alone (e.g. a generic
// "BRAG evidence id") are intentionally NOT here — only identity markers that,
// in a foreign target's findings, can only mean self-contamination.
const SELF_ENTITY_TOKENS: string[] = [
  'aivis.biz',
  'AiVIS Cite Ledger',
  'AIVIS Cite Ledger',
  'founder@aivis.biz',
  'Ryan Mason',
  'Q140074484',
  'Q140074864',
  'Intruvurt',
  'dobleduche',
  'web4aidev',
];

const NEUTRAL_REPLACEMENT = 'the audited site';

export interface ContaminationResult {
  /** True only for foreign targets that contain self tokens. */
  contaminated: boolean;
  /** True when the target host is aivis.biz (self-audit / dogfood). */
  isSelfTarget: boolean;
  matchedTokens: string[];
}

export function isAivisHost(targetUrl: string): boolean {
  try {
    const host = new URL(targetUrl).host.toLowerCase().replace(/^www\./, '');
    return host === 'aivis.biz';
  } catch {
    return /(^|\/\/|\.)aivis\.biz/i.test(targetUrl);
  }
}

function findTokens(text: string): string[] {
  const lower = text.toLowerCase();
  const hits = new Set<string>();
  for (const token of SELF_ENTITY_TOKENS) {
    if (lower.includes(token.toLowerCase())) hits.add(token);
  }
  return [...hits];
}

/**
 * Scan arbitrary narrative strings for self-entity tokens.
 * For self-targets this always reports contaminated:false (expected content).
 */
export function scanForSelfReferences(targetUrl: string, texts: Array<string | undefined>): ContaminationResult {
  const isSelf = isAivisHost(targetUrl);
  const matched = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const t of findTokens(text)) matched.add(t);
  }
  return {
    isSelfTarget: isSelf,
    contaminated: !isSelf && matched.size > 0,
    matchedTokens: [...matched],
  };
}

/**
 * Replace self-entity tokens in a narrative string with a neutral phrase.
 * No-op for self-targets. Returns the (possibly) cleaned text.
 */
export function sanitizeNarrative(targetUrl: string, text: string): string {
  if (isAivisHost(targetUrl) || !text) return text;
  let out = text;
  for (const token of SELF_ENTITY_TOKENS) {
    out = out.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), NEUTRAL_REPLACEMENT);
  }
  return out;
}

export const __SELF_ENTITY_TOKENS = SELF_ENTITY_TOKENS;
