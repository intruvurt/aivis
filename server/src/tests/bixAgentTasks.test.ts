import { describe, it, expect, vi, beforeEach } from 'vitest';

// Minimal scripted pg pool: each test pushes handlers keyed by SQL fragment.
type Handler = { match: RegExp; rows: any[]; rowCount?: number };
const handlers: Handler[] = [];
const calls: Array<{ sql: string; params: unknown[] }> = [];
let claimedTask: any = null;

const query = vi.fn(async (sql: string, params: unknown[] = []) => {
  calls.push({ sql, params });
  if (/UPDATE agent_tasks\s+SET status = 'running'/.test(sql)) {
    const t = claimedTask;
    claimedTask = null;
    return { rows: t ? [t] : [], rowCount: t ? 1 : 0 };
  }
  const h = handlers.find((x) => x.match.test(sql));
  return { rows: h?.rows ?? [], rowCount: h?.rowCount ?? h?.rows.length ?? 0 };
});

vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
vi.mock('../services/notificationService.js', () => ({ createUserNotification: vi.fn(async () => undefined) }));
vi.mock('../services/sseHub.js', () => ({ pushToUser: vi.fn() }));
vi.mock('../services/mentionTracker.js', () => ({ trackBrandMentions: vi.fn(), persistMentionScan: vi.fn() }));
vi.mock('../services/tenantService.js', () => ({
  ensureDefaultWorkspaceForUser: vi.fn(async () => ({ workspaceId: '11111111-1111-1111-1111-111111111111' })),
}));
vi.mock('../services/scheduledRescanService.js', () => ({
  createScheduledRescan: vi.fn(async () => ({ id: 'r1' })),
}));

import { processNextTask } from '../services/agentTaskService.js';
import { createScheduledRescan } from '../services/scheduledRescanService.js';

function queue(task_type: string, payload: Record<string, unknown>) {
  claimedTask = { id: 't1', user_id: 'u1', task_type, payload, status: 'pending' };
}
const finalStatus = () => {
  const c = calls.find((x) => /SET status = '(completed|failed)'/.test(x.sql));
  return { status: c?.sql.match(/'(completed|failed)'/)?.[1], detail: String(c?.params[0] ?? '') };
};

beforeEach(() => {
  handlers.length = 0;
  calls.length = 0;
  query.mockClear();
  vi.mocked(createScheduledRescan).mockClear();
});

describe('BIX add_competitor task', () => {
  it('inserts with a nickname and no target_url column (old insert always failed)', async () => {
    handlers.push({ match: /COUNT\(\*\)::text AS count FROM competitor_tracking/, rows: [{ count: '0' }] });
    handlers.push({ match: /INSERT INTO competitor_tracking/, rows: [{ id: 'c1', inserted: true }] });
    queue('add_competitor', { url: 'Example.com', tier: 'alignment' });
    await processNextTask();
    const insert = calls.find((c) => /INSERT INTO competitor_tracking/.test(c.sql))!;
    expect(insert.sql).not.toMatch(/target_url/);
    expect(insert.params[1]).toBe('https://example.com/');
    expect(insert.params[2]).toBe('example.com');
    expect(finalStatus().status).toBe('completed');
  });

  it('fails cleanly when the plan competitor limit is used up', async () => {
    handlers.push({ match: /COUNT\(\*\)::text AS count FROM competitor_tracking/, rows: [{ count: '1' }] });
    queue('add_competitor', { url: 'rival.com', tier: 'alignment' });
    await processNextTask();
    expect(calls.some((c) => /INSERT INTO competitor_tracking/.test(c.sql))).toBe(false);
    expect(finalStatus()).toMatchObject({ status: 'failed' });
    expect(finalStatus().detail).toMatch(/allows 1 competitor/);
  });
});

describe('BIX run_citation_test task', () => {
  it('fills the NOT NULL url and queries columns from the latest audit', async () => {
    handlers.push({ match: /SELECT url FROM audits/, rows: [{ url: 'https://acme.io/' }] });
    handlers.push({ match: /COUNT\(\*\)::text AS count FROM citation_tests/, rows: [{ count: '0' }] });
    handlers.push({ match: /INSERT INTO citation_tests/, rows: [{ id: 'ct1' }] });
    queue('run_citation_test', { query: 'best ai visibility tool', tier: 'alignment' });
    await processNextTask();
    const insert = calls.find((c) => /INSERT INTO citation_tests/.test(c.sql))!;
    expect(insert.params[2]).toBe('https://acme.io/');
    expect(JSON.parse(String(insert.params[3]))).toEqual(['best ai visibility tool']);
    expect(finalStatus().status).toBe('completed');
  });

  it('fails with a clear message when the user has no audited site', async () => {
    handlers.push({ match: /SELECT url FROM audits/, rows: [] });
    queue('run_citation_test', { query: 'anything', tier: 'alignment' });
    await processNextTask();
    expect(finalStatus().status).toBe('failed');
    expect(finalStatus().detail).toMatch(/Run an audit first/);
  });

  it('refuses Starter, because citation testing starts at Alignment', async () => {
    handlers.push({ match: /SELECT url FROM audits/, rows: [{ url: 'https://acme.io/' }] });
    queue('run_citation_test', { query: 'anything', tier: 'starter' });
    await processNextTask();
    expect(calls.some((c) => /INSERT INTO citation_tests/.test(c.sql))).toBe(false);
    expect(finalStatus().status).toBe('failed');
    expect(finalStatus().detail).toMatch(/Alignment/);
  });

  it('stops an Alignment trial user after 2 citation tests in a week', async () => {
    handlers.push({ match: /SELECT url FROM audits/, rows: [{ url: 'https://acme.io/' }] });
    handlers.push({ match: /COUNT\(\*\)::text AS count FROM citation_tests/, rows: [{ count: '2' }] });
    handlers.push({
      match: /FROM users WHERE id/,
      rows: [{ role: 'user', trial_ends_at: new Date(Date.now() + 5 * 86_400_000).toISOString() }],
    });
    handlers.push({ match: /FILTER \(WHERE created_at >=/, rows: [{ total: '2', week: '2' }] });
    queue('run_citation_test', { query: 'anything', tier: 'alignment' });
    await processNextTask();
    expect(calls.some((c) => /INSERT INTO citation_tests/.test(c.sql))).toBe(false);
    expect(finalStatus().status).toBe('failed');
    expect(finalStatus().detail).toMatch(/2 citation tests per week/);
  });
});

describe('BIX schedule_rescan task', () => {
  it('rejects a frequency the plan does not include', async () => {
    queue('schedule_rescan', { url: 'acme.io', frequency: 'daily', tier: 'starter' });
    await processNextTask();
    expect(createScheduledRescan).not.toHaveBeenCalled();
    expect(finalStatus().detail).toMatch(/monthly/);
  });

  it('schedules an allowed frequency in the default workspace', async () => {
    handlers.push({ match: /SELECT 1 FROM scheduled_rescans/, rows: [] });
    handlers.push({ match: /COUNT\(\*\)::text AS count FROM scheduled_rescans/, rows: [{ count: '0' }] });
    queue('schedule_rescan', { url: 'acme.io', frequency: 'weekly', tier: 'alignment' });
    await processNextTask();
    expect(createScheduledRescan).toHaveBeenCalledWith(
      'u1',
      '11111111-1111-1111-1111-111111111111',
      'https://acme.io/',
      'weekly',
    );
    expect(finalStatus().status).toBe('completed');
  });
});

describe('BIX schedule_audits task', () => {
  it('does not mark the task completed when it only queued the audit', async () => {
    handlers.push({ match: /INSERT INTO scheduled_rescans/, rows: [{ id: 'sched-1' }] });
    queue('schedule_audits', { urls: ['aivis.biz'], tier: 'signal' });
    await processNextTask();
    expect(finalStatus().status).toBeUndefined();
    const upsert = calls.find((c) => /INSERT INTO scheduled_rescans/.test(c.sql))!;
    // The user asked for an audit now: an unchanged page must not be skipped.
    expect(upsert.sql).toMatch(/last_change_fingerprint = NULL/);
    const saved = calls.find((c) => /UPDATE agent_tasks SET result = \$1 WHERE id = \$2/.test(c.sql))!;
    expect(JSON.parse(String(saved.params[0]))).toMatchObject({
      urls: ['https://aivis.biz/'],
      pending_schedule_ids: ['sched-1'],
      audits: [],
    });
  });
});
