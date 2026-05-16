# AiVIS Cite Ledger WebMCP Agent Access and Fair Use Policy

Effective date: May 8, 2026

## Purpose

This policy defines WebMCP usage controls for browser agents, API agents, and human users to preserve platform reliability, prevent abusive automation, and align usage with paid entitlements.

## Scope

This policy applies to WebMCP endpoints under /api/webmcp, including audit execution, GitHub remediation actions, and GitHub issue operations.

## Definitions

- Human usage: authenticated browser activity without agent fingerprints.
- Agent usage: requests identified by User-Agent signals, WebMCP headers, or explicit agent headers.
- Action class: one of audit, pr_creation, issue_read, issue_comment.

## Core Enforcement Model

- Human and agent usage are metered separately.
- Alignment tier and above can access WebMCP actions.
- Daily and monthly limits are enforced by action class.
- Exceeding limits returns HTTP 429.
- Global cost spike thresholds trigger a circuit breaker and return HTTP 503.
- Agent requests crossing 70% of daily quota trigger alerts through configured channels.

## Tier Limits

### Audit action

| Tier      | Human/day | Human/month | Agent/day | Agent/month |
| --------- | --------: | ----------: | --------: | ----------: |
| observer  |         3 |           3 |         3 |          90 |
| starter   |         5 |          15 |         8 |         240 |
| alignment |        15 |          60 |        10 |         300 |
| signal    |        30 |         200 |        30 |         900 |
| agency    |       120 |        1500 |        50 |        1500 |
| scorefix  |        40 |         250 |        30 |         900 |

### GitHub PR creation action

| Tier      | Human/day | Human/month | Agent/day | Agent/month |
| --------- | --------: | ----------: | --------: | ----------: |
| observer  |         0 |           0 |         0 |           0 |
| starter   |         0 |           0 |         0 |           0 |
| alignment |         1 |           5 |         1 |           8 |
| signal    |         3 |          20 |         3 |          40 |
| agency    |         5 |          60 |         5 |         100 |
| scorefix  |         5 |          80 |         3 |          40 |

### GitHub issue read action

| Tier      | Human/day | Human/month | Agent/day | Agent/month |
| --------- | --------: | ----------: | --------: | ----------: |
| observer  |         0 |           0 |         0 |           0 |
| starter   |         0 |           0 |         0 |           0 |
| alignment |       100 |        3000 |        40 |        1200 |
| signal    |       200 |        6000 |        80 |        2400 |
| agency    |       500 |       15000 |       150 |        5000 |
| scorefix  |       200 |        6000 |        80 |        2400 |

### GitHub issue comment action

| Tier      | Human/day | Human/month | Agent/day | Agent/month |
| --------- | --------: | ----------: | --------: | ----------: |
| observer  |         0 |           0 |         0 |           0 |
| starter   |         0 |           0 |         0 |           0 |
| alignment |        20 |         600 |        10 |         300 |
| signal    |        40 |        1200 |        20 |         600 |
| agency    |        80 |        2400 |        50 |        1500 |
| scorefix  |        40 |        1200 |        20 |         600 |

## Alerting

When agent traffic reaches 70% of a daily quota for an action class:

- an in-app alert is recorded,
- configured alert channels can deliver Slack, email, Discord, or webhook notifications,
- the alert is emitted once per user, per action, per day.

## Cost Spike Circuit Breakers

Daily global breaker defaults:

- audit: 2500 agent requests/day
- pr_creation: 120 agent requests/day
- issue_read: 10000 agent requests/day
- issue_comment: 800 agent requests/day

Once a threshold is hit, affected action endpoints return HTTP 503 until daily volume resets or thresholds are adjusted.

## Add-ons and Commercial Controls

Recommended agent add-ons:

- 500 agent audits/month
- 2000 agent audits/month
- 10000 agent audits/month

Enterprise plans may provide custom limits and dedicated controls.

## Security Controls

- authentication required for all action endpoints,
- repo access validation before PR or issue operations,
- token operations proxied server-side,
- no raw GitHub tokens exposed to browser agents,
- full audit trail through usage and alert records.

