# AiVIS Cite Ledger AI Output and Citation Consent Notice

Last updated: 2026-05-07

This notice documents how users consent to AI-assisted analysis behavior in AiVIS Cite Ledger and how citation outcomes should be interpreted.

## 1. Scope

This notice applies to:

- Web app analysis requests submitted through AiVIS Cite Ledger.
- API and automation requests that invoke analysis behavior.
- Citation testing and related evidence-linked reporting outputs.

This notice should be read together with:

- Terms of Service: `/terms`
- Privacy Policy: `/privacy`
- Consumer Disclosures: `/disclosures`
- GDPR Data Map and Retention Matrix: `docs/legal/GDPR_DATA_MAP_AND_RETENTION.md`
- WebMCP Agent Access Policy: `docs/WEBMCP_AGENT_ACCESS_POLICY.md`
- Marketing Agent Crew Policy: `docs/MARKETING_AGENT_CREW_POLICY_4000.md`

## 2. User Consent on Analysis Submission

By submitting a URL for analysis, the user authorizes AiVIS Cite Ledger to:

- Crawl and process publicly available page content needed for extraction and citation diagnostics.
- Route extracted analysis context through configured AI providers for scoring and recommendation generation.
- Store resulting evidence-linked findings in platform persistence layers used for audit history and traceability.

Consent is specific to diagnostic processing and does not grant rights to resell user-submitted private content.

## 3. AI Output Boundaries

AiVIS Cite Ledger output is diagnostic and evidence-linked. It is not:

- Legal advice.
- Financial advice.
- A guarantee of ranking or citation inclusion.

AI output may vary by model/provider conditions and query context. Users should validate high-impact changes before production rollout.

## 4. Citation Outcome Interpretation

Citation presence and absence are probabilistic outcomes measured from observed answer behavior.

A recommendation indicates expected uplift potential, not guaranteed inclusion. The correct verification path is:

1. Apply the recommended structural/content fix.
2. Re-run analysis on the same URL.
3. Confirm whether citation state changed for the relevant query cluster.

## 5. Data Handling Commitments

AiVIS Cite Ledger commits to:

- Keeping payment card data out of application storage (processor-managed).
- Restricting processing to what is required for service operation and traceability.
- Providing deletion/export pathways consistent with account and policy controls.

For data rights requests, use the contact methods documented in `/privacy`.

## 6. User Responsibilities

Users are responsible for:

- Submitting URLs they are authorized to analyze.
- Verifying downstream changes before deployment.
- Using output in compliance with applicable laws and contract obligations.

## 7. Policy Priority

If this notice conflicts with the active Terms of Service or Privacy Policy, the legal pages in-product control.

