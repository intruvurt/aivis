import { describe, expect, it, vi } from 'vitest';
import { readRequestedSiteId, resolveSiteScope, siteScopeFromRequest } from '../services/siteScope.js';

const SITE = '11111111-2222-4333-8444-555555555555';

function fakeDb(rows: any[]) {
  return { query: vi.fn(async () => ({ rows })) };
}

describe('readRequestedSiteId', () => {
  it('reads site_id from the query first, then a JSON body', () => {
    expect(readRequestedSiteId({ query: { site_id: ` ${SITE} ` } })).toBe(SITE);
    expect(readRequestedSiteId({ query: {}, body: { site_id: SITE } })).toBe(SITE);
    expect(readRequestedSiteId({ query: {}, body: {} })).toBe('');
  });

  it('ignores non-string values (arrays from repeated params)', () => {
    expect(readRequestedSiteId({ query: { site_id: [SITE, SITE] } })).toBe('');
  });
});

describe('resolveSiteScope', () => {
  it('returns no site when none was requested, without querying', async () => {
    const db = fakeDb([]);
    await expect(resolveSiteScope(db, 'u1', '')).resolves.toEqual({ ok: true, site: null });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('rejects a malformed id with 400 and never queries', async () => {
    const db = fakeDb([]);
    const r = await resolveSiteScope(db, 'u1', "x' OR 1=1 --");
    expect(r).toMatchObject({ ok: false, status: 400, code: 'INVALID_SITE_ID' });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('returns 404 when the site is not in a workspace the user belongs to', async () => {
    const db = fakeDb([]);
    const r = await resolveSiteScope(db, 'u1', SITE);
    expect(r).toMatchObject({ ok: false, status: 404, code: 'SITE_NOT_FOUND' });
    const [sql, params] = db.query.mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toMatch(/JOIN workspace_members wm/);
    expect(sql).toMatch(/wm\.user_id = \$2/);
    expect(params).toEqual([SITE, 'u1']);
  });

  it('returns 404 without a user id', async () => {
    const db = fakeDb([{ id: SITE, domain: 'a.com', workspace_id: 'w' }]);
    await expect(resolveSiteScope(db, '', SITE)).resolves.toMatchObject({ ok: false, status: 404 });
    expect(db.query).not.toHaveBeenCalled();
  });

  it('returns the site when the user is a member of its workspace', async () => {
    const db = fakeDb([{ id: SITE, domain: 'example.com', workspace_id: 'ws1' }]);
    await expect(resolveSiteScope(db, 'u1', SITE)).resolves.toEqual({
      ok: true,
      site: { siteId: SITE, domain: 'example.com', workspaceId: 'ws1' },
    });
  });
});

describe('siteScopeFromRequest', () => {
  it('writes the error response and reports it handled', async () => {
    const json = vi.fn();
    const res = { status: vi.fn(() => ({ json })) };
    const out = await siteScopeFromRequest(fakeDb([]), { query: { site_id: SITE }, user: { id: 'u1' } }, res);
    expect(out).toEqual({ handled: true });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ code: 'SITE_NOT_FOUND' }));
  });

  it('passes through when no site was requested', async () => {
    const res = { status: vi.fn() };
    const out = await siteScopeFromRequest(fakeDb([]), { query: {}, user: { id: 'u1' } }, res as any);
    expect(out).toEqual({ handled: false, site: null });
    expect(res.status).not.toHaveBeenCalled();
  });
});
