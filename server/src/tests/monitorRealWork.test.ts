import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }));
vi.mock('../agents/brandIntegrity/monitorAgent.js', () => ({ BrandIntegrityMonitorAgent: class {} }));
vi.mock('../services/notificationService.js', () => ({ createUserNotification: vi.fn(async () => undefined) }));

import { clampInterval, runScheduledMentionScan } from '../services/brandIntegrityService.js';
import { queueFullMonitorAudit } from '../services/monitorFullAudit.js';
import { QuotaEnforcementError } from '../services/quotaEnforcement.js';

describe('Brand Check scheduled mention search', () => {
  const row = { id: 'u1', tier: 'signal', brand_name: 'AiVIS', brand_domain: 'https://aivis.biz/' };

  it('runs a real search, stores results, and reports only new mentions', async () => {
    const track = vi.fn(async () => ({
      brand: 'AiVIS',
      domain: 'aivis.biz',
      sources_checked: ['reddit', 'hn'],
      sources_failed: [],
      mentions: [
        { source: 'reddit', url: 'https://r/1', title: 'old one', snippet: '' },
        { source: 'hn', url: 'https://hn/2', title: 'new one', snippet: '' },
      ],
      entity_aliases: [],
      scanned_at: '',
    }));
    const persist = vi.fn(async () => undefined);
    const notify = vi.fn(async () => ({}));
    const increment = vi.fn(async () => undefined);
    const out = await runScheduledMentionScan(row, {
      usage: async () => 2,
      increment,
      track: track as any,
      persist,
      existingUrls: async () => new Set(['https://r/1']),
      notify,
    });
    expect(track).toHaveBeenCalledWith('AiVIS', 'aivis.biz');
    expect(increment).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ ran: true, found: 2, newMentions: 1, sourcesChecked: 2 });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ monitorType: 'brand_check', important: true }));
  });

  it('never spends credits: skips and tells the user when free scans are used up', async () => {
    const track = vi.fn();
    const notify = vi.fn(async () => ({}));
    const out = await runScheduledMentionScan(row, { usage: async () => 10, track: track as any, notify });
    expect(out).toEqual({ ran: false, reason: 'free_scans_used' });
    expect(track).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ referenceId: expect.stringMatching(/^free-scans-used:/) }));
  });

  it('does nothing without a saved brand name', async () => {
    const track = vi.fn();
    const out = await runScheduledMentionScan({ ...row, brand_name: '' }, { track: track as any });
    expect(out).toEqual({ ran: false, reason: 'no_brand_name' });
    expect(track).not.toHaveBeenCalled();
  });

  it('keeps the chosen interval within 15 minutes and 24 hours', () => {
    expect(clampInterval(180)).toBe(180);
    expect(clampInterval(1)).toBe(15);
    expect(clampInterval(99999)).toBe(1440);
    expect(clampInterval('x')).toBe(60);
  });
});

describe('full-audit monitor depth', () => {
  it('charges one audit and queues the normal pipeline with a refundable charge', async () => {
    const charge = vi.fn(async () => ({ remaining: 10, limit: 400, viaPackCredits: false }));
    const enqueue = vi.fn(async () => 'job-1');
    const out = await queueFullMonitorAudit(
      { userId: 'u1', workspaceId: 'w1', url: 'https://a.com', tier: 'signal', runKey: 'rescan:r1:t' },
      { charge: charge as any, enqueue: enqueue as any },
    );
    expect(out).toEqual({ queued: true, jobId: 'job-1', via: 'monthly' });
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        quotaSource: 'atomic-check',
        idempotencyKey: 'monitor:rescan:r1:t',
        charge: expect.objectContaining({ via: 'monthly' }),
      }),
    );
  });

  it('does not queue when the user has no audits or credits left', async () => {
    const charge = vi.fn(async () => {
      throw new QuotaEnforcementError('Monthly audit quota exceeded', {} as any);
    });
    const enqueue = vi.fn();
    const out = await queueFullMonitorAudit(
      { userId: 'u1', workspaceId: 'w1', url: 'https://a.com', tier: 'signal', runKey: 'k' },
      { charge: charge as any, enqueue: enqueue as any },
    );
    expect(out.queued).toBe(false);
    expect(enqueue).not.toHaveBeenCalled();
  });
});
