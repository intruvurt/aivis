---
name: "Homepage Content Schema Consistency"
description: "Use when editing homepage/content files that include or discuss JSON-LD, entity schema, FAQPage, Organization, SoftwareApplication, or WebSite SearchAction."
applyTo:
  - "client/index.html"
  - "client/src/**/*home*.{ts,tsx,js,jsx,html}"
  - "content/**/*.{md,mdx,html,json}"
  - "*.html"
---

# Schema Consistency Rules (Homepage and Content)

Follow these rules when creating or modifying homepage/content schema or schema-related copy.

## Canonical Principles

- Keep server truth and evidence language aligned: claims must support citation state or corrective action.
- Do not invent entity facts (legal name, dates, social URLs, logo URLs, pricing, contact endpoints).
- Prefer canonical `https://aivis.biz` URL forms and stable `@id` anchors.

## Required JSON-LD Blocks for Homepage Work

- `SoftwareApplication`
- `Organization`
- `FAQPage`
- `WebSite` with `SearchAction`

When editing an existing page, audit all four required blocks. Add any that are missing and correct any that violate these rules; do not remove blocks that are not listed here unless they conflict with canonical principles.

Use separate `<script type="application/ld+json">` blocks unless explicitly asked to merge.

## Consistency Rules

- Keep product/entity naming consistent: use `AiVIS Cite Ledger` in prose and `AiVIS-Cite-Ledger` in schema `@id` slugs.
- Keep methodology terms consistent when used: `CITE LEDGER`, `BRAG`.
- Ensure FAQ answers are self-contained and citation-friendly (can stand alone if extracted).
- Do not include placeholder values (e.g., `TODO`, `FILL_IN`, `example.com`, `null`, or empty strings for required fields) in production output. During drafting, mark them with an HTML comment: <!-- PLACEHOLDER: description -->.
- When correcting a violating block, make the minimal change needed to bring it into compliance; do not rewrite surrounding content unless it also violates these rules.

## Validation Checklist

- JSON is valid and parseable.
- Schema types/properties are supported by schema.org.
- Use only schema.org properties that are current (not deprecated) and have broad search-engine support. Avoid experimental or pending properties unless explicitly instructed.
- URLs resolve and use canonical host.
- Date fields use ISO format.
- No contradiction between on-page copy and schema claims.
