/**
 * V1 Webhook Routes - handles inbound webhooks from GitHub and deploy platforms.
 *
 * POST /v1/webhooks/github   - GitHub App webhook events
 * POST /v1/webhooks/deploy   - Deploy hook (Vercel/Render)
 */
import { Router, Request, Response } from 'express';
import { createHmac, timingSafeEqual } from 'crypto';
import { verifyWebhookSignature } from '../services/githubAppService.js';
import { handlePRMerged, handleDeployHook } from '../services/scheduler.js';
import { getPool } from '../services/postgresql.js';

function verifyDeploySignature(rawBody: string | Buffer, signature: string): boolean {
  const secret = process.env.DEPLOY_WEBHOOK_SECRET || '';
  if (!secret || !signature) return false;
  const expected = 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex');
  if (expected.length !== signature.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

const router = Router();
let webhookDeliveriesTableReady = false;

async function ensureWebhookDeliveriesTable(): Promise<void> {
  if (webhookDeliveriesTableReady) return;
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS webhook_deliveries (
      provider TEXT NOT NULL,
      delivery_id TEXT NOT NULL,
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (provider, delivery_id)
    )`,
  );
  webhookDeliveriesTableReady = true;
}

async function registerDelivery(provider: 'github' | 'deploy', deliveryId: string): Promise<boolean> {
  await ensureWebhookDeliveriesTable();
  const pool = getPool();
  const result = await pool.query(
    `INSERT INTO webhook_deliveries (provider, delivery_id)
     VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [provider, deliveryId],
  );
  return (result.rowCount ?? 0) > 0;
}

function fallbackDeliveryId(parts: string[]): string {
  const payload = parts.join('|');
  return createHmac('sha256', 'aivis-webhook-dedupe').update(payload).digest('hex');
}

// ── GitHub Webhooks ──────────────────────────────────────────────────────────

router.post('/github', async (req: Request, res: Response) => {
  const signature = String(req.headers['x-hub-signature-256'] || '');
  const event = String(req.headers['x-github-event'] || '');
  const deliveryHeader = String(req.headers['x-github-delivery'] || '').trim();
  const rawBody = (req as any).rawBody || JSON.stringify(req.body);

  // Verify signature
  if (!verifyWebhookSignature(rawBody, signature)) {
    return res.status(401).json({ error: 'Invalid webhook signature' });
  }

  const deliveryId = deliveryHeader || fallbackDeliveryId([event, String(rawBody)]);
  const accepted = await registerDelivery('github', deliveryId).catch(() => true);
  if (!accepted) {
    return res.json({ received: true, duplicate: true });
  }

  const payload = req.body;

  try {
    switch (event) {
      case 'pull_request': {
        if (payload.action === 'closed' && payload.pull_request?.merged) {
          // PR merged → find project by repo and trigger re-audit
          const repoFullName = payload.repository?.full_name || '';
          const [repoOwner, repoName] = repoFullName.split('/');

          if (repoOwner && repoName) {
            const pool = getPool();
            const { rows } = await pool.query(
              `SELECT id FROM v1_projects WHERE repo_owner = $1 AND repo_name = $2 LIMIT 1`,
              [repoOwner, repoName]
            );

            if (rows.length) {
              await handlePRMerged({
                projectId: rows[0].id,
                prUrl: payload.pull_request.html_url,
                mergedBy: payload.pull_request.merged_by?.login,
              });
            }
          }
        }
        break;
      }

      case 'installation': {
        // Handle app install/uninstall
        console.log(`[Webhook] GitHub installation event: ${payload.action}`);
        break;
      }

      default:
        // Acknowledge but don't process
        break;
    }
  } catch (err: any) {
    console.error(`[Webhook] GitHub event processing error (${event}):`, err.message);
  }

  return res.json({ received: true });
});

// ── Deploy Hooks (Vercel / Render) ───────────────────────────────────────────

router.post('/deploy', async (req: Request, res: Response) => {
  // Verify deploy webhook signature
  const sig = String(req.headers['x-deploy-signature'] || '');
  const deliveryHeader = String(req.headers['x-deploy-delivery'] || req.headers['x-vercel-id'] || req.headers['x-request-id'] || '').trim();
  const rawBody = (req as any).rawBody || JSON.stringify(req.body);
  if (!verifyDeploySignature(rawBody, sig)) {
    return res.status(401).json({ error: 'Invalid deploy webhook signature' });
  }

  const deliveryId = deliveryHeader || fallbackDeliveryId([String(rawBody)]);
  const accepted = await registerDelivery('deploy', deliveryId).catch(() => true);
  if (!accepted) {
    return res.json({ received: true, duplicate: true });
  }

  const domain = String(req.body?.domain || req.body?.url || '').trim();
  const source = String(req.body?.source || req.headers['x-deploy-source'] || 'unknown').trim();

  if (!domain) {
    return res.status(400).json({ error: 'domain required' });
  }

  try {
    await handleDeployHook({ domain, source });
  } catch (err: any) {
    console.error('[Webhook] Deploy hook processing error:', err.message);
  }

  return res.json({ received: true });
});

export default router;
