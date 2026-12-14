export type ForgeNodeType = 'entity' | 'metric' | 'topic';

export interface ForgeEntityNode {
  id: string;
  name: string;
  type: ForgeNodeType;
  relevance: number;
  mentions: number;
  pageCount: number;
}

export interface ForgeRelation {
  source: string;
  target: string;
  type: 'co_occurrence';
  weight: number;
  relation?: string;
}

export interface ForgeGraphData {
  nodes: ForgeEntityNode[];
  links: ForgeRelation[];
}

export interface ForgeSourcePage {
  id: string;
  title: string;
  content: string;
}

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'from',
  'this',
  'your',
  'into',
  'are',
  'was',
  'were',
  'about',
  'have',
  'has',
  'will',
  'their',
  'there',
  'which',
  'what',
  'when',
  'where',
  'how',
  'can',
  'could',
  'should',
  'would',
  'our',
  'you',
  'its',
  'than',
  'then',
  'also',
  'not',
  'but',
]);

function normalizeToken(raw: string): string {
  return raw
    .replace(/[^A-Za-z0-9\-\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyToken(name: string): ForgeNodeType {
  if (/\d/.test(name) || /(score|index|rate|probability|coverage|confidence)/i.test(name)) {
    return 'metric';
  }
  if (name.split(' ').length >= 3) {
    return 'topic';
  }
  return 'entity';
}

function extractCandidates(text: string): string[] {
  const clean = normalizeToken(text);
  const candidates = new Set<string>();

  const titleCaseMatches = clean.match(/\b(?:[A-Z][a-z0-9]+(?:\s+[A-Z][a-z0-9]+){0,3})\b/g) || [];
  for (const phrase of titleCaseMatches) {
    const token = normalizeToken(phrase);
    if (token.length < 3) continue;
    candidates.add(token);
  }

  const acronymMatches = clean.match(/\b[A-Z]{2,8}\b/g) || [];
  for (const acronym of acronymMatches) {
    if (acronym.length >= 2) candidates.add(acronym);
  }

  const keywordMatches = clean.match(/\b[a-z][a-z0-9-]{3,24}\b/gi) || [];
  for (const word of keywordMatches) {
    const normalized = word.toLowerCase();
    if (STOP_WORDS.has(normalized)) continue;
    if (normalized.length < 5) continue;
    if (
      /(visibility|citation|entity|schema|knowledge|semantic|retrieval|authority|coherence)/i.test(
        normalized
      )
    ) {
      candidates.add(normalized.charAt(0).toUpperCase() + normalized.slice(1));
    }
  }

  return Array.from(candidates);
}

export function buildForgeGraph(pages: ForgeSourcePage[]): ForgeGraphData {
  const mentionMap = new Map<string, { mentions: number; pages: Set<string> }>();
  const linkMap = new Map<string, number>();

  for (const page of pages) {
    const entities = extractCandidates(`${page.title}\n${page.content}`);
    const uniqueOnPage = Array.from(new Set(entities)).slice(0, 18);

    for (const entity of entities) {
      const key = entity.toLowerCase();
      const existing = mentionMap.get(key) || { mentions: 0, pages: new Set<string>() };
      existing.mentions += 1;
      existing.pages.add(page.id);
      mentionMap.set(key, existing);
    }

    for (let i = 0; i < uniqueOnPage.length; i += 1) {
      for (let j = i + 1; j < uniqueOnPage.length; j += 1) {
        const a = uniqueOnPage[i].toLowerCase();
        const b = uniqueOnPage[j].toLowerCase();
        const pairKey = a < b ? `${a}::${b}` : `${b}::${a}`;
        linkMap.set(pairKey, (linkMap.get(pairKey) || 0) + 1);
      }
    }
  }

  const sortedEntities = Array.from(mentionMap.entries())
    .sort((a, b) => {
      const pageDelta = b[1].pages.size - a[1].pages.size;
      if (pageDelta !== 0) return pageDelta;
      return b[1].mentions - a[1].mentions;
    })
    .slice(0, 40);

  const maxMentions = sortedEntities.reduce((max, [, value]) => Math.max(max, value.mentions), 1);

  const nodes: ForgeEntityNode[] = sortedEntities.map(([id, value]) => {
    const display = id
      .split(' ')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');

    return {
      id,
      name: display,
      type: classifyToken(display),
      relevance: Math.min(1, value.mentions / maxMentions),
      mentions: value.mentions,
      pageCount: value.pages.size,
    };
  });

  const nodeSet = new Set(nodes.map((node) => node.id));
  const links: ForgeRelation[] = Array.from(linkMap.entries())
    .map(([pair, weight]) => {
      const [source, target] = pair.split('::');
      return { source, target, type: 'co_occurrence' as const, weight };
    })
    .filter((link) => nodeSet.has(link.source) && nodeSet.has(link.target))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 120);

  return { nodes, links };
}
