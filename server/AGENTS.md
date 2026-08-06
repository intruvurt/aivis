# AiVIS Server Engineering Rules

## Mission

The backend is the Evidence Engine.

No intelligence exists without validated evidence.

---

# Audit Pipeline Contract

Every audit follows:

INPUT VALIDATION

↓

AUTHENTICATION

↓

USAGE RESERVATION

↓

ENTITY EXTRACTION

↓

PARALLEL SIGNAL COLLECTION

↓

CITATION RESOLUTION

↓

LEDGER COMMIT

↓

METRIC DERIVATION

↓

RESPONSE ASSEMBLY

---

# Input Layer

Required:

- sanitizeInput()
- isSafeExternalUrl()
- Zod validation

Protect against:

- SSRF
- injection
- invalid domains
- malformed payloads

---

# Authentication

Every protected action requires:

authRequired

↓

resolveIdentity

↓

resolveWorkspace

↓

resolveTier

Never trust:

- client tier
- client workspace
- client ownership claims

---

# Usage System

Required lifecycle:

reserveUsage()

↓

execute

↓

commitUsage()

OR

releaseUsage()

Never:

- increment before execution without rollback
- orphan reservations

---

# Entity Intelligence

Entity extraction must use:

Priority:

1. JSON-LD Organization
2. og:site_name
3. metadata
4. hostname fallback

Remove:

- slogans
- CTA text
- marketing noise

Build:

- entity profile
- knowledge graph
- sameAs relationships

---

# Citation Truth Engine

citationTester is the source of truth.

Required:

Real retrieval:

- Bing
- DuckDuckGo
- approved search providers

Real model evaluation:

Models receive:

- retrieved pages
- URLs
- content
- metadata

Never:

- simulated citations
- invented rankings
- guessed visibility

---

# Evidence Ledger

Every record requires:

audit_id

source_url

claim

evidence_type

model

timestamp

confidence

hash

Immutable records only.

---

# Metric Rules

Metrics are derived.

Never stored as user input.

Example:

Wrong:

score = request.score

Correct:

ledger
|
score engine
|
metric snapshot

---

# Workers

Every worker must:

Report:

- started
- completed
- failed

Include:

- audit_id
- evidence_ids
- duration
- confidence

Workers must communicate through:

Redis events

---

# Database

Required:

- Postgres
- RLS
- tenant isolation
- audit ownership

Never expose:

- another workspace data
- internal evidence
- private credentials

---

# GDPR

Required:

- user deletion
- workspace deletion
- audit purge
- worker cleanup
- vector cleanup

---

# API Responses

Never return:

{
score:90
}

Return:

{
score,
confidence,
evidenceIds,
traceability,
calculationVersion
}

---

# Testing Requirements

Every service requires:

A test:

expected successful behavior

B test:

failure / abuse behavior

Required coverage:

- auth
- RLS
- workers
- ledger
- scoring
- external APIs
- deletion flows
