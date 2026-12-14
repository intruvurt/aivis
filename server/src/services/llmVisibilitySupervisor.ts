import { createHash } from 'crypto';
import { getPool } from './postgresql.js';

export type LlmSupervisorStatus = 'pass' | 'warn' | 'reject';

export interface LlmOutputAssessment {
  status: LlmSupervisorStatus;
  riskScore: number;
  flags: string[];
  urlCount: number;
  hasJsonEnvelope: boolean;
}

export interface LlmVisibilityObservationInput {
  tenantId?: string | null;
  userId?: string | null;
  runId?: string | null;
  queryId?: string | null;
  workflow: string;
  model: string;
  sourceType: 'ai' | 'serp' | 'system';
  responseText: string;
  userAgent?: string | null;
  hasDomainCitation?: boolean;
  status: LlmSupervisorStatus;
  riskScore: number;
  flags: string[];
}

const URL_REGEX = /https?:\/\/[^\s)\]}>"']+/gi;

let tableReady = false;
let tableInitInFlight: Promise<void> | null = null;

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function sanitizeText(value: string, maxLen: number): string {
  // Intentionally strips control characters from untrusted text.
  // eslint-disable-next-line no-control-regex
  return String(value || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, maxLen);
}

function sanitizeUserAgent(userAgent?: string | null): string | null {
  const normalized = sanitizeText(String(userAgent || '').trim(), 512);
  return normalized.length > 0 ? normalized : null;
}

function computeUrls(text: string): string[] {
  const urls = String(text || '').match(URL_REGEX) || [];
  const unique = new Set<string>();
  for (const url of urls) {
    unique.add(url.trim());
  }
  return Array.from(unique);
}

function looksLikeJsonEnvelope(text: string): boolean {
  const trimmed = String(text || '').trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[');
}

export function assessLlmOutputQuality(text: string, opts?: { expectedJson?: boolean }): LlmOutputAssessment {
  const normalized = String(text || '');
  const trimmed = normalized.trim();
  const urls = computeUrls(normalized);
  const flags: string[] = [];
  let risk = 0;

  if (trimmed.length === 0) {
    flags.push('empty_output');
    risk += 100;
  }

  if (trimmed.length > 0 && trimmed.length < 80) {
    flags.push('short_output');
    risk += 30;
  }

  if (/\b(as an ai language model|cannot browse|i do not have access)\b/i.test(trimmed)) {
    flags.push('capability_disclaimer');
    risk += 20;
  }

  if (/\[(?:insert|placeholder|todo|tbd)/i.test(trimmed)) { // placeholder-scan-ignore: detector pattern
    flags.push('placeholder_tokens');
    risk += 30;
  }

  if (/\b(guaranteed|always|never fails|100% accurate)\b/i.test(trimmed)) {
    flags.push('overconfident_claims');
    risk += 20;
  }

  const hasJsonEnvelope = looksLikeJsonEnvelope(trimmed);
  if (opts?.expectedJson && !hasJsonEnvelope) {
    flags.push('expected_json_missing');
    risk += 50;
  }

  if (urls.length === 0 && /\b(citation|source|evidence|reference)\b/i.test(trimmed)) {
    flags.push('citation_claim_without_url');
    risk += 25;
  }

  const score = clampPercent(risk);
  const status: LlmSupervisorStatus = score >= 85 ? 'reject' : score >= 45 ? 'warn' : 'pass';

  return {
    status,
    riskScore: score,
    flags,
    urlCount: urls.length,
    hasJsonEnvelope,
  };
}

async function ensureSupervisorTable(): Promise<void> {
  if (tableReady) return;
  if (tableInitInFlight) return tableInitInFlight;

  tableInitInFlight = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS llm_visibility_supervisor_runs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID REFERENCES tenants(id) ON DELETE SET NULL,
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        run_id UUID REFERENCES tracking_runs(id) ON DELETE SET NULL,
        query_id UUID REFERENCES tracking_queries(id) ON DELETE SET NULL,
        workflow TEXT NOT NULL,
        model TEXT NOT NULL,
        source_type TEXT NOT NULL,
        user_agent TEXT,
        response_hash VARCHAR(64) NOT NULL,
        response_chars INTEGER NOT NULL DEFAULT 0,
        url_count INTEGER NOT NULL DEFAULT 0,
        has_domain_citation BOOLEAN NOT NULL DEFAULT FALSE,
        status TEXT NOT NULL,
        risk_score SMALLINT NOT NULL DEFAULT 0,
        flags JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_llm_supervisor_tenant_created
      ON llm_visibility_supervisor_runs(tenant_id, created_at DESC)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_llm_supervisor_run_query
      ON llm_visibility_supervisor_runs(run_id, query_id)
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_llm_supervisor_status
      ON llm_visibility_supervisor_runs(status, created_at DESC)
    `);

    tableReady = true;
    tableInitInFlight = null;
  })().catch((err) => {
    tableInitInFlight = null;
    throw err;
  });

  return tableInitInFlight;
}

export async function recordLlmVisibilityObservation(input: LlmVisibilityObservationInput): Promise<void> {
  try {
    await ensureSupervisorTable();

    const text = String(input.responseText || '');
    const responseHash = createHash('sha256').update(text).digest('hex');
    const urls = computeUrls(text);

    await getPool().query(
      `INSERT INTO llm_visibility_supervisor_runs (
         tenant_id, user_id, run_id, query_id, workflow, model, source_type, user_agent,
         response_hash, response_chars, url_count, has_domain_citation, status, risk_score, flags
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, $12, $13, $14, $15::jsonb
       )`,
      [
        input.tenantId || null,
        input.userId || null,
        input.runId || null,
        input.queryId || null,
        sanitizeText(input.workflow, 128),
        sanitizeText(input.model, 128),
        sanitizeText(input.sourceType, 24),
        sanitizeUserAgent(input.userAgent),
        responseHash,
        text.length,
        urls.length,
        Boolean(input.hasDomainCitation),
        sanitizeText(input.status, 16),
        clampPercent(input.riskScore),
        JSON.stringify((input.flags || []).slice(0, 20)),
      ],
    );
  } catch (err: any) {
    console.warn(`[llm-supervisor] observation write failed: ${err?.message || err}`);
  }
}

export async function recordWorkflowInvocation(input: {
  tenantId?: string | null;
  userId?: string | null;
  runId?: string | null;
  workflow: string;
  userAgent?: string | null;
}): Promise<void> {
  await recordLlmVisibilityObservation({
    tenantId: input.tenantId,
    userId: input.userId,
    runId: input.runId,
    queryId: null,
    workflow: input.workflow,
    model: 'workflow-invocation',
    sourceType: 'system',
    responseText: `workflow=${String(input.workflow || '').trim() || 'unknown'}`,
    userAgent: input.userAgent,
    hasDomainCitation: false,
    status: 'pass',
    riskScore: 0,
    flags: [],
  });
}
