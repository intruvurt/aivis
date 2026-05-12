export interface EmbeddingLike {
  vector: number[];
  method: 'embedding' | 'lexical';
}

export function normalizeSemanticText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s.-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 4000);
}

export function buildLexicalVector(input: string): Map<string, number> {
  const tokens = normalizeSemanticText(input).split(' ').filter(Boolean);
  const vector = new Map<string, number>();
  for (const token of tokens) {
    vector.set(token, (vector.get(token) || 0) + 1);
  }
  return vector;
}

export function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length === 0 || right.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;

  for (let i = 0; i < left.length; i += 1) {
    dot += left[i] * right[i];
    leftMagnitude += left[i] * left[i];
    rightMagnitude += right[i] * right[i];
  }

  const denominator = Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude);
  if (!denominator) {
    return 0;
  }

  return Math.max(-1, Math.min(1, dot / denominator));
}

export function lexicalDrift(left: string, right: string): number {
  const leftTokens = buildLexicalVector(left);
  const rightTokens = buildLexicalVector(right);

  if (leftTokens.size === 0 && rightTokens.size === 0) {
    return 0;
  }

  let intersection = 0;
  let union = 0;
  const tokens = new Set<string>([...leftTokens.keys(), ...rightTokens.keys()]);
  for (const token of tokens) {
    const leftCount = leftTokens.get(token) || 0;
    const rightCount = rightTokens.get(token) || 0;
    intersection += Math.min(leftCount, rightCount);
    union += Math.max(leftCount, rightCount);
  }

  return union > 0 ? 1 - (intersection / union) : 0;
}

export function semanticDriftFromEmbeddings(previous: number[], current: number[]): number {
  return 1 - ((cosineSimilarity(previous, current) + 1) / 2);
}
