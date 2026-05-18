# Documentation Map

This index is the central navigation map for operational, architecture, and remediation documentation.

## Remediation Playbook

- [CUSTOMER_REMEDIATION_URL_SLUG_SOP.md](./CUSTOMER_REMEDIATION_URL_SLUG_SOP.md)
  - Canonical SOP for URL slug remediation workflow, QA, escalation, and acceptance criteria.
- [CUSTOMER_REMEDIATION_WORDPRESS_SLUG_CHECKLIST.md](./CUSTOMER_REMEDIATION_WORDPRESS_SLUG_CHECKLIST.md)
  - WordPress execution checklist and ticket evidence template for customer remediation.

## Core Architecture

- [AIVIS_CONTENT_ARCHITECTURE.md](./AIVIS_CONTENT_ARCHITECTURE.md)
- [UI_INFORMATION_ARCHITECTURE_MAP.md](./UI_INFORMATION_ARCHITECTURE_MAP.md)
- [UI_ROUTE_INTELLIGENCE_MAP.md](./UI_ROUTE_INTELLIGENCE_MAP.md)

## Accessibility

- [WCAG_2.2_AA_IMPLEMENTATION_CHECKLIST.md](./WCAG_2.2_AA_IMPLEMENTATION_CHECKLIST.md)
  - Surface-by-surface build, test, and DoD criteria for WCAG 2.2 Level AA execution.
- [WCAG_2.2_AA_BACKLOG_BATCH_1.md](./WCAG_2.2_AA_BACKLOG_BATCH_1.md)
  - First concrete backlog batch mapped to current routes/components and ready for issue creation.

## Content Governance Contracts

- [CONTENT_EXTERNAL_SOURCE_LIBRARY_BY_CLUSTER.md](./CONTENT_EXTERNAL_SOURCE_LIBRARY_BY_CLUSTER.md)
- [CONTENT_INTERNAL_LINKING_ARCHITECTURE_BY_CLUSTER.md](./CONTENT_INTERNAL_LINKING_ARCHITECTURE_BY_CLUSTER.md)
- [CONTENT_RECONCILIATION_BACKLOG_AT_RISK_PAGES.md](./CONTENT_RECONCILIATION_BACKLOG_AT_RISK_PAGES.md)

## Actor-Scoped Architecture (Canonical Split)

- [platform-owner/README.md](./platform-owner/README.md)
  - Internal infrastructure, governance, queueing, budget, and telemetry integrity controls.
- [workspace-user/README.md](./workspace-user/README.md)
  - Customer-facing capabilities, entitlement semantics, and audit transparency language.
- [runtime/README.md](./runtime/README.md)
  - Worker/scheduler state machine, deterministic sampling, and runtime telemetry contracts.

### Actor-Scoped Concrete Specs

- [platform-owner/crawl-budget-policy.md](./platform-owner/crawl-budget-policy.md)
- [workspace-user/audit-coverage-disclosure-spec.md](./workspace-user/audit-coverage-disclosure-spec.md)
- [runtime/deterministic-sampling-spec.md](./runtime/deterministic-sampling-spec.md)
- [runtime/telemetry-schema-contract.md](./runtime/telemetry-schema-contract.md)

## Schema and Structured Data

- [LANDING_PAGE_SCHEMA_REFERENCE.md](./LANDING_PAGE_SCHEMA_REFERENCE.md)
- [SCHEMA_ARCHITECTURE_REFACTORING.md](./SCHEMA_ARCHITECTURE_REFACTORING.md)
- [SCHEMA_ENTITY_LOCKING.md](./SCHEMA_ENTITY_LOCKING.md)
- [SCHEMA_REFACTORING_BEFORE_AFTER.md](./SCHEMA_REFACTORING_BEFORE_AFTER.md)

## Platform and Operations

- [IMPLEMENTATION_COMPLETE.md](./IMPLEMENTATION_COMPLETE.md)
- [DETERMINISTIC_CONTROL_PLANE_CONTRACT.md](./DETERMINISTIC_CONTROL_PLANE_CONTRACT.md)
- [PLATFORM_WIRING_AND_SMOKE.md](./PLATFORM_WIRING_AND_SMOKE.md)
- [POST_BOOT_VERIFICATION_RUNBOOK.md](./POST_BOOT_VERIFICATION_RUNBOOK.md)
- [STRIPE_INTEGRATION_COMPLETE.md](./STRIPE_INTEGRATION_COMPLETE.md)
- [AUDIT_ENGINE_INTEGRATION_GUIDE.md](./AUDIT_ENGINE_INTEGRATION_GUIDE.md)
- [AUDIT_VALIDATOR_INTEGRATION_GUIDE.md](./AUDIT_VALIDATOR_INTEGRATION_GUIDE.md)
