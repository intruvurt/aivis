/**
 * Jaccard word-overlap ratio between two strings (0–1).
 * Tokens shorter than 3 chars are ignored.
 * Returns 0 (not 1) when both sets are empty — two empty strings share no information.
 */
export function wordOverlap(a: string, b: string): number {
  const setA = new Set(a.split(/\s+/).filter(w => w.length > 2));
  const setB = new Set(b.split(/\s+/).filter(w => w.length > 2));
  if (setA.size === 0 && setB.size === 0) return 0;
  if (setA.size === 0 || setB.size === 0) return 0;
  const intersection = [...setA].filter(w => setB.has(w)).length;
  const union = new Set([...setA, ...setB]).size;
  return intersection / union;
}

/**
 * Jaccard similarity between two sets (0–1).
 * Returns 0 when both sets are empty.
 */
export function jaccardSimilarity<T>(a: Set<T> | T[], b: Set<T> | T[]): number {
  const setA = a instanceof Set ? a : new Set(a);
  const setB = b instanceof Set ? b : new Set(b);
  if (setA.size === 0 && setB.size === 0) return 0;
  const intersection = [...setA].filter(x => setB.has(x)).length;
  const union = new Set([...setA, ...setB]).size;
  return intersection / union;
}

/**
 * Cosine similarity between two numeric vectors (0–1 for non-negative inputs).
 * Returns 0 when either vector is zero-magnitude.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += (a[i]! * b[i]!);
    magA += a[i]! * a[i]!;
    magB += b[i]! * b[i]!;
  }
  const mag = Math.sqrt(magA) * Math.sqrt(magB);
  return mag === 0 ? 0 : dot / mag;
}
