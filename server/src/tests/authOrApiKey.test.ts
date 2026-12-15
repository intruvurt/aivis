import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const validateApiKey = vi.fn();
const getUserById = vi.fn();
const authRequired = vi.fn();

vi.mock('../services/apiKeyService.js', () => ({ validateApiKey: (...a: unknown[]) => validateApiKey(...a) }));
vi.mock('../models/User.js', () => ({ getUserById: (...a: unknown[]) => getUserById(...a) }));
vi.mock('../middleware/authRequired.js', () => ({ authRequired: (...a: unknown[]) => authRequired(...a) }));

const { authRequiredOrApiKey } = await import('../middleware/authOrApiKey.js');

function app(scope?: string) {
  const a = express();
  a.post('/x', authRequiredOrApiKey(scope), (req, res) => {
    res.json({ user: (req as any).user, workspace: (req as any).workspace ?? null, apiKeyId: (req as any).apiKeyId ?? null });
  });
  return a;
}

describe('authRequiredOrApiKey', () => {
  beforeEach(() => {
    validateApiKey.mockReset();
    getUserById.mockReset();
    authRequired.mockReset();
    authRequired.mockImplementation((_req, res) => res.status(401).json({ code: 'NO_TOKEN' }));
  });

  it('delegates non-API-key requests to authRequired (session/JWT path)', async () => {
    authRequired.mockImplementation((req, _res, next) => { (req as any).user = { id: 'u-jwt' }; next(); });
    const res = await request(app()).post('/x').set('Authorization', 'Bearer eyJhbGciOi.jwt.sig');
    expect(res.status).toBe(200);
    expect(res.body.user.id).toBe('u-jwt');
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('delegates requests with no Authorization header to authRequired', async () => {
    const res = await request(app()).post('/x');
    expect(res.status).toBe(401);
    expect(authRequired).toHaveBeenCalledOnce();
    expect(validateApiKey).not.toHaveBeenCalled();
  });

  it('accepts a valid avis_ key and populates user, workspace and key id', async () => {
    validateApiKey.mockResolvedValue({ ok: true, keyId: 'k1', userId: 'u1', workspaceId: 'w1', scopes: ['read:audits'], tier: 'alignment' });
    getUserById.mockResolvedValue({ id: 'u1', email: 'a@b.c', tier: 'observer' });
    const res = await request(app()).post('/x').set('Authorization', 'Bearer avis_abc123');
    expect(res.status).toBe(200);
    expect(validateApiKey).toHaveBeenCalledWith('avis_abc123');
    expect(res.body.user).toMatchObject({ id: 'u1', tier: 'alignment' });
    expect(res.body.workspace).toEqual({ id: 'w1' });
    expect(res.body.apiKeyId).toBe('k1');
    expect(authRequired).not.toHaveBeenCalled();
  });

  it('rejects an invalid key with 401 and never falls back to the session path', async () => {
    validateApiKey.mockResolvedValue({ ok: false, reason: 'invalid' });
    const res = await request(app()).post('/x').set('Authorization', 'Bearer avis_bad');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_API_KEY');
    expect(authRequired).not.toHaveBeenCalled();
  });

  it('rejects an expired key with 401 API_KEY_EXPIRED', async () => {
    validateApiKey.mockResolvedValue({ ok: false, reason: 'expired' });
    const res = await request(app()).post('/x').set('Authorization', 'Bearer avis_old');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('API_KEY_EXPIRED');
  });

  it('rejects a key on a plan without API access with 403', async () => {
    validateApiKey.mockResolvedValue({ ok: false, reason: 'tier_blocked' });
    const res = await request(app()).post('/x').set('Authorization', 'Bearer avis_free');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_LOCKED');
  });

  it('enforces the required scope', async () => {
    validateApiKey.mockResolvedValue({ ok: true, keyId: 'k1', userId: 'u1', workspaceId: 'w1', scopes: ['read:audits'], tier: 'alignment' });
    getUserById.mockResolvedValue({ id: 'u1' });
    const res = await request(app('write:audits')).post('/x').set('Authorization', 'Bearer avis_ro');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INSUFFICIENT_SCOPE');
    expect(getUserById).not.toHaveBeenCalled();
  });

  it('rejects a key whose user no longer exists', async () => {
    validateApiKey.mockResolvedValue({ ok: true, keyId: 'k1', userId: 'gone', workspaceId: 'w1', scopes: [], tier: 'alignment' });
    getUserById.mockResolvedValue(null);
    const res = await request(app()).post('/x').set('Authorization', 'Bearer avis_orphan');
    expect(res.status).toBe(401);
  });

  it('returns 500 (not a pass-through) when key validation throws', async () => {
    validateApiKey.mockRejectedValue(new Error('db down'));
    const res = await request(app()).post('/x').set('Authorization', 'Bearer avis_x');
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('AUTH_ERROR');
  });
});
