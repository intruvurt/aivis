export type BlogCategory =
  | 'ai-search'
  | 'visibility-systems'
  | 'founder-notes'
  | 'infrastructure'
  | 'security'
  | 'market-analysis'
  | 'case-study'
  | 'implementation'
  | 'aeo'
  | 'seo'
  | 'geo'
  | 'eeat'
  | 'technology'
  | 'strategy'
  | 'comparison'
  | 'playbook'
  | 'methodology';
export type BlogTag =
  | 'AEO'
  | 'SEO'
  | 'GEO'
  | 'EEAT'
  | 'AI-Tech'
  | 'Citations'
  | 'Visibility'
  | 'Schema'
  | 'Extraction'
  | 'Foundational'
  | 'Advanced'
  | 'Case Study'
  | 'Strategy'
  | 'Technical'
  | 'Implementation'
  | 'discovery'
  | 'evidence'
  | 'Evidence'
  | 'query'
  | 'mention-monitoring'
  | 'Mentions'
  | 'Authority'
  | 'Technical Schema'
  | 'Advanced JSON-LD'
  | 'Structured Data'
  | 'Search Engine Optimization'
  | 'Research'
  | 'Comparison'
  | 'Migration'
  | 'Operations'
  | 'BRAG'
  | 'Answer Compression'
  | 'CITE LEDGER'
  | 'Signal'
  | 'Gap-Evidence-Fix'
  | 'Answer Fidelity'
  | 'Infrastructure'
  | 'Quick-Start'
  | 'Entity Graph'
  | 'Semantic Telemetry'
  | 'Social'
  | 'Google-Trust-Signals'
  | 'AI-Citation-Readiness'
  | 'Content-Authority'
  | 'Quality-Rater-Guidelines'
  | 'Playbook';

export interface AuthorEEAT {
  name: string;
  title: string;
  expertise: string[];
  credentials?: string[];
  experience?: string;
}

export interface BlogExternalSource {
  title: string;
  url: string;
  publisher: string;
  author?: string;
  publishedAt?: string;
  note?: string;
}

export interface BlogEntry {
  slug: string;
  path: string;
  title: string;
  description: string;
  excerpt?: string;
  publishedAt: string;
  updatedAt?: string;
  readMinutes: number;
  category: BlogCategory;
  tags: BlogTag[];
  keywords: string[];
  featuredImage?: {
    url: string;
    alt: string;
    credit?: string;
  };
  author: AuthorEEAT;
  content?: string;
  keyPoints: string[];
  relatedPostSlugs?: string[];
  externalSources?: BlogExternalSource[];
  sourceMediumUrl: string;
  tier?: 'free' | 'core' | 'premium'; // defaults to free
  featured?: boolean; // show in featured carousel
  faqItems?: { question: string; answer: string }[];
}
