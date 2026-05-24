# Public-First Content Architecture for AiVIS

_Last updated: May 24, 2026_

## Purpose

AiVIS should separate **what workspace members need to understand and decide** from **how the platform owner and agent runtime execute the system**.

This document defines a public-first operating model:

- public surfaces stay clear, outcome-focused, and citation-ready
- private surfaces retain orchestration, scoring internals, and operator controls
- both layers consume one evidence-backed source model to prevent narrative drift

## Core split

AiVIS uses one source of truth for content semantics and evidence contracts, rendered through two layers.

### 1) Public marketing layer

Scope:

- landing pages
- feature pages
- report landing pages and share pages
- benchmark pages
- blog posts
- docs intro and integration onboarding pages

Public layer responsibility:

- explain what the workspace member gets
- explain why the outcome matters
- provide evidence-linked next action

Public layer forbidden content:

- operator runbooks
- runtime routing internals
- hidden scoring controls
- debug traces or internal policy language

### 2) Private product layer

Scope:

- authenticated product workflows
- orchestration controls
- scoring internals and execution diagnostics
- pipeline traces and debug views
- admin-only controls

Private layer responsibility:

- execute deterministic evidence pipeline
- expose actor-appropriate controls
- preserve traceability to `scan_id`, ledger rows, and registry derivations

## Copy boundary rules

### Public copy rule

Public copy describes:

- what workspace members see
- what workspace members receive
- what workspace members can decide next
- what workspace members can learn from evidence

### Private copy rule

Private copy describes:

- how the system computes
- how the system routes
- how the system validates
- how automation executes

### Language hygiene

On public pages, remove or rewrite labels such as:

- "dev notes"
- "operator notes"
- "internal machinery" framing

unless the surface is explicitly admin-only.

## Recommended page mapping

| Area | Public-facing purpose | Keep private |
| --- | --- | --- |
| Landing page | Clear promise, trust signal, and user outcome | Internal score internals and tuning logic |
| Reports | Canonical share URL, readable summary, cited findings | Raw execution traces and private diagnostic internals |
| Benchmarks | Methodology framing, trend interpretation, comparisons | Full evaluation corpus and private analyst tooling |
| TAM / agent control page | User controls and preference framing | Hidden routing policies and operator controls |
| API docs | Integration value and stable endpoint contract | Internal service topology and infrastructure-only details |

## Hero and visual rules

Every public hero must do three things immediately:

1. Identify the intended workspace member clearly.
2. State the plain-language outcome.
3. Support the promise with one intentional visual.

Preferred visuals for trust-heavy evidence products:

- product interface mock tied to real workflow
- benchmark trend snapshot
- evidence workflow graphic

Avoid decorative or generic stock visuals that do not reinforce the claim.

## Route and workflow integrity (launch blockers)

Treat the following as blocking defects for public/user-facing release:

- broken redirects
- dead routes
- empty destination pages
- redirect loops

Validation checklist:

- every navigation item resolves to a real destination
- every report URL has a stable canonical slug
- every CTA lands on a meaningful next step
- every page has one canonical destination
- every broken route gets a redirect or replacement (never a dead end)

## Content reset standards (blog, docs, support)

Public trust content should prioritize:

- original benchmarks
- transparent methodology
- clear source labeling
- internal links for platform navigation vs external citation sources
- short "why this matters" blocks for non-expert readers

Tone requirement:

- AiVIS-centric, precise, evidence-led
- not jargon-heavy
- not self-referential platform theater

## Definition of done

This refactor is complete only when:

- public copy is consistently workspace-member facing
- private intelligence and operator language do not leak into public UX
- report links are canonical and shareable
- routes resolve cleanly with no dead ends
- visuals are intentional and aligned to product promise
- benchmark visuals communicate clear trend movement
- category language differentiates AiVIS without vague jargon

## Governance

This document implements the actor-boundary and evidence-traceability principles in:

- `AIVIS_UNIFIED_FOUNDATION_PROMPT.md`
- `AIVIS_CONTENT_FRAMEWORK.md`

If copy or UX proposals conflict with those documents, the unified foundation prompt remains authoritative.
