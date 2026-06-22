/**
 * Scoring Engine - Calculate category and overall scores based on evidence
 */

// ── AiVIS Cite Ledger avs-v3 Ten-Family Scoring Framework ────────────────────
// Aligned with services/scoringEngine.ts, ruleEngine.ts, UI, and masterSystemProfile:
//   Composite = (Schema & Structured Data × 0.18) + (Entity & Heading Signals × 0.14) +
//               (Authority & E-E-A-T × 0.12) + (Meta Tags & Open Graph × 0.10) +
//               (Content Depth × 0.10) + (Crawlability & Bot Access × 0.08) +
//               (Renderability & Page Speed × 0.08) + (Citation Signal Quality × 0.08) +
//               (Indexability & Link Graph × 0.06) + (Security & Trust Signals × 0.06)
//
// Hard-blocker rule: 1 blocker → composite capped at 79; 3+ blockers → capped at 59.
//
// Grade tiers:
//   85–100 A, Elite   (consistently cited across answer engines)
//   70–84  B, Ready   (citation-ready, minor gaps only)
//   50–69  C, Partial (cited on low-competition queries only)
//   30–49  D, Blocked (structural extraction barriers present)
//   0–29   F, Invisible (critical failures, not practically citable)

export type ScoreResult = {
  contentDepth: number;
  schemaCoverage: number;
  schemaStructuredData: number;
  aiReadability: number;
  metadataQuality: number;
  metaTagsOpenGraph: number;
  headingStructure: number;
  technicalSeo: number;
  technicalTrust: number;
  securityTrust: number;
  // Legacy aliases kept for backward compat
  crawlability: number;
  indexability: number;
  schemaPresence: number;
  contentClarity: number;
  entityTrust: number;
  technicalHygiene: number;
  overall: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  gradeTier: string;
};

export const calculateScores = (allEvidence: any[], discoveryData: any, technicalData: any, contentData: any): ScoreResult => {
  const scores: ScoreResult = {
    // Seven canonical dimensions (aligned with services/scoringEngine.ts)
    contentDepth: 0,
    schemaCoverage: 0,
    schemaStructuredData: 0,
    aiReadability: 0,
    metadataQuality: 0,
    metaTagsOpenGraph: 0,
    headingStructure: 0,
    technicalSeo: 0,
    technicalTrust: 0,
    securityTrust: 0,
    // Legacy aliases kept for backward compat, derived from canonical dims
    crawlability: 0,
    indexability: 0,
    schemaPresence: 0,
    contentClarity: 0,
    entityTrust: 0,
    technicalHygiene: 0,
    overall: 0,
    grade: 'F' as 'A' | 'B' | 'C' | 'D' | 'F',
    gradeTier: 'Invisible' as string,
  };

  try {
    // ── Dimension 1: Content Depth (weight 18%) ────────────────────────────
    let contentDepth = 0;
    if (contentData.wordCount >= 800) contentDepth += 20;
    else if (contentData.wordCount >= 300) contentDepth += 10;
    // Factual claims with specifics
    if ((contentData.entitySignals?.length ?? 0) >= 3) contentDepth += 20;
    else if ((contentData.entitySignals?.length ?? 0) >= 1) contentDepth += 10;
    // Examples or evidence present
    if (contentData.hasAbout) contentDepth += 15;
    // Section-level explanatory depth (headings > 3 signals structure)
    if ((contentData.headingStructure?.totalHeadings ?? 0) >= 5) contentDepth += 15;
    else if ((contentData.headingStructure?.totalHeadings ?? 0) >= 3) contentDepth += 8;
    // No thin/promotional padding, proxy: word count + contact signals
    if (contentData.hasContact) contentDepth += 15;
    // External citations referenced
    if (contentData.externalLinks > 0) contentDepth += 15;
    scores.contentDepth = Math.min(100, contentDepth);

    // ── Dimension 2: Schema & Structured Data (weight 20%) ────────────────
    let schemaCoverage = 0;
    if (technicalData.schema.present) {
      schemaCoverage += 25; // JSON-LD present
      if (technicalData.schema.type) schemaCoverage += 20; // type appropriate
      if (technicalData.schema.hasName && technicalData.schema.hasDescription) schemaCoverage += 20;
      if (technicalData.schema.hasSameAs) schemaCoverage += 15;
      if (technicalData.schema.hasFaqSchema) schemaCoverage += 10;
      if (technicalData.schema.hasDateModified) schemaCoverage += 10;
    }
    scores.schemaCoverage = Math.min(100, schemaCoverage);
    scores.schemaStructuredData = scores.schemaCoverage;

    // ── Dimension 3: AI Readability (weight 12%) ──────────────────────────
    // Highest-value signal: direct answer blocks (Q→A within 2 sentences)
    let aiReadability = 0;
    if ((contentData.directAnswerDensity ?? 0) >= 3) aiReadability += 30;
    else if ((contentData.directAnswerDensity ?? 0) >= 1) aiReadability += 15;
    // Concise factual statements extractable without context
    if ((contentData.entitySignals?.length ?? 0) >= 3) aiReadability += 25;
    else if ((contentData.entitySignals?.length ?? 0) >= 1) aiReadability += 12;
    // Low passive filler ratio, proxy: high word count + structured headings
    if (contentData.wordCount >= 500 && (contentData.headingStructure?.totalHeadings ?? 0) >= 3) aiReadability += 20;
    // FAQ-style sections present
    if (technicalData.schema.hasFaqSchema) aiReadability += 15;
    // First paragraph entity definition (about page signal)
    if (contentData.hasAbout) aiReadability += 10;
    scores.aiReadability = Math.min(100, aiReadability);

    // ── Dimension 4: Meta Tags & Open Graph (weight 15%) ──────────────────
    let metadataQuality = 0;
    if (technicalData.meta?.titleLength >= 52 && technicalData.meta?.titleLength <= 58) metadataQuality += 20;
    else if (technicalData.meta?.titleLength > 0) metadataQuality += 10;
    if (technicalData.meta?.descriptionLength >= 155 && technicalData.meta?.descriptionLength <= 160) metadataQuality += 25;
    else if (technicalData.meta?.descriptionLength > 0) metadataQuality += 12;
    if (technicalData.openGraph.present) metadataQuality += 25;
    if (technicalData.canonical.present) metadataQuality += 20;
    if ((contentData.imageAltCoverage ?? 0) >= 0.8) metadataQuality += 10;
    scores.metadataQuality = Math.min(100, metadataQuality);
    scores.metaTagsOpenGraph = scores.metadataQuality;

    // ── Dimension 5: Heading Structure (weight 10%) ───────────────────────
    let headingStructure = 0;
    if (contentData.headingStructure?.h1Count === 1) headingStructure += 30;
    if (contentData.headingStructure?.h1MatchesTitle) headingStructure += 20;
    if ((contentData.headingStructure?.totalHeadings ?? 0) >= 3 && contentData.headingStructure?.noSkippedLevels) headingStructure += 25;
    else if ((contentData.headingStructure?.totalHeadings ?? 0) >= 3) headingStructure += 15;
    if (contentData.headingStructure?.hasSubstantiveKeywords) headingStructure += 15;
    // Heading density ~1 per 200 words
    const headingDensity = contentData.wordCount > 0
      ? ((contentData.headingStructure?.totalHeadings ?? 0) / contentData.wordCount) * 200
      : 0;
    if (headingDensity >= 0.8 && headingDensity <= 1.5) headingStructure += 10;
    scores.headingStructure = Math.min(100, headingStructure);

    // ── Dimension 6: Technical Trust (weight 15%) ─────────────────────────
    let technicalSeo = 0;
    if (discoveryData.robotsTxt) technicalSeo += 25;
    if (discoveryData.sitemap) technicalSeo += 25;
    if (discoveryData.hasLlmsTxt) technicalSeo += 25;
    if (technicalData.canonical?.present) technicalSeo += 15;
    if (technicalData.meta?.titleLength > 0) technicalSeo += 10;
    scores.technicalSeo = Math.min(100, technicalSeo);
    scores.technicalTrust = scores.technicalSeo;

    // ── Dimension 7: Security & Trust (weight 10%) ───────────────────────
    let securityTrust = 0;
    if (technicalData.https?.enforced) securityTrust += 40;
    if (contentData.hasContact) securityTrust += 25;
    if (contentData.hasTrustLinks) securityTrust += 25; // links to about/privacy/terms
    if ((contentData.externalLinks ?? 0) > 2) securityTrust += 10;
    scores.securityTrust = Math.min(100, securityTrust);

    // ── Composite score, canonical 7-dim weights ─────────────────────────
    // Aligned with services/scoringEngine.ts and UI/FAQ published weights.
    let composite =
      scores.schemaCoverage   * 0.20 +  // Schema & Structured Data
      scores.contentDepth     * 0.18 +  // Content Depth
      scores.technicalSeo     * 0.15 +  // Technical Trust
      scores.metadataQuality  * 0.15 +  // Meta Tags & Open Graph
      scores.aiReadability    * 0.12 +  // AI Readability
      scores.headingStructure * 0.10 +  // Heading Structure
      scores.securityTrust    * 0.10;   // Security & Trust

    // Hard-blocker: no schema = cap at 52
    if (scores.schemaCoverage === 0) composite = Math.min(52, composite);

    scores.overall = Math.round(Math.min(100, Math.max(0, composite)));

    // Grade assignment
    if (scores.overall >= 85) { scores.grade = 'A'; scores.gradeTier = 'Elite'; }
    else if (scores.overall >= 70) { scores.grade = 'B'; scores.gradeTier = 'Ready'; }
    else if (scores.overall >= 50) { scores.grade = 'C'; scores.gradeTier = 'Partial'; }
    else if (scores.overall >= 30) { scores.grade = 'D'; scores.gradeTier = 'Blocked'; }
    else { scores.grade = 'F'; scores.gradeTier = 'Invisible'; }

    // ── Legacy alias backfill ─────────────────────────────────────────────
    scores.schemaPresence   = scores.schemaCoverage;
    scores.contentClarity   = scores.contentDepth;
    scores.technicalHygiene = scores.technicalSeo;
    scores.crawlability     = scores.technicalSeo;
    scores.indexability     = scores.metadataQuality;
    scores.entityTrust      = Math.round(
      (scores.schemaCoverage * 0.5) + (scores.contentDepth * 0.3) + (scores.headingStructure * 0.2)
    );

  } catch (error) {
    console.error("Scoring error:", error);
  }

  return scores;
};

export const determineVisibilityStatus = (overallScore: number) => {
  if (overallScore >= 75) return "visible";
  if (overallScore >= 50) return "partially-visible";
  return "invisible";
};

export const generateRisks = (scores: ScoreResult, technicalData: any, contentData: any) => {
  const risks: Array<{
    category: string;
    severity: 'high' | 'medium' | 'low';
    description: string;
    recommendation: string;
  }> = [];

  if (scores.crawlability < 50) {
    risks.push({
      category: "Crawlability",
      severity: "high",
      description: "Poor crawlability may prevent search engines from discovering content",
      recommendation: "Add robots.txt and sitemap.xml files"
    });
  }

  if (!technicalData.https.enforced) {
    risks.push({
      category: "Security",
      severity: "high",
      description: "Site not using HTTPS encryption",
      recommendation: "Implement HTTPS with valid SSL certificate"
    });
  }

  if (contentData.thinContent) {
    risks.push({
      category: "Content Quality",
      severity: "medium",
      description: "Thin content detected (< 300 words)",
      recommendation: "Expand content with valuable, relevant information"
    });
  }

  if (!technicalData.schema.present) {
    risks.push({
      category: "Structured Data",
      severity: "medium",
      description: "No structured data found",
      recommendation: "Implement JSON-LD schema markup for better AI understanding"
    });
  }

  if (contentData.headingStructure.h1Count === 0) {
    risks.push({
      category: "Content Structure",
      severity: "medium",
      description: "No H1 heading found",
      recommendation: "Add a clear H1 heading that describes the page topic"
    });
  }

  if (!contentData.hasContact) {
    risks.push({
      category: "Trust Signals",
      severity: "low",
      description: "No contact information detected",
      recommendation: "Add contact information to build trust"
    });
  }

  return risks;
};

export const generateRecommendations = (scores: ScoreResult, risks: any[]) => {
  const recommendations: Array<{
    category: string;
    priority: 'high' | 'medium';
    action: string;
    impact: string;
  }> = [];

  // Priority recommendations based on lowest scores
  const sortedScores = (Object.entries(scores) as [string, number | string][])
    .filter(([key, val]) => key !== "overall" && key !== "grade" && key !== "gradeTier" && typeof val === "number")
    .map(([key, val]) => [key, val as number] as const)
    .sort(([, a], [, b]) => a - b);

  sortedScores.slice(0, 3).forEach(([category, score]) => {
    if (score < 70) {
      recommendations.push({
        category,
        priority: score < 40 ? "high" : "medium",
        action: `Improve ${category} score (currently ${score}/100)`,
        impact: "Enhancing this area will significantly improve AI search visibility"
      });
    }
  });

  // Add risk-based recommendations
  risks.forEach(risk => {
    if (risk.severity === "high") {
      recommendations.push({
        category: risk.category,
        priority: "high",
        action: risk.recommendation,
        impact: risk.description
      });
    }
  });

  return recommendations;
};

