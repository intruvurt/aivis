# AiVIS Cite Ledger Production Readiness Audit (2026)

Date: 2026-05-15

## 1) Critical Blockers (Hard caps on score/citation readiness)

1. **Methodology score hard-cap claim conflicts with landing score model language**
   - Evidence: Methodology states a hard-blocker cap (`zero structured data caps the composite score at 52`) while other pages emphasize fixed weighted dimensions; this can create scoring-truth ambiguity for citable claims.
   - Exact fix: publish one canonical scoring contract module and import it into all public pages so hard caps and weighted totals resolve from one source of truth.

2. **Excessive long-form FAQ payload risks extractability dilution on core pages**
   - Evidence: FAQ content is extremely dense and multi-paragraph per answer, reducing concise answer-block extraction quality for LLM summarizers.
   - Exact fix: split into “direct answer” (40–70 words) + “expanded evidence” accordion per item, plus per-topic FAQ route clusters.

3. **Homepage conversion path still under-optimized for “audit now” capture despite strong technical framing**
   - Evidence: landing has rich technical proof blocks and query maps but scan conversion path competes with extensive educational content before trust-to-action transition.
   - Exact fix: pin sticky primary CTA and place a compact trust strip + proof metrics directly under hero input.

## 2) High-Impact Fixes (Score + Conversion Impact >15pts)

### A. Self-apply CITE LEDGER improvements

- **Unify structured data stack sitewide**
  - Add/validate `Organization`, `WebSite`, `SoftwareApplication`, `FAQPage`, and `BreadcrumbList` on canonical pages.
  - Enforce one schema composer per route family and CI lint for JSON-LD validity.

```html
<script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "name": "AiVIS Cite Ledger",
    "url": "https://aivis.biz",
    "potentialAction": {
      "@type": "SearchAction",
      "target": "https://aivis.biz/search?q={query}",
      "query-input": "required name=query"
    }
  }
</script>
```

- **Ship strict `llms.txt` + ai-crawler policy transparency**

```txt
# /llms.txt
User-agent: *
Allow: /

Policy: BRAG evidence-first; unverifiable claims are marked unknown.
Canonical: https://aivis.biz/
Methodology: https://aivis.biz/methodology
Pricing: https://aivis.biz/pricing
```

- **Robots policy hardening (without blocking answer-engine crawlers)**

```txt
User-agent: GPTBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: PerplexityBot
Allow: /
```

- **Meta/OG standards**
  - lock title length (45–60 chars), intent-specific descriptions, and OG image dimensions (1200x630) with per-route generated variants.

- **Heading remediation**
  - enforce one H1 per route and stable H2 taxonomy (`Gap`, `Evidence`, `Fix`, `Verification`).

- **Content depth upgrades on thin/introduction-heavy pages**
  - add measurable evidence blocks (sample BRAG IDs, query-class outcomes, before/after citation deltas).

### B. UX / conversion

- Hero primary CTA: **“Audit Your URL Free”** directly adjacent to URL input.
- Add trust badge row: “CITE LEDGER”, “BRAG protocol”, “Immutable evidence chain”, “Observer free tier”.
- Add 60-second demo embed below hero.
- Pricing table polish:
  - keep canonical tiers only (`observer`, `starter`, `alignment`, `signal`, `agency`, `scorefix`),
  - emphasize first-audit path and paid upgrade deltas.
- Mobile:
  - sticky bottom CTA on pages >1.5 viewport scroll,
  - reduce hero paragraph density,
  - compress comparison tables into swipe cards.

### C. Consistency and anti-boilerplate

- Standardize the seven weighted dimensions and language from one shared constant across home/methodology/pricing.
- Remove generic prerender boilerplate text (e.g., “Primary purpose…” class text if present in generated static routes) and replace with intent-bound direct answer blocks.

## 3) Medium / Polish Fixes

- **Performance**
  - AVIF/WebP responsive images, deferred non-critical JS, route-level code splitting, and lazy-load heavy comparison/FAQ modules.
  - Budget: LCP < 2.5s, CLS < 0.1, INP < 200ms on mobile p75.

- **Security / compliance**
  - publish SOC 2 status banner with exact scope wording (in progress vs certified).
  - add machine-readable security headers report page + link from compliance.
  - ensure privacy / terms / disclosures are always in footer and schema-linked.

- **AEO best practices**
  - add direct answer boxes at top of key pages.
  - strengthen entity signals for AiVIS Cite Ledger itself (`sameAs`, org publisher/person attribution, product identity).
  - upgrade competitor pages with evidence-table diffs (signal coverage vs citation outcomes).

- **Analytics / monitoring**
  - add citation decay hooks and alert thresholds.
  - add boundary-level error handling for public pages and scan shell streaming UI.

## 4) Technical Architecture Recommendations

- **Frontend**
  - Move/finish migration to Next.js App Router (or equivalent SSR-first framework) for deterministic metadata, RSC payload control, and route-level caching.

- **Backend**
  - enforce per-tier API rate limits, queue-backed audit orchestration (Redis/BullMQ), and deterministic scoring module separated from presentation.

- **Infrastructure**
  - autoscaling workers for audit bursts, PITR backups for Postgres, Redis persistence policy, Sentry + Prometheus/Grafana dashboards, strict domain and email auth (SPF/DKIM/DMARC).

- **CI/CD**
  - GitHub Actions pipeline:
    - typecheck + tests + lighthouse CI + schema validation,
    - **score-regression tests** on key routes (`/`, `/methodology`, `/pricing`, `/faq`).

- **Scalability**
  - hard enforce credit/scan budget locks before expensive model fanout,
  - queue fairness by tier,
  - replay-safe idempotency for audit retries.

## 5) Implementation Roadmap (Phased)

- **Pass 1 (Week 1–2):** blockers, score-contract unification, schema self-audit CI, heading/H1 guardrails.
- **Pass 2 (Week 3–4):** homepage conversion uplift, methodology/pricing standardization, demo/trust strip integration.
- **Pass 3 (Week 5–6):** performance polish, compliance transparency modules, monitoring hooks.
- **Ongoing (weekly):** self-dogfood BRAG audits on `aivis.biz` key routes + Score Fix Auto PR loop for drifted pages.

## 6) Updated Self-Audit Prompt Snippet (Weekly)

```text
You are auditing https://aivis.biz for citation readiness using BRAG + CITE LEDGER.

Target URLs:
- /
- /methodology
- /pricing
- /faq
- /compliance

For each URL, return:
1) Composite score + ten diagnostic family scores (avs-v3)
2) Hard blockers (if any) and cap logic triggered
3) Top 5 evidence-linked fixes with expected score delta
4) Extractability check: direct answer blocks, H1/H2 structure, schema validity
5) Trust check: robots/llms/canonical/OG/security headers
6) Conversion check: primary CTA clarity and friction points

Output as:
- Gap
- Evidence (with citation IDs)
- Fix
- Verification step

Reject unverifiable claims as "unknown".
```
