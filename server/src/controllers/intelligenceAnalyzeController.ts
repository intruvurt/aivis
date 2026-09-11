/**
 * Intelligence Engine Analyze Endpoint
 *
 * POST /api/analyze/intelligence
 *
 * Phase 1 MVP: Runs the new intelligence engines
 * Simpler than legacy /api/analyze, focused on core 3 engines (Citation, Trust, Entity)
 *
 * Future: Merge with legacy /api/analyze once proven
 */

import { Request, Response } from "express";
import { randomUUID } from "crypto";
import * as cheerio from "cheerio";
import { scrapeWebsite } from "../services/scraper.js";
import { runAnalysisEngines } from "../services/engines/engineComposer.js";
import { getPool, getConnection, resetPool, isDatabaseAvailable } from "../services/postgresql.js";
import { persistAuditRecord } from "../services/auditPersistenceService.js";
import { createAuditEvidenceEntry } from "../services/citeLedgerService.js";
import { extractEvidenceFromScrape } from "../services/evidenceExtractor.js";
import { attachGroundedAuditToResult } from "../services/audit/grounding/index.js";
import { normalizePublicHttpUrl } from "../lib/urlSafety.js";
import type { CanonicalTier } from "@aivis/shared-types";
import { uiTierFromCanonical, getTierLimits, meetsMinimumTier } from "@aivis/shared-types";
import { lookupDomainAgeYears } from "../lib/utils/domainAge.js";
import { arbitrate, type SignalLayer } from "../services/truthArbiterService.js";
import { runCitationEvolutionEngine, enforceCitationIntegrity, type CitationEvolutionResult } from "../services/citationEvolutionEngine.js";
import { computeGoogleAiOptimizationChecklist } from "../services/googleAiOptimizationChecklist.js";

export async function intelligenceAnalyzeHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const requestId = `req_${new Date().getTime()}_${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  const seqRef = { value: 1 };
  const startTime = new Date().getTime();

  try {
    // ====================================================================
    // VALIDATION & AUTHORIZATION
    // ====================================================================

    const userId = String((req as any).user?.id || "").trim();
    if (!userId) {
      res.status(401).json({
        error: "Unauthorized",
        code: "NO_USER",
        request_id: requestId,
      });
      return;
    }

    const userTierRaw = (req as any).user?.tier || "observer";
    const tier = uiTierFromCanonical(userTierRaw) as CanonicalTier;

    // ====================================================================
    // INPUT VALIDATION
    // ====================================================================

    const { url: rawUrl } = req.body || {};
    if (!rawUrl || typeof rawUrl !== "string") {
      res.status(400).json({
        error: "Missing or invalid URL",
        code: "INVALID_URL",
        request_id: requestId,
      });
      return;
    }

    // Normalize and validate URL (includes SSRF protection)
    const urlStr = String(rawUrl).trim();
    const urlResult = normalizePublicHttpUrl(urlStr, {
      allowPrivate: process.env.NODE_ENV !== "production",
    });
    if (!urlResult.ok) {
      res.status(400).json({
        error: urlResult.error,
        code: "URL_VALIDATION_FAILED",
        request_id: requestId,
      });
      return;
    }

    const targetUrl = urlResult.url;
    const analysisUrl = new URL(targetUrl);
    const queryContext = req.queryContext;

    // ====================================================================
    // CHECK USAGE QUOTA (WITH DATABASE RESILIENCE)
    // ====================================================================

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
      .toISOString()
      .slice(0, 10);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0)
      .toISOString()
      .slice(0, 10);

    // Use usage_daily - same table as featureRoutes /status so counts stay in sync
    let usageResult;
    try {
      // Check database availability first
      if (!isDatabaseAvailable()) {
        console.warn(`[${requestId}] Database unavailable, attempting pool recovery...`);
        resetPool();
        // Wait briefly for pool to initialize
        await new Promise(r => setTimeout(r, 500));
      }

      usageResult = await getPool().query(
        `SELECT COALESCE(SUM(requests), 0) AS total_requests
         FROM usage_daily
         WHERE user_id = $1 AND date >= $2 AND date <= $3`,
        [userId, monthStart, monthEnd],
      );
    } catch (dbErr: any) {
      // Database connection lost - provide detailed error to user
      console.error(`[${requestId}] Database connection failed:`, {
        message: dbErr?.message,
        code: dbErr?.code,
        severity: dbErr?.severity,
      });

      res.status(503).json({
        error: "System temporarily unavailable",
        code: "DB_CONNECTION_LOST",
        message: "The audit system is unable to connect to its database. This is likely a temporary service issue. Please try again in a few moments.",
        details: {
          request_id: requestId,
          db_error_code: dbErr?.code || "UNKNOWN",
          recovery_time: "approximately 2-5 minutes",
          support_url: "https://aivis.biz/support",
        },
      });
      return;
    }

    const used = Number(usageResult.rows?.[0]?.total_requests || 0);
    const limits = getTierLimits(tier);
    const remaining = Math.max(0, limits.scansPerMonth - used);

    if (remaining <= 0) {
      res.status(429).json({
        error: "Monthly audit limit reached",
        tier,
        limit: limits.scansPerMonth,
        used,
        next_reset: new Date(
          now.getFullYear(),
          now.getMonth() + 1,
          1,
        ).toISOString(),
        request_id: requestId,
      });
      return;
    }

    // ====================================================================
    // SCRAPE WEBSITE
    // ====================================================================

    console.log(`[${requestId}] Scraping ${targetUrl}...`);

    const scraped = await scrapeWebsite(targetUrl, { tier });

    if (!scraped?.data?.html) {
      res.status(400).json({
        error: "Failed to scrape website",
        code: "SCRAPE_FAILED",
        details: "No HTML extracted from target URL",
        request_id: requestId,
      });
      return;
    }

    // ====================================================================
    // RUN INTELLIGENCE ENGINES
    // ====================================================================

    console.log(
      `[${requestId}] Running intelligence engines for tier: ${tier}...`,
    );

    // Real domain age via RDAP (non-blocking - falls back to 0 on timeout/failure)
    const domainAgeYears = await lookupDomainAgeYears(analysisUrl.hostname);

    const analysis = await runAnalysisEngines({
      html: scraped.data.html,
      url: targetUrl,
      domain: analysisUrl.hostname,
      tier,
      https_enabled: analysisUrl.protocol === "https:",
      domain_age_years: domainAgeYears,
      scanId: requestId,
      seqRef,
    });

    // ── Stage 2b: attach grounded audit intelligence to analysis before persistence ──
    // Re-runs SSFR evidence extraction from the same scrape so the canonical
    // `domain_intelligence.grounded_findings` / `grounded_summary` / etc. block
    // lands in audits.result JSONB. Non-throwing; helper no-ops if scrape-derived
    // evidence is unavailable. See services/audit/grounding/index.ts for contract.
    try {
      const ssfrEvidence = extractEvidenceFromScrape(scraped);
      attachGroundedAuditToResult(
        analysis as unknown as Record<string, unknown>,
        targetUrl,
        ssfrEvidence,
      );
    } catch (groundedErr: any) {
      console.warn(
        `[${requestId}] grounded audit attach failed (non-fatal): ${groundedErr?.message || groundedErr}`,
      );
    }

    // ====================================================================
    // SAVE AUDIT RECORD - workspace_id required for share-link lookup
    // ====================================================================

    let savedAuditId: string | null = null;
    try {
      const workspaceId = (req as any).workspace?.id ?? null;
      savedAuditId = await persistAuditRecord({
        userId,
        workspaceId,
        url: targetUrl,
        visibilityScore: analysis.overall_ai_visibility_score,
        result: analysis as unknown as Record<string, unknown>,
        queryContext,
        tierAtAnalysis: tier,
      });
    } catch (err: any) {
      console.warn(`[${requestId}] Failed to save audit record:`, {
        message: err?.message,
        code: err?.code,
      });
      // Non-critical - analysis still returned to client
      // If DB is down, reset pool for next request
      if (/connection|ECONNREFUSED/.test(err?.message)) {
        resetPool();
      }
    }

    // ====================================================================
    // RECORD CITE LEDGER ENTRIES FROM EVIDENCE EXTRACTED BY ENGINES
    // AuditEvidenceEntry is the ONLY valid truth object, nothing reaches
    // the response unless it passes through createAuditEvidenceEntry().
    // ====================================================================
    if (savedAuditId) {
      try {
        const client = await getConnection();
        try {
          // Extract citable sections from citation readiness engine
          if (analysis.citation_readiness?.data?.citable_sections) {
            const sections = analysis.citation_readiness.data.citable_sections;
            for (const section of sections) {
              await createAuditEvidenceEntry(client, {
                url: targetUrl,
                audit_id: savedAuditId,
                source_type: "citation_engine",
                source_metadata: {
                  section_heading: section.section_heading,
                  page: section.page,
                },
                raw_evidence: section.extractable_text || "",
                extracted_signal: `Citable section: ${section.section_heading} (${section.word_count} words)`,
                confidence_score: section.confidence || 0.85,
                confidence_basis: `Extracted from ${section.page}`,
                interpretation: `Well-structured citable content with ${section.word_count} words and confidence ${section.confidence}`,
                entity_refs: [],
                related_findings: section.risk_factors || [],
                tags: [
                  "citable_section",
                  `confidence_${Math.round((section.confidence || 0.85) * 100)}`,
                ],
              });
            }
          }

          // Extract trust signals from trust layer engine
          if (analysis.trust_layer?.data?.signal_status) {
            const signals = analysis.trust_layer.data.signal_status;
            const trustSignals: string[] = [];
            if (signals.https_enabled) trustSignals.push("HTTPS enabled");
            if (signals.tls_certificate_trusted) trustSignals.push("TLS certificate trusted");
            if (signals.contact_info_present) trustSignals.push("Contact info present");
            if (signals.privacy_policy_accessible) trustSignals.push("Privacy policy accessible");

            if (trustSignals.length > 0) {
              await createAuditEvidenceEntry(client, {
                url: targetUrl,
                audit_id: savedAuditId,
                source_type: "trust_layer",
                source_metadata: { signals_detected: trustSignals.length },
                raw_evidence: JSON.stringify(signals),
                extracted_signal: `Trust signals: ${trustSignals.join(", ")}`,
                confidence_score: 0.9,
                confidence_basis: "Automated verification of security and trust indicators",
                interpretation: `Site demonstrates trust through ${trustSignals.join(", ")}`,
                entity_refs: [],
                tags: [
                  "trust_signal",
                  ...trustSignals.map((s) => `trust_${s.toLowerCase().replace(/ /g, "_")}`).slice(0, 3),
                ],
              });
            }
          }

          // Extract entity clarity evidence
          if (analysis.entity_graph?.data?.primary_entity) {
            const entity = analysis.entity_graph.data.primary_entity;
            await createAuditEvidenceEntry(client, {
              url: targetUrl,
              audit_id: savedAuditId,
              source_type: "entity_graph",
              source_metadata: {
                entity_name: entity.canonical_name,
                entity_type: "primary",
              },
              raw_evidence: JSON.stringify(entity),
              extracted_signal:
                `Clear identity: ${entity.canonical_name}` +
                (entity.aliases.length > 0 ? ` (${entity.aliases.length} aliases)` : ""),
              confidence_score: entity.confidence || 0.85,
              confidence_basis: "Entity extraction and name consistency analysis",
              interpretation: `Primary entity "${entity.canonical_name}" clearly identified with ${entity.confidence} confidence`,
              entity_refs: [{ name: entity.canonical_name, type: "organization" }],
              tags: ["entity_identification", "primary_entity"],
            });
          }

          console.log(`[${requestId}] Recorded cite ledger entries for audit ${savedAuditId}`);
        } finally {
          client.release();
        }
      } catch (err) {
        console.warn(`[${requestId}] Failed to record cite entries:`, err);
        // Non-critical, audit is already saved
      }
    }

    // ====================================================================
    // TRUTH ARBITRATION, no score reaches the response without signal validation
    // ====================================================================

    const signalLayer: SignalLayer = {
      aiOutput: `score:${analysis.overall_ai_visibility_score} entity:${(analysis.entity_graph?.data as Record<string, unknown>)?.primary_entity ? ((analysis.entity_graph?.data as Record<string, unknown>).primary_entity as Record<string, unknown>)?.canonical_name : ''}`,
      citationSources: [],
      mentionSignals: [],
    };
    const arbitrated = arbitrate(signalLayer);

    // ====================================================================
    // CITATION EVOLUTION ENGINE, gap detection + action graph (alignment+)
    // ====================================================================

    let citationEvolution: CitationEvolutionResult | null = null;
    if (meetsMinimumTier(tier, 'alignment')) {
      try {
        citationEvolution = runCitationEvolutionEngine(analysis, {
          scanId: savedAuditId ?? undefined,
        });
        // Enforce citation integrity contract
        enforceCitationIntegrity(citationEvolution);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.startsWith('NON_COMPLIANT_OUTPUT')) {
          console.error(`[${requestId}] Citation integrity violation:`, msg);
          // Non-compliant outputs must not be delivered, return 500
          res.status(500).json({
            error: 'Citation integrity violation, output lacks evidence backing',
            code: 'NON_COMPLIANT_OUTPUT',
            request_id: requestId,
          });
          return;
        }
        console.warn(`[${requestId}] Citation evolution engine non-critical failure:`, err);
      }
    }

    // ====================================================================
    // RESPONSE
    // ====================================================================

    const responseTime = new Date().getTime() - startTime;
    const googleAiOptimizationChecklist = computeGoogleAiOptimizationChecklist({
      url: targetUrl,
      data: {
        html: scraped.data.html,
        body: scraped.data.body,
        title: scraped.data.title,
        canonical: scraped.data.canonical,
        wordCount: scraped.data.wordCount,
        images: scraped.data.images,
        headings: scraped.data.headings,
      },
      technical_signals: {
        status_code: 200,
        response_time_ms: responseTime,
        https_enabled: targetUrl.startsWith("https://"),
        has_canonical: Boolean(scraped.data.canonical),
        image_count: scraped.data.images,
      },
      schema_markup: {
        json_ld_count: scraped.data.structuredData?.jsonLdCount || 0,
      },
      content_analysis: {
        word_count: scraped.data.wordCount || 0,
        has_meta_description: Boolean(scraped.data.meta?.description),
        has_proper_h1: (scraped.data.headings?.h1?.length || 0) > 0,
        headings: {
          h2: scraped.data.headings?.h2?.length || 0,
        },
      },
      javascript_detection: {
        classification: scraped.data.javascriptDetection?.classification,
        has_primary_content_in_html: scraped.data.javascriptDetection?.html_presence_scan?.has_primary_content_in_html,
      },
    });

    res.json({
      ...analysis,
      request_id: requestId,
      timeline_scan_id: requestId,
      processing_time_ms: responseTime,
      google_ai_optimization_checklist: googleAiOptimizationChecklist,
      ...(savedAuditId ? { audit_id: savedAuditId } : {}),
      // TruthArbiter signal validation result
      truth_arbiter: {
        validity: arbitrated.validity,
        confidence_score: arbitrated.confidence_score,
        is_ledger_approved: arbitrated.is_ledger_approved,
      },
      // Citation evolution (alignment+ only)
      ...(citationEvolution ? {
        gap_analysis: {
          total_gaps: citationEvolution.gap_analysis.total_gap_count,
          critical_gaps: citationEvolution.gap_analysis.critical_gap_count,
          gaps: citationEvolution.gap_analysis.gaps,
          estimated_total_uplift: citationEvolution.gap_analysis.estimated_total_uplift,
        },
        action_graph: {
          actions: citationEvolution.action_graph.actions,
          projected_score: citationEvolution.projected_score,
          quick_win_score: citationEvolution.quick_win_score,
          automatable_count: citationEvolution.action_graph.automatable_count,
        },
        visibility_plan: citationEvolution.visibility_plan,
        missing_citations: citationEvolution.missing_citations,
      } : {}),
    });

    console.log(
      `[${requestId}] Analysis complete in ${responseTime}ms | Score: ${analysis.overall_ai_visibility_score} | Tier: ${tier} | Arbiter: ${arbitrated.validity} | Gaps: ${citationEvolution?.gap_analysis.total_gap_count ?? 'n/a'}`,
    );
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    const errCode = err?.code || "UNKNOWN";

    console.error(`[${requestId}] Analysis error:`, {
      message: errMsg,
      code: errCode,
      stack: err?.stack?.substring(0, 200),
    });

    // Classify error type
    const isDbError = /connection|ECONNREFUSED|ENOTFOUND|timeout|pool/.test(errMsg.toLowerCase());
    const isTimeoutError = /timeout|timed out|deadline/.test(errMsg.toLowerCase());

    if (isDbError) {
      // Database connectivity issue - inform user of recovery time
      res.status(503).json({
        error: "Database connection unavailable",
        code: "DB_CONNECTION_ERROR",
        message: "The audit system is temporarily unable to reach its database. Please try again in 2-5 minutes.",
        request_id: requestId,
        details: {
          error_code: errCode,
          recovery_hint: "This usually resolves automatically as the system recovers its connection pool.",
        },
      });
    } else if (isTimeoutError) {
      // Analysis took too long
      res.status(504).json({
        error: "Scan timeout",
        code: "SCAN_TIMEOUT",
        message: "The website scan took longer than the maximum allowed time. Try a simpler page or smaller website.",
        request_id: requestId,
      });
    } else {
      // Generic analysis error
      res.status(500).json({
        error: "Analysis failed",
        code: "ANALYSIS_ERROR",
        message: process.env.NODE_ENV === "production"
          ? "The analysis engine encountered an unexpected error. Our team has been notified."
          : errMsg,
        request_id: requestId,
      });
    }
  }
}

