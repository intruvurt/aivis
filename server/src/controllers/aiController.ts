import * as AuditModel from "../models/Audit.js";
import type { Request, Response } from "express";
import { analyzeWithFailover } from "../config/aiProviders.js";
import { normalizeEvidenceArray } from "../utils/evidence.js";
import { sendAiError } from "../utils/aiErrorResponse.js";
import { validateAuditResponseStrict } from "../services/auditResponseValidator.js";

const Audit = AuditModel as any;

function extractAiJsonPayload(rawData: unknown) {
  const responseText = typeof rawData === 'string' ? rawData.trim() : '';

  if (!responseText) {
    throw new Error('AI provider returned empty data. Pipeline aborted.');
  }

  const jsonMatch = responseText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error(`AI returned non-JSON data. Pipeline aborted. Payload preview: ${responseText.slice(0, 300)}`);
  }

  try {
    return JSON.parse(jsonMatch[0]);
  } catch (parseError: any) {
    console.error('AI Response Content:', responseText);
    throw new Error(`AI returned malformed JSON. Pipeline aborted. ${parseError?.message || ''}`.trim());
  }
}

function legacyVisibilityStatusFromScore(score: number): 'visible' | 'partially-visible' | 'invisible' {
  if (score >= 70) return 'visible';
  if (score >= 40) return 'partially-visible';
  return 'invisible';
}

function mapValidatedAuditToLegacyShape(validatedResponse: any) {
  const score = Number(validatedResponse?.visibility_score || 0);
  const boundedScore = Math.max(0, Math.min(100, Math.round(score)));
  const summaryText = String(
    validatedResponse?.summary ||
    validatedResponse?.cite_ledger?.verdict ||
    'Audit completed with validated 7-dimension cite ledger output.'
  ).trim();

  const dimensions = Array.isArray(validatedResponse?.cite_ledger?.dimensions)
    ? validatedResponse.cite_ledger.dimensions
    : [];

  const evidence = dimensions.map((dim: any) => ({
    category: String(dim?.name || 'Unknown Dimension'),
    finding: `Dimension score ${Number(dim?.score ?? 0)}/100 at weight ${Number(dim?.weight ?? 0)}`,
    evidence: Array.isArray(dim?.evidence) ? dim.evidence.join(' | ') : '',
    impact: Number(dim?.score ?? 0) >= 70 ? 'low' : Number(dim?.score ?? 0) >= 40 ? 'medium' : 'high',
    recommendation: Array.isArray(dim?.issues) && dim.issues.length > 0
      ? String(dim.issues[0])
      : 'Improve this dimension using evidence-backed corrective actions.',
  }));

  return {
    overallScore: boundedScore,
    visibilityStatus: legacyVisibilityStatusFromScore(boundedScore),
    summary: summaryText,
    evidence,
  };
}

export const analyzeWebsite = async (req: Request, res: Response) => {
  try {
    const { auditId } = req.body;
    const userId = (req as any).user?.id;

    const audit = await Audit.findOne({ _id: auditId, userId });

    if (!audit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404
      });
    }

    audit.status = "processing";
    await audit.save();

    const startTime = new Date().getTime();

    const prompt = `Analyze the following website for AI search visibility: ${audit.url}

  CRITICAL: RETURN ONLY A RAW JSON STRING. NO MARKDOWN. NO CODE FENCES. NO PREAMBLE. NO EXPLANATORY TEXT.

Return JSON with this strict schema (all fields required):
{
  "url": "${audit.url}",
  "visibility_score": <0-100 integer>,
  "summary": "2-3 sentences grounded in page evidence",
  "cite_ledger": {
    "cite_ledger_score": <must equal visibility_score>,
    "data_confidence": "high|medium|low",
    "dimensions": [
      {
        "name": "Schema & Structured Data",
        "weight": 20,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      },
      {
        "name": "Content Depth",
        "weight": 18,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      },
      {
        "name": "Technical Trust",
        "weight": 15,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      },
      {
        "name": "Meta Tags & Open Graph",
        "weight": 15,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      },
      {
        "name": "AI Readability",
        "weight": 12,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      },
      {
        "name": "Heading Structure",
        "weight": 10,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      },
      {
        "name": "Security & Trust",
        "weight": 10,
        "score": <0-100>,
        "evidence": ["..."],
        "issues": ["..."]
      }
    ],
    "brag_entries": [],
    "hard_blockers": [],
    "verdict": "max 3 sentences",
    "top_fixes": [],
    "citation_probability": {
      "score": <0-100>,
      "confidence": "low|medium|high",
      "reasoning": "1-2 sentences"
    }
  }
}

Do NOT output legacy labels like "Technical SEO" or "Metadata Quality".
Do NOT return fewer or more than 7 dimensions.
Do NOT change canonical weights.`;

    const aiResponse = await analyzeWithFailover(prompt);

    const processingTime = new Date().getTime() - startTime;

    const parsedPayload = extractAiJsonPayload(aiResponse?.data);
    const validatedResponse = validateAuditResponseStrict(parsedPayload);
    const analysisData = mapValidatedAuditToLegacyShape(validatedResponse);

    const verificationTimestamp = new Date().toISOString();

    // Normalize evidence array to include structured evidence objects
    const normalizedEvidence = normalizeEvidenceArray(analysisData.evidence || [], {
      auditId: String(audit._id),
      provider: typeof aiResponse?.provider === 'string' ? aiResponse.provider : undefined,
      model: typeof aiResponse?.model === 'string' ? aiResponse.model : undefined,
      source: 'AI Analysis',
      url: audit.url,
      verificationTimestamp,
    });

    audit.status = "completed";
    audit.overallScore = analysisData.overallScore;
    audit.visibilityStatus = analysisData.visibilityStatus;
    audit.summary = analysisData.summary;
    audit.evidence = normalizedEvidence;
    audit.aiProvider = aiResponse.provider;
    audit.processingTime = processingTime;

    await audit.save();

    res.json({
      success: true,
      data: audit
    });
  } catch (error) {
    const audit = await Audit.findById(req.body.auditId);
    if (audit) {
      audit.status = "failed";
      audit.errorMessage = error instanceof Error ? error.message : String(error);
      await audit.save();
    }

    return sendAiError(
      res,
      error,
      'Analysis failed. Please try again.',
      'AI_ANALYZE_FAILED',
      { success: false, statusCode: 500 }
    );
  }
};
