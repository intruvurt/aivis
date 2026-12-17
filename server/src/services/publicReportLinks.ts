import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { getPool } from './postgresql.js';

const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || 'https://aivis.biz')
  .split(',')[0]
  .trim()
  .replace(/\/+$/, '');
const PUBLIC_REPORT_SIGNING_SECRET = process.env.PUBLIC_REPORT_SIGNING_SECRET || process.env.JWT_SECRET || '';

export type PublicReportTokenPayload = {
  auditId: string;
  exp: number;
};

/** @deprecated Expiration days are no longer used, all share links are permanent. */
function normalizeShareLinkExpirationDays(_value: unknown): number {
  return 0;
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function getPublicReportCipherKey(): Buffer {
  return createHash('sha256').update(PUBLIC_REPORT_SIGNING_SECRET).digest();
}

function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 96);
}

// ─── Entity-based slug ────────────────────────────────────────────────────────
// Slug format: {entity}-visibility-audit-citation-intelligence
// Suffix intentionally has NO leading "ai" so brands like peec.ai produce
// peec-ai-visibility-audit-citation-intelligence (not peec-ai-ai-…)
function buildEntitySlug(entityName?: string, targetUrl?: string): string {
  const suffix = 'visibility-audit-citation-intelligence';
  if (entityName?.trim()) {
    return `${slugify(entityName.trim())}-${suffix}`;
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(targetUrl ?? '') ? targetUrl! : `https://${targetUrl}`);
    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return `${slugify(hostname)}-${suffix}`;
  } catch {
    return `citation-readiness-audit`;
  }
}

// An "opaque" slug is one generated before the descriptive-slug system —
// short, no hyphens, or doesn't contain any part of the entity domain.
// We re-generate these when a better entity name is now available.
function isOpaqueSlug(slug: string, entityHint: string): boolean {
  if (!slug) return true;
  if (!slug.includes('-')) return true; // random token like "y3asxglu"
  if (slug.length < 12) return true;
  // If the slug doesn't contain the entity name at all, it was built without one
  const entityKey = slugify(entityHint).split('-')[0];
  if (entityKey && entityKey.length >= 3 && !slug.includes(entityKey)) return true;
  return false;
}

async function generateUniqueSlug(entityName?: string, targetUrl?: string): Promise<string> {
  const pool = getPool();
  const base = buildEntitySlug(entityName, targetUrl);
  const attempts = [
    base,
    `${base}-${randomBytes(2).toString('hex')}`,
    `${base}-${randomBytes(3).toString('hex')}`,
  ];

  for (const candidate of attempts) {
    const { rows } = await pool.query(
      `SELECT 1 FROM public_report_links WHERE slug = $1 LIMIT 1`,
      [candidate],
    );
    if (!rows[0]) return candidate;
  }

  return `${base}-${randomBytes(4).toString('hex')}`;
}

// ─── Report content generators ────────────────────────────────────────────────

export interface ReportAuditData {
  entityName: string;
  score: number;
  citationRate?: number;
  authoritySources?: number;
  topGap?: string;
  topModel?: string;
  /**
   * Live AI answer checks from this audit (answer_presence). Citation claims
   * in share text are made ONLY from these counts, never from the readiness
   * score band: a readiness score says nothing about whether engines cite you.
   */
  liveChecks?: LiveChecks;
  /** Live checks were still running when the link was made. */
  liveChecksPending?: boolean;
  /** The confidence gate did not allow committing the score (too few sources). */
  preliminary?: boolean;
  /**
   * Some Triple-Check scoring models did not respond; the score comes from
   * the ones that did. This is not a page-capture problem.
   */
  scoringModelsMissing?: { succeeded: number; total: number };
}

function scoreBand(score: number): 'exceptional' | 'strong' | 'partial' | 'invisible' {
  if (score >= 90) return 'exceptional';
  if (score >= 70) return 'strong';
  if (score >= 50) return 'partial';
  return 'invisible';
}

/**
 * unit 'questions': answer presence counts test questions, not answers.
 * unbranded*: the questions that did not name the brand, where a mention
 * means an engine picked it unprompted.
 */
export type LiveChecks = {
  tested: number;
  mentioned: number;
  reusedFrom?: string;
  unit?: 'answers' | 'questions';
  unbrandedTested?: number;
  unbrandedMentioned?: number;
};

const squash = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * Counts only questions asked to AI models. answer_presence also holds web
 * search rows, among them a `site:<domain>` search of the site itself that
 * always finds it; seocontrol.app (17 Dec 2026) shared "AI engines mentioned
 * it for 3 of 15 test questions" where 1 of the 3 was that search and the
 * other 2 were questions that already named the brand (0 of 12 otherwise).
 * Returns null when the result has no per-question evidence (old audits).
 */
export function aiQuestionCounts(ap: any): Omit<LiveChecks, 'reusedFrom' | 'unit'> | null {
  const evidence: any[] = Array.isArray(ap?.evidence) ? ap.evidence : [];
  if (evidence.length === 0) return null;
  const rows = evidence.filter(
    (e) => e?.source === 'ai_simulation' && e?.qualification?.retrievalSucceeded !== false,
  );
  const domains: string[] = ap?.identity_debug?.entity_graph?.domains ?? [];
  const terms = [ap?.primary_entity, ...(ap?.aliases ?? []), ...domains.map((d) => String(d).split('.')[0])]
    .filter((t): t is string => typeof t === 'string')
    .map(squash)
    .filter((t) => t.length >= 4);
  const names = (q: string) => {
    const flat = squash(q);
    return terms.some((t) => flat.includes(t));
  };
  const unbranded = rows.filter((e) => !names(String(e?.query ?? '')));
  return {
    tested: rows.length,
    mentioned: rows.filter((e) => e?.mentioned).length,
    unbrandedTested: unbranded.length,
    unbrandedMentioned: unbranded.filter((e) => e?.mentioned).length,
  };
}

/** Readiness wording per band: describes on-page signals, not citations. */
function readinessPhrase(score: number): string {
  const band = scoreBand(score);
  if (band === 'exceptional') return 'has nearly all the on-page signals AI answer engines use to pick sources';
  if (band === 'strong') return 'has most of the on-page signals AI answer engines use to pick sources';
  if (band === 'partial') return 'has some of the on-page signals AI answer engines use, with clear gaps';
  return 'is missing many of the on-page signals AI answer engines use to pick sources';
}

/**
 * Which live-check numbers a share text may quote. This audit's own answer
 * presence run comes first. A citation probe reused from an earlier audit is
 * quoted only with its date: peerpush.net (15 Dec 2026) shared "10 of 12
 * answers" from an earlier probe while this run measured 5 of 15.
 */
export function liveChecksFromResult(result: any): {
  liveChecks?: LiveChecks;
  liveChecksPending: boolean;
} {
  const ap = result?.answer_presence;
  const cm = result?.citation_measurement;
  const judged = Number(cm?.answers_judged ?? 0);
  // A probe from this run counts real model answers checked for the brand, so
  // it wins over answer presence, which counts test questions. appscout.co
  // (17 Dec 2026) shared "mentioned in 0 of 5 answers" from 5 questions while
  // this run's probe found the brand in 6 of 6 answers.
  if (judged > 0 && !cm?.reused) {
    return { liveChecks: { tested: judged, mentioned: Number(cm?.answers_mentioning ?? 0) }, liveChecksPending: false };
  }
  const aiCounts = aiQuestionCounts(ap);
  if (aiCounts && aiCounts.tested > 0) {
    return { liveChecks: { ...aiCounts, unit: 'questions' }, liveChecksPending: false };
  }
  // Old results without per-question evidence: the totals include web search.
  const tested = aiCounts ? 0 : Number(ap?.queries_tested ?? 0);
  if (tested > 0) {
    return { liveChecks: { tested, mentioned: Number(ap?.mentions_found ?? 0), unit: 'questions' }, liveChecksPending: false };
  }
  const pending =
    result?.answer_presence_status === 'pending' || result?.citation_measurement_status === 'running';
  if (judged > 0) {
    const mentioned = Number(cm?.answers_mentioning ?? 0);
    // While this run's own check is still running, say so rather than quote an old probe.
    if (pending) return { liveChecksPending: true };
    const at = cm?.measured_at ? new Date(cm.measured_at) : null;
    const reusedFrom =
      at && !Number.isNaN(at.getTime()) ? at.toISOString().slice(0, 10) : 'an earlier audit';
    return { liveChecks: { tested: judged, mentioned, reusedFrom }, liveChecksPending: false };
  }
  return { liveChecksPending: pending };
}

/** Evidence-backed citation sentence, or an explicit "not measured" note. */
export function liveCheckSentence(data: ReportAuditData): string {
  const lc = data.liveChecks;
  if (lc && lc.tested > 0) {
    const m = Math.max(0, Math.min(lc.mentioned, lc.tested));
    if (lc.unit === 'questions' && !lc.reusedFrom) {
      const ut = lc.unbrandedTested ?? 0;
      if (ut > 0 && ut < lc.tested) {
        const um = Math.max(0, Math.min(lc.unbrandedMentioned ?? 0, ut));
        return `In live checks, AI engines mentioned ${data.entityName} for ${m} of ${lc.tested} test questions, and for ${um} of the ${ut} that did not name it.`;
      }
      return `In live checks, AI engines mentioned ${data.entityName} for ${m} of ${lc.tested} test questions.`;
    }
    if (lc.reusedFrom) {
      return `In an earlier live check (${lc.reusedFrom}), AI engines mentioned ${data.entityName} in ${m} of ${lc.tested} answers.`;
    }
    return `In live checks, AI engines mentioned ${data.entityName} in ${m} of ${lc.tested} answers.`;
  }
  if (data.liveChecksPending) {
    return 'Live AI answer checks were still running when this link was made; the full report shows them once they finish. This score reflects readiness only.';
  }
  return 'Live AI answer checks did not complete for this audit, so this score reflects readiness only, not measured citations.';
}

export function generateReportTitle(data: ReportAuditData): string {
  return `${data.entityName} AI Readiness Results`;
}

export function generateReportSummary(data: ReportAuditData): string {
  const gap = data.topGap ? ` The largest gap found was: ${data.topGap}.` : '';
  return `${data.entityName} scored ${data.score}/100 for AI citation readiness: it ${readinessPhrase(data.score)}. ${liveCheckSentence(data)}${gap}`;
}

export function generateHeadline(data: ReportAuditData): string {
  const gap = data.topGap ? ` Biggest gap: ${data.topGap}.` : '';
  return `${data.entityName} ${readinessPhrase(data.score)}.${gap}`;
}

function qualifierForShareText(data: ReportAuditData): string {
  if (data.preliminary) return ' (preliminary: fewer page captures succeeded than needed to confirm it)';
  const m = data.scoringModelsMissing;
  if (m && m.succeeded > 0 && m.total > m.succeeded) {
    return ` (${m.succeeded} of ${m.total} scoring models responded)`;
  }
  return '';
}

export function generateShareMessage(data: ReportAuditData, slug: string): string {
  const url = `${FRONTEND_URL}/audits/${encodeURIComponent(slug)}`;
  const gapLine = data.topGap ? ` Biggest gap: ${data.topGap}.` : '';
  // Embed the URL inline with the message — "See the full report:" as a separate
  // line followed by a bare URL made the notification panel look disconnected.
  return [
    `We audited ${data.entityName}'s AI citation readiness.`,
    '',
    `Score: ${data.score}/100${qualifierForShareText(data)}`,
    '',
    `${data.entityName} ${readinessPhrase(data.score)}. ${liveCheckSentence(data)}${gapLine}`,
    '',
    `Full report: ${url}`,
  ].join('\n');
}

// ─── Token signing / verification ─────────────────────────────────────────────

export function signPublicReportToken(payload: PublicReportTokenPayload): string {
  const iv = randomBytes(12);
  const key = getPublicReportCipherKey();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payload);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]).toString('base64url');
}

function verifyLegacyPublicReportToken(token: string): PublicReportTokenPayload | null {
  const [payloadPart, signaturePart] = token.split('.');
  if (!payloadPart || !signaturePart) return null;

  const expectedSig = createHmac('sha256', PUBLIC_REPORT_SIGNING_SECRET).update(payloadPart).digest('base64url');
  const actual = Buffer.from(signaturePart);
  const expected = Buffer.from(expectedSig);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  const payload = JSON.parse(base64UrlDecode(payloadPart)) as PublicReportTokenPayload;
  if (!payload?.auditId || typeof payload.auditId !== 'string') return null;
  return payload;
}

export function verifyPublicReportToken(token: string): PublicReportTokenPayload | null {
  try {
    if (token.includes('.')) {
      return verifyLegacyPublicReportToken(token);
    }

    const key = getPublicReportCipherKey();
    const blob = Buffer.from(token, 'base64url');
    if (blob.length < 29) return null;

    const iv = blob.subarray(0, 12);
    const tag = blob.subarray(12, 28);
    const ciphertext = blob.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const payload = JSON.parse(plaintext) as PublicReportTokenPayload;
    if (!payload?.auditId || typeof payload.auditId !== 'string') return null;
    return payload;
  } catch {
    return null;
  }
}

export async function getShareLinkExpirationDaysPreference(userId: string): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT share_link_expiration_days
     FROM user_notification_preferences
     WHERE user_id = $1
     LIMIT 1`,
    [userId],
  );
  return normalizeShareLinkExpirationDays(rows[0]?.share_link_expiration_days);
}

// ─── Entity name normalization ────────────────────────────────────────────────
// Strips protocol/path from URLs so "https://indeed.com/" becomes "indeed.com"
// and "https://peec.ai/" becomes "peec.ai". TLD is preserved.
function normalizeEntityName(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      return parsed.hostname.replace(/^www\./, '');
    }
  } catch { /* not a URL */ }
  return trimmed;
}

// ─── Main entry point ─────────────────────────────────────────────────────────

export async function createOrRefreshPublicReportLink(args: {
  auditId: string;
  userId?: string | null;
  workspaceId?: string | null;
  targetUrl: string;
  /** @deprecated scanOrdinal no longer used in slug */
  scanOrdinal?: number;
  entityName?: string;
  /** Audit findings used to generate rich report content */
  auditData?: Partial<ReportAuditData>;
}): Promise<{
  token: string;
  slug: string;
  expiresAt: string | null;
  sharePath: string;
  legacySharePath: string;
  publicUrl: string;
  shareLinkExpirationDays: number;
  reportTitle: string;
  reportSummary: string;
  headline: string;
  shareMessage: string;
}> {
  if (!PUBLIC_REPORT_SIGNING_SECRET) {
    throw new Error('Public report signing secret is not configured');
  }

  const exp = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 36500; // permanent (~100 yr)
  const token = signPublicReportToken({ auditId: args.auditId, exp });
  const pool = getPool();

  // Reuse existing slug unless it's an old opaque token — then migrate to a descriptive slug
  const { rows: existingRows } = await pool.query(
    `SELECT slug FROM public_report_links WHERE audit_id = $1 LIMIT 1`,
    [args.auditId],
  );
  const existingSlug = existingRows[0]?.slug ? String(existingRows[0].slug) : null;
  const entityHint = normalizeEntityName(args.entityName) || normalizeEntityName(args.auditData?.entityName) || (() => {
    try { return new URL(/^https?:\/\//i.test(args.targetUrl ?? '') ? args.targetUrl! : `https://${args.targetUrl}`).hostname.replace(/^www\./, ''); } catch { return ''; }
  })();
  const shouldMigrateSlug = existingSlug && entityHint && isOpaqueSlug(existingSlug, entityHint);
  const slug = (!existingSlug || shouldMigrateSlug)
    ? await generateUniqueSlug(entityHint || args.entityName, args.targetUrl)
    : existingSlug;

  // entityHint was already resolved above (clean hostname, no protocol/trailing slash)
  const entity = entityHint || 'This brand';
  const score = args.auditData?.score ?? 0;
  const reportData: ReportAuditData = {
    entityName: entity,
    score,
    citationRate: args.auditData?.citationRate,
    authoritySources: args.auditData?.authoritySources,
    topGap: args.auditData?.topGap,
    topModel: args.auditData?.topModel,
    liveChecks: args.auditData?.liveChecks,
    liveChecksPending: args.auditData?.liveChecksPending,
    preliminary: args.auditData?.preliminary,
    scoringModelsMissing: args.auditData?.scoringModelsMissing,
  };

  const reportTitle = generateReportTitle(reportData);
  const reportSummary = generateReportSummary(reportData);
  const headline = generateHeadline(reportData);
  const shareMessage = generateShareMessage(reportData, slug);

  // P0: Capture immutable snapshot at publication time
  const immutableSnapshot = {
    auditId: args.auditId,
    entityName: entity,
    score,
    citationRate: args.auditData?.citationRate,
    authoritySources: args.auditData?.authoritySources,
    topGap: args.auditData?.topGap,
    topModel: args.auditData?.topModel,
    publishedAt: new Date().toISOString(),
  };

  await pool.query(
    `INSERT INTO public_report_links (
       audit_id, user_id, workspace_id, slug, public_token, expires_at, is_active,
       entity_name, report_title, report_summary, headline, share_message, visibility_score, snapshot_json
     ) VALUES ($1, $2, $3, $4, $5, NULL, TRUE, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (audit_id)
     DO UPDATE SET
       user_id          = EXCLUDED.user_id,
       workspace_id     = EXCLUDED.workspace_id,
       public_token     = EXCLUDED.public_token,
       is_active        = TRUE,
       slug             = EXCLUDED.slug,
       entity_name      = COALESCE(EXCLUDED.entity_name, public_report_links.entity_name),
       report_title     = EXCLUDED.report_title,
       report_summary   = EXCLUDED.report_summary,
       headline         = EXCLUDED.headline,
       share_message    = EXCLUDED.share_message,
       visibility_score = EXCLUDED.visibility_score,
       snapshot_json    = EXCLUDED.snapshot_json,
       updated_at       = NOW()`,
    [
      args.auditId,
      args.userId ?? null,
      args.workspaceId ?? null,
      slug,
      token,
      entity !== 'This brand' ? entity : null,
      reportTitle,
      reportSummary,
      headline,
      shareMessage,
      score || null,
      immutableSnapshot,
    ],
  );

  const sharePath = `/reports/${slug}`;

  return {
    token,
    slug,
    expiresAt: null,
    sharePath,
    legacySharePath: `/report/public/${token}`,
    publicUrl: `${FRONTEND_URL}${sharePath}`,
    shareLinkExpirationDays: 0,
    reportTitle,
    reportSummary,
    headline,
    shareMessage,
  };
}

/**
 * Rewrite a public report link's summary, headline and share text from the
 * audit's current live-check fields. Links made while the live AI answer
 * checks were still running kept "Live AI answer checks were still running"
 * forever (aivis.biz, 17 Dec 2026), even after the checks finished and the
 * report itself showed them. Called whenever a late check is saved.
 * Returns true when a link existed and was rewritten.
 */
export async function refreshPublicReportLinkLiveChecks(
  auditId: string,
  auditResult: Record<string, unknown>,
): Promise<boolean> {
  if (!auditId) return false;
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT slug, entity_name, visibility_score, snapshot_json FROM public_report_links WHERE audit_id = $1 LIMIT 1`,
    [auditId],
  );
  const link = rows[0];
  if (!link?.slug) return false;
  const snap = (typeof link.snapshot_json === 'string' ? JSON.parse(link.snapshot_json) : link.snapshot_json) || {};
  const r: any = auditResult || {};
  const data: ReportAuditData = {
    entityName: String(link.entity_name || snap.entityName || 'This brand'),
    score: Number(link.visibility_score ?? snap.score ?? 0),
    citationRate: snap.citationRate,
    authoritySources: snap.authoritySources,
    topGap: snap.topGap,
    topModel: snap.topModel,
    ...liveChecksFromResult(r),
    preliminary: r?.score_commit?.allowed === false,
  };
  await pool.query(
    `UPDATE public_report_links
        SET report_title = $2, report_summary = $3, headline = $4, share_message = $5, updated_at = NOW()
      WHERE audit_id = $1`,
    [auditId, generateReportTitle(data), generateReportSummary(data), generateHeadline(data), generateShareMessage(data, String(link.slug))],
  );
  return true;
}

/** 
 * P0 Authorization: Verify link is active and not expired.
 * @throws Error if link is revoked or past expiration.
 */
export async function validatePublicLinkAuthorization(
  linkId: string,
  reference: 'token' | 'slug',
): Promise<void> {
  const pool = getPool();
  const { rows } = await pool.query(
    reference === 'token'
      ? `SELECT is_active, expires_at FROM public_report_links WHERE public_token = $1 LIMIT 1`
      : `SELECT is_active, expires_at FROM public_report_links WHERE slug = $1 LIMIT 1`,
    [linkId],
  );

  const link = rows[0];
  if (!link) {
    throw new Error('Public link not found');
  }
  if (!link.is_active) {
    throw new Error('Public link has been revoked');
  }
  if (link.expires_at && new Date(link.expires_at) < new Date()) {
    throw new Error('Public link has expired');
  }
}

export async function resolvePublicReportReference(reference: string): Promise<{
  auditId: string;
  slug: string | null;
  expiresAt: string | null;
  resolvedBy: 'token' | 'slug';
} | null> {
  const decoded = verifyPublicReportToken(reference);
  if (decoded) {
    // Verify token link is still active and not expired (P0)
    try {
      await validatePublicLinkAuthorization(reference, 'token');
    } catch (err) {
      return null; // Link revoked or expired
    }
    return {
      auditId: decoded.auditId,
      slug: null,
      expiresAt: new Date(decoded.exp * 1000).toISOString(),
      resolvedBy: 'token',
    };
  }

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT audit_id, slug, expires_at
     FROM public_report_links
     WHERE slug = $1 AND is_active = TRUE
     LIMIT 1`,
    [reference],
  );

  const match = rows[0];
  if (!match?.audit_id) return null;

  // Verify slug link is not expired (P0)
  if (match.expires_at && new Date(match.expires_at) < new Date()) {
    return null; // Expired
  }

  await pool.query(
    `UPDATE public_report_links SET last_accessed_at = NOW(), updated_at = NOW() WHERE slug = $1`,
    [reference],
  ).catch(() => undefined);

  return {
    auditId: String(match.audit_id),
    slug: String(match.slug || reference),
    expiresAt: match.expires_at ? new Date(match.expires_at).toISOString() : null,
    resolvedBy: 'slug',
  };
}
