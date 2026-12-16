/**
 * AiVIS Answer Inclusion Protocol v0.1
 *
 * POST /api/v1/knowledge-manifest
 *
 * Ingests a structured product/entity description and returns:
 *   - AI readiness score (0–100) across 5 dimensions
 *   - Generated AI-optimised asset manifest (llms.txt, ai.json, schema.json, entity.json)
 *   - Prioritised recommendations with estimated citation lift
 *
 * This is the canonical protocol endpoint. SDK clients, CLI, and GitHub Action
 * all write to this endpoint — they are thin clients around this single contract.
 */

import { Router, Request, Response } from 'express';
import crypto from 'node:crypto';
import { getPool } from '../services/postgresql.js';
import { authRequiredOrApiKey } from '../middleware/authOrApiKey.js';

const manifestAuth = authRequiredOrApiKey();

const router = Router();

// ── Inline DDL (idempotent, runs on first request) ──────────────────────────

let tablesReady = false;

async function ensureSdkTables(): Promise<void> {
  if (tablesReady) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS answer_sdk_projects (
      id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      workspace_id    UUID,
      name            TEXT        NOT NULL,
      framework       TEXT,
      official_site   TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sdk_projects_user
      ON answer_sdk_projects(user_id)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ai_manifests (
      id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id      UUID        NOT NULL REFERENCES answer_sdk_projects(id) ON DELETE CASCADE,
      manifest_type   TEXT        NOT NULL,
      content         JSONB       NOT NULL DEFAULT '{}',
      version         INT         NOT NULL DEFAULT 1,
      readiness_score INT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (project_id, manifest_type)
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ai_manifests_project
      ON ai_manifests(project_id, manifest_type)
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sdk_events (
      id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id      UUID        REFERENCES answer_sdk_projects(id) ON DELETE SET NULL,
      user_id         UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_type      TEXT        NOT NULL,
      payload         JSONB       NOT NULL DEFAULT '{}',
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sdk_events_project
      ON sdk_events(project_id, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_sdk_events_user
      ON sdk_events(user_id, created_at DESC)
  `);
  tablesReady = true;
}

// ── Scoring engine ───────────────────────────────────────────────────────────

interface ManifestInput {
  product?: {
    name?: string;
    description?: string;
    category?: string;
    officialSite?: string;
    documentation?: string;
    github?: string;
    pricing?: Array<{ plan: string; price: string }>;
    integrations?: string[];
    benchmarks?: string;
    changelog?: string;
    faq?: string | boolean;
  };
  docs?: { url?: string; hasExamples?: boolean; hasApiReference?: boolean };
  integrations?: string[];
  pricing?: Array<{ plan: string; price: string }>;
  benchmarks?: string;
}

interface DimensionScore {
  name: string;
  score: number;
  max: number;
  issues: string[];
  lift_potential: number;
}

interface ReadinessResult {
  total: number;
  dimensions: DimensionScore[];
  recommendations: Array<{ title: string; lift_pct: number; priority: 'high' | 'medium' | 'low' }>;
}

function scoreManifest(input: ManifestInput): ReadinessResult {
  const p = input.product || {};
  const d = input.docs || {};
  const dimensions: DimensionScore[] = [];

  // ── 1. Entity Clarity (25 pts) ───────────────────────────────────────────
  let entityScore = 0;
  const entityIssues: string[] = [];
  if (p.name) entityScore += 8;
  if (p.description && p.description.length >= 60) entityScore += 8;
  else if (p.description) { entityScore += 3; entityIssues.push('Description too short — aim for 60+ chars that explain the category and differentiator.'); }
  else entityIssues.push('Missing product description.');
  if (p.category) entityScore += 5;
  else entityIssues.push('Missing category — AI engines need a category to place your entity.');
  if (p.officialSite) entityScore += 4;
  else entityIssues.push('Missing officialSite URL.');
  dimensions.push({ name: 'Entity Clarity', score: entityScore, max: 25, issues: entityIssues, lift_potential: Math.round((25 - entityScore) * 0.9) });

  // ── 2. Documentation Depth (20 pts) ──────────────────────────────────────
  let docScore = 0;
  const docIssues: string[] = [];
  if (p.documentation || d.url) docScore += 8;
  else docIssues.push('No documentation URL — AI agents cite docs pages heavily.');
  if (d.hasExamples) docScore += 7;
  else docIssues.push('No code/usage examples flagged — examples are high-weight citation signals.');
  if (d.hasApiReference) docScore += 5;
  else docIssues.push('No API reference — required for technical buyer citation.');
  dimensions.push({ name: 'Documentation Depth', score: docScore, max: 20, issues: docIssues, lift_potential: Math.round((20 - docScore) * 0.85) });

  // ── 3. Schema & Structured Data (20 pts) ─────────────────────────────────
  let schemaScore = 0;
  const schemaIssues: string[] = [];
  if (p.officialSite) schemaScore += 5;
  if (p.github) schemaScore += 5;
  else schemaIssues.push('Missing GitHub URL — schema SoftwareApplication @sameAs signals trust.');
  if ((input.integrations || p.integrations || []).length > 0) schemaScore += 5;
  else schemaIssues.push('No integrations listed — integration schema expands citation surface area.');
  if (p.category) schemaScore += 5;
  else schemaIssues.push('Category missing — required for SoftwareApplication schema type classification.');
  dimensions.push({ name: 'Schema Quality', score: schemaScore, max: 20, issues: schemaIssues, lift_potential: Math.round((20 - schemaScore) * 0.8) });

  // ── 4. Freshness & Proof Layer (20 pts) ──────────────────────────────────
  let freshScore = 0;
  const freshIssues: string[] = [];
  if (p.changelog) freshScore += 8;
  else freshIssues.push('Missing changelog URL — decay prevention requires dated content signals.');
  if (p.benchmarks || input.benchmarks) freshScore += 7;
  else freshIssues.push('No benchmark methodology — reduces AI confidence in performance claims.');
  if (p.faq) freshScore += 5;
  else freshIssues.push('No FAQ — FAQ pages drive high answer-engine citation due to Q&A alignment.');
  dimensions.push({ name: 'Freshness & Proof', score: freshScore, max: 20, issues: freshIssues, lift_potential: Math.round((20 - freshScore) * 0.75) });

  // ── 5. Integration Surface (15 pts) ──────────────────────────────────────
  let integScore = 0;
  const integIssues: string[] = [];
  const integList = input.integrations || p.integrations || [];
  if (integList.length >= 5) integScore += 8;
  else if (integList.length >= 2) { integScore += 4; integIssues.push('List more integrations — each named integration is a citation co-occurrence opportunity.'); }
  else integIssues.push('No integrations listed — integrations are high-trust co-occurrence signals.');
  const pricingList = input.pricing || p.pricing || [];
  if (pricingList.length > 0) integScore += 4;
  else integIssues.push('No pricing tiers — pricing pages have high citation weight for commercial queries.');
  if (p.github) integScore += 3;
  dimensions.push({ name: 'Integration Surface', score: integScore, max: 15, issues: integIssues, lift_potential: Math.round((15 - integScore) * 0.7) });

  const total = dimensions.reduce((s, d) => s + d.score, 0);

  // Recommendations sorted by lift potential
  const allIssues: Array<{ title: string; lift_pct: number; dim: string }> = [];
  for (const dim of dimensions) {
    for (const issue of dim.issues) {
      allIssues.push({ title: issue, lift_pct: Math.round((dim.lift_potential / Math.max(dim.issues.length, 1))), dim: dim.name });
    }
  }
  allIssues.sort((a, b) => b.lift_pct - a.lift_pct);

  const recommendations = allIssues.map((r, i) => ({
    title: r.title,
    lift_pct: r.lift_pct,
    priority: i < 2 ? 'high' as const : i < 5 ? 'medium' as const : 'low' as const,
  }));

  return { total, dimensions, recommendations };
}

// ── Asset generators ─────────────────────────────────────────────────────────

function generateEntityJson(input: ManifestInput): Record<string, unknown> {
  const p = input.product || {};
  return {
    entity: {
      name: p.name || '',
      type: 'SoftwareApplication',
      category: p.category || '',
      officialSite: p.officialSite || '',
      documentation: p.documentation || (input.docs?.url) || '',
      github: p.github || '',
      integrations: input.integrations || p.integrations || [],
    },
    generated_by: 'AiVIS Answer Inclusion Protocol v0.1',
    generated_at: new Date().toISOString(),
  };
}

function generateLlmsTxt(input: ManifestInput): string {
  const p = input.product || {};
  const integrations = input.integrations || p.integrations || [];
  const pricing = input.pricing || p.pricing || [];

  const lines: string[] = [
    `# ${p.name || 'Product'}`,
    '',
    p.description || '',
    '',
  ];

  if (p.documentation || input.docs?.url) {
    lines.push('## Documentation', '', `${p.documentation || input.docs?.url}`, '');
  }

  if (integrations.length) {
    lines.push('## Integrations', '');
    integrations.forEach((i: string) => lines.push(`- ${i}`));
    lines.push('');
  }

  if (pricing.length) {
    lines.push('## Pricing', '');
    pricing.forEach((t: any) => lines.push(`- ${t.plan}: ${t.price}`));
    lines.push('');
  }

  if (p.benchmarks || input.benchmarks) {
    lines.push('## Benchmarks', '', `${p.benchmarks || input.benchmarks}`, '');
  }

  if (p.changelog) {
    lines.push('## Changelog', '', p.changelog, '');
  }

  if (p.faq && typeof p.faq === 'string') {
    lines.push('## FAQ', '', p.faq, '');
  }

  return lines.join('\n');
}

function generateSchemaJson(input: ManifestInput): Record<string, unknown> {
  const p = input.product || {};
  const integrations = input.integrations || p.integrations || [];
  const pricing = input.pricing || p.pricing || [];

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: p.name || '',
    description: p.description || '',
    url: p.officialSite || '',
    applicationCategory: p.category || 'WebApplication',
    codeRepository: p.github || undefined,
    featureList: integrations.map((i: string) => `Integration with ${i}`),
    offers: pricing.map((t: any) => ({
      '@type': 'Offer',
      name: t.plan,
      price: t.price.replace(/[^0-9.]/g, '') || '0',
      priceCurrency: 'USD',
      description: `${t.plan} plan`,
    })),
  };

  if (p.github) {
    schema.sameAs = [p.github];
  }

  return schema;
}

// ── Route ────────────────────────────────────────────────────────────────────

router.post('/', manifestAuth, async (req: Request, res: Response) => {
  try {
    await ensureSdkTables();

    const userId = (req as any).user?.id || (req as any).userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required' });

    const body: ManifestInput = req.body || {};
    const p = body.product || {};

    if (!p.name) {
      return res.status(400).json({ error: 'product.name is required' });
    }

    const pool = getPool();

    // Upsert project record
    const { rows: existing } = await pool.query(
      `SELECT id FROM answer_sdk_projects WHERE user_id = $1 AND name = $2 LIMIT 1`,
      [userId, p.name],
    );

    let projectId: string;
    if (existing.length) {
      projectId = existing[0].id;
      await pool.query(
        `UPDATE answer_sdk_projects SET framework = $1, official_site = $2, updated_at = NOW() WHERE id = $3`,
        [req.body.framework || null, p.officialSite || null, projectId],
      );
    } else {
      const { rows: created } = await pool.query(
        `INSERT INTO answer_sdk_projects (user_id, name, framework, official_site)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [userId, p.name, req.body.framework || null, p.officialSite || null],
      );
      projectId = created[0].id;
    }

    // Score the input
    const readiness = scoreManifest(body);

    // Generate assets
    const entityJson = generateEntityJson(body);
    const llmsTxt = generateLlmsTxt(body);
    const schemaJson = generateSchemaJson(body);

    const assets = {
      'entity.json': entityJson,
      'llms.txt': llmsTxt,
      'schema.json': schemaJson,
      'ai.json': {
        name: p.name,
        description: p.description || '',
        category: p.category || '',
        integrations: body.integrations || p.integrations || [],
        pricing: body.pricing || p.pricing || [],
        documentation: p.documentation || body.docs?.url || '',
        github: p.github || '',
        generated_by: 'AiVIS Answer Inclusion Protocol v0.1',
        generated_at: new Date().toISOString(),
      },
    };

    // Store manifest
    const manifestContent = { readiness, assets, input: body };
    const manifestHash = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);

    await pool.query(
      `INSERT INTO ai_manifests (project_id, manifest_type, content, version, readiness_score)
       VALUES ($1, 'full', $2, 1, $3)
       ON CONFLICT (project_id, manifest_type) DO UPDATE
         SET content = EXCLUDED.content,
             readiness_score = EXCLUDED.readiness_score,
             version = ai_manifests.version + 1,
             updated_at = NOW()`,
      [projectId, JSON.stringify(manifestContent), readiness.total],
    );

    // Log event
    await pool.query(
      `INSERT INTO sdk_events (project_id, user_id, event_type, payload)
       VALUES ($1, $2, 'manifest_generated', $3)`,
      [projectId, userId, JSON.stringify({ score: readiness.total, hash: manifestHash })],
    );

    return res.status(200).json({
      protocol: 'AiVIS Answer Inclusion Protocol',
      version: '0.1',
      project_id: projectId,
      manifest_hash: manifestHash,
      readiness: {
        total: readiness.total,
        max: 100,
        grade: readiness.total >= 85 ? 'A' : readiness.total >= 70 ? 'B' : readiness.total >= 55 ? 'C' : 'D',
        dimensions: readiness.dimensions,
      },
      recommendations: readiness.recommendations,
      estimated_citation_lift: `+${readiness.recommendations.slice(0, 3).reduce((s, r) => s + r.lift_pct, 0)}%`,
      assets,
      next_steps: [
        `Publish /.ai/entity.json on your site root.`,
        `Serve /llms.txt at your domain root.`,
        `Inject schema.json as <script type="application/ld+json"> on your homepage.`,
        `Run \`npx @aivisguru/cli check --url ${p.officialSite || 'https://yoursite.com'}\` after publishing.`,
      ],
    });
  } catch (err: any) {
    console.error('[knowledge-manifest] error:', err?.message || err);
    return res.status(500).json({ error: 'Manifest generation failed' });
  }
});

// List project manifests
router.get('/projects', manifestAuth, async (req: Request, res: Response) => {
  try {
    await ensureSdkTables();
    const userId = (req as any).user?.id || (req as any).userId;
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.framework, p.official_site, p.created_at,
              m.readiness_score, m.updated_at as last_manifest_at
       FROM answer_sdk_projects p
       LEFT JOIN LATERAL (
         SELECT readiness_score, updated_at FROM ai_manifests
         WHERE project_id = p.id ORDER BY created_at DESC LIMIT 1
       ) m ON true
       WHERE p.user_id = $1
       ORDER BY p.created_at DESC`,
      [userId],
    );
    return res.json({ projects: rows });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to list projects' });
  }
});

// Get latest manifest for a project
router.get('/projects/:projectId', manifestAuth, async (req: Request, res: Response) => {
  try {
    await ensureSdkTables();
    const userId = (req as any).user?.id || (req as any).userId;
    const pool = getPool();

    const { rows: projRows } = await pool.query(
      `SELECT id, name, framework, official_site FROM answer_sdk_projects
       WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [req.params.projectId, userId],
    );
    if (!projRows.length) return res.status(404).json({ error: 'Project not found' });

    const { rows: manifestRows } = await pool.query(
      `SELECT content, readiness_score, version, created_at FROM ai_manifests
       WHERE project_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [req.params.projectId],
    );

    return res.json({
      project: projRows[0],
      manifest: manifestRows[0] || null,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to retrieve manifest' });
  }
});

export default router;
