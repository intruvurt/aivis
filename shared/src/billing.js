/* Billing and Stripe-related domain types shared across server and client */
export const WEBHOOK_EVENT_TYPES = {
  CHECKOUT_COMPLETED: "checkout.session.completed",
  SUBSCRIPTION_CREATED: "customer.subscription.created",
  SUBSCRIPTION_UPDATED: "customer.subscription.updated",
  SUBSCRIPTION_DELETED: "customer.subscription.deleted",
  INVOICE_PAID: "invoice.paid",
  PAYMENT_FAILED: "invoice.payment_failed",
};
export default {};

// Runtime mapping of billing features to the minimum required plan.
export const BILLING_FEATURE_REQUIRED_PLAN = {
  fullEvidence: "starter",
  competitorTracking: "starter",
  citationTracking: "signal",
  history: "starter",
  alerts: "starter",
  fixVerification: "alignment",
  apiAccess: "alignment",
  tripleCheckPipeline: "signal",
  multiModelConsensus: "signal",
  whiteLabel: "agency",
  scheduledRescans: "starter",
  teamWorkspace: "alignment",
  tripleCheck: "alignment",
  autoFixPR: "alignment",
  continuousLedgerRepair: "scorefix",
  ledgerWatchMode: "scorefix",
  evidenceDeltaTracking: "scorefix",
};

// ── Forensic risk constants ───────────────────────────────────────────────────
export const META_TAG_CHAR_REQUIREMENTS = {
  title: { min: 52, max: 58 },
  description: { min: 155, max: 160 },
};

// ── Citation scheduling presets ───────────────────────────────────────────────
export const CITATION_PRESET_HOURS = {
  "2x_month": 360,
  "4x_month": 180,
  weekly: 168,
  daily: 24,
  custom: 0,
};

// ── Dataset verticals ─────────────────────────────────────────────────────────
export const DATASET_VERTICALS = {
  ai_governance: {
    name: "AI Governance",
    description:
      "AI-related torts, regulations, insurance acts, and compliance frameworks",
    primarySources: ["justia.com", "law.cornell.edu", "eur-lex.europa.eu"],
    schemaType: "LegalDocument",
  },
  incident_response: {
    name: "Incident Response",
    description:
      "Annotated telemetry from data breaches and cybersecurity incidents",
    primarySources: ["nvd.nist.gov", "cve.mitre.org", "cisa.gov"],
    schemaType: "SecurityIncident",
  },
  agentic_interaction: {
    name: "Agentic Interaction",
    description:
      "Logs of human-LLM interaction patterns for trust and verification research",
    primarySources: ["arxiv.org", "dl.acm.org", "openreview.net"],
    schemaType: "InteractionLog",
  },
  citation_remediation: {
    name: "Citation Remediation",
    description:
      "Validated fixes for structured data, JSON-LD schema, entity clarity, and AI citation probability , seeded from production audit evidence",
    primarySources: ["schema.org", "google.com/search/docs", "aivis.biz"],
    schemaType: "HowTo",
  },
  ecommerce_visibility: {
    name: "E-commerce Visibility",
    description:
      "Product-level AI visibility evidence, catalog quality, and citation-backed remediation outputs",
    primarySources: [
      "schema.org",
      "shopify.dev",
      "woocommerce.github.io",
      "developers.etsy.com",
    ],
    schemaType: "Product",
  },
};
