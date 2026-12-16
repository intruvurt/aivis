import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
const pushToAll = vi.fn();
vi.mock('../services/sseHub.js', () => ({ pushToAll, pushToUser: vi.fn() }));

const svc = await import('../services/notificationService.js');

describe('platform notifications never carry one user\'s activity', () => {
  beforeEach(() => { query.mockReset(); pushToAll.mockReset(); query.mockResolvedValue({ rows: [], rowCount: 0 }); });

  it('refuses to broadcast user-scoped event types', async () => {
    for (const eventType of svc.USER_SCOPED_EVENT_TYPES) {
      await expect(svc.createPlatformNotification({ eventType, title: 't', message: 'm', metadata: { userId: 'u' } }))
        .rejects.toThrow(/user-scoped/);
    }
    expect(query).not.toHaveBeenCalled();
    expect(pushToAll).not.toHaveBeenCalled();
  });

  it('still broadcasts real platform announcements', async () => {
    await svc.createPlatformNotification({ eventType: 'platform_event', title: 'Release', message: 'New version' });
    expect(query).toHaveBeenCalledTimes(1);
    expect(pushToAll).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['listNotificationsForUser', () => svc.listNotificationsForUser('u1', 10)],
    ['getUnreadNotificationCount', () => svc.getUnreadNotificationCount('u1')],
    ['markNotificationReadForUser', () => svc.markNotificationReadForUser('u1', 'n1')],
    ['markAllNotificationsReadForUser', () => svc.markAllNotificationsReadForUser('u1')],
  ])('%s excludes stored user-scoped platform rows', async (_name, call) => {
    await call();
    const platformCall = query.mock.calls.find(([sql]) => /scope = 'platform'/.test(String(sql)));
    expect(platformCall).toBeTruthy();
    const [sql, params] = platformCall!;
    expect(String(sql)).toMatch(/<> ALL\(\$\d::text\[\]\)/);
    expect(params).toContainEqual([...svc.USER_SCOPED_EVENT_TYPES]);
  });
});
