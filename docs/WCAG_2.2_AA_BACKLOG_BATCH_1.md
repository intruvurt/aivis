# WCAG 2.2 AA Backlog (Batch 1)

This batch maps directly to current AiVIS routes and implementation files so PM/ENG can open tickets immediately using the GitHub issue form template.

Template to use when creating each issue:

- .github/ISSUE_TEMPLATE/a11y-wcag-22-aa.yml

Reference checklist:

- docs/WCAG_2.2_AA_IMPLEMENTATION_CHECKLIST.md

## Ticket 1

Title: [A11Y][Auth] Implement WCAG 2.2 AA for sign in and sign up form semantics

Scope: auth

Routes:

- /auth?mode=signin
- /auth?mode=signup

Target files:

- client/src/views/AuthPage.tsx

Build requirements:

- Ensure all input controls have explicit visible labels and programmatic associations.
- Add form-level error summary with links/focus jump to invalid fields.
- Ensure `aria-invalid` and `aria-describedby` are applied consistently to each invalid field.
- Verify social login buttons expose explicit accessible names and intent.

WCAG SC:

- 1.3.1
- 2.1.1
- 2.4.3
- 3.3.1
- 3.3.3
- 4.1.2
- 4.1.3

## Ticket 2

Title: [A11Y][Auth] Implement accessible reset and verification recovery flow

Scope: auth

Routes:

- /auth?mode=reset
- /verify-email
- /reset-password
- /reset-auth

Target files:

- client/src/views/AuthPage.tsx
- client/src/pages/VerifyEmailPage.tsx
- client/src/pages/ResetPassword.tsx
- client/src/pages/ResetAuth.tsx

Build requirements:

- Ensure expired/invalid token states are announced with status role and clear recovery actions.
- Keep focus on first actionable element after server response.
- Ensure resend/retry controls are keyboard reachable and announced when cooldown is active.

WCAG SC:

- 2.1.1
- 2.4.3
- 3.3.1
- 3.3.3
- 3.3.8
- 4.1.3

## Ticket 3

Title: [A11Y][Scan Flow] Implement live-region and focus state machine in analyze flow

Scope: scan flow

Routes:

- /analyze
- /app/analyze

Target files:

- client/src/views/AnalyzePage.tsx
- client/src/views/AnalyzeCognitionView.tsx
- client/src/components/ScanResultScreen.tsx

Build requirements:

- Add concise `aria-live="polite"` updates for stage transitions and completion.
- Ensure focus transition sequence is deterministic: URL input -> progress container -> result heading.
- Prevent focus stealing during animated updates and async stage refresh.

WCAG SC:

- 2.1.1
- 2.2.2
- 2.4.3
- 2.4.7
- 2.4.11
- 4.1.3

## Ticket 4

Title: [A11Y][Scan Flow] Validate motion safety and reduced-motion behavior in route transitions

Scope: scan flow

Routes:

- /analyze
- all route transitions using animated router wrapper

Target files:

- client/src/components/AnimatedRoutes.tsx
- client/src/views/AnalyzePage.tsx

Build requirements:

- Honor `prefers-reduced-motion` for route and scan-status animations.
- Ensure no essential information is conveyed only via motion.
- Keep keyboard focus visible during animated entry/exit.

WCAG SC:

- 2.3.1
- 2.4.7
- 2.4.11
- 2.4.13

## Ticket 5

Title: [A11Y][Tables/Charts] Implement semantic table contracts and sortable state announcements in reports

Scope: table/chart

Routes:

- /reports

Target files:

- client/src/views/ReportsPage.tsx

Build requirements:

- Ensure all report tables use proper `th` headers and scope.
- Add caption/summary text for dense data regions.
- Expose sort state changes with `aria-sort` and announcement feedback.
- Verify pagination/filter controls are keyboard operable and labeled.

WCAG SC:

- 1.3.1
- 2.1.1
- 2.4.3
- 4.1.2
- 4.1.3

## Ticket 6

Title: [A11Y][Tables/Charts] Add chart text alternatives and parity checks for analytics surfaces

Scope: table/chart

Routes:

- /analytics
- /evidence/ledger-index

Target files:

- client/src/views/AnalyticsPage.tsx
- client/src/views/EvidenceRegistryPage.tsx
- client/src/components/CitationHeatmapGrid.tsx
- client/src/components/CitationCausalityGraph.tsx

Build requirements:

- Provide chart summaries and table fallbacks with key values.
- Remove color-only encoding by adding textual or icon indicators.
- Ensure sticky/fixed regions do not obscure keyboard focus indicators.

WCAG SC:

- 1.1.1
- 1.4.1
- 1.4.11
- 2.1.1
- 2.4.11
- 2.4.13

## Ticket 7

Title: [A11Y][Reports/PDF] Implement export accessibility baseline for report formats

Scope: report/pdf

Routes:

- /reports
- /reports/public

Target files:

- client/src/views/ReportsPage.tsx
- client/src/components/AuditForensicReport.tsx
- client/src/components/AuditReportCard.tsx

Build requirements:

- Ensure export outputs include meaningful title, heading structure, and link text.
- Define tagged-PDF requirements from semantic source pipeline.
- Validate that exported evidence sections preserve reading order and context.

WCAG SC:

- 1.1.1
- 1.3.1
- 1.3.2
- 2.4.2
- 2.4.4
- 3.1.1

## Ticket 8

Title: [A11Y][Billing] Implement accessible plan selection and selected-state semantics

Scope: billing

Routes:

- /pricing

Target files:

- client/src/views/PricingPage.tsx
- client/src/components/TierConfirmModal.tsx

Build requirements:

- Ensure plan cards are keyboard selectable with one clear selected state.
- Add explicit accessible name/value for selected plan and billing period.
- Replace ambiguous CTA text with outcome-explicit labels where needed.

WCAG SC:

- 1.3.1
- 2.1.1
- 2.4.3
- 2.5.8
- 4.1.2
- 4.1.3

## Ticket 9

Title: [A11Y][Billing] Implement checkout/payment error recovery and confirmation announcements

Scope: billing

Routes:

- /pricing
- /billing
- /payment-success
- /payment-canceled

Target files:

- client/src/views/PricingPage.tsx
- client/src/pages/BillingPage.tsx
- client/src/pages/PaymentSuccessPage.tsx
- client/src/pages/PaymentCanceledPage.tsx

Build requirements:

- Ensure payment failures are specific, recoverable, and announced.
- Preserve entered user choices across retry where possible.
- Move focus to confirmation heading on success/cancel result pages.

WCAG SC:

- 2.1.1
- 2.4.3
- 3.3.1
- 3.3.3
- 3.3.4
- 4.1.3

## Ticket 10

Title: [A11Y][Global] Enforce focus appearance and not-obscured standards in shell/navigation

Scope: global baseline

Routes:

- all app surfaces

Target files:

- client/src/components/AppLayout.tsx
- client/src/components/AppShell.tsx
- client/src/components/AppTopBar.tsx
- client/src/components/AppSidebar.tsx
- client/src/App.tsx

Build requirements:

- Standardize focus ring token with 3:1 minimum contrast.
- Ensure sticky headers, sidebars, and overlays never hide focused controls.
- Add skip-link and verify main landmark focus target behavior remains stable.

WCAG SC:

- 1.4.11
- 2.4.1
- 2.4.7
- 2.4.11
- 2.4.13

## Ticket 11

Title: [A11Y][Global] Enforce 320px reflow and target-size minimum on key action surfaces

Scope: global baseline

Routes:

- /auth
- /analyze
- /reports
- /pricing

Target files:

- client/src/views/AuthPage.tsx
- client/src/views/AnalyzePage.tsx
- client/src/views/ReportsPage.tsx
- client/src/views/PricingPage.tsx

Build requirements:

- Validate no horizontal scroll at 320 CSS px for primary interactions.
- Ensure key touch targets meet minimum size and spacing.
- Resolve clipped focus indicators and wrapped button labels on small breakpoints.

WCAG SC:

- 1.4.10
- 2.5.8
- 2.4.11
- 2.4.13

## Ticket 12

Title: [A11Y][CI] Add accessibility regression gate for critical routes

Scope: quality gate

Routes:

- /auth
- /analyze
- /reports
- /pricing

Target files:

- client (test and CI config files)

Build requirements:

- Add automated axe/Lighthouse runs for critical user flows.
- Fail CI on new serious/critical violations.
- Store artifacts for QA review and release evidence.

WCAG SC:

- Regression gate covers mapped SC from component tickets.

## Suggested execution order

1. Ticket 10 (global focus contract)
2. Ticket 1 and Ticket 2 (auth critical path)
3. Ticket 3 and Ticket 4 (scan flow)
4. Ticket 5 and Ticket 6 (data-heavy surfaces)
5. Ticket 8 and Ticket 9 (billing and checkout)
6. Ticket 11 and Ticket 12 (hardening + regression prevention)
