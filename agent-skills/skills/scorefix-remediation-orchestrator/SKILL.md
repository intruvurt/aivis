---
name: scorefix-remediation-orchestrator
description: Evidence-triggered, tenant-aware orchestration for ScoreFix automated remediation. Use when audit findings require executable fixes across founder, freelancer, team, agency, and multitenant workspaces, including cost-aware routing and external agent handoff.
---

# ScoreFix Remediation Orchestrator

## Overview

Convert audit findings into deterministic, executable remediation plans with minimal iteration. This skill maps evidence to action using the AiVIS Cite Ledger model:

Gap -> Evidence -> Fix

Every recommended action must be traceable to one or more audit evidence items and tied to a measurable citation-readiness outcome.

## When to Use

- Audit output includes uncited claims, schema failures, extraction gaps, trust gaps, or canonical conflicts.
- A user asks for automated or semi-automated fix execution.
- A multitenant workspace needs tenant-specific remediation routing.
- Team, agency, founder, or freelancer users require different fixpack depth and approvals.
- External agents need a clean, executable remediation contract.
- You need to estimate agent execution cost before running fixes.

## Non-Negotiable Invariants

1. No remediation action without evidence reference.
2. No score claim without citation state proof or explicit uncited label.
3. No tenant-crossing side effects without explicit scope guard.
4. No destructive fix action without rollback path.
5. Server truth always wins over UI projections.

## Inputs

Required inputs for orchestration:

- audit_id
- tenant_id
- tenant_type (founder, freelancer, team, agency)
- workspace_scope (single-tenant or multitenant)
- findings list with severity
- evidence_refs per finding
- current tier and entitlement (observer, starter, alignment, signal, agency, scorefix)

Optional:

- max_iterations
- max_cost_budget
- external_executor_id
- approval_policy

## Output Contract

Every orchestration result must include:

```json
{
  "orchestration_id": "...",
  "audit_id": "...",
  "tenant_id": "...",
  "execution_class": "advice | assisted | automated",
  "fixpacks": [
    {
      "fixpack_id": "...",
      "finding_id": "...",
      "gap_type": "schema | extraction | trust | disambiguation | competition | technical",
      "evidence_refs": ["ev_..."],
      "actions": [
        {
          "action_type": "edit_schema | edit_copy | edit_meta | edit_robots | edit_llms | add_faq | add_howto | add_internal_links | route_hardening",
          "target": "path-or-route",
          "expected_outcome": "citation-readiness delta",
          "rollback": "clear rollback instruction"
        }
      ],
      "estimated_cost": {
        "tokens_in": 0,
        "tokens_out": 0,
        "agent_steps": 0,
        "credits": 0,
        "usd": 0
      },
      "verification": {
        "checks": ["schema-parse", "h1-canonical", "cite-ledger", "build"],
        "pass_condition": "all checks pass"
      }
    }
  ]
}
```

## Evidence Trigger Matrix

Use this matrix to trigger the right remediation class from audits.

| Trigger                                  | Evidence Signal                           | Fix Class                        | Priority |
| ---------------------------------------- | ----------------------------------------- | -------------------------------- | -------- |
| Missing Organization or WebSite schema   | JSON-LD parse error or absent graph nodes | Schema patch pack                | Critical |
| Missing canonical or duplicate canonical | Head extraction conflict                  | Canonical normalization pack     | High     |
| No H1 or weak extraction block           | DOM extraction evidence                   | Content structure pack           | High     |
| Missing CITE LEDGER block                | Audit validator evidence                  | Ledger continuity pack           | Critical |
| Uncited claims despite presence          | Citation tester uncited state             | Trust and authority pack         | High     |
| Robots or llms policy mismatch           | robots or llms extraction mismatch        | Agent-access governance pack     | Medium   |
| Slow remediation loops                   | Repeated failed fix iterations            | Cost-control and sequencing pack | High     |

## Tenant Routing Matrix

Route orchestration depth by tenant type and entitlement.

| Tenant Type                   | Default Execution Class         | Approval Level                   | Typical Scope           |
| ----------------------------- | ------------------------------- | -------------------------------- | ----------------------- |
| founder                       | assisted                        | single-owner approval            | homepage plus key pages |
| freelancer                    | assisted                        | task-level approval              | page and route level    |
| team                          | assisted or automated           | reviewer approval                | module and route groups |
| agency                        | automated with policy gates     | account-level policy             | multi-client portfolios |
| multitenant platform operator | automated with strict isolation | platform policy plus audit trail | tenant-scoped bulk runs |

## Multitenant Safety Rules

1. Enforce tenant_id on every read, plan, and write action.
2. Never reuse cached fixpack outputs across tenants without re-validation.
3. Keep per-tenant evidence and cost ledger entries isolated.
4. Require explicit tenant boundary checks in external executor payloads.
5. Use idempotency keys per tenant and audit_id to prevent duplicate billing.

## Cost Computation Model

Estimate before execution, then reconcile after execution.

```text
estimated_credits =
  base_action_credits
  + model_token_cost_credits
  + validation_pass_credits
  + external_executor_overhead

estimated_usd = estimated_credits * credit_unit_price
```

Recommended budget guardrails:

- Stop if projected cost exceeds tenant max_cost_budget.
- Stop if iteration count exceeds max_iterations.
- Prefer highest impact and lowest cost fixpacks first.

Prioritization score:

```text
priority_score = (evidence_confidence * citation_impact) / estimated_cost
```

Execute fixpacks in descending priority_score.

## Minimal Iteration Strategy

1. Bundle related changes into one fixpack per finding cluster.
2. Run verification immediately after each fixpack.
3. Abort downstream fixpacks if upstream invariants fail.
4. Re-audit only affected routes before global re-audit.
5. Cache validated fix templates by gap_type, but never bypass evidence checks.

## External Agent Execution Contract

When handing off to external agents, provide a strict payload:

```json
{
  "orchestration_id": "...",
  "tenant_id": "...",
  "audit_id": "...",
  "fixpack_id": "...",
  "evidence_refs": ["ev_..."],
  "actions": [...],
  "policy": {
    "allowed_paths": [...],
    "forbidden_paths": [...],
    "max_iterations": 3,
    "max_cost_budget": 0
  },
  "verification": {
    "required_checks": ["schema-parse", "build", "cite-ledger"]
  }
}
```

Reject execution if evidence_refs are missing or tenant boundaries are ambiguous.

## UX and Platform Hardening Hooks

Use these hooks in advice and execution UX:

- Explain each fix as Gap -> Evidence -> Fix.
- Show confidence and expected citation outcome delta per fixpack.
- Display projected cost before execution.
- Expose rollback option for each automated action.
- Provide per-tenant execution logs and verification receipts.

## Verification Checklist

Before marking remediation complete:

- [ ] All fixpacks have evidence_refs
- [ ] No tenant boundary violations
- [ ] Schema and metadata checks pass
- [ ] CITE LEDGER continuity verified
- [ ] Build and route checks pass
- [ ] Cost report reconciled to actual execution
- [ ] Re-audit confirms measurable citation-readiness improvement
