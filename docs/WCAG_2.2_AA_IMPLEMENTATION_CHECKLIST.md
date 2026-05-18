# AiVIS WCAG 2.2 Level AA Implementation Checklist

This checklist defines build requirements, test protocol, and Definition of Done (DoD) criteria for accessibility work across AiVIS product surfaces.

## 0) Global Baseline (All Surfaces)

### What to Build

- Use semantic HTML first: `button`, `a`, `label`, `table`, `th`, `fieldset`, `legend`.
- Ensure full keyboard support with no traps and visible focus on all interactive controls.
- Enforce contrast:
  - Text: minimum 4.5:1 (normal), 3:1 (large text).
  - UI components and focus indicators: minimum 3:1.
- Support reflow at 320 CSS px width without horizontal scroll (except justified data-dense regions).
- Implement clear errors with text and programmatic association (`aria-describedby`, `aria-invalid`).
- Maintain consistent heading hierarchy and landmark regions (`header`, `nav`, `main`, `footer`).
- Ensure accessible names for all controls; visible labels are preferred.
- Avoid interactions that require drag-only or path-based gestures.

### How to Test

- Keyboard-only walkthrough with `Tab`, `Shift+Tab`, `Enter`, `Space`, arrows, `Esc`.
- Screen reader passes:
  - Windows: NVDA + Chrome/Firefox.
  - macOS: VoiceOver + Safari.
- Zoom and reflow checks at 200% with small viewport.
- Automated regression checks with axe and Lighthouse in CI.
- Manual contrast validation on component and token layers.

### DoD

- No critical or serious accessibility issues in automated scans.
- Manual keyboard and screen reader scripts pass for each updated flow.
- Acceptance criteria include explicit mapping to WCAG 2.2 AA success criteria.

### WCAG SC Mapping (Global)

- 1.3.1 Info and Relationships
- 1.4.3 Contrast (Minimum)
- 1.4.10 Reflow
- 1.4.11 Non-text Contrast
- 2.1.1 Keyboard
- 2.1.2 No Keyboard Trap
- 2.4.1 Bypass Blocks
- 2.4.3 Focus Order
- 2.4.6 Headings and Labels
- 2.4.7 Focus Visible
- 2.4.11 Focus Not Obscured (Minimum)
- 2.4.13 Focus Appearance
- 2.5.7 Dragging Movements
- 2.5.8 Target Size (Minimum)
- 3.3.1 Error Identification
- 3.3.2 Labels or Instructions
- 4.1.2 Name, Role, Value

## 1) Authentication (Login, Signup, Reset, MFA)

### What to Build

- Use persistent labels for all inputs (never placeholder-only labeling).
- Provide inline validation and summary-level feedback on submit failures.
- Programmatically tie field errors to their associated controls.
- Meet accessible authentication intent:
  - Avoid cognitive-function-only challenges.
  - Support paste, autofill, and password managers.
  - Provide MFA alternatives where feasible (for example TOTP and recovery flows).

### How to Test

- Complete full auth flows using keyboard only.
- Verify screen reader announcements include label, required state, error text, and submit result.
- Cover invalid credentials, expired reset links, and MFA retry states.

### DoD

- All auth controls expose accessible names and logical focus order.
- Authentication flow aligns with WCAG 2.2 SC 3.3.8 intent.
- No unlabeled fields and no focus loss after submit errors.

### WCAG SC Mapping (Auth)

- 1.3.1 Info and Relationships
- 2.1.1 Keyboard
- 2.4.3 Focus Order
- 3.3.1 Error Identification
- 3.3.3 Error Suggestion
- 3.3.7 Redundant Entry
- 3.3.8 Accessible Authentication (Minimum)
- 4.1.2 Name, Role, Value
- 4.1.3 Status Messages

## 2) Scan Flow (Input -> Live Execution Stream -> Evidence/Results)

### What to Build

- Provide URL input instructions with clear examples.
- Use concise status updates in a polite live region (`aria-live="polite"`).
- Show determinate progress when available; otherwise expose a clear in-progress state.
- Keep focus transitions stable across state changes (input -> stream -> results).
- Prevent focus stealing and uncontrolled auto-refresh behavior.
- Avoid flashing or seizure-risk visual patterns.

### How to Test

- Start and complete scan via keyboard only.
- Verify focus lands on the relevant active container at each stage.
- Confirm screen reader announces incremental status changes without re-reading full layout.
- On completion, move focus to the result heading or explicit success announcement.

### DoD

- Scan can be completed without mouse input.
- Status changes are announced clearly and are understandable.
- Focus behavior remains predictable across all transitions.

### WCAG SC Mapping (Scan)

- 2.1.1 Keyboard
- 2.2.2 Pause, Stop, Hide
- 2.3.1 Three Flashes or Below Threshold
- 2.4.3 Focus Order
- 2.4.7 Focus Visible
- 4.1.3 Status Messages

## 3) Tables and Charts (Ledger, Registry, Visibility Metrics)

### What to Build

- Implement data tables with correct headers (`th` + `scope`) and captions when useful.
- Ensure sort/filter/pagination controls are keyboard operable and semantically exposed.
- Announce sorting state with `aria-sort`.
- Provide chart text equivalents:
  - brief insight summary
  - key values
  - accessible table fallback
- Do not encode meaning by color only; add text labels, icons, or patterns.
- Ensure sticky headers/frozen columns do not hide focused controls.

### How to Test

- Perform screen reader table navigation and verify row/column headers are announced correctly.
- Operate filters, sorting, and pagination via keyboard only.
- Confirm chart values match table fallback values.
- Validate visible focus under sticky/frozen layout states.

### DoD

- Every chart has equivalent summary data or an accessible table.
- Every interactive table control exposes role, name, state, and keyboard support.
- Focus indicators remain visible in all sticky/frozen scenarios.

### WCAG SC Mapping (Tables and Charts)

- 1.1.1 Non-text Content
- 1.3.1 Info and Relationships
- 1.4.1 Use of Color
- 1.4.11 Non-text Contrast
- 2.1.1 Keyboard
- 2.4.11 Focus Not Obscured (Minimum)
- 2.4.13 Focus Appearance
- 4.1.2 Name, Role, Value

## 4) Reports and Exports (Including PDFs)

### What to Build

- Author report content in semantic HTML first, then generate tagged PDFs from that source.
- Ensure PDF structure tree includes headings, paragraphs, lists, tables, and links.
- Set meaningful document title, language metadata, and correct reading order.
- Provide alt text for informative visuals and mark decorative elements as artifacts.
- Do not rely on color-only status encoding.

### How to Test

- Run Acrobat accessibility checker.
- Perform manual screen reader spot checks for reading order and heading navigation.
- Verify links are keyboard reachable and have meaningful link text.

### DoD

- Exported reports remain understandable without vision.
- Tagged PDF passes baseline automated checks plus manual validation on key pages.
- Evidence references are readable and navigable.

### WCAG SC Mapping (Reports/PDF)

- 1.1.1 Non-text Content
- 1.3.1 Info and Relationships
- 1.3.2 Meaningful Sequence
- 1.4.1 Use of Color
- 2.4.2 Page Titled
- 2.4.4 Link Purpose (In Context)
- 3.1.1 Language of Page

## 5) Billing, Plan, and Checkout

### What to Build

- Ensure plan cards are keyboard selectable with clear selected state.
- Present pricing/feature comparisons with accessible tables or lists.
- Implement labeled payment forms with robust error recovery and confirmation messaging.
- Announce time-limit or session-expiry warnings and provide extension where applicable.
- Use specific CTA text (for example, "Start Alignment Plan Checkout").

### How to Test

- Complete upgrade/purchase flow using keyboard only.
- Validate screen reader announcements for selected plan, totals, errors, and confirmation.
- Simulate declined card and retry flow without unnecessary data loss.

### DoD

- Billing flow is fully operable with keyboard and screen reader.
- Errors are specific, announced, and recoverable.
- Plan state and charges are clearly communicated both visually and programmatically.

### WCAG SC Mapping (Billing)

- 1.3.1 Info and Relationships
- 2.1.1 Keyboard
- 2.4.3 Focus Order
- 2.5.8 Target Size (Minimum)
- 3.3.1 Error Identification
- 3.3.3 Error Suggestion
- 3.3.4 Error Prevention (Legal, Financial, Data)
- 4.1.2 Name, Role, Value
- 4.1.3 Status Messages

## WCAG 2.2 AA Criteria to Prioritize First (High ROI)

- 2.4.11 Focus Not Obscured (Minimum)
- 2.4.13 Focus Appearance
- 2.5.7 Dragging Movements
- 2.5.8 Target Size (Minimum)
- 3.3.7 Redundant Entry
- 3.3.8 Accessible Authentication (Minimum)

Keep existing AA essentials enforced in parallel:

- contrast
- keyboard
- labels and instructions
- error identification
- name, role, value

## Engineering Ticket Template

```md
Title: [A11Y][Surface] Implement WCAG 2.2 AA for <feature>

Scope: <auth | scan flow | table/chart | report/pdf | billing>

Build requirements:

- [ ] Semantic structure
- [ ] Keyboard complete flow
- [ ] Visible focus + non-obscured focus
- [ ] Form labels/errors + SR announcements
- [ ] Contrast/token compliance
- [ ] Mobile/touch target size compliance (where applicable)

Test requirements:

- [ ] Keyboard script passed
- [ ] NVDA/VoiceOver script passed
- [ ] axe/Lighthouse checks passed (no serious/critical)
- [ ] Zoom/reflow at 200% passed
- [ ] Evidence (video/screenshots + checklist) attached

Definition of Done:

- [ ] Meets mapped WCAG SC: <list SC IDs>
- [ ] QA sign-off from accessibility checklist
- [ ] No regression in CI accessibility tests
```
