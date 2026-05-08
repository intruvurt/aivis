type EvidenceStrength = 'direct' | 'partial' | 'weak';

export type Layer1Entity = {
  name: string;
  raw_context: string;
  raw_text: string;
};

export type RankedMention = {
  name: string;
  position: number;
  context: string;
  evidence_strength: EvidenceStrength;
};

export type ValidCitation = {
  name: string;
  confidence: number;
  reason: string;
};

export type RejectedCitation = {
  name: string;
  reason: string;
};

export type ExtractionCitation = {
  brand: string;
  position: number;
  confidence: number;
  context: string;
  source_strength: 'high' | 'medium' | 'low';
};

export type ExtractionContract = {
  query_id: string;
  engine: string;
  timestamp: number;
  entities: Layer1Entity[];
  citations: ExtractionCitation[];
  ranked_mentions: RankedMention[];
  missing_data_flags: string[];
  confidence: number;
  valid_citations: ValidCitation[];
  rejected: RejectedCitation[];
  visibility_score: number;
  coverage_density: number;
};

const GENERIC_TERMS = new Set([
  'ai tools',
  'tools',
  'platforms',
  'platform',
  'solutions',
  'software',
  'systems',
  'system',
  'providers',
  'services',
  'service',
]);

const TITLE_CASE_STOPWORDS = new Set([
  'The', 'A', 'An', 'And', 'Or', 'For', 'To', 'From', 'By', 'With', 'In', 'On', 'At', 'Of',
  'Best', 'Top', 'How', 'What', 'Why', 'When', 'Where', 'This', 'That', 'These', 'Those',
]);

function normalizeText(value: string): string {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function normalizeDomain(input: string): string {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProto = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    return new URL(withProto).hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^www\./, '').replace(/^https?:\/\//, '').split('/')[0];
  }
}

function domainRoot(domain: string): string {
  const host = normalizeDomain(domain);
  const parts = host.split('.').filter(Boolean);
  if (parts.length >= 2) return parts[parts.length - 2];
  return parts[0] || '';
}

function displayFromRoot(root: string): string {
  return root
    .split(/[-_]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function extractUrls(text: string): string[] {
  const regex = /(https?:\/\/[^\s)\]}"']+)/gi;
  const hits = text.match(regex) || [];
  return Array.from(new Set(hits.map((u) => u.replace(/[.,;:!?]+$/g, ''))));
}

function isGeneric(name: string): boolean {
  const n = normalizeText(name).toLowerCase();
  if (!n) return true;
  if (GENERIC_TERMS.has(n)) return true;
  if (/^[a-z\s]+$/.test(n) && n.split(' ').length >= 2 && n.length < 14) return true;
  return false;
}

function layer1EntityIsolation(text: string, candidates: string[]): Layer1Entity[] {
  const normalized = normalizeText(text);
  const found = new Map<string, Layer1Entity>();

  for (const candidate of candidates) {
    const c = normalizeText(candidate);
    if (!c) continue;
    const regex = new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const match = normalized.match(regex);
    if (match) {
      found.set(c.toLowerCase(), { name: c, raw_text: match[0], raw_context: match[0] });
    }
  }

  const urls = extractUrls(normalized);
  for (const url of urls) {
    const root = domainRoot(url);
    if (!root) continue;
    const display = displayFromRoot(root);
    if (!isGeneric(display)) {
      found.set(display.toLowerCase(), { name: display, raw_text: root, raw_context: root });
    }
  }

  const properNounRegex = /\b([A-Z][A-Za-z0-9]+(?:\s+[A-Z][A-Za-z0-9]+){0,2})\b/g;
  let match: RegExpExecArray | null;
  while ((match = properNounRegex.exec(normalized)) !== null) {
    const raw = normalizeText(match[1]);
    if (!raw) continue;
    const tokens = raw.split(' ');
    if (tokens.length === 1 && tokens[0].length < 4) continue;
    if (tokens.every((token) => TITLE_CASE_STOPWORDS.has(token))) continue;
    if (isGeneric(raw)) continue;
    found.set(raw.toLowerCase(), { name: raw, raw_text: raw, raw_context: raw });
  }

  return Array.from(found.values()).slice(0, 40);
}

function layer2PositionAndContext(text: string, entities: Layer1Entity[]): RankedMention[] {
  const lower = text.toLowerCase();
  const sentences = splitSentences(text);
  const rows: Array<{ idx: number; row: RankedMention }> = [];

  for (const entity of entities) {
    const needle = (entity.raw_text || entity.name).toLowerCase();
    if (!needle) continue;
    const idx = lower.indexOf(needle);
    if (idx < 0) continue;

    const context = sentences.find((line) => line.toLowerCase().includes(needle)) || text.slice(Math.max(0, idx - 90), idx + 190);
    const mentionCount = (lower.match(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;

    const evidence_strength: EvidenceStrength = mentionCount >= 2
      ? 'direct'
      : context.length >= 80
        ? 'partial'
        : 'weak';

    rows.push({
      idx,
      row: {
        name: entity.name,
        position: 0,
        context: normalizeText(context).slice(0, 260),
        evidence_strength,
      },
    });
  }

  rows.sort((a, b) => a.idx - b.idx);
  return rows.map((item, i) => ({ ...item.row, position: i + 1 }));
}

function layer3CitationValidator(ranked: RankedMention[], knownCandidates: string[]): {
  valid_citations: ValidCitation[];
  rejected: RejectedCitation[];
} {
  const candidateSet = new Set(knownCandidates.map((item) => normalizeText(item).toLowerCase()).filter(Boolean));
  const valid_citations: ValidCitation[] = [];
  const rejected: RejectedCitation[] = [];

  for (const mention of ranked) {
    const name = normalizeText(mention.name);
    const lower = name.toLowerCase();

    if (!name || isGeneric(name)) {
      rejected.push({ name: name || 'unknown', reason: 'generic_or_ambiguous' });
      continue;
    }

    const hasCandidateSupport = candidateSet.has(lower);
    const looksLikeProperEntity = /[A-Z]/.test(name) || /[0-9]/.test(name);

    if (!hasCandidateSupport && !looksLikeProperEntity) {
      rejected.push({ name, reason: 'not_referenceable_entity' });
      continue;
    }

    const base = mention.evidence_strength === 'direct' ? 0.92 : mention.evidence_strength === 'partial' ? 0.72 : 0.52;
    const positionBias = mention.position === 1 ? 0.08 : mention.position <= 3 ? 0.05 : mention.position <= 5 ? 0.02 : 0;
    const confidence = Number(Math.min(0.99, base + positionBias).toFixed(2));

    valid_citations.push({
      name,
      confidence,
      reason: hasCandidateSupport ? 'known_reference_match' : 'explicit_text_entity',
    });
  }

  return { valid_citations, rejected };
}

function mapStrength(strength: EvidenceStrength): 'high' | 'medium' | 'low' {
  if (strength === 'direct') return 'high';
  if (strength === 'partial') return 'medium';
  return 'low';
}

function explicitMentionWeight(strength: EvidenceStrength): number {
  if (strength === 'direct') return 1;
  if (strength === 'partial') return 0.6;
  return 0.3;
}

function positionStrength(position: number): number {
  if (position <= 1) return 1;
  if (position <= 3) return 0.8;
  if (position <= 5) return 0.6;
  return 0.4;
}

function contextClarity(context: string, strength: EvidenceStrength): number {
  const base = strength === 'direct' ? 1 : strength === 'partial' ? 0.65 : 0.35;
  const lower = context.toLowerCase();
  const cueBoost = /(recommend|best|alternative|compare|vs|use|trusted|official)/.test(lower) ? 0.1 : 0;
  return Math.min(1, base + cueBoost);
}

function computeCitationConfidence(mention: RankedMention): number {
  const score =
    explicitMentionWeight(mention.evidence_strength) * 0.6 +
    positionStrength(mention.position) * 0.2 +
    contextClarity(mention.context, mention.evidence_strength) * 0.2;
  return Number(Math.max(0, Math.min(1, score)).toFixed(2));
}

export function extractStructuredEvidence(params: {
  queryId: string;
  engine: string;
  text: string;
  brand: string;
  domain: string;
  competitorDomains?: string[];
}): ExtractionContract {
  const text = String(params.text || '');
  const brand = normalizeText(params.brand);
  const domain = normalizeDomain(params.domain);
  const competitors = (params.competitorDomains || []).map(normalizeDomain).filter(Boolean);

  const candidateEntities = [
    brand,
    displayFromRoot(domainRoot(domain)),
    domainRoot(domain),
    ...competitors.map(domainRoot),
    ...competitors.map((comp) => displayFromRoot(domainRoot(comp))),
  ].map(normalizeText).filter(Boolean);

  const entities = layer1EntityIsolation(text, candidateEntities);
  const ranked_mentions = layer2PositionAndContext(text, entities);
  const { valid_citations, rejected } = layer3CitationValidator(ranked_mentions, candidateEntities);

  const citations: ExtractionCitation[] = ranked_mentions
    .filter((mention) => valid_citations.some((v) => v.name.toLowerCase() === mention.name.toLowerCase()))
    .map((mention) => ({
      brand: mention.name,
      position: mention.position,
      confidence: computeCitationConfidence(mention),
      context: mention.context,
      source_strength: mapStrength(mention.evidence_strength),
    }));

  const missing_data_flags: string[] = [];
  if (entities.length === 0) missing_data_flags.push('no_entities_detected');
  if (ranked_mentions.length === 0) missing_data_flags.push('no_ranked_mentions');
  if (citations.length === 0) missing_data_flags.push('no_valid_citations');

  const confidence = citations.length > 0
    ? Number((citations.reduce((sum, row) => sum + row.confidence, 0) / citations.length).toFixed(2))
    : 0;

  const visibility_score = ranked_mentions.length > 0
    ? Number((citations.length / ranked_mentions.length).toFixed(2))
    : 0;

  const coverage_density = entities.length > 0
    ? Number((citations.length / entities.length).toFixed(2))
    : 0;

  return {
    query_id: params.queryId,
    engine: params.engine,
    timestamp: new Date().getTime(),
    entities,
    citations,
    ranked_mentions,
    missing_data_flags,
    confidence,
    valid_citations,
    rejected,
    visibility_score,
    coverage_density,
  };
}
