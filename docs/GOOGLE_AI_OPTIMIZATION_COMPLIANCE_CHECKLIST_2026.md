# Google AI Optimization Compliance Checklist (AiVIS)

Source alignment:

- Google Search Central: Optimizing your website for generative AI features on Google Search
- Last reviewed: 2026-05-16

Use this checklist as an audit gate for pages that must perform in Google Search AI features (AI Overviews, AI Mode) while preserving AiVIS evidence standards.

## How to score

- Pass: 8-10 checks passed and no Critical failure
- Conditional pass: 6-7 checks passed with remediation scheduled
- Fail: 0-5 checks passed or any unresolved Critical failure

Severity:

- Critical: crawl/index/snippet eligibility, blocked rendering, major duplication
- High: thin commodity content, weak originality, poor page experience
- Medium: weak media support, weak merchant/local profile completion

## 10-point compliance checklist

1. Index and snippet eligibility (Critical)

- Requirement: Page is indexable and eligible to appear with snippets in Google Search.
- Verify:
  - No blocking directives preventing indexing/snippets.
  - Page is eligible under Search technical requirements.
- Evidence:
  - Crawl status, robots directives, indexability checks, snippet eligibility checks.

2. Crawl accessibility (Critical)

- Requirement: Publicly crawlable content for Google systems.
- Verify:
  - robots.txt does not unintentionally block important paths.
  - Canonical targets are reachable and return 200.
- Evidence:
  - robots evaluation, status codes, canonical fetch validation.

3. JavaScript rendering safety (Critical)

- Requirement: Important content remains discoverable when JS complexity is present.
- Verify:
  - Main content is present in rendered output and not effectively hidden by JS failures.
  - Rendering path follows JavaScript SEO basics.
- Evidence:
  - HTML vs rendered content density comparison, hydration gap checks, framework detection.

4. Unique non-commodity content (High)

- Requirement: Content provides original value, not generic commodity summaries.
- Verify:
  - First-hand signals, specific claims, non-obvious insights.
  - Clear differentiation from common listicle patterns.
- Evidence:
  - BRAG evidence trails for unique claims, source-linked assertions, originality notes.

5. Helpful, reliable, people-first structure (High)

- Requirement: Content is organized for humans first.
- Verify:
  - Clear headings, coherent sections, readable paragraphs.
  - Main answer paths are easy to locate.
- Evidence:
  - Heading hierarchy checks, readability and section continuity checks.

6. Media support quality (Medium)

- Requirement: Relevant high-quality images/video where useful.
- Verify:
  - Media supports main content rather than decorative filler.
  - Image/video SEO fundamentals are covered.
- Evidence:
  - Image presence, alt coverage, media relevance notes.

7. Page experience baseline (High)

- Requirement: Usable across devices with acceptable speed and layout behavior.
- Verify:
  - Mobile rendering quality, latency, stable interaction paths.
  - Main content clearly distinguishable from clutter.
- Evidence:
  - Page speed metrics, mobile responsiveness checks, layout clarity assessment.

8. Duplicate content control (Critical/High)

- Requirement: Duplicate and near-duplicate URLs are minimized.
- Verify:
  - Canonicalization is consistent.
  - Duplicate clusters are resolved or intentionally consolidated.
- Evidence:
  - Duplicate-url report, canonical consistency report, cluster remediation log.

9. Structured data as support, not dependency (Medium)

- Requirement: Use schema where useful, but do not rely on "special AI schema" myths.
- Verify:
  - Valid schema for page type and rich-result eligibility.
  - No assumption that schema alone drives AI visibility.
- Evidence:
  - JSON-LD validation, type-content match checks, schema error log.

10. Local/commerce entity completeness when applicable (Medium)

- Requirement: Business/product entities are complete in Google ecosystem when relevant.
- Verify:
  - Merchant Center data quality for ecommerce.
  - Google Business Profile completeness for local businesses.
- Evidence:
  - Feed health status, profile completeness checklist, identity consistency checks.

## Explicit anti-pattern blocklist (Google mythbusting aligned)

Mark as Fail if strategy depends on:

- AI-only "special" files as a ranking shortcut (for example, llms.txt treated as mandatory)
- Artificial chunking solely for AI systems
- Massive query-variation page inflation intended to manipulate AI responses
- Inauthentic mention campaigns
- Treating structured data as a standalone growth hack

## AiVIS implementation mapping

Map each checklist item to existing audit outputs:

- Crawl/index/snippet: indexation and technical trust checks
- Rendering safety: JS detection and extractability path
- Content quality: semantic consistency, depth, BRAG evidence integrity
- Experience: performance and mobile checks
- Duplication: canonical + duplicate cluster diagnostics
- Schema: validation + type alignment
- Entity completeness: business/profile/merchant enrichment signals

## Audit output format recommendation

For each page, emit:

- checklist_score: 0-10
- checklist_status: pass | conditional_pass | fail
- critical_failures: array
- failed_items: array of checklist IDs
- remediation_order: top 3 actions by impact

This keeps Google-aligned optimization deterministic, auditable, and compatible with AiVIS citation-first workflow.
