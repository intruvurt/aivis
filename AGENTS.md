# AiVIS Cite Ledger Engineering Constitution

## Mission

AiVIS Cite Ledger is not an AI SEO dashboard.

It is an evidence-backed Citation Intelligence Infrastructure.

The platform measures:

- how AI systems discover entities
- why models cite certain sources
- why competitors receive attribution
- why authoritative businesses are omitted
- what deterministic actions improve citation probability

Every feature must strengthen:

Evidence → Trust → Attribution → Authority → Revenue

---

# Absolute Rules

## 1. Evidence Before Intelligence

Never create:

- scores
- rankings
- recommendations
- charts
- summaries
- benchmarks
- claims

without traceable evidence.

Required chain:

Source
↓
Collection
↓
Validation
↓
Evidence ID
↓
Ledger
↓
Metric
↓
Visualization

If evidence does not exist:

Return:

"Insufficient validated evidence collected."

Never:

- guess
- simulate
- fabricate
- estimate silently
- create placeholder intelligence

---

# 2. Existing Code Discovery First

Before implementing anything:

1. Search repository.
2. Identify existing implementation.
3. Verify imports.
4. Verify runtime wiring.
5. Verify database persistence.
6. Verify user-facing exposure.

Do not rebuild existing functionality.

Dead code should be:

- removed
- connected
- documented

---

# 3. Agent/Subagent Workflow

For complex tasks divide investigation:

## Architecture Agent

Responsibilities:

- dependency mapping
- route tracing
- dead code detection
- drift analysis

## Security Agent

Responsibilities:

- auth
- RLS
- tenant isolation
- secrets
- SSRF
- GDPR

## Evidence Agent

Responsibilities:

- validation
- scoring integrity
- citation proof
- ledger consistency

## UX Agent

Responsibilities:

- user comprehension
- conversion
- accessibility
- visualization

## Testing Agent

Responsibilities:

Every implementation requires:

- unit tests
- integration tests
- regression tests
- failure tests

---

# 4. Production Quality Requirements

Never ship:

- TODO placeholders
- fake API responses
- hardcoded analytics
- decorative charts
- mocked scores
- unused services

Every function must have:

- clear purpose
- input validation
- error handling
- tests
- logging
- maintainable structure

---

# 5. Learn While Building

All changes should explain:

- what changed
- why it changed
- architectural reasoning
- security implications
- future maintenance impact

Prefer teaching through implementation.

---

# 6. Validation Before Commit

Before committing:

Run:

- typecheck
- lint
- tests
- build
- security checks

Review:

- changed files
- imports
- exports
- database impact
- deployment impact

---

# Infrastructure

## Production

Frontend:
Cloudflare Pages

Backend:
Railway

API:
api.aivis.biz

Database:
Postgres + Vector

Queue:
Redis workers

---

# Required Architecture

User
|
API
|
Validation
|
Authorization
|
Usage Reservation
|
Workers
|
Evidence Collection
|
Ledger
|
Metrics
|
Visualization

---

# No Drift Policy

Any change must preserve:

- authority claims
- evidence integrity
- tenant isolation
- monetization logic
- user trust
