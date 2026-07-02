export const CITATION_LEVELS = ["high", "medium", "low", "unknown"] as const;

export type CitationLevel = typeof CITATION_LEVELS[number];

export interface CitationStrength {
  domain: string;
  strength: CitationLevel;
  notes: string;
}