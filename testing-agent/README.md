# AiVIS Dynamic Real-User Testing Agent

Simulates real user interactions on the AiVIS platform (ScanResultScreen and
beyond) with Playwright, optionally driven by Mistral tool calling. Catches the
class of bugs static type checks miss: broken wiring, dead buttons, console
errors, failed network calls, and state mismatches.

## Setup

```bash
cd testing-agent
pip install -r requirements.txt
playwright install chromium
```

## Run

**Deterministic (CI-safe, no API key):**

```bash
# against local dev (vite on :3001 — run `npm run dev` first)
python aivis_testing_agent.py --mode deterministic --test-url https://example.com

# against production
AIVIS_BASE_URL=https://aivis.biz python aivis_testing_agent.py --mode deterministic
```

**Agent mode (Mistral decides which tools to call):**

```bash
export MISTRAL_API_KEY=...
python aivis_testing_agent.py --mode agent \
  --task "Run an audit on https://example.com, verify the score ring, click Re-scan, capture evidence"
```

## Authenticated routes

`/app/scan` requires auth. Capture a Playwright storage state once, then reuse it:

```bash
playwright codegen --save-storage=auth_state.json http://localhost:3001/login
AIVIS_STORAGE_STATE=auth_state.json python aivis_testing_agent.py --mode deterministic
```

Set `AIVIS_HEADED=1` to watch the browser.

## Evidence chain (BRAG/CITE LEDGER compatible)

Every tool call gets a deterministic `EV-{sha256[:16]}` id computed from the
step payload — the same convention as the platform's audit evidence. Each run
writes to `runs/<run_id>/`:

- `report.json` — full evidence chain, scenario verdicts, console errors, failed requests
- `*.png` — screenshots captured at each `capture_evidence` step

## Scenario statuses

| Status | Meaning | CI effect |
|---|---|---|
| `pass` | assertion held | green |
| `flaky` | failed once, passed on self-healing retry | green, flagged |
| `expected_gap` | known stub in the codebase (see below) | green, reported |
| `fail` | assertion broke | **exit 1** |

## Known gaps tracked as `expected_gap`

As of 2026-06-11, `ScanResultScreen.tsx` has placeholder comments where these
features should render (state exists, UI does not):

- **Share button** (~line 290) — `shareCopied` state with no button
- **Proof-query copy blocks** (~line 278) — `proofCopiedKey` state with no copy UI

When wired, the scenarios auto-detect them and report "promote this scenario" —
then move them from `expected_gap` to hard assertions in `scenarios.py`.

## Adding scenarios

Add a function to `scenarios.py` returning `{"ok": True, "detail": ...}`,
`{"gap": True, ...}`, or `{"detail": "why it failed"}`, and register it in
`SCENARIOS`. The audit-flow journey runs first; everything after asserts
against the result screen it produced.

## CI hook (suggested)

Nightly regression against production:

```yaml
- run: pip install -r testing-agent/requirements.txt && playwright install chromium
- run: AIVIS_BASE_URL=https://aivis.biz python testing-agent/aivis_testing_agent.py --mode deterministic
- uses: actions/upload-artifact@v4
  with: { name: ui-test-evidence, path: testing-agent/runs/ }
```
