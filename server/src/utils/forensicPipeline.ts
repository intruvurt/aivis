import { validateAndNormalizeUrl } from "./urlValidator.js";
import { performDiscovery, performCrawl } from "./webCrawler.js";
import { extractContent } from "./contentExtractor.js";
import { performTechnicalChecks } from "./technicalChecker.js";
import { analyzeContentClarity } from "./contentAnalyzer.js";
import { calculateScores, determineVisibilityStatus } from "./scoringEngine.js";
import { generateRisks, generateRecommendations } from "../lib/utils/forensicRiskEngine.js";
import type { LegacyScoreResult } from "../lib/utils/scoringRecommendations.js";
import { buildEvidence } from "./evidence.js";

/**
 * Main Forensic Web Analysis Pipeline
 * Orchestrates all 8 stages and produces comprehensive audit report
 */
export const runForensicPipeline = async (inputUrl: string) => {
  const pipelineResult: {
    success: boolean;
    stages: Record<string, any>;
    allEvidence: any[];
    scores: LegacyScoreResult | Record<string, number>;
    risks: any[];
    recommendations: any[];
    errors: any[];
    visibilityStatus?: string;
  } = {
    success: false,
    stages: {},
    allEvidence: [],
    scores: {},
    risks: [],
    recommendations: [],
    errors: []
  };

  try {
    // Stage 1: Input Normalization
    console.log("Stage 1: Input Normalization");
    const stage1 = validateAndNormalizeUrl(inputUrl);
    pipelineResult.stages.inputNormalization = stage1;
    pipelineResult.allEvidence.push(...stage1.evidence);

    if (!stage1.valid) {
      pipelineResult.errors.push(...stage1.errors);
      return pipelineResult;
    }

    const normalizedUrl = stage1.normalizedUrl;
    if (!normalizedUrl) {
      pipelineResult.errors.push('Normalized URL is unavailable');
      return pipelineResult;
    }

    // Stage 2: Discovery
    console.log("Stage 2: Discovery");
    const stage2 = await performDiscovery(normalizedUrl);
    pipelineResult.stages.discovery = stage2;
    pipelineResult.allEvidence.push(...stage2.evidence);

    // Stage 3: Crawl
    console.log("Stage 3: Crawl");
    const stage3 = await performCrawl(normalizedUrl);
    pipelineResult.stages.crawl = stage3;
    pipelineResult.allEvidence.push(...stage3.evidence);

    if (!stage3.crawlData.content) {
      pipelineResult.errors.push("Failed to fetch page content");
      pipelineResult.allEvidence.push(buildEvidence({
        proof: null,
        source: normalizedUrl,
        description: "Pipeline halted: Unable to retrieve page content"
      }));
      return pipelineResult;
    }

    // Stage 4: Extraction
    console.log("Stage 4: Extraction");
    const stage4 = extractContent(stage3.crawlData.content, normalizedUrl);
    pipelineResult.stages.extraction = stage4;
    pipelineResult.allEvidence.push(...stage4.evidence);

    // Stage 5: Technical Checks
    console.log("Stage 5: Technical Checks");
    const stage5 = performTechnicalChecks(stage3.crawlData, stage4.extractedData, normalizedUrl);
    pipelineResult.stages.technicalChecks = stage5;
    pipelineResult.allEvidence.push(...stage5.evidence);

    // Stage 6: Content Clarity
    console.log("Stage 6: Content Clarity");
    const stage6 = analyzeContentClarity(stage4.extractedData, normalizedUrl);
    pipelineResult.stages.contentClarity = stage6;
    pipelineResult.allEvidence.push(...stage6.evidence);

    // Stage 7: AI visibility readiness (rule-based; no model inference)
    console.log("Stage 7: Rule-Based AI Visibility Readiness Assessment");
    pipelineResult.allEvidence.push(buildEvidence({
      proof: "AI visibility readiness assessed from deterministic page signals only",
      source: normalizedUrl,
      verifiedBy: "Forensic Pipeline",
      description: "AI readability score calculated from heading structure, answer-first statements, word count, FAQ coverage, and schema presence without calling an LLM"
    }));

    // Stage 8: Scoring
    console.log("Stage 8: Scoring & Risk Analysis");
    const computed = calculateScores(
      pipelineResult.allEvidence as any[],
      stage2.discoveryData,
      stage5.technicalData,
      stage6.contentData,
    );

    // `calculateScores` may return the legacy-shaped object or a canonical
    // `ScoreResult`. Normalize access via `.overall` for safety below.
    pipelineResult.scores = computed as any;

    const overallScore = (computed as any)?.overall ?? (computed as any)?.overall_score ?? 0;

    pipelineResult.visibilityStatus = determineVisibilityStatus(overallScore as number);

    pipelineResult.risks = generateRisks(pipelineResult.scores, stage5.technicalData, stage6.contentData);

    // normalized above
    pipelineResult.recommendations = generateRecommendations(pipelineResult.scores, pipelineResult.risks);

    pipelineResult.success = true;

  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Pipeline error:", error);
    pipelineResult.errors.push(`Pipeline execution error: ${message}`);
    pipelineResult.allEvidence.push(buildEvidence({
      proof: null,
      source: inputUrl,
      description: `Fatal pipeline error: ${message}`
    }));
  }

  return pipelineResult;
};
