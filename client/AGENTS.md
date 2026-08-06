# AiVIS Client Engineering Rules

## Mission

The client is an evidence visualization system.

The UI must transform complex AI visibility data into understandable decisions.

---

# UX Principles

Never create:

- generic SaaS dashboards
- meaningless cards
- fake graphs
- unexplained scores


Every visualization must answer:

1. What happened?
2. Why does it matter?
3. What evidence proves it?
4. What action should happen next?

---

# Design Language

AiVIS Citation Intelligence Terminal

Inspired by:

- Bloomberg Terminal information density
- Linear simplicity
- Stripe documentation clarity
- Datadog observability
- Palantir intelligence workflows


Avoid:

- random gradients
- decorative UI
- excessive glass effects
- empty cards


---

# Evidence UI Requirements

Every score requires:


Metric

Value

Confidence

Evidence IDs

Calculation Source

Last Updated



Example:


Citation Score

72/100

Confidence:
0.91

Derived From:

EV-39282
EV-39283
EV-39284


---

# User Journey

Every user should understand:

Landing
 ↓
Free Audit
 ↓
Evidence Discovery
 ↓
Problem Understanding
 ↓
Recommended Actions
 ↓
Upgrade


---

# Accessibility

Required:

- keyboard navigation
- screen reader support
- color contrast
- responsive mobile layout
- localization support


---

# Localization

Never hide language controls.

Required:

Primary:

- English

Priority expansion:

- Russian
- Chinese
- Japanese
- Korean
- Spanish


Language selector must remain consistent:

- desktop
- mobile
- dashboard
- auth pages
- pricing
- audit pages


---

# Frontend Data Rules

Never:

- hardcode metrics
- fake loading data
- display impossible states


All charts require:

API source
 ↓
validated schema
 ↓
render


---

# Components

Reusable components require:

- TypeScript types
- loading state
- error state
- empty state
- accessibility labels


---

# Performance

Optimize:

- LCP
- bundle size
- lazy loading
- image optimization
- route splitting


PWA requirements:

- offline handling
- install support
- service worker safety