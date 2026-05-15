# Platform Capability Matrix

Audience: Workspace members and integration teams validating user-facing triggers and API responses.

## Purpose

This document lists currently available platform capabilities that are commonly missed in high-level onboarding docs, with the route or endpoint used to trigger each capability.

## Capability Surfaces

| Capability                  | User-facing trigger        | API/Protocol surface                 | Expected response behavior                                                                   |
| --------------------------- | -------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------- |
| Baseline audit execution    | /app/analyze               | POST /api/analyze                    | Auth required. Returns structured audit payload with score, findings, and evidence metadata. |
| Report verification         | /app/reports               | GET /api/audits, GET /api/reports/\* | Auth required. Returns historical report list and report-level detail payloads.              |
| Score Fix remediation       | /app/score-fix             | POST /api/score-fix/\*               | Tier-gated. Returns fixpack generation and execution status objects.                         |
| Pipeline remediation modes  | /pipeline                  | POST /api/pipeline/\*                | Tier-gated. Returns run state and deterministic stage transitions.                           |
| Citation testing            | /citations                 | POST /api/citations/\*               | Tier-gated. Returns model-specific citation verdicts and confidence signals.                 |
| Competitor comparison       | /competitors               | GET/POST /api/competitors/\*         | Tier-gated. Returns competitor snapshots and differential visibility metrics.                |
| Brand mention scanning      | /mentions                  | GET /api/mentions/\*                 | Tier-gated. Returns mention records with source, timestamp, and confidence.                  |
| Dataset visibility snapshot | /dataset                   | GET /api/dataset/visibility/heat     | Signal+ and auth required. Returns ranked visibility heat index entries.                     |
| Dataset visibility stream   | /dataset                   | GET /api/dataset/visibility/stream   | Signal+ and auth required. Server-sent events stream with live heat updates.                 |
| Support ticket trigger      | /help support widget       | GET/POST /api/support/tickets        | Auth required. Returns ticket list and create/update responses scoped to workspace.          |
| Support ticket live updates | /help support widget       | GET /api/support/tickets/stream      | Auth required. SSE response with live status transitions.                                    |
| Compliance policy contract  | Settings -> Privacy & Data | GET /api/compliance/policy           | Public endpoint. Returns compliance policy contract metadata.                                |
| GDPR export                 | Settings -> Privacy & Data | GET /api/compliance/export           | Auth required. Returns JSON export payload as attachment.                                    |
| GDPR deletion trigger       | Settings -> Privacy & Data | DELETE /api/auth/account             | Auth required. Executes explicit cleanup sweep before final user deletion.                   |
| MCP discovery               | /mcp                       | GET /.well-known/mcp.json            | Public manifest response for MCP tool discovery.                                             |
| WebMCP discovery            | /mcp                       | GET /.well-known/webmcp.json         | Public manifest response for WebMCP tool discovery.                                          |
| API contract reference      | /api-docs                  | GET /api-docs                        | Public documentation surface for endpoint contracts and auth expectations.                   |

## GDPR Deletion Coverage Count

Current deletion flow in auth routes performs:

- explicit cleanup across 35 dependent tables
- final users row deletion
- additional ON DELETE CASCADE cleanup across remaining linked tables

This count should be updated whenever deletion SQL changes in server auth routes.

## Validation Notes

When verifying response behavior:

- authenticated endpoints must return 401/403 when called without valid credentials
- public policy and discovery endpoints must return 200 with parseable payloads
- tier-gated endpoints may return plan/entitlement errors even with valid auth
- SSE endpoints should return stream-compatible headers and event payloads, not static JSON
