# ADR 000: AI Visibility Evaluation Framework Upgrade

Status: Proposed

## Context

---

AiVIS Cite Ledger is a deterministic citation and visibility engine. We need to augment
the pipeline with AI-driven signals (prompt generation, retrieval-backed
answer evaluation, citation interpretation, and misunderstanding detection)
while preserving existing audit engines, scoring, ledger, and worker systems.

### Decision

---

1. Add an "AI Intelligence Pipeline" that consumes existing audit snapshots
   and produces structured signals. The pipeline is an augmentation only —
   it does not replace the audit engine or scoring engine.

2. Components added:
   - Prompt Generation Service (generates deterministic, audit-aligned queries)
   - Entity Graph Builder (small, deterministic graph scaffolding)
   - Citation Interpreter (maps model answers to `CitationEvaluation`)
   - Misunderstanding Detector (classifies model errors)
   - Orchestrator (composes the above and feeds deterministic scoring)

3. All outputs are normalized to existing `CitationEvaluation` and
   `CitationScoreResult` types and consumed by the server scoring engine
   (no duplicate scoring logic).

4. Model calls are routed by job and canonical tier policy: small models for
   HTML/entity extraction, tier-configured Sonnet/GPT-class models for
   interpretation, and reconciliation evaluators for citation reasoning.
   Real LLM calls remain gated by tier and test flags and use real retrieval
   inputs for citation evaluation.

### Consequences

---

- Tests are added to ensure AI pipeline does not alter ledger schema or
  scoring behavior.
- New routes/services are internal-only by default.
- Frontend receives only validated, ledger-traceable metrics.
