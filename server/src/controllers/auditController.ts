import * as AuditModel from "../models/Audit.js";
import * as WebsiteModel from "../models/Website.js";
import * as UserModel from "../models/User.js";
import { updateUserById } from "../models/User.js";
import type { Request, Response } from "express";
import { validationResult } from "express-validator";
import { normalizeEvidenceArray } from "../utils/evidence.js";
import { runForensicPipeline } from "../utils/forensicPipeline.js";
import { TIER_LIMITS, uiTierFromCanonical } from "@aivis/shared-types";
import { normalizePublicHttpUrl } from "../lib/urlSafety.js";
import { getPool } from "../services/postgresql.js";
import { loadAccessibleAudit } from "../services/auditAccess.js";

const Audit = AuditModel as any;
const Website = WebsiteModel as any;
const User = UserModel as any;

const toValidDate = (value: unknown) => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
};

const monthsBetween = (a: Date, b: Date) =>
  (a.getFullYear() - b.getFullYear()) * 12 + (a.getMonth() - b.getMonth());

const checkCanonicalUsageLimit = (user: any, action: string) => {
  const tier = uiTierFromCanonical(String(user?.tier || "observer") as any);
  const limits = TIER_LIMITS[tier] || TIER_LIMITS.observer;
  const now = new Date();
  const lastReset = toValidDate(user?.lastResetDate);

  if (!lastReset || monthsBetween(now, lastReset) >= 1) {
    return { allowed: true, resetNeeded: true, limit: limits.scansPerMonth, used: 0 };
  }

  if (action !== "scan") {
    return { allowed: true, resetNeeded: false };
  }

  const used = typeof user?.usageCount === "number" && Number.isFinite(user.usageCount)
    ? user.usageCount
    : 0;

  if (used >= limits.scansPerMonth) {
    return {
      allowed: false,
      resetNeeded: false,
      limit: limits.scansPerMonth,
      used,
      error: "Monthly scan limit reached.",
    };
  }

  return {
    allowed: true,
    resetNeeded: false,
    limit: limits.scansPerMonth,
    used,
  };
};

export const createAudit = async (req: Request, res: Response) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        error: errors.array()[0].msg,
        statusCode: 400
      });
    }

    const { url } = req.body;
    const userId = (req as any).user?.id;

    // SSRF guard, block private/internal IPs before any downstream fetch
    const urlCheck = normalizePublicHttpUrl(url);
    if (!urlCheck.ok) {
      return res.status(400).json({
        success: false,
        error: urlCheck.error || "Invalid or disallowed URL",
        statusCode: 400
      });
    }

    // Enforce usage limits
    const user = await User.findById(userId);
    const usageCheck = checkCanonicalUsageLimit(user, "scan");

    if (!usageCheck.allowed) {
      return res.status(403).json({
        success: false,
        error: usageCheck.error || "Usage limit exceeded",
        statusCode: 403
      });
    }

    // Reset usage count if needed
    if (usageCheck.resetNeeded) {
      await updateUserById(userId, { usage_count: 0, last_reset_date: new Date() } as any);
      user.usageCount = 0;
      user.lastResetDate = new Date();
    }

    let domain;
    try {
      domain = new URL(url).hostname;
    } catch (e) {
      return res.status(400).json({
        success: false,
        error: "Invalid URL format",
        statusCode: 400
      });
    }

    let website = await Website.findOne({ domain, userId });

    if (!website) {
      website = await Website.create({
        url,
        domain,
        userId
      });
    }

    website.lastAuditDate = new Date();
    website.auditCount += 1;
    await website.save();

    // Increment user usage count
    user.usageCount += 1;
    await updateUserById(userId, { usage_count: user.usageCount } as any);

    const audit = await Audit.create({
      websiteId: website._id,
      userId,
      url,
      status: "pending"
    });

    // Run forensic pipeline asynchronously
    setImmediate(async () => {
      try {
        audit.status = "processing";
        await audit.save();

        const startTime = new Date().getTime();
        const pipelineResult = await runForensicPipeline(url);
        const processingTime = new Date().getTime() - startTime;

        if (pipelineResult.success) {
          audit.status = "completed";
          audit.overallScore = pipelineResult.scores.overall;
          audit.categoryScores = pipelineResult.scores;
          audit.visibilityStatus = pipelineResult.visibilityStatus;
          const verificationTimestamp = new Date().toISOString();
          audit.evidence = normalizeEvidenceArray(
            pipelineResult.allEvidence.map(ev => ({
              category: "Forensic Analysis",
              finding: ev.description || "Evidence collected",
              evidence: ev.description || "",
              impact: "medium",
              recommendation: "Review evidence details"
            })),
            {
              auditId: String(audit._id),
              source: 'Forensic Pipeline',
              url,
              verificationTimestamp,
              verifiedBy: 'Forensic Pipeline v1.0',
            }
          );
          audit.risks = pipelineResult.risks;
          audit.recommendations = pipelineResult.recommendations;
          audit.summary = `Forensic analysis completed with overall score of ${pipelineResult.scores.overall}/100. Status: ${pipelineResult.visibilityStatus}.`;
          audit.aiProvider = "Forensic Pipeline v1.0";
          audit.processingTime = processingTime;
        } else {
          audit.status = "failed";
          audit.errorMessage = pipelineResult.errors.join("; ");
        }

        await audit.save();
      } catch (error) {
        console.error("Pipeline execution error:", error);
        audit.status = "failed";
        audit.errorMessage = error instanceof Error ? error.message : String(error);
        await audit.save();
      }
    });

    res.status(201).json({
      success: true,
      data: audit
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const getAudits = async (req: Request, res: Response) => {
  try {
    const userId = (req as any).user?.id;
    const { status, limit = 10, page = 1 } = req.query;

    const query: Record<string, unknown> = { userId };
    if (status) {
      query.status = status;
    }
    const limitValue = Number.parseInt(String(limit), 10) || 10;
    const pageValue = Number.parseInt(String(page), 10) || 1;

    const audits = await Audit.find(query)
      .populate("websiteId", "url domain")
      .sort({ createdAt: -1 })
      .limit(limitValue)
      .skip((pageValue - 1) * limitValue);

    const total = await Audit.countDocuments(query);

    res.json({
      success: true,
      data: {
        audits,
        pagination: {
          total,
          page: pageValue,
          pages: Math.ceil(total / limitValue)
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const getAuditById = async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const userId = typeof (req as any).user?.id === 'string' ? (req as any).user?.id : String((req as any).user?.id ?? '');

    const accessibleAudit = await loadAccessibleAudit(id, userId);
    if (!accessibleAudit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404
      });
    }

    const audit = await Audit.findOne({ _id: id })
      .populate("websiteId", "url domain");

    if (!audit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404
      });
    }

    res.json({
      success: true,
      data: audit
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const updateAuditStatus = async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const userId = typeof (req as any).user?.id === 'string' ? (req as any).user?.id : String((req as any).user?.id ?? '');
    const { status, overallScore, visibilityStatus, evidence, summary, aiProvider, processingTime, errorMessage } = req.body;

    const accessibleAudit = await loadAccessibleAudit(id, userId);
    if (!accessibleAudit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404
      });
    }

    const audit = await Audit.findOne({ _id: id });

    if (!audit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404
      });
    }

    if (status) audit.status = status;
    if (overallScore !== undefined) audit.overallScore = overallScore;
    if (visibilityStatus) audit.visibilityStatus = visibilityStatus;
    if (evidence) {
      const verificationTimestamp = new Date().toISOString();
      // Normalize evidence to ensure structured format
      audit.evidence = normalizeEvidenceArray(evidence, {
        auditId: String(audit._id),
        model: typeof req.body?.model === 'string' ? req.body.model : undefined,
        provider: typeof aiProvider === 'string' ? aiProvider : undefined,
        source: typeof req.body?.source === 'string' ? req.body.source : undefined,
        sourceModel: typeof req.body?.sourceModel === 'string' ? req.body.sourceModel : undefined,
        url: audit.url,
        verificationTimestamp,
        verifiedBy: typeof aiProvider === 'string' ? aiProvider : undefined,
      });
    }
    if (summary) audit.summary = summary;
    if (aiProvider) audit.aiProvider = aiProvider;
    if (processingTime !== undefined) audit.processingTime = processingTime;
    if (errorMessage) audit.errorMessage = errorMessage;

    await audit.save();

    res.json({
      success: true,
      data: audit
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: 'Something went wrong. Please try again.',
      statusCode: 500
    });
  }
};

export const cancelAudit = async (req: Request, res: Response) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const userId = typeof (req as any).user?.id === 'string' ? (req as any).user?.id : String((req as any).user?.id ?? '');
    const pool = getPool();

    const accessibleAudit = await loadAccessibleAudit(id, userId, pool);
    if (!accessibleAudit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404
      });
    }

    const audit = accessibleAudit as Record<string, unknown>;

    // Only allow cancelling pending or processing audits
    if (!['pending', 'processing'].includes(String(audit.status).toLowerCase())) {
      return res.status(400).json({
        success: false,
        error: `Cannot cancel audit with status '${audit.status}'. Only pending or processing audits can be cancelled.`,
        statusCode: 400
      });
    }

    // Mark as cancelled — re-assert access scope to close the SELECT→UPDATE race
    await pool.query(
      `UPDATE audits
          SET status = 'cancelled', updated_at = NOW()
        WHERE id = $1
          AND (
            user_id = $2
            OR EXISTS (
              SELECT 1
                FROM workspace_members wm
               WHERE wm.workspace_id = audits.workspace_id
                 AND wm.user_id = $2
            )
          )`,
      [id, userId]
    );

    res.json({
      success: true,
      message: "Audit cancellation requested",
      auditId: id,
      newStatus: "cancelled"
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: "Failed to cancel audit",
      statusCode: 500
    });
  }
};
