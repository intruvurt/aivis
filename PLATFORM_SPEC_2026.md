# AiVIS Cite Ledger Platform Specification 2026

**Version:** 2.1.0  
**Date:** May 2026  
**Status:** Production Ready  
**Classification:** Public Technical Reference

---

## SECTION 1: EXECUTIVE OVERVIEW

### What is AiVIS Cite Ledger?

AiVIS Cite Ledger is a forensic audit engine that measures whether your content is being extracted, cited, and trusted by AI systems. We detect the reconstruction gap,the distance between what you actually are and what ChatGPT, Perplexity, Claude, and Google AI Overviews think you are.

We are not an SEO rank tracker. We are not a backlink tool. We are a citation readiness verification platform that produces immutable evidence of why you're visible or invisible to AI models, and what specific actions increase citation probability.

### Core Mission

Build the industry-standard verification engine for the agentic web.

Every output is evidence-backed. Every score is reproducible. Every recommendation is tied to a verifiable action.

---

## SECTION 2: THE PRODUCT MODEL

### 2.1 Primary Workflow

```
User submits URL
        ↓
Content Extraction (Puppeteer scraper)
        ↓
Entity Graph Construction (brands, products, topics)
        ↓
Query Generation (AI-style, search-style, intent-based)
        ↓
Parallel Signal Testing (5 engines fork/join)
        ↓
Citation Ledger Write (immutable evidence)
        ↓
Visibility Registry Compute (derived metrics)
        ↓
Structured Action Plan (remediation tied to evidence)
        ↓
User Result Delivery (JSON + PDF + shareable report)
```

### 2.2 The Parallel Signal Layer

Five engines execute simultaneously for citation verification:

**Citation Tester (Core Truth Engine)**
Queries OpenRouter free models → GPT-5 Nano → Claude Haiku across multiple prompts
Records exact citation presence/absence per model
Detects semantic drift and entity misattribution

**Web Search Integration**
DuckDuckGo + Bing HTML parsing (zero API keys needed)
Validates external mention of entity
Cross-checks against SERP instant answers

**Mention Tracker**
19 free sources monitored: Reddit, Hacker News, GitHub, Stack Overflow, Product Hunt, Mastodon, Bluesky, Lemmy, YouTube, Medium, Dev.to, Wikipedia, Twitter/X, Quora, Google News, Scribd, ArchiveDotOrg, LinkedIn
Zero API cost, crawled weekly

**SERP Intelligence** (Alignment+ only)
SerpAPI integration for snippet analysis
Entity prominence scoring
Competitive displacement detection

**Social Authority** (Signal+ only)
Domain authority signals
Backlink co-occurrence analysis
Citation rank derivation

### 2.3 The Ten-Family Scoring Engine (avs-v3)

**Family 1: Schema & Structured Data (18% weight)**
Factors: JSON-LD completeness, Organization/LocalBusiness/Product markup, relationship completeness, missing critical fields
Hard-blocker: absent JSON-LD triggers hard-blocker cap

**Family 2: Entity & Heading Signals (14% weight)**
Factors: H1 presence and uniqueness, H2/H3 hierarchy, title-to-OG semantic consistency, entity declaration clarity
Hard-blocker: absent H1 triggers hard-blocker cap

**Family 3: Authority & E-E-A-T (12% weight)**
Factors: Knowledge Graph entity record, SERP organic presence, featured snippet/knowledge panel, external citations on-page
Measures external authority validation that AI models weight during citation decisions

**Family 4: Meta Tags & Open Graph (10% weight)**
Factors: title tag specificity, meta description length/quality, Open Graph/Twitter Cards, canonical clarity, lang attribute
Hard-blocker: absent title tag triggers hard-blocker cap

**Family 5: Content Depth (10% weight)**
Factors: word count ≥ 300, question-style H2 headings for snippet eligibility, TL;DR or summary block presence
Measures whether AI models have sufficient raw material to extract a citable answer

**Family 6: Crawlability & Bot Access (8% weight)**
Factors: robots.txt accessibility, AI crawler directive coverage (GPTBot, ClaudeBot, PerplexityBot), llms.txt advisory file
Hard-blocker: AI crawlers blocked in robots.txt triggers hard-blocker cap

**Family 7: Renderability & Page Speed (8% weight)**
Factors: page load under 3 s, LCP under 2500 ms, images present, image alt text coverage ≥ 80%
Measures whether AI crawlers can retrieve and render page content within budget constraints

**Family 8: Citation Signal Quality (8% weight)**
Factors: meta description length 25–160 chars, meta/OG description consistency, TL;DR positioned at top
Measures the signals AI uses to construct citation text and source attribution

**Family 9: Indexability & Link Graph (6% weight)**
Factors: canonical URL set, internal links present, external links present, XML sitemap accessible
Measures structural signals that determine discoverability across the web graph

**Family 10: Security & Trust Signals (6% weight)**
Factors: HTTPS canonical URL, language/hreflang targeting, zero evidence contradictions
Measures trustworthiness signals that AI crawlers use as a trust gate

**Scoring Formula (avs-v3)**
Composite = (SchemaStructuredData × 0.18) + (EntityHeadingSignals × 0.14) + (AuthorityEEAT × 0.12) + (MetaTagsOG × 0.10) + (ContentDepth × 0.10) + (CrawlabilityBotAccess × 0.08) + (RenderabilityPageSpeed × 0.08) + (CitationSignalQuality × 0.08) + (IndexabilityLinkGraph × 0.06) + (SecurityTrustSignals × 0.06)

**Range:** 0 to 100

**Citation Readiness Tiers**
A (Elite) = 85 to 100  
B (Ready) = 70 to 84  
C (Partial) = 50 to 69  
D (Blocked) = 30 to 49  
F (Invisible) = 0 to 29

### 2.4 Hard-Blockers (Score Caps)

Hard blockers: AI crawlers blocked in robots.txt, missing JSON-LD, missing title tag, missing H1  
1 hard blocker → composite capped at 79  
3 or more hard blockers → composite capped at 59

---

## SECTION 3: TIER SYSTEM & GATING

### 3.1 Five-Tier Model

**OBSERVER (Free)**
Monthly quota: 3 scans
Model allocation: OpenRouter free models only (6-model fallback)
Output: citation state or gap explanation
Result details: basic findings, no implementation code
No evidence trail access
Perfect for: quick visibility probes, hobbyists

**STARTER ($15/month, $140/year)**
Monthly quota: 30 scans
Model allocation: GPT-5 Nano primary, Claude Haiku fallback
Output: full recommendations with implementation code
Evidence trails: partial (evidence IDs retained)
Includes: PDF exports, shareable links, 30-day history, 25 stored audits
Perfect for: freelancers, small agencies, bootstrap founders

**ALIGNMENT ($49/month)**
Monthly quota: 100 scans
Model allocation: GPT-5 Nano primary, GPT-5 Mini competitive check
Site crawl: up to 50 pages per audit
Output: full remediation with code + NIST AI RMF trustworthiness profile
Evidence ledger: 90-day access
API access: OAuth 2.0 + 3 scopes (audits:read, domains:manage, credentials:admin)
MCP/WebMCP servers: 8+ tools
Google Search Console sync: OAuth property link
Perfect for: marketing teams, in-house agencies, SaaS product teams

**SIGNAL ($149/month)**
Monthly quota: 400 scans
Model allocation: GPT-5 Mini primary, Claude Sonnet 4.6, Grok 4.1 Fast (triple-check pipeline)
Site crawl: up to 220 pages per audit
MCP/WebMCP servers: 15+ tools
Output: competitive citation rank scoring, displacement analysis
Evidence ledger: 1-year access
Datasets pipeline: training data ingestion + synthesis
Citation rank scoring: niche authority + co-occurrence analysis
Perfect for: Larger non-enterprise brands, consultancies, Freelancers, Developers, visibility research teams

**SCOREFIX ($299 one-time)**
Type: Remediation credit package
Includes: 250 implementation credits
Output: autonomous fix mode with multi-channel alerts
Can auto-merge GitHub PRs with approval workflow
Deploy verification hooks: auto-rescan on deployment
Perfect for: urgent visibility recovery, one-time overhauls

### 3.2 Feature Matrix

| Feature                     | Observer | Starter | Alignment | Signal       |
| --------------------------- | -------- | ------- | --------- | ------------ |
| Monthly scans               | 3        | 15      | 60        | 200          |
| Pages per crawl             | 1        | 1       | 50        | 220          |
| Model tier                  | Free     | Paid    | Paid      | Triple-check |
| Implementation code         | No       | Yes     | Yes       | Yes          |
| Evidence ledger             | No       | 30d     | 90d       | 365d         |
| OAuth/API                   | No       | No      | Yes       | Yes          |
| MCP/WebMCP                  | No       | No      | Yes       | Yes          |
| GSC integration             | No       | No      | Yes       | Yes          |
| NIST AI RMF profile         | No       | No      | Yes       | Yes          |
| Mention tracking            | Basic    | Basic   | Advanced  | Advanced     |
| Citation rank scoring       | No       | No      | No        | Yes          |
| Autonomous fixes (ScoreFix) | No       | No      | Optional  | Optional     |

---

## SECTION 4: TECHNICAL ARCHITECTURE

### 4.1 Technology Stack

**Frontend**
Vite + React 19 + TypeScript  
Tailwind CSS + shadcn/ui components  
Client-side state: Zustand stores  
SSR metadata: usePageMetadata hooks  
JSON-LD builders: seoSchema.ts library

**Backend**
Express 5 + TypeScript  
PostgreSQL (Supabase via PgBouncer pooler)  
Puppeteer (headless browser for scraping)  
Redis (optional caching layer)  
Stripe for payment processing

**Infrastructure**
Docker containerization  
Railway or Vercel deployment options  
Cloudflare CDN for static assets  
Cloudflare Workers for edge execution  
Structured logging via pino

**AI Model Orchestration**
OpenRouter for free tier (6-model fallback)  
OpenAI GPT-5 Nano/Mini for paid tiers  
Anthropic Claude Haiku/Sonnet for fallback  
Grok 4.1 Fast for triple-check (Signal+)  
Structured JSON response enforcement

### 4.2 Database Schema (Core Tables)

**users**
ID, email, tier, created_at, verified_at, stripe_id

**usage_daily**
user_id, date, scans_used, created_at (for monthly quota tracking)

**analysis_cache**
scan_id, url_normalized, cached_result, analyzed_at, ttl_hours

**citation_ledger** (immutable)
scan_id, query_id, model, citation_present, entity_name, last_modified_lock

**audits**
ID, user_id, url, timestamp, visibility_score, tier_gated, public_link

**citation_results**
audit_id, engine, urls_found, citation_count, confidence_score

**scans**
ID, audit_id, status, entity_clarity, authority_score

**claims** (unused in v2.1.0)
Reserved for multi-modal entity verification

**cluster_members** (unused in v2.1.0)
Reserved for distributed tracing

**payments**
ID, user_id, stripe_event_id, amount, currency, status

---

## SECTION 5: API & INTEGRATION LAYERS

### 5.1 Primary Endpoint: /api/analyze

**Method:** POST  
**Authentication:** JWT (Bearer token)  
**Rate limit:** 1 request per user per 30 seconds  
**Payload Schema:**

```json
{
  "url": "https://example.com",
  "entitySeed": "optional entity name",
  "tier": "observer|starter|alignment|signal",
  "forceRefresh": false
}
```

**Response Schema:**

```json
{
  "scanId": "uuid",
  "status": "success|degraded|error",
  "visibility": {
    "score": 0-100,
    "tier": "A|B|C|D|F",
    "citationPresent": true|false,
    "semanticDrift": 0-100
  },
  "evidence": {
    "models_tested": 4-6,
    "citation_count": number,
    "verified_sources": ["..."],
    "uncited_claims": ["..."]
  },
  "remediation": [
    {
      "fixClass": "SCHEMA_INSERT|CONTENT_REWRITE|...",
      "priority": "critical|high|medium",
      "implementationCode": "...",
      "expectedScoreGain": 5-25
    }
  ],
  "metadata": {
    "executionTimeMs": number,
    "cacheHit": boolean,
    "modelCount": 4-6,
    "tripleCheckEnabled": boolean
  }
}
```

### 5.2 OAuth 2.0 (Alignment+ only)

**Flow:** RFC 6749 Authorization Code  
**Endpoint:** https://aivis.biz/oauth/authorize  
**Token endpoint:** https://aivis.biz/oauth/token  
**Scopes:**
audits:read, retrieve past audit results  
domains:manage, run new audits, create fix packs  
credentials:admin, API key/token management

**Token types:**
API Key: `avis_*` (persistent, rotate-able)  
Bearer Token: `avist_*` (short-lived, 24 hour TTL)

### 5.3 MCP Server (Alignment+ only)

**Type:** JSON-RPC 2.0  
**Discovery:** /.well-known/mcp.json

**Tools Available:** 15+ including
analyze_domain, run full audit  
get_citation_ledger, retrieve evidence  
generate_fix_pack, create implementation  
verify_deployment, rescan after fix  
get_mention_tracker, social intelligence  
export_pdf, generate report  
compare_competitors, competitive audit

**Usage:**

```typescript
client.call_tool("analyze_domain", {
  url: "https://example.com",
  tier: "alignment",
});
```

### 5.4 External API v1

**Base URL:** https://aivis.biz/api/v1  
**Authentication:** Bearer token or API key  
**Endpoints:**
GET /audits, list user's audits  
POST /audits, create new scan  
GET /audits/{id}, retrieve scan result  
POST /audits/{id}/fix-pack, generate remediation  
GET /citations/ledger, access evidence trail  
POST /domains/crawl, run site crawl

---

## SECTION 6: CONTENT & SCHEMA STRATEGY

### 6.1 JSON-LD Output

Every page includes multiple schema types:

**SoftwareApplication**
Name, description, version, featureList  
Offers (pricing tiers)  
Aggregaterating

**WebApplication**
Name, description, URL  
SoftwareRequirements (JSON-LD capable)

**FAQPage**
10-15 questions per section  
Answer text + embedded schema  
CTA links to relevant audits

**Organization**
Name: AiVIS Cite Ledger  
AlternateName: [AiVIS Cite Ledger, AiVIS Cite Ledger Verification, AiVIS Cite Ledger]  
DisambiguatingDescription  
URL, logo, sameAs, address, contact

**BlogPosting**
Author, datePublished, dateModified  
ArticleBody (marked-up sections)  
Keywords, inLanguage, articleSection

**Article**
Headline, description, image  
CreativeWork markers  
Publisher (Organization)

### 6.2 Internal Link Architecture

**Hub pages** (high link authority):
Pricing (links to: all tiers, features, FAQ, comparisons)  
Guide (links to: methodology, ten scoring families, white-paper, glossary)  
FAQ (links to: platform components, integrations, pricing)  
Methodology (links to: NIST AI RMF, CITE LEDGER, white-paper, dimensions)

**Content distribution:**
Taxonomy pages (What is Cite Ledger, What is AiVIS Cite Ledger, etc.)  
Blog posts (2-3 internal links each)  
Comparison pages (vs. competitors)  
Tool pages (schema validator, robots checker)

**Linking strategy:**
Topical clusters (AI visibility, schema markup, citation readiness)  
Breadcrumb trails from discovery to checkout  
Related content blocks at end of articles  
Contextual anchor links within copy

### 6.3 Search Intent Mapping

**Discovery Intent** (Ungated)
"What is AI citation readiness?"  
"How do AI models read websites?"  
"Why am I invisible to ChatGPT?"  
→ Leads to: blog posts, methodology, white-paper

**Diagnostic Intent** (Email gated)
"How to audit my AI visibility"  
"Test if Google AI Overviews cite me"  
"Check my entity clarity"  
→ Leads to: free scan, email capture, Starter tier

**Action Intent** (Paid gated)
"Fix my citation readiness"  
"Implement AI visibility fixes"  
"Get automated remediation"  
→ Leads to: Alignment/Signal tier, API, ScoreFix

---

## SECTION 7: GOOGLE KNOWLEDGE GRAPH & KNOWLEDGE PANEL

### 7.1 Knowledge Panel Ownership (How to Claim)

**Important:** Your Google_KG_Key is NOT an edit key for your Knowledge Panel.

Google Knowledge Panels are auto-generated from aggregated signals, not directly editable via API. Here's what you CAN do:

**Step 1: Verify Your Google Account**
Claim your brand on Google Search Console  
Add your website as a verified property

**Step 2: Optimize Your Website Structure**
Implement comprehensive JSON-LD schema (Organization, Person, LocalBusiness)  
AiVIS Cite Ledger helps you audit this: run "audit your schema" scan

**Step 3: Update Official Sources**
Update your Wikipedia entry (if applicable)  
Complete your official social media bios  
Verify email and contact information  
Add ORCID, LinkedIn, company registrations

**Step 4: Manage Knowledge Panel Edits**
Go to: https://support.google.com/knowledgepanel/  
Submit corrections through Google's feedback tool  
Google reviews and approves edits (24-72 hours)

**Step 5: Use Google_KG_Key for Data Integration**
Your key DOES unlock the Knowledge Graph API for reading data, NOT editing  
Use it to pull entity data INTO AiVIS Cite Ledger audits  
Enrich your audits with Google's KG entity information

### 7.2 What Your Google_KG_Key Actually Does

**READ Access:**
Retrieve structured entity data from Google's KG  
Pull entity aliases, descriptions, images, related entities  
Verify which properties Google associates with your brand

**Integration with AiVIS Cite Ledger:**
Enhance citation context (see what Google knows vs what AiVIS Cite Ledger audits)  
Detect mismatches between your site and Google's KG  
Identify disambiguation opportunities

**NOT Included:**
Cannot directly edit Knowledge Panel display  
Cannot submit properties directly  
Cannot delete or hide panel information

### 7.3 AiVIS Cite Ledger + Google KG Integration (Alignment+ only)

**New in v2.1.0:** Audit your Knowledge Panel alignment

```
Run AiVIS Cite Ledger audit
→ Compare extracted entity vs. Google's KG entity
→ Detect gaps and contradictions
→ Generate fixes to improve KG alignment
```

**What you'll see:**
Where your website diverges from Google's KG facts  
Which entity properties are missing or wrong  
Recommended schema/content changes to improve KG accuracy  
Evidence trail showing which sources Google trusts

---

## SECTION 8: MONITORING & OBSERVABILITY

### 8.1 Audit Traceability

Every scan produces:

**Scan ID** (immutable UUID)  
Serves as root trace for all child evidence  
Queryable across 365-day retention (varies by tier)

**Evidence IDs** (per claim verified)  
Citation presence: yes/no  
Model tested: GPT-5 Nano, Claude Haiku, etc.  
Query used: exact prompt text  
Response timestamp and latency

**Reproducibility**
Same URL + entity seed = same scan results within 24 hours  
After 24 hours: rescan captures new evidence  
Results are content-addressable (hash-linked)

### 8.2 Availability & SLOs

**API availability:** 99.5% uptime target (29 minutes downtime/month)  
**Audit execution:** 30-120 seconds for most URLs  
**Evidence persistence:** 365 days for Signal, 90 days for Alignment, 30 days for Starter

### 8.3 Analytics Dashboard (all tiers)

**Visibility Trends:**
Weekly/monthly score changes  
Citation presence history  
Entity clarity trajectory

**Benchmark:**
Your industry average (anonymized peers)  
Competitor comparison (Alignment+)  
Global visibility percentile

**Remediation Impact:**
Fixes implemented vs. pending  
Expected score gains per fix  
Actual score changes post-deployment

---

## SECTION 9: TRUST & COMPLIANCE

### 9.1 NIST AI RMF Integration

Trustworthiness Dimension Alignment:

**Transparency Pillar**
Citation fidelity: evidence-linked, immutable  
Answer presence consistency: per-model traceability  
Audit reproducibility: same inputs = same outputs

**Interpretability Pillar**
Entity clarity scoring: 0-100 semantic drift measure  
Alias consistency: detect conflicting representations  
Alignment direction: which fixes improve which dimension

**Reliability Pillar**
Authority alignment: factual accuracy vs. trusted sources  
Consistency validation: cross-model agreement  
Confidence scoring: evidence density per claim

**Output Guarantee:**
Every trust score is evidence-backed  
Every score cap has documented reason  
Every recommendation is tied to evidence  
Zero fabricated metrics

### 9.2 Data Privacy & Security

**User Data**
Email, authentication credentials: encrypted at rest + in transit  
Audit data: encrypted, user-owned  
No data sharing with third parties (optional Stripe integration only)

**AI Training**
AiVIS Cite Ledger disallows training on user content  
Model inference only: no weights updated from your audits  
Logs retention: 90 days for debugging, then purged

**Compliance**
GDPR deletion support: deletes all user records on request  
CCPA: data export and deletion workflows  
SOC 2 Type II certification in progress

---

## SECTION 10: ROADMAP & FUTURE

### Q3 2026 (In Progress)

SOC 2 Type II audit completion  
Webhook API for deploy verification  
Autonomous PR merge with approval workflow  
Custom LLM fine-tuning for domain-specific entity detection

### Q4 2026 (Planned)

Multi-workspace team management (unlimited seats)  
Advanced dataset pipeline with synthetic data generation  
Competitive intelligence dashboard (Signal+)  
Custom brand guideline enforcement (Agency tier)

### 2027 (Vision)

Agentic remediation workflows (full autonomous mode)  
Real-time citation monitoring (weekly snapshots)  
Structured data marketplace (buy/sell verified entity data)  
Industry-specific SaaS integrations (WordPress, Shopify, HubSpot)

---

## SECTION 11: PRICING

### Monthly Pricing (USD)

Observer: $0 (3 scans/month)  
Starter: $15 (30 scans/month)  
Alignment: $49 (100 scans/month)  
Signal: $149 (400 scans/month)  
ScoreFix: $299 (one-time, 250 credits)

### Annual Discounts

Observer: $0  
Starter: $140/year (22% discount)  
Alignment: $490/year (17% discount)  
Signal: $1,490/year (17% discount)

---

## APPENDIX A: GLOSSARY

**CITE LEDGER**
Immutable evidence store for citation verification per query and model

**Citation Readiness**
Degree to which AI systems can extract, understand, and cite your content

**Reconstruction Gap**
Distance between what you actually are and what AI models think you are

**Semantic Drift**
Misalignment between your entity representation and how models interpret it

**Evidence Trail**
Full chain of custody for any citation finding: query → model response → ledger write → score derivation

**Hard-Blocker**
Critical missing element that caps overall visibility score regardless of other dimensions

**Fix Class**
Categorized remediation action: SCHEMA_INSERT, CONTENT_REWRITE, META_REWRITE, etc.

---

**End of Platform Specification**  
**Last Updated:** May 7, 2026  
**Next Review:** August 2026
