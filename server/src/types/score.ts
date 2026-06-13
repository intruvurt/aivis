export type AiVisDimensionKey =
  | 'entity_integrity'
  | 'answer_readiness'
  | 'structured_data_quality'
  | 'retrieval_crawl_authority'
  | 'freshness_maintenance'
  | 'external_corroboration'
  | 'interpretation_stability';

export type AiVisDimensions = Record<AiVisDimensionKey, number>;