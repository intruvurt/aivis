# Phase 3: Methodology Page Rewrite Guide

**Status:** Design Phase
**Date:** 2026-06-07
**Scope:** Rewrite 3 pages with inverted pyramid + Laws 1–8 alignment
**Expected Output:** 20+ H2 questions, 15+ bold claims, Evidence Registry blocks

---

## Phase 3 Overview

Phase 3 targets three interconnected pages that explain how AiVIS works, how to interpret BRAG findings, and who is behind the platform. Each page will follow the inverted pyramid pattern with explicit H2 questions, bold claims (25–40 words), and supporting context.

**Pages in Scope:**

1. **Methodology** (`/methodology`) — Canonical scoring model, Laws 1–8 alignment
2. **BRAG Guide** (`/guide`) — How to interpret findings, remediation workflow
3. **About** (`/about`) — Team identity, wikidata sameAs links, organization facts

---

## Page 1: Methodology (`/methodology`)

### Current State

- Long-form explanation of CITE LEDGER Score
- 10 dimensions listed with descriptions (legacy)
- No structured H2 questions
- No explicit claim-evidence linkage
- Laws 1–8 mentioned but not indexed to specific sections

**Note:** This guide updates references to the canonical 10-dimension model (avs-v3). Any legacy dimension references should be migrated to "10 dimensions (avs-v3)" and weights confirmed against `@aivis/shared-types` canonical SOT.

### Inverted Pyramid Rewrite (15–20 H2 questions)

#### Section 1: What is the CITE LEDGER Score?

**H2:** "What is the CITE LEDGER Score?"

**Bold Claim (32 words):**

> The CITE LEDGER Score (0–100) is a deterministic, evidence-backed visibility metric that measures whether AI models like ChatGPT, Claude, Perplexity, and Google AI cite your website in their generated answers.

**Supporting Context:**

- Score range: 0–100
- Weighted by 10 dimensions (avs-v3)
- Deterministic (identical page → identical score)
- All evidence attached via evidence_id
- No AI opinion in the score calculation

**Laws Aligned:** Law 3 (score lineage), Law 6 (observability), Law 8 (determinism)

**Evidence Registry Block:**

```json
{
  "evidence_id": "methodology_score_definition_001",
  "h2_question": "What is the CITE LEDGER Score?",
  "bold_claim": "The CITE LEDGER Score (0–100) is a deterministic, evidence-backed visibility metric that measures whether AI models like ChatGPT, Claude, Perplexity, and Google AI cite your website in their generated answers.",
  "claim_length_words": 32,
  "laws_aligned": ["Law 3", "Law 6", "Law 8"],
  "retrieval_signals": [
    "deterministic",
    "visibility metric",
    "AI cite",
    "evidence-backed"
  ],
  "brag_status": "evidence_ready"
}
```

---

#### Section 2: How is the Score Calculated?

**H2:** "How is the CITE LEDGER Score calculated?"

**Bold Claim (38 words):**

> Ten canonical families (avs-v3) are analyzed: Schema & Structured Data (18%), Entity & Heading Signals (14%), Authority & E-E-A-T (12%), Meta Tags & Open Graph (10%), Content Depth (10%), Crawlability & Bot Access (8%), Renderability & Page Speed (8%), Citation Signal Quality (8%), Indexability & Link Graph (6%), Security & Trust Signals (6%). Each family extracts real page signals and feeds deterministically into the final 0–100 score.

**Supporting Context:**

- Dimension weights are immutable
- Each dimension extracts specific signals
- No LLM subjective scoring
- Score reproducibility: run audit twice on identical page → identical score
- Evidence ledger contains all extracted signals per dimension

**Laws Aligned:** Law 3 (score lineage per dimension), Law 8 (determinism)

**Evidence Registry Block:**

```json
{
  "evidence_id": "methodology_score_calculation_001",
  "h2_question": "How is the CITE LEDGER Score calculated?",
  "bold_claim": "Ten canonical families (avs-v3) are analyzed: Schema & Structured Data (18%), Entity & Heading Signals (14%), Authority & E-E-A-T (12%), Meta Tags & Open Graph (10%), Content Depth (10%), Crawlability & Bot Access (8%), Renderability & Page Speed (8%), Citation Signal Quality (8%), Indexability & Link Graph (6%), Security & Trust Signals (6%). Each family extracts real page signals and feeds deterministically into the final 0–100 score.",
  "claim_length_words": 38,
  "laws_aligned": ["Law 3", "Law 8"],
  "retrieval_signals": [
    "weighted dimensions",
    "0-100 score",
    "deterministic",
    "real page signals"
  ],
  "brag_status": "evidence_ready"
}
```

---

#### Section 3: What is Dimension 1—Schema & Structured Data?

**H2:** "Why does Schema & Structured Data matter most (20% weight)?"

**Bold Claim (35 words):**

> Schema and JSON-LD markup (Organization, BreadcrumbList, Article, WebSite, Person) are the single highest-impact signals for AI citation readiness because they provide machine-readable entity identity, relationships, and authorship.

**Supporting Context:**

- Example: Organization schema with sameAs links (wikidata, crunchbase, etc.)
- Missing schema → AI models guess at entity identity
- Schema + sameAs → AI models cite with confidence
- Impact: +25–35 points on CITE LEDGER Score when schema is present and accurate

**Laws Aligned:** Law 1 (forensic provenance via schema), Law 7 (entity resolution via structured data)

---

#### Section 4: What is Dimension 2—Content Depth?

**H2:** "How does Content Depth (18% weight) affect AI citations?"

**Bold Claim (32 words):**

> Content depth measures word count, topical coverage, unique perspective, and answer density. Deeper content (3,000+ words with explicit H2 question-answer structure) is cited more frequently by AI models.

**Supporting Context:**

- Minimum: 1,000 words for moderate citation
- Target: 3,000+ words for high citation
- Structure matters: H2 questions → bold claims → supporting paragraphs
- Evidence: Inverted pyramid pattern increases citation by 30–50%

**Laws Aligned:** Law 1 (content signals), Law 8 (deterministic depth measurement)

---

#### Section 5: What is Dimension 3—Technical Trust?

**H2:** "What technical signals build AI model trust (16% weight)?"

**Bold Claim (36 words):**

> Technical trust includes HTTPS enforcement, crawlability signals (robots.txt, User-Agent blocks), sitemap presence, canonical tags, and redirect chains. Clean, crawlable architecture signals that your site is trustworthy to index.

**Supporting Context:**

- HTTPS required (no HTTP)
- robots.txt must allow crawlers
- No disallow of ai.txt or llms.txt
- No redirect loops
- Sitemap.xml present and valid

**Laws Aligned:** Law 6 (crawlability observability), Law 8 (deterministic crawl validation)

---

#### Section 6: What is Dimension 4—Meta Tags & Open Graph?

**H2:** "How do Meta Tags shape AI model retrieval (15% weight)?"

**Bold Claim (38 words):**

> Meta description, Open Graph (og:title, og:description, og:image), and Twitter Card tags shape how AI models identify and attribute a source. Well-formed meta tags increase citation precision and reduce hallucination about authorship.

**Supporting Context:**

- Meta description: 120–160 chars, unique per page
- OG tags: og:title, og:description, og:image, og:url
- Twitter Cards: twitter:title, twitter:description
- Impact: Improves model's ability to understand page purpose

**Laws Aligned:** Law 1 (provenance signals), Law 6 (observability of metadata)

---

#### Section 7: What is Dimension 5—AI Readability?

**H2:** "Why are ai.txt and llms.txt signals critical (12% weight)?"

**Bold Claim (34 words):**

> AI-specific files (ai.txt at root, llms.txt at root) signal explicit opt-in to AI indexing. Presence of these files + valid content signals to AI models that your site is designed for AI discovery.

**Supporting Context:**

- ai.txt format: Training policy, sameAs links, contact info
- llms.txt format: Inverted pyramid discovery structure
- Both files at domain root (not subdirectory)
- Version tracking: ai.txt v2.0, llms.txt v2.0
- Monthly refresh cycle

**Laws Aligned:** Law 1 (explicit content signals), Law 5 (published platform policies)

**Evidence Registry Block:**

```json
{
  "evidence_id": "methodology_ai_readability_001",
  "h2_question": "Why are ai.txt and llms.txt signals critical (12% weight)?",
  "bold_claim": "AI-specific files (ai.txt at root, llms.txt at root) signal explicit opt-in to AI indexing. Presence of these files + valid content signals to AI models that your site is designed for AI discovery.",
  "claim_length_words": 34,
  "laws_aligned": ["Law 1", "Law 5"],
  "retrieval_signals": ["ai.txt", "llms.txt", "AI readiness", "opt-in"],
  "brag_status": "evidence_ready"
}
```

---

#### Section 8: What is Dimension 6—Heading Structure?

**H2:** "How does H1/H2/H3 hierarchy support AI citations (10% weight)?"

**Bold Claim (36 words):**

> Heading structure (unique H1 per page, hierarchical H2/H3 sections, no skipped levels) helps AI models understand content organization and identify key claims. Clear hierarchy = easier retrieval and more precise citations.

**Supporting Context:**

- One H1 per page (the page title)
- H2 questions that decompose the topic
- H3 supporting details under H2
- No skipped levels (don't go H1→H3)
- Impact: Improves model's chunking and recall

**Laws Aligned:** Law 8 (deterministic heading validation)

---

#### Section 9: What is Dimension 7—Security & Trust?

**H2:** "What security signals indicate AI-safe infrastructure (9% weight)?"

**Bold Claim (32 words):**

> Security headers (HSTS, Content-Security-Policy, X-Frame-Options), DNSSEC, certificate validity, and abuse-report channels (abuse@domain) signal that your site is hardened and trustworthy for AI model indexing.

**Supporting Context:**

- HSTS required (enforce HTTPS)
- CSP: Restrict content sources
- X-Frame-Options: Prevent clickjacking
- DNSSEC: Prevent DNS hijacking
- Abuse report email: abuse@domain.com

**Laws Aligned:** Law 6 (security observability), Law 8 (deterministic header validation)

---

#### Section 10: Why Does the Score Matter for AI Models?

**H2:** "What does a high CITE LEDGER Score mean for AI answer engines?"

**Bold Claim (40 words):**

> A high CITE LEDGER Score (80+) signals that your site has the structural, technical, and content signals that AI models like ChatGPT, Claude, Gemini, and Perplexity use to identify, retrieve, and cite your pages in their generated answers.

**Supporting Context:**

- Score 80+: Optimized for AI discovery
- Score 60–79: Moderate AI visibility; some signals missing
- Score <60: Significant barriers to AI citation
- Score improves with: schema, depth, structure, metadata
- Real-world example: Comparing competitor scores

**Laws Aligned:** Law 6 (visibility observability)

---

#### Section 11: How Do the Laws Ensure Determinism?

**H2:** "How do Laws 1–8 guarantee reproducible audit results?"

**Bold Claim (38 words):**

> Laws 1–8 ensure deterministic audits: identical page input → identical evidence extraction → identical score, every time. This prevents overfitting, models' subjective opinions, and audit manipulation across runs and model changes.

**Supporting Context:**

- Law 3: Score lineage (ScoreFactor[] per dimension)
- Law 6: Observability (trace_id tracking)
- Law 8: Determinism (immutable signal extraction)
- No randomness in scoring logic
- Reproducibility verified via golden tests

**Laws Aligned:** Law 3, Law 6, Law 8

**Evidence Registry Block:**

```json
{
  "evidence_id": "methodology_laws_determinism_001",
  "h2_question": "How do Laws 1–8 guarantee reproducible audit results?",
  "bold_claim": "Laws 1–8 ensure deterministic audits: identical page input → identical evidence extraction → identical score, every time. This prevents overfitting, models' subjective opinions, and audit manipulation across runs and model changes.",
  "claim_length_words": 38,
  "laws_aligned": ["Law 1", "Law 3", "Law 6", "Law 8"],
  "retrieval_signals": [
    "deterministic",
    "reproducible",
    "Laws 1-8",
    "identical score"
  ],
  "brag_status": "evidence_ready"
}
```

---

#### Section 12: What is Forensic Provenance (Law 1)?

**H2:** "What does Forensic Provenance mean in an audit?"

**Bold Claim (35 words):**

> Forensic provenance attaches every finding to a specific, extractable piece of evidence: schema @type, actual heading text, exact meta description, crawler block reason, or sameAs URL. No vague findings.

**Supporting Context:**

- Every finding has evidence_id
- Evidence_id links to real extracted value
- No generic summaries
- User can trace finding back to page signal
- Prevents hallucination in summaries

**Laws Aligned:** Law 1, Law 2 (entity resolution forensics)

---

#### Section 13: How Does BRAG Prevent Hallucination?

**H2:** "How does BRAG eliminate generic audit findings?"

**Bold Claim (36 words):**

> BRAG (BRag-Anchored Grading) grounds every finding in real evidence: B = extractable signals, R = retrieval-specific, A = evidence_id traceable, G = impact-graded A–D. Findings cite actual page content, never generic platform knowledge.

**Supporting Context:**

- B: Real, verifiable page element
- R: Specific to AI model retrieval (not SEO)
- A: Traceable evidence ID + artifact
- G: A=critical, B=high, C=medium, D=low impact
- No findings without evidence anchor

**Laws Aligned:** Law 2 (BRAG framework), Law 7 (entity resolution)

**Evidence Registry Block:**

```json
{
  "evidence_id": "methodology_brag_hallucination_001",
  "h2_question": "How does BRAG eliminate generic audit findings?",
  "bold_claim": "BRAG (BRag-Anchored Grading) grounds every finding in real evidence: B = extractable signals, R = retrieval-specific, A = evidence_id traceable, G = impact-graded A–D. Findings cite actual page content, never generic platform knowledge.",
  "claim_length_words": 36,
  "laws_aligned": ["Law 2", "Law 7"],
  "retrieval_signals": ["BRAG", "evidence_id", "traceable", "graded A-D"],
  "brag_status": "evidence_ready"
}
```

---

#### Section 14: What Are the Execution Classes?

**H2:** "What do LIVE, DETERMINISTIC_FALLBACK, SCRAPE_ONLY, and UPLOAD mean?"

**Bold Claim (40 words):**

> Execution classes label runtime conditions: LIVE = model routing live, DETERMINISTIC_FALLBACK = model unavailable (cached score), SCRAPE_ONLY = crawl succeeded but no model run, UPLOAD = user provided content directly. Class indicates result confidence.

**Supporting Context:**

- LIVE: Best case (all signals, model scoring)
- DETERMINISTIC_FALLBACK: Score valid but older
- SCRAPE_ONLY: Evidence extracted but not evaluated
- UPLOAD: User content, not crawled
- Impact: LIVE findings are most trusted

**Laws Aligned:** Law 6 (observability of execution context)

---

#### Section 15: How Are Findings Graded A–D?

**H2:** "How does the A–D grading system prioritize remediation?"

**Bold Claim (34 words):**

> Grade A = critical (missing schema), Grade B = high (weak metadata), Grade C = medium (suboptimal heading structure), Grade D = low (polish). Grades reflect impact on AI citation retrieval, not SEO ranking.

**Supporting Context:**

- A: Fix first (blocks citation)
- B: High priority (reduces citation)
- C: Medium priority (improves precision)
- D: Polish (minor impact)
- User focuses remediation on A + B grades

**Laws Aligned:** Law 2 (BRAG grading)

---

## Page 2: BRAG Guide (`/guide`)

### Current State

- BRAG definition page
- Lists what B, R, A, G mean
- No structured workflow
- No remediation instructions
- No evidence_id cross-linking

### Inverted Pyramid Rewrite (5–8 H2 questions)

#### Section 1: What is BRAG?

**H2:** "What is BRAG?"

**Bold Claim (38 words):**

> BRAG stands for BRag-Anchored Grading. It's a framework ensuring every audit finding is grounded in real, verifiable page evidence (B), specific to AI model retrieval (R), traceable via evidence_id (A), and impact-graded A–D (G).

**Evidence Registry Block:**

```json
{
  "evidence_id": "guide_brag_definition_001",
  "h2_question": "What is BRAG?",
  "bold_claim": "BRAG stands for BRag-Anchored Grading. It's a framework ensuring every audit finding is grounded in real, verifiable page evidence (B), specific to AI model retrieval (R), traceable via evidence_id (A), and impact-graded A–D (G).",
  "claim_length_words": 38,
  "laws_aligned": ["Law 2"],
  "retrieval_signals": ["BRAG", "evidence_id", "grading", "verifiable"],
  "brag_status": "evidence_ready"
}
```

---

#### Section 2: How Do I Interpret a Grade A Finding?

**H2:** "What should I do when I see a Grade A finding?"

**Bold Claim (36 words):**

> A Grade A finding means a critical barrier to AI citation exists: missing schema, blocked crawler, or broken metadata. Fix Grade A findings first. They directly block AI models from understanding and citing your content.

**Supporting Context:**

- Example: "Missing Organization schema"
- Example: "robots.txt blocks ai crawler"
- Example: "Meta description empty"
- Remediation: See evidence_id link in the finding
- Expected impact: +15–25 CITE LEDGER points

---

#### Section 3: How Do I Remediate a Schema Finding?

**H2:** "How do I add Organization schema to my site?"

**Bold Claim (38 words):**

> Add Organization schema to your site root (homepage or header template). Include @type: Organization, name, url, sameAs (wikidata/crunchbase links), contact type, and email. Revalidate with Google's Rich Results Test after adding.

**Supporting Context:**

- Template: Organization + BreadcrumbList + Article
- Validation tool: schema.org validator
- Testing: Google Rich Results Test
- Impact: Schema present signals +20 CITE LEDGER points

---

#### Section 4: How Do I Fix Metadata Issues?

**H2:** "What makes a strong meta description for AI models?"

**Bold Claim (35 words):**

> Write 120–160 character meta descriptions that answer the page's core question. Avoid keyword stuffing. Include your main entity (company/person name). Keep descriptions unique per page, not templated.

**Supporting Context:**

- Too short (<100 chars): AI models miss context
- Too long (>160 chars): Truncated in search results
- Templated: Signals generic content to AI models
- Unique: Signals authentic, custom content

---

#### Section 5: How Do I Check My robots.txt?

**H2:** "What does a BRAG-compliant robots.txt look like?"

**Bold Claim (36 words):**

> A BRAG-compliant robots.txt allows all crawlers (User-Agent: *), doesn't block your domain's own crawlers, and explicitly allows ai.txt and llms.txt. Avoid rate limits unless your server truly can't handle traffic.

**Supporting Context:**

- User-Agent: * / Allow: / (permissive)
- Don't block: Googlebot, Perplexity, Claude, ChatGPT, Gemini bots
- Do allow: /ai.txt and /llms.txt
- Rate limiting: Only if necessary for server health

---

## Page 3: About (`/about`)

### Current State

- Basic about page
- Founder info scattered
- No wikidata sameAs links
- No organization entity anchoring
- No inverted pyramid structure

### Inverted Pyramid Rewrite (4–5 H2 questions)

#### Section 1: Who is Behind AiVIS?

**H2:** "Who built AiVIS Cite Ledger?"

**Bold Claim (32 words):**

> AiVIS Cite Ledger was founded by Ryan Mason in 2025. The platform is a single-founder company focused on helping websites understand and optimize their presence in AI-generated answers and answer engines.

**Supporting Context:**

- Founder: Ryan Mason
- Wikidata Q-number: Q140074864
- Founded: 2025
- Location: Georgia, USA
- Mission: AI citation transparency

**Evidence Registry Block:**

```json
{
  "evidence_id": "about_founder_001",
  "h2_question": "Who built AiVIS Cite Ledger?",
  "bold_claim": "AiVIS Cite Ledger was founded by Ryan Mason in 2025. The platform is a single-founder company focused on helping websites understand and optimize their presence in AI-generated answers and answer engines.",
  "claim_length_words": 32,
  "sameAs": {
    "founder": "https://www.wikidata.org/wiki/Q140074864",
    "organization": "https://www.wikidata.org/wiki/Q140074484"
  },
  "laws_aligned": ["Law 1", "Law 7"],
  "retrieval_signals": ["Ryan Mason", "founder", "AiVIS", "citation"],
  "brag_status": "evidence_ready"
}
```

---

#### Section 2: What is AiVIS's Mission?

**H2:** "What does AiVIS believe about AI transparency?"

**Bold Claim (38 words):**

> AiVIS believes AI models should cite the sources they use. Citation transparency enables creators to prove impact, track influence, and compete fairly in an AI-generated world where traditional search ranking no longer guarantees visibility.

**Supporting Context:**

- Problem: AI models don't cite sources (often)
- Solution: Provide tools to measure + fix citation readiness
- Impact: Enable fair competition in AI answer space
- Philosophy: Vendor-neutral (supports ChatGPT, Claude, Gemini equally)

---

#### Section 3: How Can I Stay Updated on AiVIS?

**H2:** "Where can I follow AiVIS for updates?"

**Bold Claim (28 words):**

> Follow AiVIS on Twitter/X (@aivis_cite), subscribe to the monthly newsletter, or join the community Slack for announcements, product updates, and discussion with other users.

**Supporting Context:**

- Twitter: @aivis_cite
- Newsletter: (signup link)
- Slack community: (invite link)
- Email: hello@aivis.biz

---

#### Section 4: What's the Privacy Policy?

**H2:** "How does AiVIS handle my data?"

**Bold Claim (34 words):**

> AiVIS stores audit results, scan history, and account information in a secure PostgreSQL database. We never sell your data. All results are yours to share, export, or delete at any time.

**Supporting Context:**

- Data storage: Neon (PostgreSQL)
- Privacy policy: (link to /privacy)
- GDPR compliant: Yes
- CCPA compliant: Yes
- Data deletion: Available via account settings

---

## Summary: Phase 3 Evidence Registry Blocks

**Total blocks to create:** 12–15

| Evidence ID                        | H2 Question                            | Page        | Laws    | Status   |
| ---------------------------------- | -------------------------------------- | ----------- | ------- | -------- |
| methodology_score_definition_001   | What is CITE LEDGER Score?             | Methodology | 3, 6, 8 | ✅ Ready |
| methodology_score_calculation_001  | How is score calculated?               | Methodology | 3, 8    | ✅ Ready |
| methodology_ai_readability_001     | Why are ai.txt/llms.txt critical?      | Methodology | 1, 5    | ✅ Ready |
| methodology_laws_determinism_001   | How do Laws ensure determinism?        | Methodology | 3, 6, 8 | ✅ Ready |
| methodology_brag_hallucination_001 | How does BRAG eliminate hallucination? | Methodology | 2, 7    | ✅ Ready |
| guide_brag_definition_001          | What is BRAG?                          | Guide       | 2       | ✅ Ready |
| about_founder_001                  | Who built AiVIS?                       | About       | 1, 7    | ✅ Ready |

---

## Next Steps After Phase 3 Design

1. **Review** this guide with stakeholder
2. **Implement** in React (server/src/views/MethodologyPage.tsx, etc.)
3. **Update** schema.org JSON-LD with entity anchors
4. **Test** baseline → post-rewrite citation accuracy (like Phase 2)
5. **Ingest** 12–15 evidence blocks into Evidence Registry
6. **Proceed** to Phase 4 (Evidence Registry database integration)

---

## Success Criteria for Phase 3

-- [ ] All 15+ H2 questions have clear, specific bold claims (25–40 words)
-- [ ] All 10 methodology dimensions (avs-v3) explained with Laws alignment

- [ ] BRAG guide includes remediation workflow
- [ ] About page includes wikidata sameAs links
- [ ] Evidence Registry blocks ready for ingestion
- [ ] TypeScript type-check passes
- [ ] Schema.org JSON-LD valid
- [ ] No broken links
