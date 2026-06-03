// server/src/routes/badgeRoutes.ts
// Dofollow backlink badge , impression tracking + click redirect
import { Router } from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import { getPool } from '../services/postgresql.js';

const router = Router();

const BADGE_IMAGE_PATH = '/aivis-footer-badge-dofollow.png';
const SITE_URL = process.env.FRONTEND_URL || 'https://aivis.biz';

/** Hash IP for privacy-safe storage */
function hashIp(ip: string): string {
  return crypto.createHash('sha256').update(ip + (process.env.JWT_SECRET || 'badge-salt')).digest('hex').slice(0, 32);
}

/** Extract domain from referer header */
function extractDomain(referer: string | undefined): string | null {
  if (!referer) return null;
  try {
    return new URL(referer).hostname;
  } catch {
    return null;
  }
}

/**
 * GET /api/badge/img
 * Serves a 1×1 transparent pixel for impression tracking, then logs the event.
 * The actual badge image is loaded directly from the CDN / public dir via the
 * embed snippet's <img> tag. This endpoint fires as a secondary hidden pixel.
 */
router.get('/img', async (req: Request, res: Response) => {
  // Fire-and-forget tracking , don't block the response
  const referer = req.headers.referer || req.headers.referrer as string | undefined;
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
  const ua = req.headers['user-agent'] || '';
  const ownerId = typeof req.query.uid === 'string' ? req.query.uid : null;

  // Serve a 1×1 transparent GIF immediately
  const pixel = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  res.set({
    'Content-Type': 'image/gif',
    'Content-Length': String(pixel.length),
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Pragma': 'no-cache',
  });
  res.status(200).end(pixel);

  // Log impression asynchronously
  try {
    const pool = getPool();
    if (!pool) return;
    await pool.query(
      `INSERT INTO badge_events (event_type, badge_owner_id, referrer_url, referrer_domain, ip_hash, user_agent)
       VALUES ('impression', $1, $2, $3, $4, $5)`,
      [ownerId, referer || null, extractDomain(referer), hashIp(ip), ua.slice(0, 512)],
    );
  } catch {
    // Non-critical , don't crash on tracking failure
  }
});

/**
 * GET /api/badge/click
 * Click redirect: logs the click event, then 302s to the AiVIS Cite Ledger homepage (or custom dest).
 */
router.get('/click', async (req: Request, res: Response) => {
  const referer = req.headers.referer || req.headers.referrer as string | undefined;
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
  const ua = req.headers['user-agent'] || '';
  const ownerId = typeof req.query.uid === 'string' ? req.query.uid : null;

  // Log click asynchronously
  try {
    const pool = getPool();
    if (pool) {
      await pool.query(
        `INSERT INTO badge_events (event_type, badge_owner_id, referrer_url, referrer_domain, ip_hash, user_agent)
         VALUES ('click', $1, $2, $3, $4, $5)`,
        [ownerId, referer || null, extractDomain(referer), hashIp(ip), ua.slice(0, 512)],
      );
    }
  } catch {
    // Non-critical
  }

  res.redirect(302, `${SITE_URL}/?ref=badge`);
});

/**
 * GET /api/badge/stats
 * Returns impression + click counts for a badge owner. Requires uid query param.
 */
router.get('/stats', async (req: Request, res: Response) => {
  const ownerId = typeof req.query.uid === 'string' ? req.query.uid : null;
  if (!ownerId) {
    res.status(400).json({ error: 'Missing uid parameter' });
    return;
  }

  try {
    const pool = getPool();
    if (!pool) { res.status(503).json({ error: 'Database unavailable' }); return; }

    const result = await pool.query(
      `SELECT
         event_type,
         COUNT(*)::int AS count,
         COUNT(DISTINCT referrer_domain) FILTER (WHERE referrer_domain IS NOT NULL)::int AS unique_domains
       FROM badge_events
       WHERE badge_owner_id = $1
       GROUP BY event_type`,
      [ownerId],
    );

    const stats: Record<string, { count: number; unique_domains: number }> = {};
    for (const row of result.rows) {
      stats[row.event_type] = { count: row.count, unique_domains: row.unique_domains };
    }

    // Top referrer domains
    const topDomains = await pool.query(
      `SELECT referrer_domain, COUNT(*)::int AS hits
       FROM badge_events
       WHERE badge_owner_id = $1 AND referrer_domain IS NOT NULL
       GROUP BY referrer_domain ORDER BY hits DESC LIMIT 10`,
      [ownerId],
    );

    res.json({
      impressions: stats.impression || { count: 0, unique_domains: 0 },
      clicks: stats.click || { count: 0, unique_domains: 0 },
      top_domains: topDomains.rows,
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch badge stats' });
  }
});

/**
 * GET /api/badge/svg?domain=yoursite.com&score=77&grade=B
 *
 * Generates a dynamic SVG badge showing the CITE LEDGER score.
 * If domain is provided, fetches the most recent audit score from DB.
 * score/grade params are a client-side fallback if no DB lookup is needed.
 * Cached with a 6-hour stale-while-revalidate header.
 */
router.get('/svg', async (req: Request, res: Response) => {
  const domain = typeof req.query.domain === 'string' ? req.query.domain.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase() : '';
  let score = typeof req.query.score === 'string' ? Math.max(0, Math.min(100, Number(req.query.score) || 0)) : 0;
  let grade = typeof req.query.grade === 'string' ? req.query.grade.toUpperCase().slice(0, 2) : '';

  // Try to pull score from latest audit for this domain
  if (domain) {
    try {
      const pool = getPool();
      if (pool) {
        const { rows } = await pool.query(
          `SELECT visibility_score, result->>'grade' AS grade
           FROM audits
           WHERE url ILIKE $1 OR url ILIKE $2
           ORDER BY created_at DESC LIMIT 1`,
          [`%${domain}%`, `%www.${domain}%`],
        );
        if (rows[0]?.visibility_score != null) {
          score = Number(rows[0].visibility_score);
          grade = String(rows[0].grade || '').slice(0, 2);
        }
      }
    } catch {
      // Non-fatal — use query params as fallback
    }
  }

  // Compute grade from score if not supplied
  if (!grade) {
    grade = score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : 'F';
  }

  // Color mapping
  const scoreColor = score >= 70 ? '#22ff6e' : score >= 50 ? '#f4b860' : score >= 30 ? '#ff9b6b' : '#ff6b6b';
  const displayDomain = domain || 'your-site.com';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="220" height="22" role="img" aria-label="AiVIS CITE LEDGER: ${score}/100">
  <title>AiVIS CITE LEDGER: ${score}/100 (Grade ${grade}) — ${displayDomain}</title>
  <defs>
    <linearGradient id="bg-grad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0d1321" stop-opacity="1"/>
      <stop offset="1" stop-color="#05070f" stop-opacity="1"/>
    </linearGradient>
  </defs>
  <rect width="220" height="22" rx="4" fill="url(#bg-grad)"/>
  <rect width="220" height="22" rx="4" fill="none" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
  <!-- Left label: CITE LEDGER -->
  <rect x="0" y="0" width="100" height="22" rx="4" fill="rgba(255,255,255,0.04)"/>
  <rect x="96" y="0" width="4" height="22" fill="rgba(255,255,255,0.04)"/>
  <text x="50" y="14.5" font-family="'DejaVu Sans',Verdana,Geneva,sans-serif" font-size="9.5" fill="rgba(255,255,255,0.6)" text-anchor="middle" font-weight="600" letter-spacing="0.5">CITE LEDGER</text>
  <!-- Score value -->
  <text x="148" y="14.5" font-family="'DejaVu Sans Mono','Courier New',monospace" font-size="10.5" fill="${scoreColor}" text-anchor="middle" font-weight="700">${score}/100 ${grade}</text>
  <!-- AiVIS branding -->
  <text x="205" y="14.5" font-family="'DejaVu Sans',Verdana,Geneva,sans-serif" font-size="8" fill="rgba(255,255,255,0.3)" text-anchor="middle">aivis</text>
</svg>`;

  res.set({
    'Content-Type': 'image/svg+xml',
    'Cache-Control': 'public, max-age=21600, stale-while-revalidate=86400',
    'X-Content-Type-Options': 'nosniff',
  });
  res.status(200).send(svg);
});

/**
 * GET /api/badge/embed
 * Returns the embeddable HTML snippet for a given uid.
 */
router.get('/embed', (req: Request, res: Response) => {
  const uid = typeof req.query.uid === 'string' ? req.query.uid : '';
  const domain = typeof req.query.domain === 'string' ? req.query.domain.trim() : '';
  const score = typeof req.query.score === 'string' ? req.query.score : '';
  const grade = typeof req.query.grade === 'string' ? req.query.grade : '';

  // SVG badge URL (dynamic score)
  const svgParams = new URLSearchParams();
  if (domain) svgParams.set('domain', domain);
  if (score) svgParams.set('score', score);
  if (grade) svgParams.set('grade', grade);
  const svgSrc = `${SITE_URL}/api/badge/svg${svgParams.size > 0 ? `?${svgParams}` : ''}`;

  const staticBadgeSrc = `${SITE_URL}${BADGE_IMAGE_PATH}`;
  const trackSrc = `${SITE_URL}/api/badge/img${uid ? `?uid=${encodeURIComponent(uid)}` : ''}`;
  const clickHref = `${SITE_URL}/api/badge/click${uid ? `?uid=${encodeURIComponent(uid)}` : ''}`;
  const domainAttr = domain ? ` data-aivis-domain="${domain}"` : '';

  // SVG badge snippet (preferred — shows live score)
  const svgSnippet = `<!-- AiVIS Cite Ledger — AI Visibility Badge (live score) -->
<a href="${clickHref}" target="_blank" rel="dofollow" title="AI citation readiness audit by AiVIS Cite Ledger"${domainAttr}>
  <img src="${svgSrc}" alt="AiVIS Cite Ledger AI visibility score${score ? ` ${score}/100` : ''}" width="220" height="22" style="border:0;" loading="lazy" />
</a>
<img src="${trackSrc}" alt="" width="1" height="1" style="position:absolute;opacity:0;pointer-events:none;" aria-hidden="true" />`;

  // Static PNG snippet (fallback)
  const staticSnippet = `<!-- AiVIS Cite Ledger — AI Visibility Badge (static) -->
<a href="${clickHref}" target="_blank" rel="dofollow" title="AI Visibility Audit by AiVIS Cite Ledger">
  <img src="${staticBadgeSrc}" alt="Audited by AiVIS Cite Ledger — AI visibility audit and fix platform" width="150" height="42" style="border:0;" loading="lazy" />
</a>
<img src="${trackSrc}" alt="" width="1" height="1" style="position:absolute;opacity:0;pointer-events:none;" aria-hidden="true" />`;

  res.json({
    svg_snippet: svgSnippet,
    static_snippet: staticSnippet,
    // Preferred — returns the svg snippet
    snippet: svgSnippet,
    svg_badge_url: svgSrc,
    badge_image: staticBadgeSrc,
    click_url: clickHref,
    tracking_pixel: trackSrc,
  });
});

export default router;

