// @ts-nocheck
import { Audit } from "../models/Audit.js";
import type { Request, Response } from "express";
import { analyzeWithFailover } from "../config/aiProviders.js";
import { normalizeEvidenceArray } from "../utils/evidence.js";
import { sendAiError } from "../utils/aiErrorResponse.js";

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

function validateAnalysisData(analysisData: any) {
  if (!analysisData || typeof analysisData !== 'object') {
    throw new Error('AI returned an invalid analysis object.');
  }

  if (!Number.isFinite(analysisData.overallScore) || analysisData.overallScore < 0 || analysisData.overallScore > 100) {
    throw new Error(`AI returned invalid score: ${String(analysisData.overallScore)}`);
  }

  if (!['visible', 'partially-visible', 'invisible'].includes(String(analysisData.visibilityStatus || ''))) {
    throw new Error(`AI returned invalid visibility status: ${String(analysisData.visibilityStatus)}`);
  }

  if (typeof analysisData.summary !== 'string' || !analysisData.summary.trim()) {
    throw new Error('AI returned an empty summary.');
  }

  if (!Array.isArray(analysisData.evidence)) {
    throw new Error('AI returned invalid evidence payload.');
  }
}

export const analyzeWebsite = async (req: Request, res: Response) => {
  try {
    const { auditId } = req.body;
    const userId = req.user.id;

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

    const startTime = Date.now();

    const prompt = `Analyze the following website for AI search visibility: ${audit.url}

  CRITICAL: RETURN ONLY A RAW JSON STRING. NO MARKDOWN. NO CODE FENCES. NO PREAMBLE. NO EXPLANATORY TEXT.

Please provide a comprehensive analysis with the following structure:

1. Overall Visibility Score (0-100)
2. Visibility Status (visible/partially-visible/invisible)
3. Evidence-based findings in these categories:
   - Content Quality & Structure
   - Technical SEO for AI
   - Semantic Markup & Schema
   - Mobile & Performance
   - Authority & Trust Signals

For each finding, provide:
- Category
- Specific finding
- Verifiable evidence
- Impact level (high/medium/low)
- Actionable recommendation

Format your response as JSON with this structure:
{
  "overallScore": number,
  "visibilityStatus": "visible|partially-visible|invisible",
  "summary": "brief summary",
  "evidence": [
    {
      "category": "string",
      "finding": "string",
      "evidence": "string",
      "impact": "high|medium|low",
      "recommendation": "string"
    }
  ]
}`;

    const aiResponse = await analyzeWithFailover(prompt);

    const processingTime = Date.now() - startTime;

    const analysisData = extractAiJsonPayload(aiResponse?.data);
    validateAnalysisData(analysisData);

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
      audit.errorMessage = error.message;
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
