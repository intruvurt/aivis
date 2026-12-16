/**
 * BIX "schedule audit" tasks must not report success before an audit is saved.
 *
 * Before: the task was marked completed ("Scheduled 1 URL(s) for auditing")
 * as soon as a scheduled_rescans row existed, even when the audit was later
 * skipped (unchanged page), switched off (plan), or never ran at all. Now the
 * task stays running and is settled by the scheduled audit loop.
 *
 * Runs the real SQL (jsonb `?`, CASE on status) against Postgres when
 * DATABASE_URL is set, on a temp agent_tasks table with the production columns.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import pg from 'pg';

const db = vi.hoisted(() => ({ client: null as null | { query: (...args: any[]) => any } }));
const notifications = vi.hoisted(() => [] as Array<Record<string, any>>);

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({ query: (...args: any[]) => db.client!.query(...args) }),
}));
vi.mock('../services/notificationService.js', () => ({
  createUserNotification: vi.fn(async (n: Record<string, any>) => {
    notifications.push(n);
  }),
}));
vi.mock('../services/sseHub.js', () => ({ pushToUser: vi.fn() }));
vi.mock('../services/mentionTracker.js', () => ({ trackBrandMentions: vi.fn(), persistMentionScan: vi.fn() }));
vi.mock('../services/tenantService.js', () => ({ ensureDefaultWorkspaceForUser: vi.fn(async () => null) }));
vi.mock('../services/scheduledRescanService.js', () => ({ createScheduledRescan: vi.fn() }));

import {
  failStaleQueuedAuditTasks,
  QUEUED_AUDIT_DEADLINE_MS,
  settleScheduledAuditTasks,
} from '../services/agentTaskService.js';

const URL_ = String(process.env.DATABASE_URL || '').trim();
const describeIfDb = URL_ ? describe : describe.skip;
const USER = '00000000-0000-0000-0000-0000000000a1';
let client: pg.Client | null = null;

async function insertRunning(result: Record<string, unknown>, startedMinutesAgo = 1): Promise<string> {
  const { rows } = await client!.query(
    `INSERT INTO agent_tasks (user_id, task_type, payload, status, result, started_at)
     VALUES ($1, 'schedule_audits', $2, 'running', $3, NOW() - ($4 || ' minutes')::interval)
     RETURNING id`,
    [USER, JSON.stringify({ urls: ['aivis.biz'] }), JSON.stringify(result), String(startedMinutesAgo)],
  );
  return rows[0].id;
}
async function task(id: string) {
  const { rows } = await client!.query(`SELECT * FROM agent_tasks WHERE id = $1`, [id]);
  return rows[0];
}

describeIfDb('BIX queued audits (real SQL)', () => {
  beforeAll(async () => {
    client = new pg.Client({ connectionString: URL_ });
    await client.connect();
    db.client = client;
    await client.query(`CREATE TEMP TABLE agent_tasks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      task_type VARCHAR(40) NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}',
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      result JSONB,
      error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      started_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ
    )`);
  });
  afterAll(async () => {
    await client?.end();
  });
  beforeEach(async () => {
    notifications.length = 0;
    await client!.query('DELETE FROM agent_tasks');
  });

  const queued = (ids: string[], urls: string[]) => ({
    scheduled_count: urls.length,
    urls,
    pending_schedule_ids: ids,
    pending_urls: urls,
    audits: [],
    failures: [],
  });

  it('completes only when the audit is saved, and links the report', async () => {
    const id = await insertRunning(queued(['s1'], ['https://aivis.biz/']));
    const n = await settleScheduledAuditTasks({
      userId: USER,
      scheduleId: 's1',
      url: 'https://aivis.biz/',
      outcome: { kind: 'completed', auditId: 'a-123', score: 72 },
    });
    expect(n).toBe(1);
    const t = await task(id);
    expect(t.status).toBe('completed');
    expect(t.completed_at).not.toBeNull();
    expect(t.result.audits).toEqual([{ url: 'https://aivis.biz/', audit_id: 'a-123', score: 72 }]);
    expect(t.result.pending_schedule_ids).toEqual([]);
    expect(notifications[0]).toMatchObject({ title: 'Audit saved: https://aivis.biz/' });
    expect(notifications[0].metadata.audit_id).toBe('a-123');
  });

  it('stays running while other URLs are still waiting', async () => {
    const id = await insertRunning(queued(['s1', 's2'], ['https://a.com/', 'https://b.com/']));
    await settleScheduledAuditTasks({
      userId: USER,
      scheduleId: 's1',
      url: 'https://a.com/',
      outcome: { kind: 'completed', auditId: 'a-1' },
    });
    const t = await task(id);
    expect(t.status).toBe('running');
    expect(t.completed_at).toBeNull();
    expect(t.result.pending_schedule_ids).toEqual(['s2']);
  });

  it('fails with a plain reason when the audit was skipped or failed', async () => {
    const id = await insertRunning(queued(['s1'], ['https://aivis.biz/']));
    await settleScheduledAuditTasks({
      userId: USER,
      scheduleId: 's1',
      url: 'https://aivis.biz/',
      outcome: { kind: 'skipped', reason: 'scrape_unavailable' },
    });
    const t = await task(id);
    expect(t.status).toBe('failed');
    expect(t.error).toMatch(/could not be loaded, so no audit was saved/);
    expect(t.error).not.toMatch(/scrape_unavailable/);
    expect(notifications[0].title).toBe('Audit not saved: https://aivis.biz/');
  });

  it('ignores schedules that belong to no waiting task', async () => {
    const id = await insertRunning(queued(['s1'], ['https://aivis.biz/']));
    const n = await settleScheduledAuditTasks({
      userId: USER,
      scheduleId: 'other',
      url: 'https://x.com/',
      outcome: { kind: 'completed', auditId: 'a-9' },
    });
    expect(n).toBe(0);
    expect((await task(id)).status).toBe('running');
  });

  it('fails queued audits that never ran, instead of leaving them pending', async () => {
    const stale = await insertRunning(queued(['s1'], ['https://aivis.biz/']), QUEUED_AUDIT_DEADLINE_MS / 60000 + 5);
    const fresh = await insertRunning(queued(['s2'], ['https://b.com/']), 2);
    expect(await failStaleQueuedAuditTasks()).toBe(1);
    expect((await task(stale)).status).toBe('failed');
    expect((await task(stale)).error).toMatch(/did not run within 30 minutes/);
    expect((await task(fresh)).status).toBe('running');
  });
});
