# AiVIS Schema Scoring Evidence Log (JSON-LD)

Date: 2026-05-20
Source: User-provided BRAG-style evidence statement for schema scoring failure modes
Scope: JSON-LD quality defects that materially impact AiVIS Schema dimension scoring

## Evidence Statement

AiVIS Schema Scoring flags specific JSON-LD errors as high-impact because invalid or incomplete structured data directly tanks the 20% weighted dimension.

Common issues reduce entity resolution confidence, block extractable answer units, or create trust friction for RAG pipelines in ChatGPT, Perplexity, Gemini, and similar systems.

### 1. Missing or absent JSON-LD blocks (critical)
- Issue: No `<script type="application/ld+json">` blocks, or empty/invalid blocks.
- Impact: Page becomes functionally opaque to entity resolution; models fall back to weaker title/H1 heuristics.
- BRAG evidence example: Crawl returns zero JSON-LD scripts, then evidence is recorded as "absent JSON-LD".

### 2. Syntax and validation errors
- Malformed JSON (unescaped quotes, trailing commas, invalid UTF-8).
- Missing/incorrect `@context` (`https://schema.org`).
- Wrong value types (for example, `sameAs` not provided as an array).
- Impact: Parsers may discard the entire block; AiVIS heavily penalizes schema error presence.

### 3. Wrong or mismatched `@type`
- Using generic `Thing`/`WebPage` where page intent requires `Article` or `BlogPosting`.
- Homepage using `Article` instead of `Organization` plus `WebSite`.
- Product/software pages missing `Product` or `SoftwareApplication` with `Offer`.
- Fix priority: `@type` must match page intent for context-appropriate scoring.

### 4. Incomplete entity relationships
- Missing relationship fields (`publisher`, `author`, `mainEntityOfPage`, `logo`).
- Missing `sameAs` links to verified profiles.
- Author modeled as plain string instead of `Person` object (`name`, `url`, `sameAs`).
- Impact: Weaker attribution confidence and lower entity resolution reliability.

### 5. FAQPage and HowTo fragility
- `mainEntity` questions missing `acceptedAnswer` with `Answer` type.
- Answers too short or not self-contained.
- Duplicate/non-unique questions.
- Incorrect nesting (FAQ not represented as top-level `FAQPage` where intended).

### 6. Freshness and consistency errors
- `dateModified` lags actual content updates.
- Conflicting `name`/`description` across Organization and Article entities.
- Stale schema URLs or canonical mismatches.

### 7. Over- or under-engineering
- Multiple conflicting Organization blocks causing entity fragmentation.
- Excessive unrelated schema increasing parse failure risk.
- Schema claims not supported by visible content (trust penalty).

## Scoring Implications (Schema Dimension)
- Presence gives baseline credit; quality drives most of the weighted schema contribution.
- Broken JSON-LD can keep Schema score below 30 even with strong headings/content depth.
- High scorers (80+) typically contain clean Organization plus Article/FAQ graphs with complete relationships and extractable answer blocks.

## Site-Specific Observation Note
- User-provided observation for aivis.biz: pages strongly communicate schema methodology in text, while rendered JSON-LD implementation may be lighter than expected.
- Verification status in this log: pending direct crawl validation by execution pipeline.

## Dependency Repair Attempt (lucide-react install resolution)
- Import namespace check completed: no `lucid-react` typo imports were found in workspace sources.
- Package status check found unstable local dependency extraction state in `client/node_modules` during reinstall runs.
- Build verification remains blocked by broader client dependency integrity issues (`tailwindcss`, `react` CJS files, `esbuild`, and `vite` resolution failures caused by corrupted/incomplete install state).
- Next deterministic repair path: run client install in a clean environment on supported Node major (project engine targets Node >=20 <24).
