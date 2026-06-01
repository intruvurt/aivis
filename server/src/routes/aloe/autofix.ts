import { randomUUID } from 'node:crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { authRequired } from '../../middleware/authRequired.js';
import { getFixQueue } from '../../infra/queues/fixQueue.js';
import { getPool } from '../../services/postgresql.js';

export const aloeAutofixRouter = Router();

let schemaReady = false;

async function ensureAloeAutofixSchema(pool: ReturnType<typeof getPool>): Promise<void> {
  if (schemaReady) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_issues (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      audit_id UUID REFERENCES audits(id) ON DELETE SET NULL,
      cite_ledger_id UUID,
      cite_evidence_hash TEXT,
      fingerprint TEXT NOT NULL,
      title TEXT NOT NULL,
      severity VARCHAR(24) NOT NULL DEFAULT 'medium',
      evidence_url TEXT,
      evidence_message TEXT,
      evidence_raw JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (workspace_id, fingerprint)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS fix_jobs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      issue_id UUID NOT NULL REFERENCES audit_issues(id) ON DELETE CASCADE,
      workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
      cite_ledger_id UUID NOT NULL,
      evidence_hash TEXT,
      issue_fingerprint TEXT NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'queued',
      patch_artifacts JSONB NOT NULL DEFAULT '[]'::jsonb,
      error_message TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS idx_audit_issues_workspace ON audit_issues(workspace_id, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_audit_issues_cite_ledger ON audit_issues(cite_ledger_id)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_fix_jobs_workspace ON fix_jobs(workspace_id, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_fix_jobs_status ON fix_jobs(status, created_at DESC)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_fix_jobs_cite_ledger ON fix_jobs(cite_ledger_id)`);

  schemaReady = true;
}

function requestWorkspaceId(req: Request): string {
  const user = (req as any).user as Record<string, unknown> | undefined;
  const workspace = (req as any).workspace as Record<string, unknown> | undefined;
  return String(
    workspace?.id
      || (req as any).workspaceId
      || user?.workspace_id
      || user?.workspaceId
      || '',
  ).trim();
}

aloeAutofixRouter.post('/:issueId', authRequired, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const issueId = String(req.params.issueId || '').trim();
    const workspaceId = requestWorkspaceId(req);

    if (!issueId) return res.status(400).json({ error: 'issue_id_required' });
    if (!workspaceId) return res.status(400).json({ error: 'workspace_id_required' });

    const pool = getPool();
    await ensureAloeAutofixSchema(pool);

    const issueResult = await pool.query(
      `SELECT ai.id,
              ai.workspace_id,
              ai.cite_ledger_id,
              ai.cite_evidence_hash,
              ai.fingerprint,
              ai.title,
              ai.severity,
              ai.evidence_url,
              ai.evidence_message,
              ai.evidence_raw,
              cl.id AS cite_ref_id
         FROM audit_issues ai
         -- Canonical ledger. audit_issues.cite_ledger_id references
         -- citation_ledger(id) (the project-wide convention), so joining the
         -- legacy `cite_ledger` table here never matched and would mask a valid
         -- canonical cite as "no evidence" for remediation.
         LEFT JOIN citation_ledger cl ON cl.id = ai.cite_ledger_id
        WHERE ai.id = $1
          AND ai.workspace_id = $2
        LIMIT 1`,
      [issueId, workspaceId],
    );

    const issue = issueResult.rows[0];
    if (!issue) return res.status(404).json({ error: 'issue_not_found' });
    if (!issue.cite_ledger_id) {
      return res.status(422).json({
        error: 'no_cite_evidence',
        message: 'Cannot create fix — issue has no canonical cite evidence reference.',
      });
    }
    if (!issue.fingerprint) {
      return res.status(422).json({
        error: 'no_issue_fingerprint',
        message: 'Cannot create fix — issue has no deterministic issue fingerprint.',
      });
    }

    const fixJobId = randomUUID();
    await pool.query(
      `INSERT INTO fix_jobs (
         id,
         issue_id,
         cite_ledger_id,
         evidence_hash,
         issue_fingerprint,
         workspace_id,
         status,
         created_at,
         updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 'queued', NOW(), NOW())`,
      [
        fixJobId,
        issueId,
        issue.cite_ledger_id,
        issue.cite_evidence_hash,
        issue.fingerprint,
        workspaceId,
      ],
    );

    const fixQueue = getFixQueue();
    if (!fixQueue) {
      throw Object.assign(new Error('Fix queue unavailable - Redis not configured'), { statusCode: 503 });
    }

    await fixQueue.add('aloe-autofix', { fixJobId }, { priority: 1 });

    return res.status(202).json({ fixJobId, status: 'queued' });
  } catch (err) {
    next(err);
  }
});
