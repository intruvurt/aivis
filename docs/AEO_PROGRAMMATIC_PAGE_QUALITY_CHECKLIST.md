# AEO Content + Technical Quality Checklist

This checklist is designed for high-volume programmatic publishing (for example, 1,000+ pages) while protecting citation readiness and avoiding thin-content patterns.

## 1. Schema Strategy (Entity Graph Integrity)

- Use canonical `@id` anchors consistently across all pages:
  - `https://aivis.biz/#organization`
  - `https://aivis.biz/#website`
  - `https://aivis.biz/#software-application`
- Every page-level graph must reference canonical entities via `@id` (not duplicate free-text objects).
- Homepage must include these blocks:
  - `Organization`
  - `SoftwareApplication`
  - `FAQPage`
  - `WebSite` with `SearchAction`
- Page-specific blocks (`Article`, `FAQPage`, `HowTo`, `Dataset`, `WebPage`) must use:
  - canonical URL in `url`
  - stable page-level `@id`
  - `publisher`/`author` references to canonical entities
- Keep JSON-LD claims aligned with visible copy. If the claim is not visible or verifiable, remove it.

## 2. Programmatic Page Content Rules (Anti-Thin)

Each generated page should satisfy all gates below before publish:

- Primary intent lock:
  - one clear search intent per page
  - one explicit user problem and one direct answer in first 150 words
- Minimum substance:
  - at least 250 words of unique, route-specific body copy
  - at least one route-specific example/evidence block
  - at least one route-specific action section
- Semantic structure:
  - exactly one strong `h1`
  - meaningful `h2`/`h3` hierarchy without heading jumps
  - no duplicate heading templates across clusters
- Evidence and traceability:
  - claims tie to citation state or corrective action path
  - no unverifiable absolutes ("guaranteed", "always", "instant")
- Duplicate risk prevention:
  - no near-duplicate intros/outros across route families
  - route-specific entities, examples, and FAQs must vary by cluster seed
- Placeholder rejection:
  - block publish if content includes `lorem ipsum`, `coming soon`, `tbd`, fake examples, or unresolved tokens

## 3. Technical AEO Gates

- Canonicalization:
  - canonical URL exists and matches route exactly (no trailing-slash mismatch)
- Indexability:
  - robots meta should allow index/follow for public pages
- Structured data:
  - parseable JSON-LD on every programmatic page
  - required type for page intent present (for example, `Article` or `FAQPage`)
- Social parseability:
  - OG/Twitter tags populated with route-specific title and description
- Render reliability:
  - page returns HTTP 200 and hydrates with expected heading/content blocks

## 4. Smoke Tests (Run On Every PR)

From `client/`:

```bash
npm.cmd run test:smoke:schema
npm.cmd run test:e2e:schema
```

What these confirm:

- homepage required JSON-LD block presence
- canonical entity-to-entity anchoring in schema modules
- parseable JSON-LD on high-value public routes

## 5. Granular E2E Tests (Run Before Release)

From `client/`:

```bash
npm.cmd run test:e2e:programmatic
```

What this confirms per sampled route:

- HTTP 200 response
- non-thin body copy threshold
- no placeholder language
- canonical URL correctness
- JSON-LD presence

## 6. Suggested CI Policy For 1,000-Page Generation

- PR gate (required): schema smoke + unit schema integrity tests
- Nightly: granular programmatic quality suite against route samples from each cluster
- Weekly: rotate sample set to cover all page templates and clusters
- Release gate: fail deployment if any of these exceed thresholds:
  - schema parse failures > 0
  - duplicate-content similarity above policy limit
  - thin-content failures > 0

## 7. Editorial/Generation Pipeline Guardrails

- Generate from structured template inputs:
  - intent
  - entity seed
  - proof points
  - corrective actions
- Run lexical uniqueness checks against sibling pages before publish.
- Require route-level QA metadata in build logs:
  - `route`
  - `word_count`
  - `schema_types`
  - `canonical`
  - `qa_status`
- Keep an auditable trail so every page can be traced to source inputs and validation outputs.
