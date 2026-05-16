# Schema and Fixpack SOP

Owner: Platform Engineering + Visibility Operations

Applies to: all public, indexable AiVIS Cite Ledger pages (citable routes)

Effective date: 2026-05-08

## Objective

Keep every citable page citation-eligible by enforcing baseline schema, extractability, and fixpack quality gates.

This SOP is mandatory for:

- homepage and content updates
- route/template changes
- score-fix remediation generation
- prerender/build pipelines

## Operating Principle

If AI systems cannot identify entity ownership and page intent with machine-readable certainty, citation probability drops.

All changes must preserve:

- citation state observability
- corrective action traceability
- schema-to-copy consistency

## Citable Route Definition

A route is citable when all conditions are true:

1. It is prerendered/public.
2. It is not noindex.
3. It is not app/auth/private/API surface.

## Mandatory Baseline (Every Citable Page)

1. Organization JSON-LD present.
2. WebSite JSON-LD present.
3. WebPage JSON-LD present.
4. Exactly one H1.
5. Canonical URL unique and stable.
6. CITE LEDGER block present.

## Content-Type Additions (When Applicable)

- FAQ-style content: include FAQPage.
- Process/tutorial content: include HowTo.
- Article/editorial content: include Article (author, publisher, datePublished, dateModified).
- Commercial offering content: include Service or Product.

## Entity and Identity Rules

1. Canonical organization @id: https://aivis.biz/#organization
2. Canonical website @id: https://aivis.biz/#website
3. Founder/author references must use stable @id anchors.
4. sameAs links must be verified and live.
5. foundingDate must be verifiable (year-level allowed when exact date is not externally verifiable).
6. logo ImageObject should include url/contentUrl and width/height.

## Robots and AI Crawler Policy

1. Allow core AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended, ChatGPT-User).
2. Keep private/auth/API surfaces disallowed.
3. Serve llms.txt at root with canonical guidance and key pages.

## Build-Time Enforcement

The prerender validation gate must fail deployment when any citable route violates baseline requirements:

- invalid JSON-LD
- missing Organization/WebSite
- H1 count not equal to 1
- duplicate canonical
- missing CITE LEDGER block (except explicit skip list)

## Fixpack Rules (Schema Issues)

Every schema-related fixpack must include:

1. Blocker: explicit failure state (e.g., missing WebSite schema).
2. Evidence: route path + extracted proof.
3. Fix: exact schema patch or insertion plan.
4. Expected lift: why citation probability improves.
5. Verification step: post-fix re-audit and schema parse validation.

## Fixpack Severity

- L1 Instant: metadata/schema insert/repair, robots/llms directives.
- L2 Structural: heading/answer-block/FAQ architecture changes.
- L3 Codebase: rendering, template, and pipeline enforcement changes.

## Verification Workflow

1. Run full client build.
2. Confirm prerender validation passes.
3. Confirm no JSON-LD parse failures.
4. Confirm citable baseline checks pass.
5. Re-audit key routes for before/after evidence.

## Change Control

Any change to schema helpers, prerender schema injection, or validation gates requires:

1. SOP review in PR description.
2. explicit note of impacted route classes.
3. verification output summary.

