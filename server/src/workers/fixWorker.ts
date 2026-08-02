/**
 * Fix Worker - BullMQ worker that generates patches for audit issues.
 * Reads the issue from DB, generates a fix plan using fixpackGenerator
 * templates, then enqueues a PR job.
 */
import { Worker } from "bullmq";
import crypto from "node:crypto";
import { getBullMQConnection } from "../infra/queues/connection.js";
import { getPool } from "../services/postgresql.js";
import { normalizeAuditResult } from "../services/auditResultNormalization.js";
import { enqueuePRJob } from "../infra/queues/prQueue.js";
import {
  getTemplateByRuleId,
  matchRuleIdFromTitle,
} from "../services/fixpackGenerator.js";
import {
  claimWorkerExecution,
  completeWorkerExecution,
  failWorkerExecution,
  computeDeterministicHash,
} from "../services/controlPlane.js";
import { supervisorIntercept } from "../services/executionContract.js";
import type { PRJobData } from "../infra/queues/prQueue.js";
import type {
  SSFREvidenceItem,
  SSFRFixpackAsset,
} from "@aivis/shared-types";
import {
  isAloeAutofixJobData,
  type AloeAutofixJobData,
  type FixJobData,
  type LegacyFixJobData,
} from "../infra/queues/fixQueue.js";

let workerInstance: Worker<FixJobData> | null = null;

type FixPatchType =
  | "content_addition"
  | "schema_markup"
  | "meta_update"
  | "redirect"
  | "canonical";

type CiteLedgerPatchRow = {
  id: string;
  raw_evidence: string;
  extracted_signal: Record<string, unknown> | string | null;
  evidence_hash: string;
};

type GeneratedPatch = {
  type: FixPatchType;
  content: string;
};

async function processFixJob(data: LegacyFixJobData): Promise<void> {
  const pool = getPool();

  // 1. Load issue + evidence
  const { rows: issueRows } = await pool.query(
    `SELECT i.*, e.url AS evidence_url, e.message AS evidence_message, e.raw AS evidence_raw
     FROM v1_issues i
     JOIN v1_audits a ON a.id = i.audit_id
     JOIN v1_projects p ON p.id = a.project_id
     LEFT JOIN v1_evidence e ON e.issue_id = i.id
     WHERE i.id = $1
       AND p.org_id = $2
       AND a.project_id = $3`,
    [data.issueId, data.orgId, data.projectId],
  );
  if (!issueRows.length) throw new Error(`Issue ${data.issueId} not found`);

  const issue = issueRows[0];
  const evidenceContext = await buildEvidenceContext(pool, issue, data);
  const targetUrl = resolveTargetUrl(issue);
  const issueFingerprint = deriveIssueFingerprint(issue, targetUrl);
  const citeRow = await resolveCitationLedgerRow(
    pool,
    issue,
    targetUrl,
    data.userId,
  );
  if (!citeRow)
    throw new Error(`[fixWorker] No cite row for fix job ${data.issueId}`);
  const fixJobId = await ensureFixJobRecord(
    pool,
    data,
    citeRow,
    issueFingerprint,
    targetUrl,
  );
  const patch = await generatePatch({
    issueType: String(issue.title || issue.type || "content_addition"),
    targetUrl,
    rawEvidence: citeRow.raw_evidence,
    extractedSignal: citeRow.extracted_signal,
    fingerprint: issueFingerprint,
  });
  const fixArtifactId = await insertFixArtifact(pool, {
    fixJobId,
    issueFingerprint,
    citeLedgerId: citeRow.id,
    evidenceHash: citeRow.evidence_hash,
    patchType: patch.type,
    patchContent: patch.content,
    targetUrl,
  });

  // 2. Load project repo info
  const { rows: projectRows } = await pool.query(
    `SELECT repo_owner, repo_name, repo_installation_id FROM v1_projects WHERE id = $1 AND org_id = $2`,
    [data.projectId, data.orgId],
  );
  if (!projectRows.length)
    throw new Error(`Project ${data.projectId} not found`);

  const project = projectRows[0];

  if (
    !project.repo_owner ||
    !project.repo_name ||
    !project.repo_installation_id
  ) {
    // Mark fix as failed - no repo connected
    await pool.query(
      `UPDATE v1_fixes SET status = 'failed', updated_at = NOW() WHERE id = (
         SELECT id FROM v1_fixes WHERE issue_id = $1 ORDER BY created_at DESC LIMIT 1
       )`,
      [data.issueId],
    );
    throw new Error("Project has no GitHub repo connected");
  }

  // 3. Generate fix content based on issue type
  const fixFiles = generateFixContent(issue);
  if (fixFiles.length === 0) {
    fixFiles.push(patchToFile(patch, issueFingerprint, fixArtifactId));
  }

  if (fixFiles.length === 0) {
    await pool.query(
      `UPDATE v1_fixes SET status = 'skipped', updated_at = NOW() WHERE issue_id = $1 AND status = 'pending'`,
      [data.issueId],
    );
    return;
  }

  // 4. Update fix status to in_progress
  await pool.query(
    `UPDATE v1_fixes SET status = 'in_progress', updated_at = NOW() WHERE issue_id = $1 AND status = 'pending'`,
    [data.issueId],
  );

  // 5. Enqueue PR creation
  await enqueuePRJob({
    fixId: data.issueId, // fix is 1:1 with issue for now
    projectId: data.projectId,
    orgId: data.orgId,
    userId: data.userId,
    repoOwner: project.repo_owner,
    repoName: project.repo_name,
    installationId: Number(project.repo_installation_id),
    baseBranch: "main",
    files: fixFiles,
    title: `fix(aivis): ${issue.title.slice(0, 60)}`,
    body: buildPRBody(issue, data.expectedDelta, evidenceContext),
    evidenceContext,
  });

  // 6. Update fix status
  await pool.query(
    `UPDATE v1_fixes SET status = 'pr_queued', updated_at = NOW() WHERE issue_id = $1 AND status = 'in_progress'`,
    [data.issueId],
  );
}

function resolveTargetUrl(issue: any): string {
  const candidates = [issue.target_url, issue.evidence_url, issue.url];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim())
      return candidate.trim();
  }
  return "unknown://target";
}

function deriveIssueFingerprint(issue: any, targetUrl: string): string {
  if (typeof issue.fingerprint === "string" && issue.fingerprint.trim())
    return issue.fingerprint.trim();
  if (
    typeof issue.issue_fingerprint === "string" &&
    issue.issue_fingerprint.trim()
  )
    return issue.issue_fingerprint.trim();
  return crypto
    .createHash("sha256")
    .update(
      JSON.stringify({
        issueId: String(issue.id || ""),
        title: String(issue.title || ""),
        targetUrl,
      }),
    )
    .digest("hex");
}

function extractRawString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function extractRawObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isUuid(value: string | null): value is string {
  return Boolean(
    value &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    ),
  );
}

async function resolveCitationLedgerRow(
  pool: ReturnType<typeof getPool>,
  issue: any,
  targetUrl: string,
  userId: string,
): Promise<CiteLedgerPatchRow | null> {
  const raw = extractRawObject(issue.evidence_raw);
  const explicitId =
    extractRawString(raw.cite_ledger_id) ||
    extractRawString(raw.citation_ledger_id) ||
    extractRawString(raw.citeLedgerId) ||
    extractRawString(extractRawObject(raw.cite_ledger).id);

  if (isUuid(explicitId)) {
    const byId = await pool.query(
      `SELECT id, raw_evidence, extracted_signal, evidence_hash
         FROM citation_ledger cl
         JOIN scan_runs sr ON sr.id = cl.scan_id
         JOIN audits a ON a.id = sr.audit_id
        WHERE cl.id = $1
          AND a.user_id = $2
        LIMIT 1`,
      [explicitId, userId],
    );
    if (byId.rows[0]) return byId.rows[0];
  }

  const explicitHash =
    extractRawString(raw.evidence_hash) || extractRawString(raw.cite_hash);
  if (explicitHash) {
    const byHash = await pool.query(
      `SELECT id, raw_evidence, extracted_signal, evidence_hash
         FROM citation_ledger cl
         JOIN scan_runs sr ON sr.id = cl.scan_id
         JOIN audits a ON a.id = sr.audit_id
        WHERE (cl.evidence_hash = $1 OR cl.ledger_hash = $1)
          AND a.user_id = $2
        ORDER BY cl.created_at DESC
        LIMIT 1`,
      [explicitHash, userId],
    );
    if (byHash.rows[0]) return byHash.rows[0];
  }

  if (targetUrl && !targetUrl.startsWith("unknown://")) {
    const bySource = await pool.query(
      `SELECT cl.id, cl.raw_evidence, cl.extracted_signal, cl.evidence_hash
         FROM citation_ledger cl
         JOIN sources s ON s.id = cl.source_id
         JOIN scan_runs sr ON sr.id = cl.scan_id
         JOIN audits a ON a.id = sr.audit_id
        WHERE s.url = $1
          AND a.user_id = $2
        ORDER BY cl.created_at DESC
        LIMIT 1`,
      [targetUrl, userId],
    );
    if (bySource.rows[0]) return bySource.rows[0];
  }

  const evidenceMessage = extractRawString(issue.evidence_message);
  if (evidenceMessage && evidenceMessage.length >= 12) {
    const byEvidence = await pool.query(
      `SELECT id, raw_evidence, extracted_signal, evidence_hash
         FROM citation_ledger cl
         JOIN scan_runs sr ON sr.id = cl.scan_id
         JOIN audits a ON a.id = sr.audit_id
        WHERE raw_evidence ILIKE $1 OR context ILIKE $1
          AND a.user_id = $2
        ORDER BY cl.created_at DESC
        LIMIT 1`,
      [`%${evidenceMessage.slice(0, 120).replace(/[%_]/g, "")}%`, userId],
    );
    if (byEvidence.rows[0]) return byEvidence.rows[0];
  }

  return null;
}

async function ensureFixJobRecord(
  pool: ReturnType<typeof getPool>,
  data: LegacyFixJobData,
  citeRow: CiteLedgerPatchRow,
  issueFingerprint: string,
  targetUrl: string,
): Promise<string> {
  const latestFix = await pool.query(
    `SELECT id, status
       FROM v1_fixes
      WHERE issue_id = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [data.issueId],
  );
  const legacyFixId = latestFix.rows[0]?.id
    ? String(latestFix.rows[0].id)
    : null;
  const status = String(latestFix.rows[0]?.status || "pending");

  const inserted = legacyFixId
    ? await pool.query(
      `INSERT INTO fix_jobs (id, legacy_fix_id, issue_id, cite_ledger_id, issue_fingerprint, target_url, status)
         VALUES ($1, $1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET
           cite_ledger_id = EXCLUDED.cite_ledger_id,
           issue_fingerprint = EXCLUDED.issue_fingerprint,
           target_url = EXCLUDED.target_url,
           updated_at = NOW()
         RETURNING id`,
      [
        legacyFixId,
        data.issueId,
        citeRow.id,
        issueFingerprint,
        targetUrl,
        status,
      ],
    )
    : await pool.query(
      `INSERT INTO fix_jobs (issue_id, cite_ledger_id, issue_fingerprint, target_url, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
      [data.issueId, citeRow.id, issueFingerprint, targetUrl, status],
    );

  return String(inserted.rows[0].id);
}

async function insertFixArtifact(
  pool: ReturnType<typeof getPool>,
  artifact: {
    fixJobId: string;
    issueFingerprint: string;
    citeLedgerId: string;
    evidenceHash: string;
    patchType: FixPatchType;
    patchContent: string;
    targetUrl: string;
  },
): Promise<string> {
  const inserted = await pool.query(
    `INSERT INTO fix_artifacts (
       fix_job_id,
       issue_fingerprint,
       cite_ledger_id,
       evidence_hash,
       patch_type,
       patch_content,
       target_url
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      artifact.fixJobId,
      artifact.issueFingerprint,
      artifact.citeLedgerId,
      artifact.evidenceHash,
      artifact.patchType,
      artifact.patchContent,
      artifact.targetUrl,
    ],
  );
  return String(inserted.rows[0].id);
}

async function generatePatch(params: {
  issueType: string;
  targetUrl: string;
  rawEvidence: string;
  extractedSignal: Record<string, unknown> | string | null;
  fingerprint: string;
}): Promise<GeneratedPatch> {
  const issueType = params.issueType.toLowerCase();
  const signal =
    typeof params.extractedSignal === "string"
      ? params.extractedSignal
      : JSON.stringify(params.extractedSignal || {}, null, 2);
  const evidence = params.rawEvidence.trim() || signal;

  if (/schema|json-ld|structured data/.test(issueType)) {
    return {
      type: "schema_markup",
      content: `<script type="application/ld+json">\n${JSON.stringify(
        {
          "@context": "https://schema.org",
          "@type": "WebPage",
          url: params.targetUrl,
          identifier: params.fingerprint,
          citation: evidence.slice(0, 500),
        },
        null,
        2,
      )}\n</script>`,
    };
  }

  if (/meta|description|title|og:/.test(issueType)) {
    return {
      type: "meta_update",
      content: `<meta name="description" content="${escapeHtmlAttribute(evidence.slice(0, 155))}" data-aivis-fingerprint="${escapeHtmlAttribute(params.fingerprint)}">`,
    };
  }

  if (/canonical/.test(issueType)) {
    return {
      type: "canonical",
      content: `<link rel="canonical" href="${escapeHtmlAttribute(params.targetUrl)}" data-aivis-fingerprint="${escapeHtmlAttribute(params.fingerprint)}">`,
    };
  }

  if (/redirect|301|302/.test(issueType)) {
    return {
      type: "redirect",
      content: JSON.stringify(
        {
          action: "redirect",
          status: 301,
          from: params.targetUrl,
          to: params.targetUrl,
          evidence_fingerprint: params.fingerprint,
        },
        null,
        2,
      ),
    };
  }

  return {
    type: "content_addition",
    content: buildUnifiedContentDiff(
      params.targetUrl,
      params.fingerprint,
      evidence,
      signal,
    ),
  };
}

function buildUnifiedContentDiff(
  targetUrl: string,
  fingerprint: string,
  evidence: string,
  signal: string,
): string {
  return [
    "diff --git a/content/aivis-citation-evidence.md b/content/aivis-citation-evidence.md",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/content/aivis-citation-evidence.md",
    "@@ -0,0 +1,14 @@",
    "+# AiVIS Citation Evidence Patch",
    "+",
    `+Target URL: ${targetUrl}`,
    `+Issue fingerprint: ${fingerprint}`,
    "+",
    "+## Evidence-backed claim to add",
    `+${evidence.replace(/\r?\n/g, " ").slice(0, 700)}`,
    "+",
    "+## Extracted signal",
    `+${signal.replace(/\r?\n/g, " ").slice(0, 700)}`,
    "+",
  ].join("\n");
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function patchToFile(
  patch: GeneratedPatch,
  issueFingerprint: string,
  fixArtifactId: string,
): { path: string; content: string; justification: string } {
  const slug = issueFingerprint.slice(0, 16).replace(/[^a-z0-9-]/gi, "-");
  const extension =
    patch.type === "schema_markup"
      ? "html"
      : patch.type === "content_addition"
        ? "patch"
        : "txt";
  return {
    path: `docs/aivis-fix-artifacts/${slug}.${extension}`,
    content: patch.content,
    justification: `Executable ${patch.type} artifact ${fixArtifactId} generated from citation_ledger evidence`,
  };
}


async function processAloeAutofixJob(fixJobId: string): Promise<void> {
  const pool = getPool();

  await pool.query(
    `UPDATE fix_jobs
        SET status = 'in_progress', updated_at = NOW()
      WHERE id = $1
        AND status = 'queued'`,
    [fixJobId],
  );

  const { rows } = await pool.query(
    `SELECT fj.id AS fix_job_id,
            fj.issue_id,
            fj.workspace_id,
            fj.cite_ledger_id,
            fj.evidence_hash,
            fj.issue_fingerprint,
            ai.title,
            ai.severity,
            ai.evidence_url,
            ai.evidence_message,
            ai.evidence_raw,
            ai.fingerprint,
            ai.cite_evidence_hash
       FROM fix_jobs fj
       INNER JOIN audit_issues ai
         ON ai.id = fj.issue_id
        AND ai.workspace_id = fj.workspace_id
      WHERE fj.id = $1
      LIMIT 1`,
    [fixJobId],
  );

  if (!rows.length) throw new Error(`ALOE fix job ${fixJobId} not found`);

  const issue = rows[0];
  if (!issue.cite_ledger_id) throw new Error(`ALOE fix job ${fixJobId} has no cite_ledger_id`);
  if (!issue.issue_fingerprint) throw new Error(`ALOE fix job ${fixJobId} has no issue_fingerprint`);

  const generatedFiles = generateFixContent({
    ...issue,
    evidence_raw: issue.evidence_raw || {
      cite_ledger_id: issue.cite_ledger_id,
      evidence_hash: issue.evidence_hash,
      issue_fingerprint: issue.issue_fingerprint,
    },
  });
  const patchArtifacts = generatedFiles.length > 0
    ? generatedFiles
    : generateAloeFallbackPatchArtifacts(issue);

  await pool.query(
    `UPDATE fix_jobs
        SET status = 'artifacts_ready',
            patch_artifacts = $2::jsonb,
            updated_at = NOW()
      WHERE id = $1`,
    [fixJobId, JSON.stringify(patchArtifacts)],
  );
}

function generateAloeFallbackPatchArtifacts(issue: Record<string, unknown>): Array<{ path: string; content: string; justification: string }> {
  const issueFingerprint = String(issue.issue_fingerprint || issue.fingerprint || 'unknown');
  const citeLedgerId = String(issue.cite_ledger_id || 'unknown');
  const evidenceHash = String(issue.evidence_hash || issue.cite_evidence_hash || 'unknown');
  const title = String(issue.title || 'AI visibility evidence gap');
  const evidenceMessage = String(issue.evidence_message || 'No evidence message supplied.');

  return [
    {
      path: `docs/aivis-fixes/${issueFingerprint}.md`,
      content: `# AiVIS Cite Ledger Fix Artifact\n\n## Gap\n${title}\n\n## Evidence\n- cite_ledger_id: ${citeLedgerId}\n- evidence_hash: ${evidenceHash}\n- issue_fingerprint: ${issueFingerprint}\n\n${evidenceMessage}\n\n## Fix\nAdd an answer-first evidence block to the affected page, preserve the cited claim, and re-run the citation scan to verify registry movement.\n`,
      justification: 'Evidence-bound ALOE autofix artifact generated from a durable fix_jobs row.',
    },
  ];
}

function generateFixContent(issue: any): Array<{ path: string; content: string; justification: string }> {
  const title = String(issue.title || '');
  const severity = String(issue.severity || '').toLowerCase();
  const targetUrl = String(issue.evidence_url || '');

  // 1. Match issue title to a fixpackGenerator template rule_id
  const ruleId = matchRuleIdFromTitle(title);
  if (ruleId) {
    const template = getTemplateByRuleId(ruleId);
    if (template) {
      // Build minimal evidence from v1_evidence raw data
      const evidence = buildEvidenceFromRaw(issue);
      const assets = template.generate(evidence, targetUrl || undefined);
      if (assets.length > 0) {
        return assets.map((asset) => assetToFile(asset, ruleId, severity));
      }
    }
  }

  // 2. Fallback: broad pattern matching for uncategorised issues
  if (/schema|json-ld|structured data/i.test(title)) {
    const tmpl = getTemplateByRuleId("signal_json_ld");
    if (tmpl) {
      const assets = tmpl.generate([], targetUrl || undefined);
      return assets.map((a) => assetToFile(a, "signal_json_ld", severity));
    }
  }

  if (/meta description/i.test(title)) {
    const tmpl = getTemplateByRuleId("signal_meta_description");
    if (tmpl) {
      const assets = tmpl.generate([], targetUrl || undefined);
      return assets.map((a) =>
        assetToFile(a, "signal_meta_description", severity),
      );
    }
  }

  return [];
}

/** Convert fixpack asset to a PR file entry with appropriate path */
function assetToFile(
  asset: SSFRFixpackAsset,
  ruleId: string,
  severity: string,
): { path: string; content: string; justification: string } {
  const path = resolveFilePath(asset, ruleId);
  return {
    path,
    content: asset.content,
    justification: `${asset.label}, auto-generated by AiVIS Cite Ledger AutoFix (severity: ${severity})`,
  };
}

/** Determine the target file path based on asset type and rule context */
function resolveFilePath(asset: SSFRFixpackAsset, ruleId: string): string {
  // Direct file outputs for specific rule_ids
  const directPaths: Record<string, string> = {
    source_robots_txt: "public/robots.txt",
    source_ai_crawler_access: "docs/aivis-fix-crawler-access.md",
    source_llms_txt: "public/llms.txt",
    signal_sitemap: "public/sitemap.xml",
  };
  if (directPaths[ruleId]) return directPaths[ruleId];

  // By asset type
  switch (asset.type) {
    case "json_ld": {
      const schemaLabel = (asset.label || ruleId)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-");
      return `public/schema-${schemaLabel}.jsonld`;
    }
    case "meta_tag":
      return `src/components/aivis-fix-${ruleId.replace(/_/g, "-")}.html`;
    case "html_block":
      return `src/components/aivis-fix-${ruleId.replace(/_/g, "-")}.html`;
    case "text":
      return `public/aivis-fix-${ruleId.replace(/_/g, "-")}.txt`;
    case "markdown":
      return `docs/aivis-fix-${ruleId.replace(/_/g, "-")}.md`;
    default:
      return `docs/aivis-fix-${ruleId.replace(/_/g, "-")}.md`;
  }
}

/** Convert v1_evidence raw JSONB into SSFREvidenceItem[] for template consumption */
function buildEvidenceFromRaw(issue: any): SSFREvidenceItem[] {
  const items: SSFREvidenceItem[] = [];
  const raw = issue.evidence_raw;
  if (!raw || typeof raw !== "object") return items;

  // The v1_evidence.raw column may contain key-value pairs that map to evidence_keys
  for (const [key, value] of Object.entries(raw)) {
    items.push({
      family: "source",
      evidence_key: key,
      value,
      source: "v1_evidence",
      status: value != null ? "present" : "missing",
      confidence: 0.8,
    });
  }

  return items;
}

async function buildEvidenceContext(
  pool: ReturnType<typeof getPool>,
  issue: any,
  data: LegacyFixJobData,
): Promise<NonNullable<PRJobData['evidenceContext']>> {
  const handoffTraceId = `handoff_${data.projectId}_${data.issueId}_${new Date().getTime()}`;
  const sourceUrl =
    typeof issue.evidence_url === "string" ? issue.evidence_url : null;
  const explicitAuditId =
    typeof issue.audit_id === "string"
      ? issue.audit_id
      : typeof issue.audit_id === "number"
        ? String(issue.audit_id)
        : null;

  let auditRow: any | null = null;

  if (explicitAuditId) {
    const byId = await pool.query(
      `SELECT id, url, visibility_score, result, updated_at
         FROM audits
        WHERE id = $1
          AND user_id = $2
        LIMIT 1`,
      [explicitAuditId, data.userId],
    );
    auditRow = byId.rows[0] || null;
  }

  if (!auditRow && sourceUrl) {
    const byUrl = await pool.query(
      `SELECT id, url, visibility_score, result, updated_at
         FROM audits
        WHERE url = $1
          AND user_id = $2
        ORDER BY updated_at DESC
        LIMIT 1`,
      [sourceUrl, data.userId],
    );
    auditRow = byUrl.rows[0] || null;
  }

  const result =
    auditRow?.result && typeof auditRow.result === "object"
      ? (auditRow.result as Record<string, any>)
      : {};
  const normalized = normalizeAuditResult(result);
  const bragValidation =
    result?.brag_validation && typeof result.brag_validation === "object"
      ? (result.brag_validation as Record<string, any>)
      : {};
  const findings = Array.isArray(bragValidation?.findings)
    ? (bragValidation.findings as Array<Record<string, any>>)
    : [];
  const recommendationList = Array.isArray(result?.recommendations)
    ? (result.recommendations as Array<Record<string, any>>)
    : [];
  const bragFindingsCount =
    typeof result?.brag_findings_count === "number"
      ? result.brag_findings_count
      : typeof bragValidation?.finding_count === "number"
        ? bragValidation.finding_count
        : findings.length;
  const bragRejectedCount =
    typeof bragValidation?.rejected_count === "number"
      ? bragValidation.rejected_count
      : undefined;
  const bragCoverageRatio =
    typeof bragValidation?.coverage_ratio === "number"
      ? bragValidation.coverage_ratio
      : typeof bragFindingsCount === "number" &&
        typeof bragRejectedCount === "number"
        ? Number(
          (
            bragFindingsCount /
            Math.max(1, bragFindingsCount + bragRejectedCount)
          ).toFixed(4),
        )
        : undefined;

  return {
    auditId: auditRow?.id ? String(auditRow.id) : explicitAuditId,
    sourceUrl: auditRow?.url || sourceUrl,
    visibilityScore:
      typeof auditRow?.visibility_score === "number"
        ? auditRow.visibility_score
        : normalized.visibilityScore,
    evidenceCount:
      normalized.evidenceCount > 0
        ? normalized.evidenceCount
        : typeof result?.evidence_count === "number"
          ? result.evidence_count
          : undefined,
    evidencePresentCount:
      normalized.evidencePresentCount > 0
        ? normalized.evidencePresentCount
        : undefined,
    contradictionCount:
      normalized.contradictionCount > 0
        ? normalized.contradictionCount
        : undefined,
    reliabilityDrift: normalized.reliabilityDrift,
    normalizedFromLegacy: normalized.normalizedFromLegacy,
    bragFindingsCount:
      typeof bragFindingsCount === "number" ? bragFindingsCount : undefined,
    bragRejectedCount,
    bragCoverageRatio,
    citeLedgerCount:
      typeof bragValidation?.cite_ledger_count === "number"
        ? bragValidation.cite_ledger_count
        : undefined,
    rootHash:
      typeof bragValidation?.root_hash === "string"
        ? bragValidation.root_hash
        : null,
    gateVersion:
      typeof bragValidation?.gate_version === "string"
        ? bragValidation.gate_version
        : null,
    topFindingIds: findings
      .map((finding) =>
        typeof finding?.brag_id === "string" ? finding.brag_id : "",
      )
      .filter(Boolean)
      .slice(0, 5),
    topFindingTitles: findings
      .map((finding) =>
        typeof finding?.title === "string" ? finding.title : "",
      )
      .filter(Boolean)
      .slice(0, 3),
    recommendationCount: recommendationList.length,
    topRecommendationTitles: recommendationList
      .map((rec) => (typeof rec?.title === "string" ? rec.title : ""))
      .filter(Boolean)
      .slice(0, 3),
    handoffTraceId,
    createdAt: new Date().toISOString(),
  };
}

function buildPRBody(
  issue: any,
  expectedDelta: number,
  evidenceContext?: PRJobData["evidenceContext"],
): string {
  const evidenceBlock = evidenceContext
    ? `\n### Evidence Truth Snapshot\n- audit_id: ${evidenceContext.auditId || "unknown"}\n- source_url: ${evidenceContext.sourceUrl || "unknown"}\n- visibility_score: ${evidenceContext.visibilityScore ?? "unknown"}\n- evidence_count: ${evidenceContext.evidenceCount ?? "unknown"}\n- evidence_present_count: ${evidenceContext.evidencePresentCount ?? "unknown"}\n- contradiction_count: ${evidenceContext.contradictionCount ?? "unknown"}\n- reliability_drift: ${evidenceContext.reliabilityDrift ?? "unknown"}\n- normalized_from_legacy: ${evidenceContext.normalizedFromLegacy ?? false}\n- BRAG findings/rejected: ${evidenceContext.bragFindingsCount ?? "unknown"} / ${evidenceContext.bragRejectedCount ?? "unknown"}\n- BRAG coverage_ratio: ${evidenceContext.bragCoverageRatio ?? "unknown"}\n- cite_ledger_entries: ${evidenceContext.citeLedgerCount ?? "unknown"}\n- root_hash: ${evidenceContext.rootHash || "unknown"}\n- gate_version: ${evidenceContext.gateVersion || "unknown"}\n- recommendation_count: ${evidenceContext.recommendationCount ?? "unknown"}\n${evidenceContext.topFindingIds?.length ? `- top_finding_ids: ${evidenceContext.topFindingIds.slice(0, 5).join(", ")}\n` : ""}${evidenceContext.topRecommendationTitles?.length ? `- top_recommendations: ${evidenceContext.topRecommendationTitles.slice(0, 3).join(" | ")}\n` : ""}- handoff_trace: ${evidenceContext.handoffTraceId || "unknown"}\n`
    : "";

  return `## AiVIS Cite Ledger AutoFix

**Issue:** ${issue.title}
**Severity:** ${issue.severity}
**Expected Score Impact:** +${expectedDelta} points

### What this PR does
Addresses the identified AI visibility issue automatically.

### Evidence
${issue.evidence_message || "See audit report for details."}
${evidenceBlock}

---
*Generated by AiVIS Cite Ledger Auto Score Fix*
`;
}

export function startFixWorker(): void {
  const connection = getBullMQConnection();
  if (!connection) {
    console.log("[FixWorker] Redis not configured - fix worker disabled");
    return;
  }
  if (workerInstance) return;

  workerInstance = new Worker<FixJobData>(
    "fix",
    async (job) => {
      const data = job.data;
      const isAloeJob = isAloeAutofixJobData(data);
      const aloeData = isAloeJob ? (data as AloeAutofixJobData) : null;
      const legacyData = isAloeJob ? null : (data as LegacyFixJobData);
      const traceId = String(aloeData?.traceId || crypto.randomUUID());
      const jobId = String(
        job.id || (aloeData ? aloeData.fixJobId : legacyData?.issueId),
      );
      const dedupeKey = aloeData
        ? computeDeterministicHash({
          fixJobId: aloeData.fixJobId,
          jobName: job.name,
        })
        : computeDeterministicHash({
          issueId: legacyData?.issueId,
          projectId: legacyData?.projectId,
          orgId: legacyData?.orgId,
        });

      const claim = await claimWorkerExecution({
        workerName: "fix_worker",
        jobType: "fix",
        jobId,
        dedupeKey,
        traceId,
        costUnits: 1,
      });

      if (
        claim.status === "already_completed" ||
        claim.status === "in_progress"
      ) {
        console.log(
          `[FixWorker] trace=${traceId} skipped duplicate job ${jobId} (${claim.status})`,
        );
        return;
      }

      console.log(
        `[FixWorker] trace=${traceId} processing ${isAloeJob ? "ALOE " : ""
        }fix job ${jobId}`,
      );

      try {
        const decision = await supervisorIntercept({
          traceId,
          userId: String(aloeData ? "system" : legacyData?.userId || "system"),
          action: "worker:fix",
          source: "worker",
          payload: {
            rawLlmOutput: JSON.stringify(job.data),
            models: ["fix-worker"],
            crawledData: {
              pageText: "",
              metaDescription: "",
              entities: [],
              citations: [],
            },
          },
          metadata: {
            workerId: "fix_worker",
            tier: "observer",
          },
        });

        if (!decision.approved) {
          throw new Error("Fix job rejected by supervisor policy");
        }

        if (aloeData) {
          await processAloeAutofixJob(aloeData.fixJobId);
        } else if (legacyData) {
          await processFixJob(legacyData);
        } else {
          throw new Error("Unsupported fix job payload");
        }

        await completeWorkerExecution({
          jobType: "fix",
          jobId,
          dedupeKey,
          resultHash: computeDeterministicHash(
            aloeData
              ? { ok: true, fixJobId: aloeData.fixJobId }
              : {
                ok: true,
                issueId: legacyData?.issueId,
                projectId: legacyData?.projectId,
              },
          ),
        });
        console.log(`[FixWorker] trace=${traceId} completed fix job ${jobId}`);
      } catch (err) {
        await failWorkerExecution({ jobType: "fix", jobId, dedupeKey });
        throw err;
      }
    },
    {
      connection,
      concurrency: 3,
      limiter: { max: 10, duration: 60_000 },
    },
  );

  workerInstance.on("failed", (job, err) => {
    console.error(`[FixWorker] Job ${job?.id} failed:`, err.message);
  });

  console.log("[FixWorker] Fix worker started");
}
