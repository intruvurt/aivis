# Internal Linking Architecture By Cluster

This document defines canonical deep-link requirements per article cluster.

## Global Rule

Every blog post must include these 8 core links:

- /methodology
- /methodology#caps
- /guide
- /faq
- /analyze
- /what-is-cite-ledger
- /what-is-brag-evidence
- /pricing

## Schema and Structured Data Cluster (add 12)

- /signals/json-ld
- /signals/schema-org
- /signals/faq-schema
- /signals/breadcrumb-schema
- /structured-data-audit
- /structured-data-audit-for-saas-companies
- /structured-data-audit-for-ecommerce
- /structured-data-audit-for-agencies
- /what-is-structured-data
- /tools/schema-validator
- /problems/missing-structured-data
- /problems/no-schema-markup

## Entity and Knowledge Graph Cluster (add 12)

- /signals/author-entity
- /what-is-entity-resolution
- /entity-resolution-audit
- /entity-resolution-audit-for-brands
- /entity-resolution-audit-for-agencies
- /what-is-semantic-consistency
- /semantic-consistency-audit
- /problems/how-to-fix-entity-confusion-in-ai
- /problems/why-ai-attributes-my-content-to-competitors
- /problems/why-ai-gives-wrong-information-about-my-company
- /brand-integrity
- /signals/content-freshness

## Citation and AI Visibility Cluster (add 15)

- /what-is-ai-visibility
- /what-is-aeo
- /what-is-citation-likelihood
- /citation-likelihood-audit
- /citation-likelihood-audit-for-saas-companies
- /citations
- /answer-presence
- /compare/aivis-vs-semrush
- /compare/aivis-vs-ahrefs
- /compare/aivis-vs-otterly
- /signals/internal-linking
- /signals/content-length
- /problems/why-ai-doesnt-cite-my-website
- /problems/why-chatgpt-ignores-my-site
- /problems/why-perplexity-doesnt-mention-my-brand

## Technical Trust and Robots Cluster (add 12)

- /signals/robots-txt
- /signals/canonical-urls
- /signals/sitemap-xml
- /signals/llms-txt
- /what-is-indexation
- /indexation-audit
- /what-is-ai-parsability
- /ai-parsability-audit
- /what-is-trust-vectors
- /trust-vectors-audit
- /tools/robots-checker
- /problems/blocked-by-robots-txt

## Platform-Specific Cluster (add 10)

- /platforms/[relevant platform]
- /platforms/react-spa
- /platforms/wordpress
- /platforms/shopify
- /problems/javascript-rendering-blocks-ai
- /problems/slow-page-load
- /problems/missing-sitemap
- /signals/mobile-responsiveness
- /signals/page-speed
- /site-crawl

## Agency and Team Cluster (add 10)

- /for-agencies
- /compare/aivis-vs-brightedge
- /compare/aivis-vs-conductor
- /signal-tier
- /alignment-tier
- /competitors
- /competitor-tracking
- /mentions
- /brand-integrity
- /dataset

## Link Quality Rules

- A required link is valid only if destination content exists and is non-thin.
- Avoid routing readers into placeholder pages.
- Anchor text must match user intent of destination page.
- Repetition is allowed for core system links if intent context differs.

## QA Gate Addendum

A draft fails link QA if:

- It omits any mandatory core link.
- It omits cluster-required links.
- It includes links to destinations flagged as at-risk in reconciliation backlog without required content status.
