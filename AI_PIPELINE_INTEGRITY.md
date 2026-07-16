# AI Pipeline Integrity

Map of the AI pipeline and integrity checks to ensure evidence-first, no fabrication, and canonical scoring.

## Pipeline Map

Crawler
↓
Extraction
↓
Evidence Objects
↓
Validation
↓
Scoring Engine
↓
Citation Ledger
↓
Recommendations
↓
Persistence

## Invariants

- No service may create an authoritative score except the canonical scoring engine: `server/src/services/scoringEngine.ts`.
- All evidence objects must be traceable to a `scan_id` and corresponding ledger rows.
- No unverified AI outputs may be stored as authoritative facts; unverified outputs must be flagged `uncited`.

## Checks

1. Locate scoring engine and assert single source of truth:

```bash
grep -R "scoringEngine" -n server | sed -n '1,200p'
```

2. Verify citation ledger usage:

```bash
grep -R "citation_ledger" -n server | sed -n '1,200p'
```

3. Ensure evidence objects include `scan_id` and `citation_hash` fields before ledger commit.

## Recommendations

- Add unit tests that simulate malformed evidence and assert pipeline flags `uncited` rather than committing.
- Add runtime asserts in validation stage to throw (fail closed) when evidence lacks traceability.
