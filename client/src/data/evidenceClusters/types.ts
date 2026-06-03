/* ── Evidence Cluster System Types ──────────────────────────────────────────
 *
 * AiVIS Cite Ledger is a forensic AI visibility engine. These pages are "Evidence Clusters"
 * , not keyword clusters. Each page addresses a specific gap between what a
 * brand offers and what AI engines report, report wrong, or omit entirely.
 *
 * Three pillars:
 *   citation-readiness      → How AI engines decide to cite a source
 *   authority-signals       → How AI models build entity trust
 *   ai-visibility-engineering → The AiVIS Cite Ledger workflow: audit → evidence → fix
 */

export type EvidenceCluster =
  | "citation-readiness"
  | "authority-signals"
  | "ai-visibility-engineering";

export interface ContentSection {
  heading: string;
  content: string[];
}

export interface FAQ {
  question: string;
  answer: string;
}

export interface InternalLink {
  label: string;
  to: string;
}

export interface EvidenceGap {
  /** What AI engines currently report (or omit) */
  aiState: string;
  /** What the correct state should be */
  correctState: string;
  /** The BRAG-style diagnostic action */
  fix: string;
}

export interface EvidencePage {
  slug: string;
  cluster: EvidenceCluster;
  pillar: "core" | "subtopic";
  title: string;
  metaTitle: string;
  metaDescription: string;
  /** One-sentence positioning: what gap this page closes */
  gapStatement: string;
  /** Lead paragraph under H1 */
  hook: string;
  /** Evidence gap table: before / correct / fix */
  evidenceGaps: EvidenceGap[];
  sections: ContentSection[];
  faqs: FAQ[];
  internalLinks: InternalLink[];
  ctaText: string;
  ctaLink: string;
}

export interface EvidenceClusterMeta {
  cluster: EvidenceCluster;
  label: string;
  pillarTitle: string;
  description: string;
  basePath: string;
}

export const EVIDENCE_CLUSTER_META: Record<EvidenceCluster, EvidenceClusterMeta> = {
  "citation-readiness": {
    cluster: "citation-readiness",
    label: "Citation Readiness",
    pillarTitle: "What is Citation Readiness?",
    description:
      "Citation readiness is the measurable degree to which your content can be parsed, attributed, and cited by AI answer engines. These guides close the structural gaps that prevent citation.",
    basePath: "/citation-readiness",
  },
  "authority-signals": {
    cluster: "authority-signals",
    label: "Authority Signals",
    pillarTitle: "Defining AI Authority: How Models Build Trust",
    description:
      "AI models assign trust to entities , not domains. These guides explain how to build, repair, and defend entity authority so AI systems cite you accurately.",
    basePath: "/authority-signals",
  },
  "ai-visibility-engineering": {
    cluster: "ai-visibility-engineering",
    label: "AI Visibility Engineering",
    pillarTitle: "The AiVIS Cite Ledger Engineering Workflow: From Audit to Remediation",
    description:
      "AI visibility is engineered, not guessed. These guides cover the full diagnostic-to-fix pipeline: audit, evidence collection, gap analysis, and remediation.",
    basePath: "/ai-visibility-engineering",
  },
};

