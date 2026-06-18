export interface Query {
  slug: string;
  rawText: string;
  normalizedText: string;
  canonical: string;
  intent: string;
  rationale: string;
  brandScoped: boolean;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  source: 'core_product_seed' | 'public_gsc_seed' | 'entity_identity';
  dataset: 'public_marketing';
}

export declare const queries: Query[];
