# Competitor Tracking + Market Trend Loop

This is the executable weekly loop for citation tracking and interpretation verification.
It is designed for 20-30 non-branded queries and maps every output to either citation state or a corrective action.

## Worker Reality Check (This Repo)

Verified worker projects:

- `workers/browser-worker`: real Cloudflare Worker app (Wrangler + Vite), dry-run deploy works.
- `workers/visibility-worker`: real Cloudflare Worker app (Wrangler + KV), deploy config resolves but requires a valid KV namespace id.

Present but not production-complete worker stubs:

- `workers/scan-worker`
- `workers/entity-worker`
- `workers/gap-worker`
- `workers/page-worker`
- `workers/publish-worker`
- `workers/feedback-loop-worker`

These stub workers are stream snippets and are not full deployable Cloudflare Worker projects in current form.

## Execute Full Audit + Citation Readiness Verification

Run these from repo root:

```bash
npm.cmd run audit:full
npm.cmd run smoke:analyze
npm.cmd run smoke:wiring:static
npm.cmd run smoke:audit-trace:determinism
```

Interpretation notes:

- `audit:full` currently fails early on missing expected feature route/middleware files.
- `smoke:analyze` currently fails due path resolution bug (`C:\C:\...\server\src\server.ts`).
- `smoke:wiring:static` currently passes.
- `smoke:audit-trace:determinism` currently fails because fewer than 2 completed sessions exist.

This means citation-readiness verification is partially wired, with concrete blockers to fix before considering green status.

## Weekly Perplexity Citation Rate Loop (20-30 Non-Branded Queries)

Use 24 non-branded queries to start (expand to 30 as coverage grows):

```typescript
const TRACKED_QUERIES = [
  "how to check if ai cites my website",
  "ai visibility audit tool",
  "why is my site not cited in chatgpt",
  "generative engine optimization audit",
  "geo score checker",
  "how to get cited by perplexity",
  "ai search visibility score",
  "answer engine optimization tool",
  "how to improve ai citation probability",
  "why ai assistants skip my domain",
  "citation gap analysis for llm answers",
  "measure ai answer engine share of voice",
  "track competitor citations in ai answers",
  "entity clarity score for ai search",
  "authority signals for ai citation",
  "how to increase source citations in llms",
  "non branded query set for ai seo",
  "how to benchmark ai citation velocity",
  "chatgpt citation monitoring workflow",
  "perplexity citation tracker",
  "gemini citation readiness checklist",
  "anthropic answer citation analysis",
  "ai citation attribution by domain",
  "weekly ai citation report template",
];

const TRACKED_COMPETITORS = [
  "otterly.ai",
  "llmclicks.ai",
  "govisible.ai",
  "aivisibilityaudit.app",
  "insites.com",
];

type CitationRow = {
  week: string;
  query: string;
  cited_domain: string;
  cited_url: string;
  excerpt: string;
  rank: number;
  citation_state: "cited" | "uncited";
  action_path: string;
};

function getWeekKey(date = new Date()): string {
  const d = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7,
  );
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "invalid";
  }
}

function defaultActionPath(
  citations: Array<{ url: string }>,
  ownDomain: string,
): string {
  if (citations.length === 0) return "publish_net_new_evidence_page";
  const domains = citations.map((c) => domainOf(c.url));
  if (!domains.includes(ownDomain))
    return "refresh_page_for_query_intent_and_citable_evidence";
  return "retain_and_expand_winning_pattern";
}

async function runWeeklyCitationTracking() {
  const week = getWeekKey();
  const ownDomain = "aivis.biz";

  for (const query of TRACKED_QUERIES) {
    const result = await perplexity.chat({
      model: "sonar-pro",
      messages: [{ role: "user", content: query }],
    });

    const citations: Array<{ url: string; snippet?: string }> = Array.isArray(
      result.citations,
    )
      ? result.citations
      : [];

    if (citations.length === 0) {
      const row: CitationRow = {
        week,
        query,
        cited_domain: ownDomain,
        cited_url: "",
        excerpt: "",
        rank: 0,
        citation_state: "uncited",
        action_path: "publish_net_new_evidence_page",
      };
      await db.insert(row);
      continue;
    }

    for (let i = 0; i < citations.length; i += 1) {
      const c = citations[i];
      const domain = domainOf(c.url);
      const row: CitationRow = {
        week,
        query,
        cited_domain: domain,
        cited_url: c.url,
        excerpt: c.snippet || "",
        rank: i + 1,
        citation_state: domain === ownDomain ? "cited" : "uncited",
        action_path: defaultActionPath(citations, ownDomain),
      };
      await db.insert(row);
    }

    const competitorWinner = citations.find((c) =>
      TRACKED_COMPETITORS.some((comp) => domainOf(c.url).includes(comp)),
    );

    if (competitorWinner) {
      await db.insert({
        week,
        query,
        competitor_winner: domainOf(competitorWinner.url),
        winning_url: competitorWinner.url,
        interpretation_state: "review_for_citable_structure_and_evidence_depth",
      });
    }
  }
}
```

Run this weekly. At week 4, review citation velocity trends. At week 8, compare pre/post fix deltas.

## Interpretation Verification (Weekly)

For each week, compute and store:

- citation_rate = queries_with_own_domain_cited / total_queries
- top_competitor_citation_share = competitor_citations / total_citations
- uncited_query_count = queries_with_no_own_domain_citation
- action_conversion_rate = queries_with_action_applied_and_later_cited / queries_with_action_applied

Only treat changes as valid when they link to citation state changes or action-path completion.

## Published Reference

- Medium: Before You Build Another SaaS, Run This 30-Second Reality Check
  <https://intruvurt.medium.com/before-you-build-another-saas-run-this-30-second-reality-check-af7b1bb30bcc>
