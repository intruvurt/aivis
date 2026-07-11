# TODO scan report

Date: 2026-07-11

Summary:

- I scanned the repository for `TODO` markers and resolved code-level items that were safe to change.
- Remaining TODOs are primarily content/editorial tasks and non-actionable inline comments in generated/third-party files.

Files changed in this pass:

- `server/src/services/answerPresenceService.ts` — removed a stale "replace the TODO" comment and documented the implemented LLM-as-Judge hook.
- `shared/auditObservability.js` — added best-effort BullMQ stats reading for queue metrics.

Remaining TODO hotspots (recommended follow-up):

- Content pages needing citations (manual editorial work):
  - `content/sub-pages/ai-visibility-vs-seo.md`
  - `content/sub-pages/competitor-cited-not-me.md`
  - `content/sub-pages/entity-clarity-score-explained.md`
  - `content/sub-pages/how-long-citation-lag.md`
  - `content/sub-pages/is-aivis-score-accurate.md`
  - `content/sub-pages/no-backlinks-ai-citation.md`
  - `content/sub-pages/rebrand-ai-visibility-impact.md`
  - `content/sub-pages/schema-fix-citation-impact.md`
  - `content/sub-pages/which-ai-systems-matter.md`
  - `content/sub-pages/wrong-ai-answer-detection.md`

- Documentation references calling out TODOs or manual checks:
  - `AIVIS_PLATFORM_FORENSIC_AUDIT_2026.md` — references `autoScoreFixService.ts` TODOs; review if still applicable.

- Minor inline comments / generated declarations (no action required unless you want cleanup):
  - `workers/browser-worker/worker-configuration.d.ts` (comment: "todo: verify the rgba bit")
  - placeholder-detection scripts: `server/scripts/check_placeholders.*`

Recommended next steps (pick one):

1. I can convert all content TODOs into GitHub issues (one-per-file) with the TODO text and priority.
2. I can attempt to auto-fill simple editorial TODOs (e.g., add a single external citation) — requires approval/QA.
3. I can continue a deeper code-level sweep for TODO-like markers and create PRs for any safe, non-invasive fixes.

Tell me which option you prefer and I'll proceed.
