# Audit Coverage Disclosure Spec

Actor: WORKSPACE MEMBER
Status: Draft v1 (implementation-ready)

## Objective

Define how coverage is disclosed to workspace members so sampled audits are never misrepresented as full-domain analysis.

## Customer-Facing Contract

Every audit detail view and API response must expose three separate values:

1. URLs discovered
2. Pages selected for deep analysis
3. Pages fully audited

## Required UI Copy Semantics

Allowed wording:

- "We discovered X URLs and fully audited Y sampled pages."
- "Sampling strategy selected Y pages from X discovered URLs."

Forbidden wording:

- "Site has Y pages" when Y is sampled count.
- "We analyzed your entire domain" unless all discovered URLs were audited.

## Required API Fields

Workspace-facing payload must include:

```json
{
  "coverage": {
    "urls_discovered": 12481,
    "pages_selected": 75,
    "pages_fully_audited": 75,
    "sampling_strategy": "weighted_priority",
    "coverage_ratio": 0.6
  }
}
```

## Disclosure Rules

- If sampled subset is used, display a sampling badge.
- If discovery is partially unavailable (timeout/blocked), display reduced-confidence state.
- Coverage ratio must be rendered as sampled thematic/priority coverage, not raw URL-percentage confidence.

## FAQ Requirements

Workspace docs/help center must answer:

1. Did AiVIS Cite Ledger audit all pages?
2. Why does sampling exist?
3. How are sampled pages chosen?
4. How can I increase sampling depth?

## Acceptance Criteria

1. No workspace endpoint omits discovered vs sampled distinction.
2. No customer-visible string uses ambiguous "you" actor language for platform internals.
3. QA test case exists for enterprise domain where discovered >> sampled.
4. Trust/legal review can trace all visible counts to emitted telemetry fields.

