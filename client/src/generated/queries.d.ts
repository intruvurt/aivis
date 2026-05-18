export interface Query {
  slug: string;
  intent: string;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  seed: string;
  canonical: string;
      source: 'core_product_seed' | 'public_gsc_seed';
      dataset: 'public_marketing';
}

export declare const queries: Query[];
