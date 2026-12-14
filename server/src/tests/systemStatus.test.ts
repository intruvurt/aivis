import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({
  getPool: vi.fn(() => ({ query: vi.fn() })),
  dbConfigured: false,
}));
vi.mock('../services/aiProviders.js', () => ({
  getProviderBackoffSnapshot: vi.fn(() => ({})),
}));

import {
  buildSystemStatus,
  checkProvider,
  classifyHttpStatus,
  createStatusCache,
  PROVIDER_PROBES,
  rollUpAi,
  type ComponentStatus,
  type StatusDeps,
} from '../services/systemStatusService.js';
import { createStatusRouter } from '../routes/statusRoutes.js';

const OR_KEY = 'sk-or-test-secret-value';

function makeDeps(overrides: Partial<StatusDeps> = {}): StatusDeps {
  let t = 1_000_000;
  return {
    env: { OPENROUTER_API_KEY: OR_KEY },
    fetch: vi.fn(async () => ({ ok: true, status: 200 })),
    pingDatabase: vi.fn(async () => undefined),
    backoffSnapshot: () => ({}),
    now: () => (t += 5),
    uptimeSeconds: () => 120,
    ...overrides,
  };
}

function provider(id: string, state: ComponentStatus['state']): ComponentStatus {
  return { id, name: id, role: '', state, reason: 'ok', latency_ms: 1, checked_at: '' };
}

describe('systemStatusService', () => {
  it('reports all operational when database and OpenRouter answer', async () => {
    const snap = await buildSystemStatus(makeDeps());
    expect(snap.overall).toBe('operational');
    expect(snap.database.state).toBe('operational');
    expect(snap.ai.state).toBe('operational');
    expect(snap.ai.synthetic_fallback_active).toBe(false);
    const ids = snap.ai.providers.map((p) => p.id);
    expect(ids).toEqual(['openrouter', 'anthropic', 'deepseek', 'ollama']);
    expect(snap.ai.providers.find((p) => p.id === 'deepseek')?.state).toBe('not_configured');
  });

  it('marks database outage when not configured or the ping fails', async () => {
    expect((await buildSystemStatus(makeDeps({ pingDatabase: null }))).database.state).toBe('outage');
    const failing = await buildSystemStatus(
      makeDeps({ pingDatabase: vi.fn(async () => { throw new Error('ECONNREFUSED'); }) }),
    );
    expect(failing.database).toMatchObject({ state: 'outage', reason: 'unreachable' });
    expect(failing.overall).toBe('outage');
  });

  it('flags synthetic fallback when no AI provider is serving', async () => {
    const snap = await buildSystemStatus(makeDeps({ fetch: vi.fn(async () => ({ ok: false, status: 401 })) }));
    expect(snap.ai.state).toBe('outage');
    expect(snap.ai.synthetic_fallback_active).toBe(true);
    expect(snap.ai.summary).toContain('SYNTHETIC');
    expect(snap.ai.providers[0].reason).toBe('auth_rejected');
  });

  it('is degraded when OpenRouter is down but a fallback serves', () => {
    const ai = rollUpAi([provider('openrouter', 'outage'), provider('deepseek', 'operational')]);
    expect(ai.state).toBe('degraded');
    expect(ai.synthetic_fallback_active).toBe(false);
  });

  it('is degraded when OpenRouter has models in backoff', async () => {
    const res = await checkProvider(
      PROVIDER_PROBES[0],
      makeDeps({ backoffSnapshot: () => ({ openrouter: { modelsInBackoff: 2 } }) }),
    );
    expect(res).toMatchObject({ state: 'degraded', reason: 'models_in_backoff' });
  });

  it('classifies HTTP failures into a fixed vocabulary', () => {
    expect(classifyHttpStatus(403)).toBe('auth_rejected');
    expect(classifyHttpStatus(429)).toBe('rate_limited');
    expect(classifyHttpStatus(502)).toBe('upstream_error');
  });

  it('classifies a thrown timeout', async () => {
    const res = await checkProvider(
      PROVIDER_PROBES[0],
      makeDeps({ fetch: vi.fn(async () => { throw new Error('The operation was aborted'); }) }),
    );
    expect(res).toMatchObject({ state: 'outage', reason: 'timeout' });
  });

  it('caches snapshots so probes cannot be amplified', async () => {
    const deps = makeDeps();
    const get = createStatusCache(deps, 60_000);
    await Promise.all([get(), get(), get()]);
    await get();
    // one round = one probe per configured provider (only OpenRouter here)
    expect(deps.fetch).toHaveBeenCalledTimes(1);
    expect(deps.pingDatabase).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/status', () => {
  it('returns a public snapshot without secrets or hosts', async () => {
    const app = express();
    app.use(
      '/api/status',
      createStatusRouter(
        makeDeps({
          env: { OPENROUTER_API_KEY: OR_KEY, OLLAMA_BASE_URL: 'http://10.0.0.5:11434' },
          fetch: vi.fn(async () => { throw new Error(`connect ECONNREFUSED 10.0.0.5 ${OR_KEY}`); }),
        }),
      ),
    );
    const res = await request(app).get('/api/status');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('max-age=30');
    expect(res.body.overall).toBe('outage');
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(OR_KEY);
    expect(raw).not.toContain('10.0.0.5');
    expect(raw).not.toContain('ECONNREFUSED');
  });
});
