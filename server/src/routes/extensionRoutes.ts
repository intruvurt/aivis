import { Router } from 'express';
import { z } from 'zod';
import { authRequiredOrApiKey } from '../middleware/authOrApiKey.js';
import { isSafeExternalUrl } from '../middleware/securityMiddleware.js';
import { sanitizeInput } from '../utils/sanitize.js';
import { getPool } from '../services/postgresql.js';
import { enqueueAuditJob } from '../infra/queues/auditQueue.js';
import { TIER_LIMITS } from '@aivis/shared-types/server';

const router = Router();
let setupPromise: Promise<void> | null = null;

function ensureExtensionTables(): Promise<void> {
  if (setupPromise) return setupPromise;
  setupPromise = (async () => {
    const pool = getPool();
    await pool.query(`
      CREATE TABLE IF NOT EXISTS extension_page_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        workspace_id TEXT,
        url TEXT NOT NULL,
        title TEXT,
        meta_description TEXT,
        canonical_url TEXT,
        h1_count INTEGER,
        schema_count INTEGER,
        link_count INTEGER,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS extension_watchlist (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        workspace_id TEXT,
        url TEXT NOT NULL,
        note TEXT,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, url)
      )
    `);
  })();
  return setupPromise;
}

const urlSchema = z.string().min(1).max(500);

router.get('/session', authRequiredOrApiKey(), async (req, res) => {
  const user = (req as any).user;
  return res.json({ success: true, user: { id: user.id, email: user.email, tier: user.tier } });
});

router.post('/page-snapshot', authRequiredOrApiKey(), async (req, res) => {
  await ensureExtensionTables();
  const parsed = z.object({
    url: urlSchema,
    title: z.string().max(300).optional(),
    metaDescription: z.string().max(500).optional(),
    canonicalUrl: z.string().max(500).optional(),
    h1Count: z.number().int().min(0).max(1000).optional(),
    schemaCount: z.number().int().min(0).max(1000).optional(),
    linkCount: z.number().int().min(0).max(20000).optional(),
    payload: z.record(z.string(), z.any()).optional(),
  }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: 'invalid_payload' });
  const safeUrl = sanitizeInput(parsed.data.url, 500);
  if (!isSafeExternalUrl(safeUrl)) return res.status(400).json({ success: false, error: 'unsafe_url' });
  const pool = getPool();
  const user = (req as any).user;
  await pool.query(
    `INSERT INTO extension_page_snapshots (user_id, workspace_id, url, title, meta_description, canonical_url, h1_count, schema_count, link_count, payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
    [user.id, (req as any).workspace?.id || null, safeUrl, sanitizeInput(parsed.data.title || '', 300) || null,
    sanitizeInput(parsed.data.metaDescription || '', 500) || null, sanitizeInput(parsed.data.canonicalUrl || '', 500) || null,
    parsed.data.h1Count ?? null, parsed.data.schemaCount ?? null, parsed.data.linkCount ?? null,
    JSON.stringify(parsed.data.payload || {})],
  );
  return res.status(201).json({ success: true });
});

router.post('/start-audit', authRequiredOrApiKey('write:audits'), async (req, res) => {
  const parsed = z.object({ url: urlSchema }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: 'invalid_payload' });
  const user = (req as any).user;
  const url = sanitizeInput(parsed.data.url, 500);
  if (!isSafeExternalUrl(url)) return res.status(400).json({ success: false, error: 'unsafe_url' });
  const jobId = await enqueueAuditJob({
    url,
    userId: String(user.id),
    workspaceId: (req as any).workspace?.id,
    tier: user.tier,
    priority: 'normal',
    pagesPerScan: (TIER_LIMITS as any)[user.tier]?.pagesPerScan ?? TIER_LIMITS.observer.pagesPerScan,
  });
  return res.status(202).json({ success: true, jobId: String(jobId), status: 'queued' });
});

router.post('/watch-url', authRequiredOrApiKey(), async (req, res) => {
  await ensureExtensionTables();
  const parsed = z.object({ url: urlSchema, note: z.string().max(280).optional() }).safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ success: false, error: 'invalid_payload' });
  const url = sanitizeInput(parsed.data.url, 500);
  if (!isSafeExternalUrl(url)) return res.status(400).json({ success: false, error: 'unsafe_url' });
  const user = (req as any).user;
  const note = sanitizeInput(parsed.data.note || '', 280) || null;
  const pool = getPool();
  await pool.query(`
    INSERT INTO extension_watchlist (user_id, workspace_id, url, note, active)
    VALUES ($1,$2,$3,$4,TRUE)
    ON CONFLICT (user_id, url)
    DO UPDATE SET note = EXCLUDED.note, active = TRUE, updated_at = NOW()
  `, [String(user.id), (req as any).workspace?.id || null, url, note]);
  return res.status(201).json({ success: true, url });
});

router.get('/watchlist', authRequiredOrApiKey(), async (req, res) => {
  await ensureExtensionTables();
  const user = (req as any).user;
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT url, note, active, updated_at FROM extension_watchlist WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100`,
    [String(user.id)],
  );
  return res.json({ success: true, items: rows });
});

export default router;
