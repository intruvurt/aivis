# coupleup.xyz audit report accuracy check (15 Dec 2026)

Report: `/audits/coupleup-xyz-visibility-audit-citation-intelligence` (audit
`fa436915…`, scraped 14:59:25 UTC). Evidence: the public report JSON, Railway logs for
the run, and curl of `https://coupleup.xyz/` (default and GPTBot user agents), all
fetched read-only from the owner's PC.

**Build:** this audit ran on fe0f1ae7 (PR #308). PR #309 (ef702661) went live at about
15:03 UTC, after this run. So the page-load fix from #309 was not in it: `pageLoadMs`
2922 is still the scrape-pipeline time, while the page actually answers in 0.21 s.

## Correct in the report

- **Score 42, preliminary.** Confidence was 79, below the 80 the gate needs. Two of five
  capture methods succeeded, and `score_commit.allowed=false`.
- **"Biggest gap: JSON-LD structured data present".** This is real. The site is a Vite
  app shell (`<div id="root"></div>`), and neither the raw HTML nor the rendered page
  has any `application/ld+json` block.

## Wrong, root cause found, fixed

| # | Report said | True | Root cause | Fix |
|---|---|---|---|---|
| 1 | Crawlability & Bot Access A/100, no crawler blocker | robots.txt (Cloudflare managed AI-bot block) disallows GPTBot, ChatGPT-User, ClaudeBot, anthropic-ai, Google-Extended, CCBot and more; GPTBot gets HTTP 403 | `robotsEvidence` looked up lowercase or Bing names (`gptbot`, `OpenAI`, `bingbot`). The scraper stores `GPTBot`, `ClaudeBot` and so on, so only 1 match was found, below the 2 needed | Case-insensitive lookup over the real AI crawler names. The evidence now lists blocked and still-allowed crawlers |
| 2 | Live probe: 100% mention and citation rate (8/8), "measured" | The answers said "I do not have enough information about CoupleUp" or described other CoupleUp apps (a dating app, coupleupapp.com) | The probe asks about the brand by name, and any echo of the name counted. `cited` was "mentioned with confidence ≥ 0.85", not "the domain appears". You.com sources matched any URL containing "coupleup" | Non-recognition answers and answers that tie the name to another website are not mentions. Cited only when the answer names the site's domain. A You.com source must be the site's host or a subdomain |
| 3 | Ecommerce recs (Product, Offer, AggregateRating, BreadcrumbList, merchant trust) | Not a shop | `ecommercePlatformEvidence` matched `mage/` inside `image/png` (favicon links), so almost every site was classed as Magento. The generic check also matched any substring `sku` | Magento needs real Magento asset paths. Generic shop signals must match whole tokens |
| 4 | T03 "No evidence contradictions" recommended with `evidence_ids: []` | 1 contradiction detected | T03 had no evidence keys; only the count reached the rule | `evaluateRules` takes the contradiction list, and T03 cites the evidence on both sides |

## Not changed

- `bragFindings=17` in the log, but 5 findings stored. Not traced yet.
- A client-rendered site with no server-side text is scored on the rendered capture.
  Many AI crawlers do not run JavaScript, which the report does not stress.
