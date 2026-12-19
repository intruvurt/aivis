import express from "express";
import jwt from "jsonwebtoken";
import { authRequired } from "../middleware/authRequired.js";
import enforceFeature from "../middleware/usageEnforcement.js";
import { loadAccessibleAudit } from "../services/auditAccess.js";
import { buildZip, type ZipEntry } from "../utils/zipStore.js";

const router = express.Router();

const SHARE_TTL_DAYS = 30;

// ── Canonical audit payload type ─────────────────────────────────────────────────────────────────────────────────

export interface CanonicalAuditPayload {
  auditId: string;
  url: string;
  analyzed_at: string | Date | null;
  visibility_score: number | null;
  scores: Record<string, number>;
  /** Share of applicable scoring weight that was actually evaluated (null when unknown). */
  scoring_coverage?: { coverage_pct: number; unverified_dimensions?: string[] } | null;
  snapshot: unknown;
  result: unknown;
}

/**
 * One human-readable line that says how much of the score was evaluated.
 * Returns null when the audit predates coverage tracking, so old exports stay unchanged.
 */
export function scoringCoverageText(payload: CanonicalAuditPayload): string | null {
  const c = payload.scoring_coverage;
  if (!c || typeof c.coverage_pct !== "number") return null;
  const unverified = c.unverified_dimensions ?? [];
  const tail = unverified.length > 0 ? `; not evaluated: ${unverified.join(", ")}` : "";
  return `${Math.round(c.coverage_pct)}% of applicable scoring weight evaluated${tail}`;
}

/**
 * Migration shim: normalises legacy scan formats into the canonical shape.
 * Used when historical records lack the standard field structure.
 */
export function migrateLegacyPayload(raw: Record<string, unknown>): CanonicalAuditPayload {
  const nested = (raw.analysisResult as Record<string, unknown> | null | undefined) ?? {};
  return {
    auditId: String(raw.id ?? raw.scanId ?? raw._id ?? ''),
    url: String(raw.domain ?? raw.targetUrl ?? raw.url ?? ''),
    analyzed_at: (raw.analyzed_at as string | Date | null) ?? null,
    visibility_score: (raw.visibility_score as number | null) ?? (raw.overallScore as number | null) ?? null,
    scores: (raw.scores ?? nested.scores ?? {}) as Record<string, number>,
    scoring_coverage: (raw.scoring_coverage ?? null) as CanonicalAuditPayload["scoring_coverage"],
    snapshot: raw.snapshot ?? raw.reportSnapshot ?? null,
    result: raw.result ?? raw.analysis ?? raw.payload ?? null,
  };
}

/**
 * NOTE ON PDF EXPORT
 * You do NOT have a server-side PDF generator dependency wired here (puppeteer/pdfkit).
 * Instead of pretending it exists, this route now returns a stable response that lets
 * the client export PDF reliably using html2canvas + jspdf (already in your client deps)
 * by fetching the HTML endpoint below.
 */

function normalizeError(err: unknown): string {
  if (!err) return "Unknown error";
  if (err instanceof Error) return err.message;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

function getShareSecret() {
  // Prefer a dedicated secret, fall back to your normal JWT secret
  return (
    process.env.SHARE_TOKEN_SECRET ||
    process.env.JWT_SECRET ||
    process.env.AUTH_JWT_SECRET ||
    ""
  );
}

function getPublicAppBaseUrl(req: any): string {
  // This should be your FRONTEND URL (where /shared/:token lives)
  // Example: https://app.yourdomain.com
  const envUrl =
    process.env.PUBLIC_APP_URL ||
    process.env.APP_PUBLIC_URL ||
    process.env.VITE_PUBLIC_APP_URL;

  if (envUrl && typeof envUrl === "string") return envUrl.replace(/\/+$/, "");

  // Fallback to request origin if you didn't set env var
  const origin = req.get("origin") || `${req.protocol}://${req.get("host")}`;
  return origin.replace(/\/+$/, "");
}

function getPublicApiBaseUrl(req: any): string {
  // This should be your API base (where this router is mounted)
  // Example: https://api.yourdomain.com
  const envUrl = process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL;
  if (envUrl && typeof envUrl === "string") return envUrl.replace(/\/+$/, "");

  const origin = `${req.protocol}://${req.get("host")}`;
  return origin.replace(/\/+$/, "");
}

function safeAuditPayload(auditDoc: any): CanonicalAuditPayload {
  // Don’t leak internal fields blindly.
  // Prefer commonly-used fields, but fall back safely if your schema differs.
  const a = auditDoc?.toObject ? auditDoc.toObject() : auditDoc;

  const result =
    a?.result ||
    a?.analysis ||
    a?.analysisResult ||
    a?.data ||
    a?.payload ||
    null;

  // If you already store a snapshot, prefer it for universal share/export
  const snapshot = a?.report_snapshot || a?.snapshot || a?.reportSnapshot || null;

  return {
    auditId: String(a?._id || a?.id || ""),
    url: a?.url || result?.url || "",
    analyzed_at: a?.analyzed_at || result?.analyzed_at || a?.createdAt || null,
    visibility_score:
      result?.visibility_score ??
      result?.overallScore ??
      a?.visibility_score ??
      a?.overallScore ??
      null,
    scores: (result?.scores ?? a?.scores ?? {}) as Record<string, number>,
    scoring_coverage: (result?.scoring_coverage ?? a?.scoring_coverage ?? null) as CanonicalAuditPayload["scoring_coverage"],
    // Keep the best available body while still allowing UI rendering.
    snapshot,
    result,
  };
}

/**
 * POST /export/pdf/:auditId
 * Returns stable info for client-side PDF export.
 * Client should:
 * - call GET /export/html/:auditId
 * - render HTML in a hidden container
 * - use html2canvas + jsPDF to generate the PDF
 */
router.post(
  "/pdf/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';

      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) {
        return res.status(404).json({
          success: false,
          error: "Audit not found",
          statusCode: 404,
        });
      }

      const apiBase = getPublicApiBaseUrl(req);

      return res.json({
        success: true,
        message:
          "PDF export is generated client-side. Fetch the HTML endpoint and render it to PDF using html2canvas + jsPDF.",
        data: {
          auditId,
          format: "pdf",
          htmlUrl: `${apiBase}/export/html/${auditId}`,
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: normalizeError(error),
        statusCode: 500,
      });
    }
  }
);

/**
 * GET /export/html/:auditId
 * Authenticated HTML view used for client-side PDF export.
 */
router.get(
  "/html/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';

      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) {
        return res.status(404).send("Audit not found");
      }

      const payload = safeAuditPayload(audit);

      // Minimal, universal HTML. Your React app can also render a nicer version,
      // but this keeps PDF exports consistent even if UI changes.
      const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>AI Visibility Report</title>
  <style>
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; padding: 24px; }
    h1 { font-size: 20px; margin: 0 0 8px; }
    .meta { color: #444; font-size: 12px; margin-bottom: 16px; }
    .box { border: 1px solid #ddd; border-radius: 10px; padding: 14px; margin: 12px 0; }
    pre { white-space: pre-wrap; word-break: break-word; font-size: 12px; }
  </style>
</head>
<body>
  <h1>AI Visibility Report</h1>
  <div class="meta">
    <div><strong>URL:</strong> ${String(payload.url || "").replaceAll("<", "&lt;")}</div>
    <div><strong>Analyzed:</strong> ${payload.analyzed_at ? String(payload.analyzed_at) : "-"}</div>
    <div><strong>Score:</strong> ${payload.visibility_score ?? "-"}</div>
    ${scoringCoverageText(payload) ? `<div><strong>Scoring coverage:</strong> ${scoringCoverageText(payload)!.replaceAll("<", "&lt;")}</div>` : ""}
  </div>

  ${payload.snapshot
          ? `<div class="box"><strong>Snapshot</strong><pre>${String(
            JSON.stringify(payload.snapshot, null, 2)
          ).replaceAll("<", "&lt;")}</pre></div>`
          : ""
        }

  ${payload.result
          ? `<div class="box"><strong>Result</strong><pre>${String(
            JSON.stringify(payload.result, null, 2)
          ).replaceAll("<", "&lt;")}</pre></div>`
          : `<div class="box"><strong>Result</strong><pre>No result payload found on this audit record.</pre></div>`
        }
</body>
</html>`;

      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.status(200).send(html);
    } catch (error) {
      return res.status(500).send(normalizeError(error));
    }
  }
);

/**
 * GET /export/json/:auditId
 * Download a universal JSON payload (keeps context).
 */
router.get(
  "/json/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';

      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) {
        return res.status(404).json({
          success: false,
          error: "Audit not found",
          statusCode: 404,
        });
      }

      const payload = safeAuditPayload(audit);

      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="audit-${auditId}.json"`
      );
      return res.status(200).send(JSON.stringify({ success: true, data: payload }, null, 2));
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: normalizeError(error),
        statusCode: 500,
      });
    }
  }
);

/**
 * GET /export/csv/:auditId?kind=recommendations|evidence
 * Lightweight CSV exports that won’t break if your schema changes.
 */
router.get(
  "/csv/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';
      const kind = String(req.query.kind || "recommendations").toLowerCase();

      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) {
        return res.status(404).json({
          success: false,
          error: "Audit not found",
          statusCode: 404,
        });
      }

      const payload = safeAuditPayload(audit);
      const result: any = payload.result || {};
      const snapshot: any = payload.snapshot || {};

      let rows: string[][] = [];
      let header: string[] = [];

      if (kind === "evidence") {
        const evidence =
          snapshot?.evidence ||
          result?.evidence ||
          result?.evidence_objects ||
          [];

        header = ["id", "title", "source_url", "excerpt", "retrieved_at"];
        rows = Array.isArray(evidence)
          ? evidence.map((e) => [
            e?.id ?? "",
            e?.title ?? "",
            e?.sourceUrl ?? e?.source_url ?? "",
            e?.excerpt ?? "",
            e?.retrievedAt ?? e?.retrieved_at ?? "",
          ])
          : [];
      } else {
        const recs =
          snapshot?.findings ||
          result?.recommendations ||
          result?.criticalFixes ||
          result?.quickWins ||
          [];

        // Normalize to a list of strings or objects
        header = ["item", "category", "severity", "why", "recommendation"];
        rows = Array.isArray(recs)
          ? recs.map((r) => {
            if (typeof r === "string") return [r, "", "", "", ""];
            return [
              r?.claim ?? r?.item ?? r?.finding ?? "",
              r?.category ?? "",
              r?.severity ?? r?.status ?? "",
              r?.whyItMatters ?? r?.why ?? "",
              r?.recommendation ?? r?.fix ?? "",
            ];
          })
          : [];
      }

      const escape = (v: unknown) => {
        const s = String(v ?? "");
        if (s.includes('"') || s.includes(",") || s.includes("\n")) {
          return `"${s.replaceAll('"', '""')}"`;
        }
        return s;
      };

      const csv =
        [header.map(escape).join(",")]
          .concat(rows.map((r) => r.map(escape).join(",")))
          .join("\n") + "\n";

      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="audit-${auditId}-${kind}.csv"`
      );
      return res.status(200).send(csv);
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: normalizeError(error),
        statusCode: 500,
      });
    }
  }
);

// ── Markdown / RTF / ZIP bundle exports ──────────────────────────────────────

type FindingLike = {
  claim?: string; item?: string; finding?: string; title?: string;
  category?: string; severity?: string; status?: string;
  whyItMatters?: string; why?: string; recommendation?: string; fix?: string;
  evidenceId?: string; evidence_id?: string;
};

function extractFindings(payload: CanonicalAuditPayload): FindingLike[] {
  const result: any = payload.result || {};
  const snapshot: any = payload.snapshot || {};
  const list = snapshot?.findings || result?.recommendations || result?.criticalFixes || result?.quickWins || [];
  return Array.isArray(list)
    ? list.map((r: unknown) => (typeof r === "string" ? { claim: r } : (r as FindingLike)))
    : [];
}

function buildMarkdownReport(payload: CanonicalAuditPayload): string {
  const findings = extractFindings(payload);
  const lines: string[] = [
    `# AI Visibility Audit Report`,
    ``,
    `| | |`,
    `|---|---|`,
    `| **URL** | ${payload.url || "-"} |`,
    `| **Analyzed** | ${payload.analyzed_at ? String(payload.analyzed_at) : "-"} |`,
    `| **Visibility score** | ${payload.visibility_score ?? "-"} |`,
    ...(scoringCoverageText(payload) ? [`| **Scoring coverage** | ${scoringCoverageText(payload)} |`] : []),
    `| **Audit ID** | ${payload.auditId} |`,
    ``,
  ];

  const scores = payload.scores || {};
  const scoreKeys = Object.keys(scores);
  if (scoreKeys.length > 0) {
    lines.push(`## Dimension Scores`, ``, `| Dimension | Score |`, `|---|---|`);
    for (const k of scoreKeys) lines.push(`| ${k} | ${scores[k]} |`);
    lines.push(``);
  }

  if (findings.length > 0) {
    lines.push(`## Findings (${findings.length})`, ``);
    findings.forEach((f, i) => {
      lines.push(`### ${i + 1}. ${f.claim || f.item || f.finding || f.title || "Finding"}`);
      if (f.severity || f.status) lines.push(`**Severity:** ${f.severity || f.status}`);
      if (f.category) lines.push(`**Category:** ${f.category}`);
      if (f.whyItMatters || f.why) lines.push(``, `${f.whyItMatters || f.why}`);
      if (f.recommendation || f.fix) lines.push(``, `**Fix:** ${f.recommendation || f.fix}`);
      const evId = f.evidenceId || f.evidence_id;
      if (evId) lines.push(``, `Evidence ID: \`${evId}\``);
      lines.push(``);
    });
  }

  lines.push(`---`, ``, `Generated by AiVIS Cite Ledger — https://aivis.biz`, ``);
  return lines.join("\n");
}

function rtfEscape(s: string): string {
  return s.replace(/[\\{}]/g, (c) => `\\${c}`).replace(/[^\x20-\x7e\r\n]/g, (c) => `\\u${c.charCodeAt(0)}?`);
}

function buildRtfReport(payload: CanonicalAuditPayload): string {
  const findings = extractFindings(payload);
  const parts: string[] = [
    `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Segoe UI;}}`,
    `{\\b\\fs32 AI Visibility Audit Report}\\par\\par`,
    `{\\b URL:} ${rtfEscape(payload.url || "-")}\\par`,
    `{\\b Analyzed:} ${rtfEscape(payload.analyzed_at ? String(payload.analyzed_at) : "-")}\\par`,
    `{\\b Visibility score:} ${payload.visibility_score ?? "-"}\\par`,
    ...(scoringCoverageText(payload) ? [`{\\b Scoring coverage:} ${rtfEscape(scoringCoverageText(payload)!)}\\par`] : []),
    `\\par`,
  ];
  const scores = payload.scores || {};
  if (Object.keys(scores).length > 0) {
    parts.push(`{\\b\\fs26 Dimension Scores}\\par`);
    for (const [k, v] of Object.entries(scores)) parts.push(`${rtfEscape(k)}: ${v}\\par`);
    parts.push(`\\par`);
  }
  if (findings.length > 0) {
    parts.push(`{\\b\\fs26 Findings (${findings.length})}\\par\\par`);
    findings.forEach((f, i) => {
      parts.push(`{\\b ${i + 1}. ${rtfEscape(f.claim || f.item || f.finding || f.title || "Finding")}}\\par`);
      if (f.severity || f.status) parts.push(`Severity: ${rtfEscape(String(f.severity || f.status))}\\par`);
      if (f.whyItMatters || f.why) parts.push(`${rtfEscape(String(f.whyItMatters || f.why))}\\par`);
      if (f.recommendation || f.fix) parts.push(`{\\b Fix:} ${rtfEscape(String(f.recommendation || f.fix))}\\par`);
      parts.push(`\\par`);
    });
  }
  parts.push(`Generated by AiVIS Cite Ledger \\endash  https://aivis.biz`, `}`);
  return parts.join("\n");
}

/**
 * GET /export/markdown/:auditId — clean, citation-native markdown report.
 */
router.get(
  "/markdown/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';
      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) return res.status(404).json({ success: false, error: "Audit not found", statusCode: 404 });

      const md = buildMarkdownReport(safeAuditPayload(audit));
      res.setHeader("Content-Type", "text/markdown; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="audit-${auditId}.md"`);
      return res.status(200).send(md);
    } catch (error) {
      return res.status(500).json({ success: false, error: normalizeError(error), statusCode: 500 });
    }
  },
);

/**
 * GET /export/rtf/:auditId — rich text report (opens in Word, Google Docs, WordPad).
 */
router.get(
  "/rtf/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';
      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) return res.status(404).json({ success: false, error: "Audit not found", statusCode: 404 });

      const rtf = buildRtfReport(safeAuditPayload(audit));
      res.setHeader("Content-Type", "application/rtf");
      res.setHeader("Content-Disposition", `attachment; filename="audit-${auditId}.rtf"`);
      return res.status(200).send(rtf);
    } catch (error) {
      return res.status(500).json({ success: false, error: normalizeError(error), statusCode: 500 });
    }
  },
);

const SNAPSHOT_FETCH_TIMEOUT_MS = 15_000;
const SNAPSHOT_MAX_BYTES = 2_000_000; // 2 MB cap on raw page snapshot

/**
 * GET /export/bundle/:auditId — ZIP with the full audit stack:
 * report.md, audit.json, findings.csv, evidence.csv, and a live raw HTML
 * snapshot of the target URL (page-snapshot.html) fetched at export time so
 * the bundle contains the actual code-level source the audit evaluated.
 */
router.get(
  "/bundle/:auditId",
  authRequired,
  enforceFeature("export"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';
      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) return res.status(404).json({ success: false, error: "Audit not found", statusCode: 404 });

      const payload = safeAuditPayload(audit);
      const findings = extractFindings(payload);
      const snapshot: any = payload.snapshot || {};
      const result: any = payload.result || {};

      const csvEscape = (v: unknown) => {
        const s = String(v ?? "");
        return s.includes('"') || s.includes(",") || s.includes("\n") ? `"${s.replaceAll('"', '""')}"` : s;
      };
      const findingsCsv = [
        ["item", "category", "severity", "why", "recommendation"].join(","),
        ...findings.map((f) => [
          f.claim || f.item || f.finding || f.title || "",
          f.category || "",
          f.severity || f.status || "",
          f.whyItMatters || f.why || "",
          f.recommendation || f.fix || "",
        ].map(csvEscape).join(",")),
      ].join("\n") + "\n";

      const evidence = snapshot?.evidence || result?.evidence || result?.evidence_objects || [];
      const evidenceCsv = [
        ["id", "title", "source_url", "excerpt", "retrieved_at"].join(","),
        ...(Array.isArray(evidence) ? evidence : []).map((e: any) => [
          e?.id ?? "", e?.title ?? "", e?.sourceUrl ?? e?.source_url ?? "",
          e?.excerpt ?? "", e?.retrievedAt ?? e?.retrieved_at ?? "",
        ].map(csvEscape).join(",")),
      ].join("\n") + "\n";

      // Live raw page snapshot — the actual code-level source of the target URL.
      let pageSnapshot = "";
      let snapshotNote = "";
      const targetUrl = payload.url && /^https?:\/\//.test(payload.url) ? payload.url : (payload.url ? `https://${payload.url}` : "");
      if (targetUrl) {
        try {
          const resp = await fetch(targetUrl, {
            redirect: "follow",
            signal: AbortSignal.timeout(SNAPSHOT_FETCH_TIMEOUT_MS),
            headers: { "User-Agent": "AiVIS-Export/1.0 (+https://aivis.biz)" },
          });
          const text = await resp.text();
          pageSnapshot = text.slice(0, SNAPSHOT_MAX_BYTES);
          snapshotNote = `Fetched live at export time: ${new Date().toISOString()} (HTTP ${resp.status}${text.length > SNAPSHOT_MAX_BYTES ? ", truncated to 2 MB" : ""})`;
        } catch (fetchErr) {
          snapshotNote = `Live fetch failed at export time: ${normalizeError(fetchErr)}`;
        }
      } else {
        snapshotNote = "No target URL on this audit record.";
      }

      const readme = [
        `AiVIS Cite Ledger — Audit Export Bundle`,
        `========================================`,
        ``,
        `Audit ID:  ${payload.auditId}`,
        `URL:       ${payload.url || "-"}`,
        `Analyzed:  ${payload.analyzed_at ? String(payload.analyzed_at) : "-"}`,
        `Score:     ${payload.visibility_score ?? "-"}`,
        ...(scoringCoverageText(payload) ? [`Coverage:  ${scoringCoverageText(payload)}`] : []),
        ``,
        `Contents:`,
        `  report.md            Human-readable audit report (markdown)`,
        `  audit.json           Full canonical audit payload`,
        `  findings.csv         Findings table`,
        `  evidence.csv         Evidence table`,
        `  page-snapshot.html   Raw HTML of the target URL`,
        `                       ${snapshotNote}`,
        ``,
        `Generated: ${new Date().toISOString()}`,
        `https://aivis.biz`,
        ``,
      ].join("\n");

      const entries: ZipEntry[] = [
        { name: "README.txt", content: readme },
        { name: "report.md", content: buildMarkdownReport(payload) },
        { name: "audit.json", content: JSON.stringify({ success: true, data: payload }, null, 2) },
        { name: "findings.csv", content: findingsCsv },
        { name: "evidence.csv", content: evidenceCsv },
      ];
      if (pageSnapshot) entries.push({ name: "page-snapshot.html", content: pageSnapshot });

      const zip = buildZip(entries);
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="aivis-audit-${auditId}.zip"`);
      return res.status(200).send(zip);
    } catch (error) {
      return res.status(500).json({ success: false, error: normalizeError(error), statusCode: 500 });
    }
  },
);

/**
 * POST /export/share/:auditId
 * Generates a share link (JWT token) that expires in 30 days.
 * No DB needed, no hallucinated “expiresIn” without enforcement.
 *
 * body: { visibility?: "summary" | "full" }
 */
router.post(
  "/share/:auditId",
  authRequired,
  enforceFeature("share"),
  async (req, res) => {
    try {
      const auditId = String(req.params.auditId || "").trim();
      const userId = (req as any).user?.id ?? '';

      const audit = await loadAccessibleAudit(auditId, userId);
      if (!audit) {
        return res.status(404).json({
          success: false,
          error: "Audit not found",
          statusCode: 404,
        });
      }

      const secret = getShareSecret();
      if (!secret) {
        return res.status(500).json({
          success: false,
          error:
            "Share token secret is not configured. Set SHARE_TOKEN_SECRET or JWT_SECRET.",
          statusCode: 500,
        });
      }

      const visibility =
        (req.body?.visibility && String(req.body.visibility).toLowerCase()) ||
        "summary";

      const allowed = visibility === "full" ? "full" : "summary";

      const expiresAt = new Date(new Date().getTime() + SHARE_TTL_DAYS * 24 * 60 * 60 * 1000);

      const token = jwt.sign(
        {
          auditId: String(auditId),
          userId: String(userId),
          visibility: allowed,
          v: 1,
        },
        secret,
        { expiresIn: `${SHARE_TTL_DAYS}d` }
      );

      const appBase = getPublicAppBaseUrl(req);

      return res.json({
        success: true,
        data: {
          shareUrl: `${appBase}/shared/${token}`,
          visibility: allowed,
          expiresAt: expiresAt.toISOString(),
        },
      });
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: normalizeError(error),
        statusCode: 500,
      });
    }
  }
);

/**
 * GET /export/shared/:token
 * Public endpoint that returns a sanitized payload based on the token visibility.
 * P0: Serves immutable snapshot captured at publication time; cannot be modified later.
 * This is what your frontend /shared/:token page can call.
 * 
 * NOTE: P1 work requires tenant-scoped cache keys throughout the analysis pipeline
 * to prevent cross-workspace cache reuse. See AnalysisCacheService.buildTenantScopedCacheKey().
 */
router.get("/shared/:token", async (req, res) => {
  try {
    const { token } = req.params;

    const secret = getShareSecret();
    if (!secret) {
      return res.status(500).json({
        success: false,
        error:
          "Share token secret is not configured. Set SHARE_TOKEN_SECRET or JWT_SECRET.",
        statusCode: 500,
      });
    }

    let decoded: Record<string, unknown> | null = null;
    try {
      decoded = jwt.verify(token, secret) as Record<string, unknown>;
    } catch (_e: unknown) {
      return res.status(401).json({
        success: false,
        error: "Invalid or expired share token",
        statusCode: 401,
      });
    }

    const auditId = String(decoded?.auditId || "").trim();
    const userId = String(decoded?.userId || "").trim();
    const visibility = String(decoded?.visibility || "summary").trim();
    if (!auditId || !userId) {
      return res.status(400).json({
        success: false,
        error: "Malformed share token",
        statusCode: 400,
      });
    }

    const audit = await loadAccessibleAudit(auditId, userId);
    if (!audit) {
      return res.status(404).json({
        success: false,
        error: "Audit not found",
        statusCode: 404,
      });
    }

    // P0: Fetch immutable snapshot from public_report_links (frozen at publish time)
    const { resolvePublicReportReference, validatePublicLinkAuthorization } = await import('../services/publicReportLinks.js');
    const linkRef = await resolvePublicReportReference(token);

    if (linkRef) {
      try {
        await validatePublicLinkAuthorization(linkRef.slug || token, linkRef.resolvedBy);

        const pool = (await import('../services/postgresql.js')).getPool();
        const { rows } = await pool.query(
          `SELECT snapshot_json FROM public_report_links WHERE ${linkRef.resolvedBy === 'token' ? 'public_token' : 'slug'} = $1 LIMIT 1`,
          [linkRef.slug || token],
        );

        if (rows[0]?.snapshot_json) {
          return res.json({ success: true, data: rows[0].snapshot_json });
        }
      } catch (authErr) {
        return res.status(403).json({
          success: false,
          error: "Public link is not available",
          statusCode: 403,
        });
      }
    }

    // Fallback: serve live audit (for legacy non-snapshot links)
    const payload = safeAuditPayload(audit);

    // Summary mode: strip deep raw result if you want. Keep snapshot if present.
    const isFull = String(visibility).toLowerCase() === "full";

    const responseData = isFull
      ? payload
      : {
        auditId: payload.auditId,
        url: payload.url,
        analyzed_at: payload.analyzed_at,
        visibility_score: payload.visibility_score,
        scoring_coverage: payload.scoring_coverage ?? null,
        snapshot: payload.snapshot, // best universal summary container
      };

    return res.json({ success: true, data: responseData });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: normalizeError(error),
      statusCode: 500,
    });
  }
});

export default router;
