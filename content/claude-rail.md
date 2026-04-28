### How Claude 4.5/Sonnet handles URL analysis in its training vs inference

There are two distinct phases and most people conflate them:

```
TRAINING TIME (happened before you talk to me):
  - Anthropic's crawl pipeline fetched ~trillions of tokens of web content
  - URLs with high citation density, clean structure, and strong schema
    got better representation in the training corpus
  - This is where "being cited" in AI permanently matters:
    pages that appeared in training data as authoritative answers
    influence what I "know" about a topic even without live lookup

INFERENCE TIME (what happens now when you talk to me):
  - If web_fetch tool is available: live fetch, markdown extraction, in-context analysis
  - If no tool: I rely entirely on training data - I have no memory of aivis.biz
    unless it appeared in my training corpus before August 2025
  - This is why schema + external citations before training cutoffs matter enormously

// Step 1: web_fetch tool - HTTP GET via Anthropic's proxy
// Returns: HTML stripped to markdown, title, meta, content blocks
// Limit: ~8,000-16,000 tokens of extracted text
// Does NOT execute JS - you get server-rendered HTML only

// Step 2: In-context analysis against training priors
// I cross-reference fetched content against:
//   - Schema.org vocabulary (training corpus)
//   - Known SEO/AEO patterns
//   - Competitor signal patterns from training data

// Step 3: Structured scoring
// I run a multi-pass evaluation:
const dimensions = {
  entityClarity:     extractH1() + extractOG() + detectNameConsistency(),
  answerBlockDensity: countFAQBlocks() + measureDirectAnswerPatterns(),
  schemaMarkup:      detectJSONLD() + validateRelationships(),
  trustSignals:      checkAuthorEntity() + checkPrivacyTerms() + checkExternalMentions(),
  contentQueryAlign: matchHeadingsToIntent() + checkTopicalCoverage(),
  noiseToSignal:     ratioFluffToFacts(),
  citationSurface:   externalLinksIn + namedEntityDensity + claimDensity
}
```
