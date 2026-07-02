# AIVIS Type System — Quick Reference Cheat Sheet

**Single Source of Truth**: `shared/types/index.ts`  
**Recommended Import**: `import type { ... } from '@aivis/shared-types';`

---

## 1. Tiers & Limits (Most Used)

```ts
type CanonicalTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';
```

| Tier        | Monthly | Scans/mo | Pages/scan | Key Flags |
|-------------|---------|----------|------------|-----------|
| `observer`  | $0      | 3        | 2          | Free probe only |
| `starter`   | $15     | 30       | 8          | Exports, guided fixes |
| `alignment` | $49     | 100      | 35         | API access, advanced fixes |
| `signal`    | $149    | 400      | 100        | **Triple-check**, priority |
| `agency`    | $999    | 1500     | 200        | White-label, unlimited |
| `scorefix`  | $299 (one-time) | 250 | **220** | **AutoFixPR + ContinuousLedgerRepair** |

**Helpers**:
```ts
getTierDisplayName(tier)
getTierLimitsForUser(tier)
meetsMinimumTier(userTier, requiredTier)
```

---

## 2. Core Analysis Response

```ts
interface AnalysisResponse {
  visibility_score: number;           // 0-100
  ai_platform_scores: AIPlatformScores;
  recommendations: Recommendation[];
  schema_markup: SchemaMarkup;
  content_analysis: ContentAnalysis;
  domain_intelligence: DomainIntelligence;
  technical_signals: TechnicalSignals;
  url: string;
  analyzed_at: string;
  provenance?: AuditProvenance;       // NEW: required for modern audits
  brag_validation?: BragValidationResult;
  answer_presence?: AnswerPresenceResult;
  structural_score?: number;
  authority_score?: number;
  citation_gap?: CitationGap;
}
```

**AI Platform Scores**:
```ts
interface AIPlatformScores {
  chatgpt: number;
  perplexity: number;
  google_ai: number;
  claude: number;
}
```

---

## 3. BRAG / Cite Ledger (Immutable Truth)

```ts
interface BragValidationResult {
  audit_id: string;
  findings: BragFinding[];           // Only validated findings
  cite_ledger: CiteLedgerEntry[];    // Hash chain
  derived_score: number;
  root_hash: string;
}

interface CiteLedgerEntry {
  sequence: number;
  brag_id: string;
  content_hash: string;
  previous_hash: string;
  chain_hash: string;
  timestamp: string;
}
```

**Key Rule**: Only findings that pass the BRAG gate appear in UI/scoring.

---

## 4. Recommendations & Remediation

```ts
interface Recommendation {
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  description: string;
  impact: string;
  difficulty: 'easy' | 'medium' | 'hard';
  remediation_tier?: 'suggestion' | 'draft_patch' | 'verified_patch';
  evidence_ids?: string[];
  brag_id?: string;
  suggested_content?: string;
}
```

**Remediation Tiers** (computed, never set manually):
- `suggestion` → Advisory only
- `draft_patch` → Evidence-backed, needs human review
- `verified_patch` → Safe for auto-PR (ScoreFix)

---

## 5. Answer Presence & Gaps

```ts
interface AnswerPresenceResult {
  primary_entity: string;
  queries_tested: number;
  mentions_found: number;
  evidence: QueryEvidence[];
  gaps: GapItem[];
  entity_clarity_score: number;
  citation_coverage_score: number;
  answer_presence_score: number;
  synthesis_inclusion: SynthesisInclusionMetrics;
}

interface GapItem {
  type: 'content' | 'citation' | 'authority' | 'entity_clarity';
  cause?: 'true_absence' | 'market_absence' | 'resolution_failure' | 'schema_missing';
  description: string;
  action: string;
}
```

---

## 6. Scoring (Deterministic)

```ts
interface ScoringResult {
  overall_score: number;
  categories: CategoryScore[];
  hard_blockers: string[];
  score_cap: number | null;
}

interface CategoryScore {
  category: ScoringCategory;
  score_0_100: number;
  weight: number;
  reasoning: string;
  factors?: ScoreFactor[];           // Lineage per evidence key
}
```

**Common Categories**:
`entity_integrity` | `answer_readiness` | `structured_data_quality` | `retrieval_crawl_authority`

---

## 7. Common Import Patterns

```ts
// Recommended (after setting up path alias)
import type {
  AnalysisResponse,
  Recommendation,
  CanonicalTier,
  BragValidationResult,
  AnswerPresenceResult,
  SupervisorAuditEntry,           // New
} from '@aivis/shared-types';

// Tier helpers
import {
  getTierLimitsForUser,
  meetsMinimumTier,
  uiTierFromCanonical,
} from '@aivis/shared-types';
```

---

## 8. Path Alias Setup (tsconfig.json)

```jsonc
{
  "compilerOptions": {
    "paths": {
      "@/*": ["src/*"],
      "@aivis/shared-types": ["../shared/types/index.ts"],
      "@aivis/shared-types/*": ["../shared/types/*"]
    }
  }
}
```

---

## 9. Key Constants

```ts
import { AIVIS_POSITIONING, PRICING, TIER_LIMITS } from '@aivis/shared-types';

AIVIS_POSITIONING.tagline;           // "Not where you rank. Whether AI will quote you at all."
AIVIS_POSITIONING.core_statement;
PRICING.signal.billing.monthly;      // 149
TIER_LIMITS.signal.scansPerMonth;    // 400
```

---

**Golden Rules**
- Never fabricate scores — everything comes from ledger rows after BRAG gate.
- Use `remediation_tier` to control auto-fix behavior.
- `provenance` + `AuditProvenance` required on modern `AnalysisResponse`.
- All pricing/limits must come from `PRICING` and `TIER_LIMITS` objects.

---

*Generated from canonical types • Keep this file in sync with `shared/types/index.ts`*