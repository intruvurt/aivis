# E-Commerce AI Visibility Integration Strategy

## Purpose

Define a production-ready integration strategy for adding e-commerce catalog ingestion, product-level AI visibility audits, and human-strict-tone copy optimization to AiVIS Cite Ledger while preserving ledger-first evidence integrity.

## Guardrails (Non-Negotiable)

- Every product-level visibility claim must be traceable to `scan_id` and `citation_ledger` entries.
- Aggregates shown to workspace members must derive from registry or dataset visibility tables; no manually authored score overrides.
- Optimization outputs must be reproducible from stored product inputs + versioned prompt templates.
- Platform access (Shopify/WooCommerce/Etsy/marketplaces) is an interface layer to the same truth engine, not a separate product path.

---

## 1) Core Integration Architecture

### End-to-end flow

1. Workspace member connects store via OAuth.
2. Agent runtime ingests product catalog snapshots (title, description, variants, media, reviews where available).
3. Platform runs product URL and entity audits through the canonical AiVIS execution pipeline.
4. CITE LEDGER records citation-backed/uncited outcomes per product query.
5. Optimization engine generates draft copy variants using BRAG + strict human tone prompt.
6. Workspace member reviews side-by-side evidence and approves publish set.
7. Agent runtime pushes updates back to commerce platform APIs.
8. Platform re-audits after a fixed window (recommended: day 7 and day 14) and measures citation lift from ledger evidence.

### System mapping

- **Input**: product URL(s), catalog metadata, selected SKU set.
- **Extraction**: entity graph with product, brand, materials, use-case, and trust-signal nodes.
- **Query generation**: buyer-intent, comparative, problem-solution, and compliance-oriented prompts.
- **Execution**: multi-model AI answer testing + web/SERP corroboration.
- **Ledger**: immutable per-query citation records for each SKU.
- **Registry/visibility layer**: product-level visibility, authority, clarity, coverage, and drift deltas.
- **Actions**: title/description/schema/alt text remediation recommendations.

---

## 2) Platform Connections

### Recommended connectors

- **Shopify**: Admin REST + GraphQL (product CRUD, bulk operations, webhook subscriptions).
- **WooCommerce**: WordPress REST `/wc/v3/products` full CRUD.
- **Etsy**: Open API v3 listing and inventory endpoints.
- **Marketplaces**: API2Cart abstraction (or native connectors for Amazon/eBay/Walmart when needed for higher control).

### Integration requirements

- OAuth-based authorization and token rotation.
- Webhook-driven incremental sync (new product, updated listing, status change).
- Nightly reconciliation pass for drift/catch-up.
- CSV import fallback for disconnected or legacy catalogs.
- Raw-source snapshot retention for audit reproducibility.

---

## 3) Product-Specific AI Visibility Audit

### Query simulation

Generate natural-language buyer queries including:

- intent + constraints (e.g., budget, material, compatibility)
- comparative alternatives
- “best for” use-cases
- risk/safety questions

### Audit checks

For each SKU + query set:

- citation presence across model answers
- extraction fidelity of title/description claims
- trust signal propagation (review count/quality, brand authority, policy signals)
- schema completeness (Product/Offer/Review/FAQ where applicable)
- tone risk (robotic repetition, keyword stuffing, low human coherence)

### Evidence-linked output

- visibility score
- entity clarity score
- semantic richness score
- structured data quality score
- uncited-claim list with remediation priority

All recommendations must include the evidence pointer (`scan_id`, query fingerprint, citation outcome).

---

## 4) Human-Strict-Tone Product Copy Optimization

Use a locked prompt template that enforces conversational, expert, non-robotic copy quality.

### Prompt template (system)

```text
You are a skilled e-commerce copywriter with 10+ years experience. Write in a strictly human, natural, conversational tone: warm but professional; no corporate fluff, no keyword stuffing, no robotic repetition.

Style rules:
- Sound like a helpful expert friend talking to a real customer.
- Use contractions, varied sentence length, and occasional natural questions.
- Prioritize benefits, emotional resonance, and concrete use-case clarity.
- Incorporate natural language buyer questions and concise answers.
- Keep copy scannable with short paragraphs and concise bullets.

Inputs:
- Full product data
- Existing title/description
- Evidence pack: top cited/uncited claims from latest scan_id

Generate:
1) Title (< 70 chars): benefit + key spec + natural phrasing
2) Description (300–600 words): problem → solution flow
3) Bullets: benefits-first and objection-handling
4) Meta and image alt text suggestions

Output format:
- Before vs. after sections
- Evidence alignment note for each major change
```

### Tone profiles (phase expansion)

- Warm & approachable
- Premium & minimalist
- Playful marketplace voice (for channels such as Etsy)

All tone profiles should remain evidence-bound and reproducible.

---

## 5) Product Workflow in AiVIS

1. **Connect Store** (OAuth)
2. **Select Scope** (all, collection/tag, low-visibility SKUs)
3. **Run Audit** (ledger-backed evidence report)
4. **Generate Optimizations** (strict human-tone variants)
5. **Review & Approve** (before/after + predicted lift rationale)
6. **Publish** (one-click API push + optional schema patch)
7. **Re-audit** (day 7/day 14 lift verification)

### Required telemetry

- `products_discovered`
- `products_sampled`
- `products_fully_audited`
- sampling strategy metadata
- pre/post visibility deltas tied to scan IDs

---

## 6) High-Value Feature Set

- Bulk SKU processing at queue/worker scale
- Schema markup generator (Product, Review, FAQ)
- Image context analyzer + alt text guidance
- Competitor SKU benchmark on matched query sets
- AI-referral and citation-lift attribution views
- Agency workspace/reporting mode aligned to canonical tiers

---

## 7) Implementation Roadmap

### Phase 1 (2–4 weeks)

- Shopify + WooCommerce connectors
- catalog ingest + webhook sync
- product-level audit execution + evidence report
- baseline copy optimization drafts

### Phase 2

- Etsy + marketplace abstraction
- push-back publishing workflows
- schema recommendation and deploy options

### Phase 3

- tone profile controls
- large-scale bulk orchestration
- ROI and conversion-correlation analytics from evidence layer

---

## 8) Tier and Access Alignment

- Observer/Starter: limited SKU count, no advanced marketplace connectors.
- Alignment: expanded audits + broader query matrix.
- Signal/Agency: full connector suite, bulk optimization, streaming visibility telemetry.
- Scorefix: one-time remediation flow for selected product set.

All limits and entitlements must map to canonical tier definitions and webhook-driven subscription state.

---

## 9) Success Criteria

A rollout is complete when the platform can prove:

1. Product visibility lift is measurable from immutable ledger evidence.
2. Optimization outputs are reproducible and tied to scan inputs.
3. Publishing workflows preserve actor boundaries (workspace member approval, agent runtime execution).
4. Product claims shown in UI/API can be traced to scan lifecycle + registry derivation.
