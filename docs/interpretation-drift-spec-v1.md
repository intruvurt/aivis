# Interpretation Drift Spec v1

Status: Implemented baseline + rollout plan
Owner: AiVIS Platform
Last updated: 2026-05-18

## 1) Exact Event Schema

This section defines canonical event contracts for the Interpretation Drift domain. The baseline implementation currently persists snapshot records and dispatches alert/notification payloads. These event schemas formalize that behavior for API/webhook/SSE consumers.

### 1.1 Interpretation Snapshot Captured

Event name: interpretation_snapshot_captured

```json
{
  "event": "interpretation_snapshot_captured",
  "version": "1.0",
  "occurred_at": "2026-05-18T20:10:00.000Z",
  "tenant": {
    "user_id": "uuid",
    "workspace_id": "uuid|null",
    "tier": "observer|starter|alignment|signal|agency|scorefix"
  },
  "audit": {
    "audit_id": "uuid|null",
    "url": "https://example.com"
  },
  "policy": {
    "weekly_snapshot_cap": 80,
    "warning_threshold": 0.2,
    "critical_threshold": 0.35,
    "competitor_substitution_threshold": 0.35
  },
  "interpretation_vector": {
    "entity_labels": ["acme", "acme analytics"],
    "category_label": "analytics",
    "confidence_language_score": 0.81,
    "citation_sources": ["docs.example.com", "en.wikipedia.org"],
    "competitive_substitutions": ["competitor-a"],
    "hallucinated_associations": ["wrong-industry-tag"]
  },
  "drift": {
    "level": "stable|warning|critical",
    "overall": 0.27,
    "entity_label_shift": 0.2,
    "category_shift": 0,
    "confidence_language_drift": 0.11,
    "citation_source_shift": 0.4,
    "competitor_substitution_drift": 0.18,
    "hallucination_association_drift": 0.0
  },
  "remediation_verify": {
    "status": "verified_improved|no_material_change|regressed|not_applicable",
    "candidate_detected": true,
    "baseline_drift_score": 0.38,
    "current_drift_score": 0.27,
    "delta": 0.11,
    "rationale": "Interpretation drift improved after remediation evidence was present."
  }
}
```

### 1.2 Interpretation Snapshot Skipped

Event name: interpretation_snapshot_skipped

```json
{
  "event": "interpretation_snapshot_skipped",
  "version": "1.0",
  "occurred_at": "2026-05-18T20:10:00.000Z",
  "tenant": {
    "user_id": "uuid",
    "workspace_id": "uuid|null",
    "tier": "starter"
  },
  "audit": {
    "audit_id": "uuid|null",
    "url": "https://example.com"
  },
  "skip_reason": "feature_not_enabled_for_tier|weekly_cap_reached|not_due_yet|missing_user_or_url|storage_error",
  "policy": {
    "weekly_snapshot_cap": 4,
    "warning_threshold": 0.3,
    "critical_threshold": 0.5
  }
}
```

### 1.3 Misunderstanding Alert Raised

Event name: ai_misunderstanding_alert

```json
{
  "event": "ai_misunderstanding_alert",
  "version": "1.0",
  "occurred_at": "2026-05-18T20:10:00.000Z",
  "tenant": {
    "user_id": "uuid",
    "workspace_id": "uuid|null",
    "tier": "signal"
  },
  "alert": {
    "type": "ai_misunderstanding|interpretation_drift_warning|interpretation_drift_critical",
    "title": "AI misunderstanding detected",
    "message": "AI systems changed how they represent https://example.com..."
  },
  "metadata": {
    "url": "https://example.com",
    "drift_level": "critical",
    "misunderstanding": true,
    "interpretation_drift": {
      "overall": 0.46,
      "entity_label_shift": 0.33,
      "category_shift": 1,
      "confidence_language_drift": 0.19,
      "citation_source_shift": 0.41,
      "competitor_substitution_drift": 0.62,
      "hallucination_association_drift": 0.2
    },
    "remediation_verify": {
      "status": "regressed",
      "candidate_detected": true,
      "baseline_drift_score": 0.29,
      "current_drift_score": 0.46,
      "delta": -0.17,
      "rationale": "Interpretation drift worsened versus remediation baseline."
    }
  }
}
```

## 2) Storage Contracts

### 2.1 Primary Table: interpretation_drift_snapshots

Contract:

```sql
CREATE TABLE IF NOT EXISTS interpretation_drift_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
  audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
  url TEXT NOT NULL,
  tier TEXT NOT NULL,
  snapshot_week DATE NOT NULL,
  interpretation_vector JSONB NOT NULL,
  drift_metrics JSONB NOT NULL,
  drift_level VARCHAR(16) NOT NULL,
  remediation_verify JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_interp_drift_tenant_week
ON interpretation_drift_snapshots(user_id, workspace_id, snapshot_week DESC);

CREATE INDEX IF NOT EXISTS idx_interp_drift_url_created
ON interpretation_drift_snapshots(user_id, url, created_at DESC);
```

### 2.2 JSONB Contract: interpretation_vector

```json
{
  "entity_labels": ["string"],
  "category_label": "string|null",
  "confidence_language_score": 0.0,
  "citation_sources": ["string"],
  "competitive_substitutions": ["string"],
  "hallucinated_associations": ["string"]
}
```

### 2.3 JSONB Contract: drift_metrics

```json
{
  "overall": 0.0,
  "entity_label_shift": 0.0,
  "category_shift": 0.0,
  "confidence_language_drift": 0.0,
  "citation_source_shift": 0.0,
  "competitor_substitution_drift": 0.0,
  "hallucination_association_drift": 0.0
}
```

### 2.4 JSONB Contract: remediation_verify

```json
{
  "status": "verified_improved|no_material_change|regressed|not_applicable",
  "candidate_detected": true,
  "baseline_drift_score": 0.0,
  "current_drift_score": 0.0,
  "delta": 0.0,
  "rationale": "string"
}
```

### 2.5 Audit Result Projection Contract

The audit result payload may include:

```json
{
  "interpretation_drift": {
    "inserted": true,
    "skipped_reason": "string|undefined",
    "level": "stable|warning|critical",
    "metrics": {
      "overall": 0.0,
      "entity_label_shift": 0.0,
      "category_shift": 0.0,
      "confidence_language_drift": 0.0,
      "citation_source_shift": 0.0,
      "competitor_substitution_drift": 0.0,
      "hallucination_association_drift": 0.0
    },
    "remediation_verify": {
      "status": "verified_improved|no_material_change|regressed|not_applicable",
      "candidate_detected": true,
      "baseline_drift_score": 0.0,
      "current_drift_score": 0.0,
      "delta": 0.0,
      "rationale": "string"
    },
    "policy": {
      "weeklySnapshotCap": 80,
      "warningThreshold": 0.2,
      "criticalThreshold": 0.35
    }
  }
}
```

## 3) Scoring Formulas

### 3.1 Normalization

Set-distance metrics use Jaccard distance:

$$
D_J(A,B)=1-\frac{|A\cap B|}{|A\cup B|}
$$

All continuous outputs are clamped to $[0,1]$.

### 3.2 Component Metrics

- entity*label_shift: $D_J(entity_labels*{baseline}, entity_labels\_{current})$
- category_shift: $1$ if labels differ and both exist, else $0$
- confidence*language_drift: $|confidence*{current} - confidence\_{baseline}|$
- citation*source_shift: $D_J(citation_sources*{baseline}, citation_sources\_{current})$
- competitor*substitution_drift: $D_J(competitive_substitutions*{baseline}, competitive_substitutions\_{current})$
- hallucination*association_drift: $D_J(hallucinated_associations*{baseline}, hallucinated_associations\_{current})$

### 3.3 Overall Drift Score

$$
\text{overall}= clamp_{0,1}(0.25\cdot entity + 0.20\cdot category + 0.20\cdot confidence + 0.15\cdot citation + 0.10\cdot competitor + 0.10\cdot hallucination)
$$

### 3.4 Level Classification

Given policy thresholds $T_w, T_c$:

- critical if overall $\ge T_c$
- warning if overall $\ge T_w$
- stable otherwise

### 3.5 Remediation Verification Logic

Given baseline drift $B$ and current drift $C$, delta is:

$$
\Delta = B - C
$$

- verified_improved if $\Delta \ge 0.08$
- regressed if $\Delta \le -0.05$
- no_material_change otherwise
- not_applicable if no remediation candidate or baseline unavailable

## 4) Alert Payloads and Delivery Channels

### 4.1 Alert Types

- interpretation_drift_warning
- interpretation_drift_critical
- ai_misunderstanding

### 4.2 Notification Event Types

- interpretation_drift_warning
- interpretation_drift_critical
- ai_misunderstanding_alert

These are categorized under scan_results for user preference filtering.

### 4.3 Alert Envelope (cross-channel)

```json
{
  "type": "interpretation_drift_warning|interpretation_drift_critical|ai_misunderstanding",
  "title": "string",
  "body": "string",
  "metadata": {
    "url": "https://example.com",
    "tier": "signal",
    "drift_level": "warning|critical",
    "misunderstanding": true,
    "interpretation_drift": {
      "overall": 0.0,
      "entity_label_shift": 0.0,
      "category_shift": 0.0,
      "confidence_language_drift": 0.0,
      "citation_source_shift": 0.0,
      "competitor_substitution_drift": 0.0,
      "hallucination_association_drift": 0.0
    },
    "remediation_verify": {
      "status": "verified_improved|no_material_change|regressed|not_applicable",
      "candidate_detected": true,
      "baseline_drift_score": 0.0,
      "current_drift_score": 0.0,
      "delta": 0.0,
      "rationale": "string"
    }
  }
}
```

### 4.4 Delivery Channels

Supported:

- email
- slack
- discord
- webhook
- in_app

Current behavior:

- in-app notifications are persisted and emitted
- configured alert subscriptions fan out to email/slack/discord/webhook

## 5) Phased Rollout Plan Mapped to Existing Pipeline

### Phase 0: Baseline Shipped

Pipeline mapping:

- async audit completion path writes interpretation_drift into analysis result projection
- scheduled background loops run periodic interpretation snapshot capture with distributed lock
- alert dispatch is wired through existing notification and alert channels

Success criteria:

- no pipeline breakage
- snapshots persist
- drift payload appears in completed audit outputs

### Phase 1: Contract Stabilization

Pipeline mapping:

- standardize event envelope at API edges and SSE/webhook producers
- expose interpretation_drift in report and export serializers

Work items:

- add explicit API endpoint for interpretation snapshots by tenant/url/week
- add validation guardrails for JSON payload shape and numeric ranges

Success criteria:

- all consumers use one canonical event schema version
- contract tests pass for drift payload serialization

### Phase 2: Verification Loop Hardening

Pipeline mapping:

- remediation execution emits candidate markers
- subsequent audits evaluate remediation delta against prior baseline

Work items:

- write remediation_baseline_at into snapshot metadata
- add policy-controlled verify windows (for example 3-day and 7-day checks)

Success criteria:

- verified_improved/regressed classification accuracy against labeled samples
- no false verify claims without baseline

### Phase 3: Interpretation Watch Mode

Pipeline mapping:

- scheduled loop transitions from passive snapshots to active interpretation watch mode
- drift triggers attach to autonomous remediation queue

Work items:

- queue misunderstanding events into remediation orchestration route
- add per-plan throttles and per-domain cooldowns

Success criteria:

- critical drift to remediation handoff latency under SLA
- no tenant cap breaches

### Phase 4: Enterprise Governance Layer

Pipeline mapping:

- interpretation drift events become auditable controls in governance exports
- cross-workspace trend views for agency/enterprise tiers

Work items:

- compliance export format for drift state transitions
- policy-as-code config for thresholds per workspace

Success criteria:

- complete audit trail of detect -> explain -> remediate -> verify
- enterprise governance reports are reproducible from ledger + snapshot state

## 6) Tier Policy Defaults (Current)

- observer: disabled, cap 0, warning 0.35, critical 0.55, competitor substitution threshold 0.60
- starter: enabled, cap 4, warning 0.30, critical 0.50, competitor substitution threshold 0.55
- alignment: enabled, cap 20, warning 0.25, critical 0.42, competitor substitution threshold 0.45
- signal: enabled, cap 80, warning 0.20, critical 0.35, competitor substitution threshold 0.35
- agency: enabled, cap 250, warning 0.18, critical 0.30, competitor substitution threshold 0.30
- scorefix: enabled, cap 120, warning 0.18, critical 0.30, competitor substitution threshold 0.28

## 7) Operational Constraints

- snapshot due window: minimum 6 days between snapshots per user/workspace/url
- scheduler cadence: periodic background cycle with distributed lock
- weekly cap enforced by user/workspace/tier policy

## 8) Backward Compatibility

- interpretation_drift object is additive in audit result payload
- no existing consumer fields are removed
- alert type expansion is additive

## 9) Suggested Next Endpoints

- GET /api/interpretation-drift/snapshots?url=&week=&workspace_id=
- GET /api/interpretation-drift/alerts?level=&status=
- POST /api/interpretation-drift/recompute (admin/internal)

These endpoints are not required for baseline execution but are required for full productization and external integrations.
