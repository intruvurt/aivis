# AiVIS Cite Ledger GDPR Data Map and Retention Matrix

Last updated: 2026-05-10

## Purpose

This document aligns user-facing GDPR controls with concrete server data paths and table behavior.

Primary control surface:

- Settings -> Privacy and Data
- GET /api/auth/data-export
- DELETE /api/auth/account
- GET /api/compliance/policy

## Data Classes

| Data class                  | Primary tables                                           | Default retention posture                         | Export path                                         | Deletion behavior                           |
| --------------------------- | -------------------------------------------------------- | ------------------------------------------------- | --------------------------------------------------- | ------------------------------------------- |
| Profile identity            | users, user_branding                                     | Account lifetime                                  | /api/auth/data-export                               | Fully removed on account deletion           |
| Audit and citation history  | audits, citation_tests, usage_daily, competitor_tracking | Tier dependent and operationally required windows | /api/auth/data-export                               | Removed on account deletion transaction     |
| Integrations and automation | api_keys, webhooks, scheduled_rescans                    | Until revoked or account deletion                 | /api/auth/data-export                               | Revoked or removed on account deletion      |
| Consent and policy records  | user_consents                                            | Maintained for compliance traceability            | /api/compliance/export                              | Removed with user/workspace scope           |
| Security audit log          | security_audit_log                                       | Tamper-evident compliance retention               | Not included as raw internal log in standard export | Actor identity scrubbed on account deletion |

## Consistency Notes

1. Account deletion is handled as a transactional wipe in /api/auth/account and includes explicit cleanups for non-cascade tables before user row removal.
2. Data export is intentionally metadata-forward and excludes payment card data (Stripe processor boundary).
3. Policy source of truth for in-product disclosures is /api/compliance/policy.

## Verification Checklist

1. Run authenticated export from Settings and confirm expected sections are present.
2. Confirm account deletion flow requires explicit confirmation string and clears session.
3. Validate compliance policy endpoint returns current policy version and deletion path.
4. Validate logs do not leak secret keys or plaintext API credentials.

