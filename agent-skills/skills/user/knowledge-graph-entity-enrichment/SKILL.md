# SKILL: Knowledge Graph Entity Enrichment , Ingestion + Enrichment Layer

## Trigger Conditions

Use this skill whenever any agent, worker, service, route, or audit task touches:

- entity extraction from crawled page content
- JSON-LD generation or validation
- `sameAs` array construction or update
- competitor entity resolution
- brand mention disambiguation
- citation graph construction
- embedding generation for semantic search
- agent memory population
- retrieval pipeline ingestion
- BRAG evidence fingerprinting
- fingerprint CRUD or collision detection
- any workflow where "who is this entity" must be answered with confidence

If any of the above are in scope, this skill runs before implementation.

A KG API key alone does not get you cited.
This skill is about what the system does with the identity signal after lookup.

---

## Objective

Convert raw entity strings into a stable, defensible, machine-usable identity object that can survive:

- crawl extraction
- multi-source knowledge graph lookup
- schema injection
- retrieval clustering
- citation evaluation
- cross-run drift checks
- downstream audit scoring

The outcome is not "the key works."
The outcome is: the entity can be recognized consistently enough that AI systems are willing to include it when generating answers.

---

## The Real Mechanism

```text
Entity -> Structured Identity -> Consistent Mentions -> Retrieval Confidence -> Citation Inclusion
```

Citation inclusion by AI systems is a downstream effect of entity resolution confidence.
The KG integration layer builds that confidence. The key is only one input.

Each step in the chain must execute and be auditable:

| Step                      | What It Does                                                    | Fails Without                                     |
| ------------------------- | --------------------------------------------------------------- | ------------------------------------------------- |
| Entity Extraction         | Pulls candidate entities from crawl/title/headings/body hints   | Clean HTML, heading structure, extraction hygiene |
| KG Resolution             | Matches entity to external authoritative graph nodes            | API access, fallback sources, normalization       |
| Canonical Fingerprint     | Produces stable, deduplicated identity object                   | Conflict handling, alias logic, domain anchoring  |
| JSON-LD / Graph Injection | Pushes resolved identity into machine-readable surfaces         | Schema coverage, sameAs hygiene, canonical naming |
| Retrieval Clustering      | Lets AI systems merge name/domain/topic mentions correctly      | Cross-surface consistency                         |
| Citation Inclusion        | Entity becomes citation-safe enough to use in generated answers | Retrieval confidence threshold                    |

---

## Repo-Native Architecture

In AiVIS Cite Ledger today, this layer spans the worker, server, shared-type, and schema surfaces.
Do not invent a parallel stack when modifying it.

```text
Crawled page context
  -> workers/entity-worker/index.ts
  -> server/src/services/entityFingerprint.ts
  -> server/src/services/googleKnowledgeGraph.ts
  -> shared/types.ts EntityFingerprint contracts
  -> client/src/lib/seoSchema.ts and client/src/seo/schemaRegistry.ts
  -> citation / evidence / score surfaces
```

The enrichment layer runs before or alongside scoring so audit findings can attach to resolved identity rather than raw string matches.

Server remains authoritative.
Client surfaces such as Entity Fingerprint panels are representational only.

---

## Existing AiVIS Cite Ledger Touchpoints

Use these files as the real control surface for this skill in the current repo:

- `workers/entity-worker/index.ts` -> stream-driven entity resolution from `SCAN_DONE`
- `server/src/services/entityFingerprint.ts` -> fingerprint storage, blocklists, collisions, per-user anchoring
- `server/src/services/googleKnowledgeGraph.ts` -> KG lookup and normalization logic
- `server/src/services/entityGraphBuilder.ts` -> evidence graph and traceability edges
- `server/src/services/entityCollisionEngine.ts` -> collision handling
- `server/src/services/entityClarity.ts` -> entity confidence / clarity logic
- `server/src/routes/entity.ts` -> authenticated entity operations
- `server/src/controllers/entity.controllers.ts` -> ingestion / diagnose / reinforce / publish surface
- `shared/types.ts` -> `EntityFingerprint`, collisions, blocklists, run records
- `shared/types/citeLedger.ts` -> entity IDs in ledger records
- `client/src/lib/seoSchema.ts` -> runtime schema builders and `sameAs` emission
- `client/src/seo/schemaRegistry.ts` -> canonical public schema registry values
- `client/src/components/EntityFingerprintPanel.tsx` -> operator-facing fingerprint controls
- `client/src/views/CitationsPage.tsx` -> entity fingerprint surface in the app
- `client/src/lib/jsonLdValidator.ts` -> schema validation for `sameAs`

If you add new code, extend these surfaces first unless there is a strong architectural reason not to.

---

## Resolution Sources , Priority Order

Run in order. Stop early only when confidence is already defensible. Log every attempted source, including misses.

```typescript
const KG_SOURCES = [
  { name: "google_kg", priority: 1 },
  { name: "wikidata", priority: 2 },
  { name: "openalex", priority: 3 },
  { name: "diffbot", priority: 4 },
  { name: "crunchbase", priority: 5 },
  { name: "clearbit", priority: 6 },
  { name: "internal_graph", priority: 7 },
];
```

AiVIS Cite Ledger currently already supports event-scoped Google KG lookup in `workers/entity-worker/index.ts` and fingerprint persistence for `google_kg_id` and `wikidata_id` in `server/src/services/entityFingerprint.ts`.

If you add more providers:

- preserve per-user or per-event isolation for API keys
- never fall back to shared mutable secrets implicitly
- log source provenance into the fingerprint or audit trail
- do not overwrite a higher-confidence identity with a weaker source

---

## Canonical Entity Input Shape

Use an explicit raw input shape before normalization.

```typescript
interface RawEntity {
  name: string;
  type:
    | "SoftwareApplication"
    | "Organization"
    | "Person"
    | "Product"
    | "WebSite";
  url: string;
  description?: string;
  founder?: string;
  domainContext?: string[];
}
```

Practical rule:

- `name` is not identity by itself
- `url` is not enough by itself
- `type` is not enough by itself
- confidence only rises when all three agree with external references

---

## Multi-Source Resolution Pattern

The acceptable shape is:

1. derive a candidate brand seed from authoritative context
2. resolve against highest-authority source first
3. gather fallback candidates
4. normalize each result into one comparable shape
5. merge into a canonical fingerprint
6. preserve source-level evidence for debugging and scoring

```typescript
async function resolveEntity(
  entity: RawEntity,
): Promise<CanonicalEntityFingerprint> {
  const results: KGResult[] = [];

  if (kgKeyAvailable()) {
    const google = await resolveGoogleKg(entity.name);
    if (google) results.push(normalizeGoogleKG(google));
  }

  const wikidata = await resolveWikidata(entity.name);
  if (wikidata) results.push(normalizeWikidata(wikidata));

  return buildFingerprint(entity, results);
}
```

Do not ship raw provider payloads into downstream scoring or schema generation.
Everything must normalize first.

---

## Canonical Fingerprint Contract

AiVIS Cite Ledger already has a persisted `EntityFingerprint` contract in `shared/types.ts`.
Any richer internal fingerprint can extend it, but must not contradict it.

Minimum persisted AiVIS Cite Ledger fields today:

```typescript
interface EntityFingerprint {
  id: string;
  user_id: string;
  brand_name: string;
  canonical_domain: string;
  founder_name: string;
  social_handles: Record<string, string>;
  wikidata_id: string;
  google_kg_id: string;
  schema_org_id: string;
  product_category: string;
  description_keywords: string[];
  updated_at: string;
  created_at: string;
}
```

Preferred richer internal shape during enrichment:

```typescript
interface CanonicalEntityFingerprint extends EntityFingerprint {
  canonicalName: string;
  aliases: string[];
  type: string;
  url: string;
  sameAs: string[];
  foundingDate?: string;
  description: string;
  knowledgeDomains: string[];
  entityConfidence: number;
  sources: string[];
  resolvedAt: string;
  bragId: string;
}
```

Rules:

- persisted fingerprint fields must be reproducible
- confidence must be numeric, bounded, and explainable
- source list must identify who confirmed the entity
- alias expansion must never silently change canonical naming policy

---

## Injection Targets

After resolution, the fingerprint must be injected into every machine-readable surface that influences retrieval confidence.
Missing one creates fragmentation.

### 1. JSON-LD

Primary current surfaces:

- `client/src/lib/seoSchema.ts`
- `client/src/seo/schemaRegistry.ts`
- prerender schema emitters in the client build pipeline

Pattern:

```typescript
function buildEntityJsonLD(fp: CanonicalEntityFingerprint) {
  return {
    "@context": "https://schema.org",
    "@type": fp.type,
    "@id": `${fp.url}/#entity`,
    name: fp.canonicalName,
    alternateName: fp.aliases,
    url: fp.url,
    description: fp.description,
    sameAs: fp.sameAs,
    founder: fp.founder_name
      ? { "@type": "Person", name: fp.founder_name }
      : undefined,
    knowsAbout: fp.knowledgeDomains,
  };
}
```

Homepage baseline example:

```html
<script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": "AiVIS Cite Ledger",
    "url": "https://aivis.biz",
    "applicationCategory": "SEOApplication",
    "description": "AI visibility and citation intelligence platform",
    "sameAs": [
      "https://github.com/dobleduche/aivis",
      "https://x.com/dobleduche",
      "https://x.com/aivis_biz",
      "https://dev.to/aivisbiz",
      "https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit"
    ]
  }
</script>
```

Rule:

- JSON-LD must exist on every canonical brand-defining page
- `name`, `url`, and `sameAs` must match the fingerprint policy exactly
- do not emit speculative `sameAs` targets or partial placeholder URLs

### 2. Citation / Evidence Graph

Primary current surface:

- `server/src/services/entityGraphBuilder.ts`

Pattern:

- entity node must use canonical label
- alias list must attach to the entity node
- graph edges for `sameAs` and evidence support must be traceable
- uncited or contradictory claims must remain explicit

### 3. Fingerprint Persistence

Primary current surface:

- `server/src/services/entityFingerprint.ts`

Pattern:

- upsert per user
- do not merge tenants
- preserve auditability of edits and blocklist effects

### 4. Client Operator Surface

Primary current surfaces:

- `client/src/components/EntityFingerprintPanel.tsx`
- `client/src/views/CitationsPage.tsx`

Pattern:

- explain the mechanism accurately
- never imply "saved KG key = direct citation guarantee"
- present the fingerprint as a confidence-building identity control plane

### 5. Agent / Retrieval Memory

If agent memory or enrichment memory is added later, store:

- canonical fingerprint
- last resolved timestamp
- injected surfaces
- confidence score
- contradictions / drift flags

Do not store a raw unresolved string as if it were identity.

---

## Entity Consistency Rules

Small wording drift fragments retrieval identity.
Every surface must use the same canonical name unless there is an explicit alias policy.

```text
[ ] Title tags use canonicalName or approved alias policy
[ ] H1 matches canonicalName exactly when the page is brand-defining
[ ] Open Graph title does not introduce a new entity variant
[ ] Twitter cards mirror canonical naming
[ ] JSON-LD name field is canonicalName verbatim
[ ] sameAs links point only to verified, canonical profiles
[ ] API responses do not switch between brand variants arbitrarily
[ ] docs, blogs, and trust pages do not drift between AiVIS Cite Ledger / AiVIS / AIVIS / AiVIS Cite Ledger without rule
[ ] founder naming stays consistent with Person schema
```

In AiVIS Cite Ledger, drift should surface as a ledger-linked finding, not as vague UI copy.

---

## sameAs Rules

`sameAs` is not a dumping ground.
Every URL must earn its place.

Allowed:

- canonical domain
- official social profiles
- verified directory pages
- stable founder profiles when appropriate
- Wikidata / Wikipedia / Crunchbase / Product Hunt when real and controlled

Not allowed:

- redirects you have not validated
- dead profiles
- vanity duplicates for the same platform
- low-trust third-party mirrors
- speculative references you do not control

Validation rules:

- URL must be absolute
- URL must resolve cleanly or be intentionally canonical
- duplicates collapse to one canonical target
- same platform variants normalize before persistence

---

## Confidence Thresholds

Use explicit gates. Do not hand-wave confidence.

```typescript
const CONFIDENCE_THRESHOLDS = {
  EMIT_JSONLD: 0.7,
  ADD_TO_GRAPH: 0.75,
  POPULATE_MEMORY: 0.8,
  GENERATE_EMBEDDINGS: 0.8,
  MARK_AS_RESOLVED: 0.85,
  ELIGIBLE_FOR_OUTBOUND: 0.9,
};
```

Operational meaning:

- below 0.70: do not emit authoritative schema from this fingerprint
- below 0.85: do not treat the entity as fully resolved
- below 0.90: do not use this identity in automated external workflows

---

## Evidence and BRAG Requirements

Any claim about the entity must be evidence-linkable.
The richer the entity claim, the stronger the traceability burden.

Minimum rule:

- entity claims must map to evidence, source, or explicit absence of evidence
- the fingerprint should be able to produce or link to a BRAG-style identifier when used in audit findings
- unresolved identity must surface as a problem, not a silent fallback

Example evidence payload:

```typescript
interface CitableEvidence {
  claim: string;
  evidence: string[];
  timestamp: string;
  entityId: string;
  confidence: number;
}
```

---

## Citation-Worthy Asset Types

AI systems cite verifiable assets, not landing-page hype.

Preferred asset classes:

- original datasets
- benchmarks
- experiments
- tools
- audit results
- statistics
- technical explanations
- methodology pages
- API documentation
- dated changelogs

Strong examples:

- `500 AI visibility audits analyzed`
- `Entity collision benchmark`
- `LLM citation drift study`
- `AI answer volatility tracker`

If the domain lacks citation-worthy assets, treat that as an enrichment and evidence gap, not just a content gap.

---

## Co-Occurrence Strategy

Repeated proximity between canonical name and domain terms builds semantic reinforcement.
This should be measured, not assumed.

For AiVIS Cite Ledger, target co-occurrence clusters include:

```text
AiVIS Cite Ledger + AI visibility
AiVIS Cite Ledger + citation intelligence
AiVIS Cite Ledger + answer engine optimization
AiVIS Cite Ledger + entity fingerprinting
AiVIS Cite Ledger + CITE LEDGER
AiVIS Cite Ledger + BRAG evidence
AiVIS Cite Ledger + citation readiness
```

Preferred surfaces:

- docs and methodology pages
- changelog entries
- API documentation
- GitHub profile / repo descriptions
- public evidence pages
- operator help content
- crawlable blog pages
- trusted external mentions

If co-occurrence is weak, log it as an entity clarity or readability issue.

---

## Without vs With Enrichment

```text
WITHOUT:
brand string only
  -> ambiguous node
  -> low retrieval confidence
  -> skipped or conflated
  -> uncited

WITH:
canonical domain + stable name + schema + sameAs + external confirmations + evidence links
  -> high-confidence identity cluster
  -> better retrieval safety
  -> eligible for citation inclusion
```

This difference affects:

- Google AI Overviews
- ChatGPT browsing / web grounding
- Perplexity source selection
- Gemini entity clustering
- Claude web grounding
- Bing / Copilot style synthesis systems

---

## Quality Gate Before Shipping

Do not complete entity-enrichment work until all applicable checks pass.

- [ ] canonical fingerprint can be reproduced from inputs and source results
- [ ] confidence score is bounded and explainable
- [ ] no tenant can read or overwrite another tenant's fingerprint
- [ ] all `sameAs` links are normalized and validated
- [ ] JSON-LD uses canonical naming and approved aliases only
- [ ] drift or collision cases surface as findings instead of being hidden
- [ ] UI copy does not claim KG key alone drives citation
- [ ] server remains source of truth for fingerprint data
- [ ] evidence / ledger surfaces can reference the entity deterministically

---

## Implementation Guidance for AiVIS Cite Ledger

When modifying the current repo, prefer this sequence:

1. start with `server/src/services/entityFingerprint.ts`
2. update KG lookup or normalization in `server/src/services/googleKnowledgeGraph.ts` if needed
3. update stream enrichment in `workers/entity-worker/index.ts`
4. update graph attachment logic in `server/src/services/entityGraphBuilder.ts`
5. reflect contracts in `shared/types.ts`
6. only then update `client/src/components/EntityFingerprintPanel.tsx` or schema emitters

Never invert this sequence by changing the UI first and hoping the backend catches up.

---

## Related Skills

- `agent-skills/skills/user/stripe-idempotency/SKILL.md` -> idempotent external API event handling patterns
- BRAG evidence writing / traceability skills -> evidence ID generation and claim discipline
- cite-ledger skills -> how identity findings propagate into scores and remediation
- agent memory skills -> how fingerprints persist safely across agent workflows

---

## Final Rule

If the system cannot answer "who is this entity, why do we believe that, and where is that identity injected" with confidence and traceability, the enrichment layer is incomplete.

If the output does not raise retrieval confidence or explain why confidence is low, it does not belong in this layer.
