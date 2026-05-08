# Agent Crew Mission Control (Python Orchestrator)

Service path: `services/python-intel/main.py`

## Productized Growth Tier Positioning

- Tier value target: **$1,000–$4,000/mo**
- Annual discount: **10%**
- Outcome sold: **Compliance, Visibility, and Entity Ownership** via evidence-backed autonomous workflows.

## Capability gates

### Basic (Signal / Pro)

- Weekly monitoring cadence
- Manual remediation
- Limited exports

### Growth Tier (new)

- 4-agent mission control (`scout`, `architect`, `publisher`, `auditor`)
- Real-time drift detection and queueing
- Human-in-the-loop review inbox (approve/edit/reject)
- Cross-domain entity operations
- API/webhook/data-lake compatibility

`GET /agent-crew/capabilities` exposes this contract for UI tier gating and plan copy.

## Implemented state machine

- `POST /agent-crew/orchestrator/run` boots the loop.
- Scout stage: `POST /agent-crew/discovery/run`
- Architect stage: `POST /agent-crew/drafts/generate`
- HITL stage: `POST /agent-crew/review/action`
- Auditor stage: `POST /agent-crew/auditor/citation-check`

## Human-in-the-loop behaviors

- Drafts are inserted with `review_state=pending`.
- Reviewer action endpoint supports `approve`, `reject`, `edit`.
- All transitions append immutable events to `agent_event_log`.

## Tone presets

- `forensic_technical`
- `authoritative_consultative`
- `custom` (accepts `custom_voice_rules` JSON)

## Resilience guards

- `X-Agent-Secret` internal auth gate
- Service-role-only Supabase writes from backend
- Reddit 429 circuit-breaker response path
- Deterministic `evidence_hash` for forensic traceability

## Required environment variables

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `OPEN_ROUTER_API_KEY`
- `OPENROUTER_MODEL`
- `REDDIT_CLIENT_ID`
- `REDDIT_CLIENT_SECRET`
- `REDDIT_USER_AGENT`
- `AGENT_CREW_INTERNAL_SECRET`
- `AGENT_CREW_HASH_KEY`

## Run

```bash
cd services/python-intel
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8081 --reload
```
