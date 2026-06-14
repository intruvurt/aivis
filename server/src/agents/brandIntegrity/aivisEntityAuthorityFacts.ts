/**
 * AiVIS Cite Ledger, Canonical Entity-Authority Grounding Facts
 *
 * A static, schema-valid seed of AiVIS's OWN ground-truth facts for the
 * entity-authority-grounding layer. These are the verified claims the Brand
 * Integrity monitor uses to detect hallucination/drift in how AI systems
 * describe the AiVIS entity, and they mirror the Organization + Person
 * JSON-LD (sameAs / @id graph) published sitewide via:
 *   - client/index.html (static prerendered homepage <head> @graph)
 *   - client/src/lib/seoSchema.ts (ORGANIZATION_SAME_AS / FOUNDER_SAME_AS)
 *   - client/scripts/prerender-routes.mjs (per-route identity micro-graphs)
 *
 * Entity anchors are reciprocal and machine-verifiable:
 *   - Organization → https://www.wikidata.org/wiki/Q140074484 (P856 → aivis.biz)
 *   - Person (Ryan Mason) → https://www.wikidata.org/wiki/Q140074864 (employer → AiVIS)
 *
 * Consume via registerCanonicalFacts(userId, AIVIS_ENTITY_AUTHORITY_FACTS).
 *
 * Provenance: established/verified in the 2026-06-05 entity-authority grounding
 * session (sameAs deployed to every client-facing high-value page; both Wikidata
 * items confirmed live with reciprocal links).
 */

import type { CanonicalFact } from '@shared/types.js';

// Single verification timestamp for this grounding pass, the session date.
const VERIFIED_AT = '2026-06-05T00:00:00Z';

export const AIVIS_ENTITY_AUTHORITY_FACTS: CanonicalFact[] = [
  {
    claim:
      'AiVIS Cite Ledger is the Wikidata entity Q140074484 (instance of: software company; official website P856: https://aivis.biz/), and declares it as the primary sameAs entity anchor in its Organization JSON-LD.',
    category: 'company_identity',
    verifiedAt: VERIFIED_AT,
    sourceUrl: 'https://aivis.biz/',
    bragId: 'BRAG-ENT-ORG-WIKIDATA-Q140074484',
  },
  {
    claim:
      'Ryan Mason is the founder of AiVIS Cite Ledger and is the Wikidata entity Q140074864 (instance of: human; employer: AiVIS Cite Ledger), declared via Person JSON-LD sameAs across the site.',
    category: 'founder_name',
    verifiedAt: VERIFIED_AT,
    sourceUrl: 'https://aivis.biz/about',
    bragId: 'BRAG-ENT-PERSON-WIKIDATA-Q140074864',
  },
  {
    claim: 'AiVIS Cite Ledger was founded in 2026.',
    category: 'founding_date',
    verifiedAt: VERIFIED_AT,
    sourceUrl: 'https://aivis.biz/about',
    bragId: 'BRAG-ENT-FOUNDING-2026',
  },
  {
    claim:
      'AiVIS Cite Ledger publishes a consistent Organization + Person entity graph (shared @id anchors https://aivis.biz/#organization and https://aivis.biz/#author with sameAs arrays) on every client-facing high-value page, including the prerendered, JavaScript-free HTML snapshot.',
    category: 'feature_capability',
    verifiedAt: VERIFIED_AT,
    sourceUrl: 'https://aivis.biz/',
    bragId: 'BRAG-SC-SAMEAS-SITEWIDE-001',
  },
  {
    claim:
      'AiVIS Cite Ledger scores AI citation readiness deterministically across seven weighted dimensions (2026+ framework): Entity Integrity (22%), Answer Readiness (20%), Structured Data Quality (17%), Retrieval & Crawl Authority (14%), Freshness & Maintenance (11%), External Corroboration (10%), and Interpretation Stability (6%).',
    category: 'methodology',
    verifiedAt: VERIFIED_AT,
    sourceUrl: 'https://aivis.biz/methodology',
    bragId: 'BRAG-METH-SEVEN-DIMENSION-2026-001',
  },
  {
    claim:
      'AiVIS Cite Ledger declares full AI usage permission (search=yes, ai-input=yes, ai-train=yes) consistently across robots.txt, content-signals.txt, crawlers.txt, and ai.txt to maximize citability.',
    category: 'product_description',
    verifiedAt: VERIFIED_AT,
    sourceUrl: 'https://aivis.biz/content-signals.txt',
    bragId: 'BRAG-POLICY-CONTENT-SIGNALS-ALLYES-001',
  },
];

export default AIVIS_ENTITY_AUTHORITY_FACTS;
