export type AiVisDimensionKey =
  | 'schema_structured_data'
  | 'content_depth'
  | 'technical_trust'
  | 'meta_tags_open_graph'
  | 'ai_readability'
  | 'heading_structure'
  | 'security_trust';

export type AiVisDimensions = Record<AiVisDimensionKey, number>;