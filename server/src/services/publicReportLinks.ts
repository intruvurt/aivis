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
}

function scoreBand(score: number): 'exceptional' | 'strong' | 'partial' | 'invisible' {
  if (score >= 90) return 'exceptional';
  if (score >= 70) return 'strong';
  if (score >= 50) return 'partial';
  return 'invisible';
}

export function generateReportTitle(data: ReportAuditData): string {
  return `${data.entityName} AI Readiness Results`;
}

export function generateReportSummary(data: ReportAuditData): string {
  const band = scoreBand(data.score);
  const gap = data.topGap ? ` The largest opportunity for improvement was ${data.topGap.toLowerCase()} authority.` : '';

  if (band === 'exceptional') {
    return `${data.entityName} achieved an AI Visibility Score of ${data.score}/100, demonstrating exceptional presence across AI search engines and strong citation coverage.${gap}`;
  }
  if (band === 'strong') {
    return `${data.entityName} achieved an AI Visibility Score of ${data.score}/100 with strong citation coverage across major AI search engines.${gap}`;
  }
  if (band === 'partial') {
    return `${data.entityName} achieved an AI Visibility Score of ${data.score}/100, appearing in AI-generated answers with significant citation opportunities remaining.${gap}`;
  }
  return `${data.entityName} achieved an AI Visibility Score of ${data.score}/100, with limited visibility across AI search experiences.${gap}`;
}

export function generateHeadline(data: ReportAuditData): string {
  const band = scoreBand(data.score);
  const entity = data.entityName;
  const gap = data.topGap;
  const model = data.topModel;

  if (band === 'exceptional') {
    return gap
      ? `${entity} dominates AI citations but leaves ${gap.toLowerCase()} opportunities on the table.`
      : `${entity} demonstrates exceptional AI visibility across major search engines.`;
  }
  if (band === 'strong') {
    if (gap && model) {
      return `${entity} earns strong AI citations on ${model}, but ${gap.toLowerCase()} remains underutilized.`;
    }
    if (gap) {
      return `${entity} is highly visible in AI search, but ${gap.toLowerCase()} remains underutilized.`;
    }
    return `${entity} has strong AI discoverability with several opportunities to increase citation frequency.`;
  }
  if (band === 'partial') {
    return gap
      ? `${entity} appears in AI answers, but ${gap.toLowerCase()} gaps limit consistent citation.`
      : `${entity} appears in AI-generated answers but significant citation opportunities remain untapped.`;
  }
  return gap
    ? `${entity} is largely invisible across AI search — ${gap.toLowerCase()} is the biggest gap.`
    : `${entity} is largely invisible across AI search experiences.`;
}

export function generateShareMessage(data: ReportAuditData, slug: string): string {
  const band = scoreBand(data.score);
  const url = `${FRONTEND_URL}/audits/${encodeURIComponent(slug)}`;

  const citationLine = data.topModel && data.citationRate !== undefined
    ? `${Math.round(data.citationRate)}% citation rate on ${data.topModel}.`
    : data.topModel
      ? `Strong citation performance on ${data.topModel}.`
      : '';

  const gapLine = data.topGap
    ? ` ${data.topGap} identified as the biggest growth opportunity.`
    : '';

  const context = citationLine
    ? `${citationLine}${gapLine}`
    : gapLine.trim() || '';

  // Embed the URL inline with the message — "See the full report:" as a separate
  // line followed by a bare URL made the notification panel look disconnected.
  if (band === 'exceptional') {
    return [
      `We audited ${data.entityName}'s AI citation readiness.`,
      '',
      `Score: ${data.score}/100`,
      '',
      `${data.entityName} is cited consistently across ChatGPT, Perplexity, Claude, and Google AI.${context ? ' ' + context : ''} Rare score in this range.`,
      '',
      `Full report: ${url}`,
    ].join('\n');
  }

  if (band === 'strong') {
    return [
      `We audited ${data.entityName}'s AI citation readiness.`,
      '',
      `Score: ${data.score}/100`,
      '',
      `${data.entityName} is cited across major AI engines${data.topModel ? ` — strongest on ${data.topModel}` : ''}. ${data.topGap ? `${data.topGap} is the next gap to close.` : 'A few structural gaps remain before reaching top-tier coverage.'}`,
      '',
      `Full report: ${url}`,
    ].join('\n');
  }

  if (band === 'partial') {
    return [
      `We audited ${data.entityName}'s AI citation readiness.`,
      '',
      `Score: ${data.score}/100`,
      '',
      `${data.entityName} shows up in some AI answers but drops out in others. ${data.topGap ? `${data.topGap} is the biggest gap holding it back.` : 'Inconsistent entity signals and citation structure are the main blockers.'}`,
      '',
      `Full report: ${url}`,
    ].join('\n');
  }

  // invisible
  const invisibleGapLine = data.topGap
    ? `Top blocker: ${data.topGap}. Fix this and the score moves.`
    : `Missing entity signals and citation structure are the most common blockers at this score.`;
  return [
    `We audited ${data.entityName}'s AI citation readiness.`,
    '',
    `Score: ${data.score}/100`,
    '',
    `${data.entityName} is not being cited by ChatGPT, Perplexity, Claude, or Google AI — the content is present but the trust signals aren't. ${invisibleGapLine}`,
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
