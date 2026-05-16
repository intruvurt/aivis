# Workspace User Documentation

Audience: Workspace members (customers using AiVIS Cite Ledger SaaS features).

## Scope

This documentation tree defines customer-facing capabilities only:

- scan setup and audit execution in a workspace
- what score outputs mean and how to interpret evidence
- remediation actions and fix workflows
- tier entitlements and plan behavior
- historical trend interpretation and exports

## Required Language Rules

Always describe features as workspace-member capabilities.
Do not expose platform-owner controls as user-facing controls.
Do not expose runtime internals as customer guarantees.

## Transparency Requirements

Customer-facing audit output must make this explicit:

- total URLs discovered
- pages selected for sampling
- pages fully audited
- sampling strategy and confidence/coverage indicators

This prevents false interpretation that sampled pages represent total site inventory.

## Recommended Documents In This Folder

- how-audit-coverage-works.md
- understanding-discovery-vs-sampling.md
- interpreting-ai-visibility-scores.md
- remediation-playbook.md
- faq-enterprise-audit-transparency.md

## Implemented Specs

- [audit-coverage-disclosure-spec.md](./audit-coverage-disclosure-spec.md)
- [platform-capability-matrix.md](./platform-capability-matrix.md)

