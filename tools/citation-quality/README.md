# Citation quality scorer

`citation_quality.py` grades a Cite Ledger audit (precision, recall, claim fidelity, CRS, CF, MIR, AAS, AI-SOV, SOC, BRR, VTI and a letter grade). Its input is described by `citation-quality-audit.schema.json`.

```
python3 -I tools/citation-quality/citation_quality.py tools/citation-quality/sample-audit.json
python3 -I tools/citation-quality/test_citation_quality.py
```

## Field mapping (draft name to real AiVIS name)

Sources: `GET /api/cite-ledger/audit/:auditRunId` (`server/src/routes/citeLedgerRoutes.ts`, rows from `getCiteLedgerForRun` in `server/src/services/citeLedgerService.ts`), the `citation_ledger`, `scan_runs`, `scan_queries` and `sources` tables (`server/src/services/postgresql.ts`), and `AICitationResult` (`shared/types/index.ts`, returned by `GET /api/citations/test/:id`).

| Draft name | Real name | Where it comes from |
|---|---|---|
| `audit_id` | `auditRunId` | ledger export envelope |
| `target_domain` | `domain` | `scan_runs.domain` |
| `target_brand` | `input_brand` | `scan_runs.input_brand` |
| `runs[].engine` | `model` | `citation_ledger.model`, a model id such as `perplexity/sonar`, not an enum |
| `runs[].prompt_id` | `query_id` | `citation_ledger.query_id` = `scan_queries.id` |
| `runs[].prompt` | `query` | `scan_queries.query` |
| `runs[].timestamp` | `created_at` | `citation_ledger.created_at` |
| `runs[].cited_urls` | `citation_urls` | `AICitationResult.citation_urls` (citation test, not the ledger) |
| `runs[].events` | `entries` | ledger export `.entries` |
| `entry_id` | `id` | `citation_ledger.id` |
| `brag_evidence_id` | `brag_id` | export `brag_id`: `citation_ledger:<id>` for citation rows, `BRAG-{source}-{sha256_12}` for legacy `cite_ledger` rows |
| `event` (`cited`/`gap`) | `cited` (boolean) | `citation_ledger.cited`; `false` is a gap |
| `cited_url` | `url` | `sources.url` via `citation_ledger.source_id` |
| `claim_text` | `raw_evidence` | `citation_ledger.raw_evidence` (observed answer text) |
| `prompt_context` | `context` | `citation_ledger.context` |
| output `by_engine` | `by_model` | follows the `model` rename |

## No real counterpart (kept under the draft name, marked `x-aivis-source: "none"`)

- `page_readiness` (robots, schema, entity_clarity, extractability): not in the ledger; take from the audit.
- `runs` and `runs[].run_id`: the export is a flat list of entries. Build runs by grouping entries on `query_id` + `model`.
- `runs[].locale`, `runs[].expected_citation`: AiVIS stores neither. Recall needs `expected_citation`.
- `runs[].brands_mentioned`: closest is `AICitationResult.competitors_mentioned`, a plain list of competitor names with no target brand, count, sentiment or recommendation flag. Ledger rows do carry `sentiment` (`positive`/`neutral`/`negative`) per entry.
- `runs[].attributes`: no attribute fact checks exist.
- `entries[].claim_id`: no per-claim id for the page's own claims.
- `entries[].scores` (accuracy, claim_fidelity, attribution_correct, source_explicitness): AiVIS stores `confidence` (0 to 1) and `position`, not graded scores. A grader has to add these; the scorer raises `KeyError` on a cited, on-target entry without `scores.accuracy`.

## Gaps in the current export

`GET /api/cite-ledger/audit/:auditRunId` selects `id, sequence, brag_id, content_hash, previous_hash, chain_hash, entity_id, evidence_id, raw_evidence, extracted_signal, source_type, model, cited, mentioned, created_at`. It does not return `query_id`, the source URL, `context`, `sentiment`, `position` or `confidence`, although the `citation_ledger` table has them. Without the URL the scorer cannot tell whether a citation points at the target domain, and without `query_id` entries cannot be grouped into runs.
