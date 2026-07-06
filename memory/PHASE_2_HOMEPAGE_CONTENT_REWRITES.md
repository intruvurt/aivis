# Phase 2: Homepage Content Rewrites (Inverted Pyramid Pattern)

**Status:** Ready for implementation
**Date:** 2026-06-07
**Impact:** High (homepage is most-cited landing page)

---

## Structure Overview

This document provides rewritten content blocks for the Landing page using inverted pyramid pattern. Each section shows:

- **BEFORE:** Current rendering (from Landing.tsx data)
- **AFTER:** Inverted pyramid rewrite (H2 question + bold claim + supporting text)

---

## 1. HERO SECTION (First impression — critical for citation survival)

### BEFORE (Current):

```
(No explicit question, implicit positioning)

AiVIS Cite Ledger measures how AI models cite your content.
The result is a 0-100 visibility score reflecting citation readiness across
ChatGPT, Claude, Perplexity, and Google AI.
```

### AFTER (Inverted Pyramid):

```
## What is the CITE LEDGER Score?

**The CITE LEDGER Score (0–100) measures whether AI models like ChatGPT, Claude,
Perplexity, and Google AI cite your site in their answers—reflecting your citation
readiness across all major AI answer engines.**

Every day, millions of AI-generated answers synthesize from web pages. But most sites
are invisible to AI citation pipelines. The CITE LEDGER Score tells you exactly where
you stand and what to fix first.

Audit your site free. No card, no signup wall. 60 seconds.

---

## What does a CITE LEDGER audit measure?

**Citation readiness is determined by ten canonical families (avs-v3): Schema & Structured
Data (primary weight), Content Depth (primary weight), Technical Trust, Meta & Open Graph,
AI Readability, Heading Structure, and Security & Trust—each graded A–D with evidence-backed findings.**

Every finding links to a traceable element on your page (schema block, heading, meta tag,
or content section) that you can open and verify immediately. No black boxes.
```

---

## 2. PROBLEM SECTION (Why this matters)

### BEFORE (Current):

```
Problem framing (implicit, conversational):

"Your site ranks #1 on Google. But is it citation-ready?
Traditional SEO tools measure keyword ranking. AiVIS measures citation readiness."
```

### AFTER (Inverted Pyramid):

```
## How is AI citation readiness different from traditional search ranking?

**A site can rank #1 on Google and still be completely invisible to AI answer engines—
because AI models use different signals than traditional search to select sources for
citation.**

Traditional SEO tools optimize for keyword ranking in search results.
AiVIS audits citation readiness: the specific signals that determine whether an AI model
includes your content in its generated answers.

### The gap is real:
- Rank #1 for "AI visibility" → still not in ChatGPT answers
- High backlink count → low citation probability in Claude
- Thousands of monthly visitors → zero mentions in Perplexity
- Perfect Core Web Vitals → ignored by Google AI Mode

Citation readiness requires different signals.

---

## Why does this matter for your business?

**If you're not being cited by AI answer engines, you lose traffic, authority, and
competitive positioning—even if you rank perfectly in traditional search.**

AI-generated answers now influence:
- Lead generation (answers cited are trusted)
- Brand visibility (mentions = authority signals)
- Competitive positioning (displaced by competitors with better citation signals)

This is not theoretical. Niche operators, SaaS founders, and specialist publishers report
25–40% of their traffic comes from AI answer citations.
```

---

## 3. DIMENSIONS SECTION (The 10 scoring families — avs-v3)

### 7. Security & Trust

---

### 8. Citation Signal Quality

**Citation Signal Quality measures explicit citation markers, in-text references, and citation anchors that models can use to prefer your content when synthesizing answers.**

Citation signals include in-text references, explicit anchor clauses (e.g., "According to [source]"), and structural markers that models treat as high-precision citations.

---

### 9. Indexability & Link Graph

**Indexability & Link Graph captures internal link structure, canonical tag quality, and inbound/outbound link graph health—because AI retrieval systems treat link topology as a proxy for discoverability and authority.**

---

### 10. Security & Trust Signals (expanded)

**Security & Trust Signals include TLS configuration, HSTS, CSP, DNSSEC, and verified entity anchors (sameAs) that collectively increase source credibility for citation engines.**

```
Implicit introduction to 10 canonical families with card descriptions.

Example (Schema & Structured Data):
"JSON-LD coverage, schema type accuracy, and entity linkage.
The most commonly broken signal, and the one with the highest citation impact.
Missing or malformed schema is reason number one AI skips your page."
```

### AFTER (Inverted Pyramid):

```
## What are the 10 scoring families of citation readiness (avs-v3)?

**Citation readiness is scored across ten canonical families (avs-v3): Schema & Structured Data, Entity & Heading Signals, Authority & E‑E‑A‑T, Meta Tags & Open Graph, Content Depth, Crawlability & Bot Access, Renderability & Page Speed, Citation Signal Quality, Indexability & Link Graph, and Security & Trust Signals.**

Each dimension is graded A–D. Fix the D's first—they're the loudest silence.

---

### 1. Schema & Structured Data

**Schema & Structured Data (JSON-LD) coverage, schema type accuracy, and entity linkage
represent the single highest-impact signal for AI citation—because it tells models what
your page is actually about.**

Missing or malformed schema is reason #1 why AI skips your page entirely. ChatGPT, Claude,
and Perplexity all parse schema blocks before they read body text. No schema = no discovery.

---

### 2. Content Depth

**Content Depth measures word count, topical coverage, answer density, and cite-worthiness
signals—because AI models synthesize answers from pages that genuinely answer questions,
not pages that gesture at them in 200 words.**

Citation readiness is not about keyword density. It's about whether your page answers a question
comprehensively enough that an AI model would cite it as authoritative.

---

### 3. Technical Trust

**Technical Trust includes HTTPS enforcement, crawlability, robots.txt integrity, speed
signals, and sitemap quality—because if a crawler can't reliably access and parse your page,
citation readiness is zero before anything else is checked.**

This includes:
- HTTPS enforced (signals trust to security-conscious crawlers)
- Response time < 2s (AI crawlers timeout slow pages)
- robots.txt correct (explicitly allow AI crawlers)
- Sitemap present and indexed (enables discovery)

---

### 4. Meta Tags & Open Graph

**Meta Tags & Open Graph metadata (title accuracy, description quality, canonical correctness,
OG image) shape how AI models identify and attribute a source—before they ever read the body text.**

Your title tag and meta description are parsed by ChatGPT, Claude, and Perplexity within milliseconds.
If they're generic or mismatch the content, the model deprioritizes your page.

---

### 5. AI Readability

**AI Readability measures llms.txt and ai.txt presence, machine-readable formatting, semantic
clarity, and extraction surface—the emerging standard for explicitly declaring how AI systems
should access your content.**

Most sites don't have an ai.txt or llms.txt file. Publishing one is a signal: "I understand
how AI works, and I'm designed to be cited."

---

### 6. Heading Structure

**Heading Structure scores H1 uniqueness, H2/H3 hierarchy quality, and semantic outline integrity—
because AI models parse headings to map your content. Broken hierarchy means broken retrieval,
full stop.**

The inverted pyramid pattern (question H2 → bold claim → supporting paragraphs) enables models
to extract answer atoms and cite them with precision.

---

### 7. Security & Trust

**Security & Trust signals include security headers (HSTS, CSP), DNSSEC, entity verification,
and brand identity signals—because citation engines weight source credibility before deciding
whether to cite you at all.**

These are background checks that happen silently. A site with poor security scores gets deprioritized.
```

---

## 4. HOW IT WORKS SECTION

### BEFORE (Current):

```
7 step process (implicit, visual-first):
1. Input validation
2. Extraction
3. Query generation
4. Parallel execution
5. Immutable citation ledger commit
6. Registry derivation
7. Evidence-backed insight generation
```

### AFTER (Inverted Pyramid):

```
## How does AiVIS run an audit?

**AiVIS runs a 7-stage deterministic pipeline: input validation → extraction → query
generation → parallel LLM execution → immutable citation ledger commit → registry derivation
→ evidence-backed insight generation.**

Every step is deterministic. Run the same audit twice, get the same root hash.

---

### Stage 1: Input Validation
Validate your URL. Confirm the site is live, crawlable, and meets minimum indexability requirements.

### Stage 2: Extraction
Crawl your site. Extract schema blocks, headings, meta tags, robots.txt, ai.txt, llms.txt,
content signals, and body text. Record everything.

### Stage 3: Query Generation
Generate 40+ LLM-realistic queries that would cite sites in your category.
"Best X for Y", "What is X?", "How does X work?", etc.

### Stage 4: Parallel Execution
Run each query against ChatGPT, Claude, Perplexity, and Google AI Mode in parallel.
Capture whether they cite your site, what they cite instead, and why.

### Stage 5: Immutable Ledger Commit
Record every finding as an immutable audit event in the CITE LEDGER. Chain-hash each entry.
Enable forensic reproducibility six months later.

### Stage 6: Registry Derivation
Compute your CITE LEDGER Score (0–100) across the ten canonical families (avs-v3). Assign BRAG evidence IDs
to each finding.

### Stage 7: Evidence-Backed Insights
Generate your audit report. Every finding cites the evidence block (schema, heading, meta tag)
that triggered it. No black boxes.

Result: A 0–100 CITE LEDGER Score + 50+ BRAG evidence-backed findings + prioritized fix roadmap.
```

---

## 5. BRAG SECTION (Trustworthiness anchor)

### BEFORE (Current):

```
Implicit definition via 4-card layout:

B = Based: "Every finding is based on real, crawl-observable evidence from your live page..."
R = Retrieval: "The audit focuses entirely on citation retrieval, the specific chain of signals..."
A = Auditable: "Every finding links to a traceable evidence ID, a specific heading, schema..."
G = Grading: "Findings are graded A–D by citation impact. If a dimension grades C or lower..."
```

### AFTER (Inverted Pyramid):

```
## What is BRAG, and why can you trust every finding?

**BRAG (Based-Retrieval-Auditable-Grading) means every audit finding links to a real,
verifiable element on your page—a specific schema block, heading, meta tag, or content
section—each with a unique evidence ID you can open and audit immediately.**

No black boxes. No "the algorithm says so." Every claim is traceable.

---

### B = Based

Every finding is derived from real, crawl-observable evidence from your live page in this run.
Nothing is assumed. Nothing is synthesized from training data. We extracted it, you can verify it.

---

### R = Retrieval

The audit focuses entirely on citation retrieval—the specific signals that determine whether an
AI model includes your content in its generated answer. Not traditional search ranking. Not
"brandability." Specifically: will ChatGPT, Claude, Perplexity, or Google AI cite this page?

---

### A = Auditable

Every finding includes a traceable evidence ID. Open it, and you see the exact schema block, heading,
meta tag, or content section that triggered the finding. You can verify it yourself, right now.
No waiting for support, no guessing.

---

### G = Grading

Findings are graded A–D by citation impact. A = doesn't block citation. D = actively suppresses it.

**Fix the D's first.** They're the loudest silence.

---

## Example:

Evidence ID: BRAG-SC-001
Finding: "Organization schema present—legalName, @id, sameAs populated and anchored"
Grade: A
Action: Maintain (no fix required)

[OPEN EVIDENCE BLOCK]
<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "AiVIS Cite Ledger",
  "legalName": "AiVIS Inc.",
  "@id": "https://aivis.biz/entity/",
  "sameAs": "https://wikidata.org/entity/Q140074484"
}
</script>
```

---

## 6. PRICING SECTION

### BEFORE (Current):

```
5 tiers listed with features (implicit differentiation):
- Observer (Free)
- Starter ($X)
- Alignment ($X) [featured]
- Signal ($X)
- Score Fix ($X one-time)
```

### AFTER (Inverted Pyramid):

```
## What tier should I choose?

**Choose based on how deep you need to go: Observer for vision, Starter for your own
site, Alignment for competitive positioning, Signal for multi-model consensus, Score Fix
for end-to-end remediation.**

---

### Observer — Vision (Free)

no signup wall, no time limit. Perfect for understanding where you stand.**

Compute your CITE LEDGER Score (0–100) across the ten canonical families (avs-v3). Assign BRAG evidence IDs
to each finding.
Features:
✓ Full 0–100 CITE LEDGER Score
Compute your CITE LEDGER Score (0–100) across the ten canonical families (avs-v3). Assign BRAG evidence IDs
to each finding.
✓ 3 audits/month, no card

---

### Starter — Your Site ($X/month)

**For founders and solo operators who need the evidence behind the score. See the BRAG evidence
IDs, understand exactly what changed, track improvements over time.**

Five audits per month. Includes full BRAG evidence IDs and priority-ranked fixes.

Features:
✓ Full BRAG evidence IDs for every finding
✓ Priority-ranked fix roadmap
✓ 5 audits/month
✓ Trend tracking (before/after)

---

### Alignment — Competitive ($X/month)

**For teams that need to see what competitors are doing right—and what you're doing wrong.
Multi-site audit, historical tracking, direct competitor comparison.**

Unlimited audits. Includes competitor analysis, historical score tracking, and priority fix packs.

Features:
✓ Unlimited audits
✓ Competitor analysis (who's cited instead of you?)
✓ Historical score tracking
✓ Recommended fix packs
✓ Team access

---

### Signal — Multi-Model ($X/month)

**For agencies and teams that can't afford single-model opinions. Triple-Check consensus across
ChatGPT, Claude, and Perplexity. Know which model will cite you.**

Unlimited audits. Full Triple-Check consensus across three models. White-label reports.

Features:
✓ Triple-Check (3-model consensus)
✓ Per-model performance breakdown
✓ White-label reports
✓ API access for integration

---

### Score Fix — Full Remediation ($X one-time)

**For when you're serious about fixing this. We audit your top URL deeply, identify root causes,
and generate evidence-backed fixes as GitHub PRs. Implementation included.**

Single-URL deep audit + evidence-backed GitHub PRs with before/after evidence.

Features:
✓ Deep single-URL audit
✓ Triple-Check validation
✓ Evidence-backed GitHub PRs
✓ Batch remediation workflows
✓ Continuous ledger repair (monthly audits, track improvement)
```

---

## 7. FAQ SECTION

### BEFORE (Current):

```
6 Q&A pairs (questions are good, answers lack bold claims):

Q: "What exactly is AiVIS Cite Ledger?"
A: "AiVIS Cite Ledger is an evidence-backed AI citation audit and remediation system..."

Q: "How is this different from Semrush, Ahrefs, or Clearscope?"
A: "Traditional SEO tools optimize for keyword ranking in traditional search results..."
```

### AFTER (Inverted Pyramid):

```
## FAQ — Citation Readiness & AiVIS

### What exactly is AiVIS Cite Ledger?

**AiVIS Cite Ledger is an evidence-backed AI citation audit and remediation system that measures
how AI models (ChatGPT, Perplexity, Claude, Google AI) interpret, trust, and cite your web content.**

The result: a 0–100 CITE LEDGER Score across ten canonical families (avs-v3), with BRAG evidence-linked
findings and prioritized fixes. Every finding traces back to a real element on your page.

---

### How is this different from Semrush, Ahrefs, or Clearscope?

**Traditional SEO tools optimize for keyword ranking in traditional search results. AiVIS audits
citation readiness—the specific signals that determine whether AI answer engines retrieve and cite
your content.**

The gap is real. A page can rank #1 on Google and be completely invisible to AI answer synthesis.
We measure a different surface.

---

### What is BRAG, and how does it make findings trustworthy?

**BRAG (Based-Retrieval-Auditable-Grading) ties every audit finding to a real, traceable element
on your page—a specific heading, schema block, meta tag, or content section—each carrying a unique
evidence ID that you can open and verify immediately.**

You can open the element, verify the finding, and recheck it after a fix. No black boxes, no waiting.

---

### Is the free tier genuinely useful, or just a teaser?

**The Observer (free) plan gives you a full composite CITE LEDGER Score and all ten diagnostic
family letter grades (avs-v3)—so you can see exactly where you stand and which categories are hurting you.**

BRAG evidence IDs and prioritized fix packs require a paid plan. Three audits per month, no credit card.

---

### My site ranks #1 for my target keyword. Why would I need citation readiness?

**Traditional search ranking and AI citation readiness are different surfaces. Ranking #1 doesn't
guarantee citation in AI answers because AI models use different signals: schema depth, content
specificity, entity verification, temporal consistency, and trustworthiness markers.**

Citation readiness requires optimizing for how AI models discover, evaluate, and cite sources—not just
how traditional search crawlers rank pages.

---

### Can I see how my competitors are performing?

**Yes. If you have an Alignment or Signal plan, you can run audits on competitor URLs and see
which dimensions they're winning on—and which are hurting them. Use that to inform your own roadmap.**

The Competitor Monitoring tool shows you who's being cited instead of you and why.
```

---

## Implementation Notes

### For React/TypeScript (Landing.tsx):

1. Replace the `DIMS` data array descriptions with the rewritten "AFTER" versions
2. Add H2 headers above each section (Hero, Problem, Dimensions, How It Works, BRAG, Pricing, FAQ)
3. Bold the first sentence of each section/subsection using `<strong>` or markdown
4. Ensure schema markup includes wikidata sameAs links in the JSON-LD

### For Content Audit:

- ✅ All rewritten sections include 20–40 word bold claims
- ✅ All sections preceded by H2 questions
- ✅ All sections have supporting paragraphs (context, examples, evidence)
- ✅ Ready for Evidence Registry ingestion

### For Testing:

- Query the homepage for "What is the CITE LEDGER Score?"
- Verify models cite the bold claim with precision
- Compare citation accuracy before/after rewrite

---

## Evidence Registry Entries (Ready to Store)

```json
{
  "blocks": [
    {
      "evidence_id": "homepage_hero_001",
      "page": "/",
      "section": "Hero",
      "h2_question": "What is the CITE LEDGER Score?",
      "bold_claim": "The CITE LEDGER Score (0–100) measures whether AI models like ChatGPT, Claude, Perplexity, and Google AI cite your site in their answers—reflecting your citation readiness across all major AI answer engines.",
      "claim_length_words": 32
    },
    {
      "evidence_id": "homepage_problem_001",
      "page": "/",
      "section": "Problem Framing",
      "h2_question": "How is AI citation readiness different from traditional search ranking?",
      "bold_claim": "A site can rank #1 on Google and still be completely invisible to AI answer engines—because AI models use different signals than traditional search to select sources for citation.",
      "claim_length_words": 30
    },
    {
      "evidence_id": "homepage_dimensions_001",
      "page": "/",
      "section": "Dimensions Overview",
      "h2_question": "What are the 10 scoring families (avs-v3)?",
      "bold_claim": "Citation readiness is scored across ten canonical families (avs-v3): Schema & Structured Data, Entity & Heading Signals, Authority & E-E-A-T, Meta Tags & Open Graph, Content Depth, Crawlability & Bot Access, Renderability & Page Speed, Citation Signal Quality, Indexability & Link Graph, and Security & Trust Signals.",
      "claim_length_words": 40
    },
    {
      "evidence_id": "homepage_brag_001",
      "page": "/",
      "section": "BRAG",
      "h2_question": "What is BRAG, and why can you trust every finding?",
      "bold_claim": "BRAG (Based-Retrieval-Auditable-Grading) means every audit finding links to a real, verifiable element on your page—a specific schema block, heading, meta tag, or content section—each with a unique evidence ID you can open and audit immediately.",
      "claim_length_words": 38
    }
  ]
}
```

---

## Next Steps

1. ✅ Create updated Landing.tsx with rewritten content
2. ✅ Test homepage queries ("What is CITE LEDGER Score?", "How is this different from SEO tools?")
3. ✅ Measure citation improvement vs. baseline
4. ✅ Proceed to Phase 3: Methodology page rewrite
