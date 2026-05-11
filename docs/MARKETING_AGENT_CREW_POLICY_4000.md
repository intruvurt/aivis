# Marketing Agent Crew Policy and Status

Last updated: 2026-05-10

## Scope

This document defines the current production status and policy boundaries for the marketing multi-agent growth system.

Related implementation surfaces:

- server/src/routes/agentCrewRoutes.ts
- server/src/services/agentCrewService.ts
- docs/WEBMCP_AGENT_ACCESS_POLICY.md

## Real vs Fake (Pre-Production Truth)

### Real now

1. Capability contract endpoint exists and publishes positioning for the growth tier range ($1,000-$4,000 monthly): GET /api/agent-crew/capabilities.
2. Policy, ownership, and compliance guardrails are implemented in route/service layers.
3. Tier gate contract requires Signal tier or higher when the system is active.
4. WebMCP policy documentation exists for agent and human traffic boundaries.

### Not live yet

1. Full agent-crew workflow routes are currently blocked by a closed-beta 503 middleware gate.
2. No user-facing promise should present agent-crew workflows as generally available production functionality.
3. Any UI copy must state beta/coming-soon status until the gate is removed.

## Interaction Path During Beta

1. Use Settings -> Operator Mode to review capability and policy links.
2. Use API docs and compliance docs for integration planning.
3. Use admin observability for readiness checks, not production workflow execution.

## Release Readiness Checks

1. Remove closed-beta middleware gate only after integration and abuse-control validation.
2. Confirm quota enforcement and role/tier checks are active in production routes.
3. Confirm audit logging captures privileged agent operations.
4. Confirm public copy and pricing text are synchronized with live route behavior.
