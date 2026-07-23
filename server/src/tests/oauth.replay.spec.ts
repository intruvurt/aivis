import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import express from 'express';

const logInvalidApiKey = vi.fn();
const logMalformedPayload = vi.fn();
const sanitizeAndLogError = vi.fn();
vi.mock('../../lib/securityEventLogger.js', () => ({
    logInvalidApiKey,
    logMalformedPayload,
    sanitizeAndLogError,
}));

const authCodeState = {
    id: 1,
    user_id: 'user-42',
    redirect_uri: 'https://app.example/cb',
    scopes: JSON.stringify(['read:audits']),
    expires_at: new Date(Date.now() + 60 * 1000).toISOString(),
    redeemed: false,
    locked: false,
};

function makeMockPool() {
    let waitingResolvers: Array<() => void> = [];

    const client = {
        async query(sql: string, params?: any[]) {
            const s = String(sql || '').toLowerCase();
            if (s.includes('from oauth_clients')) {
                return { rows: [{ id: 1, client_id: params?.[0] || 'aivis_client' }] };
            }
            if (s.includes('from oauth_authorization_codes') && s.includes('for update')) {
                if (authCodeState.locked) {
                    await new Promise<void>((resolve) => waitingResolvers.push(resolve));
                }
                authCodeState.locked = true;
                return { rows: [{ id: authCodeState.id, user_id: authCodeState.user_id, redirect_uri: authCodeState.redirect_uri, scopes: authCodeState.scopes, expires_at: authCodeState.expires_at, redeemed: authCodeState.redeemed }] };
            }
            if (s.startsWith('update oauth_authorization_codes set redeemed')) {
                authCodeState.redeemed = true;
                authCodeState.locked = false;
                while (waitingResolvers.length) waitingResolvers.shift()!();
                return { rowCount: 1 };
            }
            if (s.startsWith('insert into oauth_tokens')) {
                return { rowCount: 1 };
            }
            if (s.includes('select tier from users')) {
                return { rows: [{ tier: 'alignment' }] };
            }
            if (s === 'begin' || s === 'commit' || s === 'rollback') {
                return { rows: [] };
            }
            return { rows: [] };
        },
        release() { },
    };
    return {
        connect: async () => client,
    };
}

vi.mock('../../services/postgresql.js', () => ({
    getPool: () => makeMockPool(),
}));

import oauthRoutes from '../../routes/oauthRoutes.js';

function makeApp() {
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    app.use('/api/oauth', oauthRoutes);
    return app;
}

describe('OAuth authorization code lifecycle', () => {
    beforeEach(() => {
        authCodeState.redeemed = false;
        authCodeState.locked = false;
        logInvalidApiKey.mockClear();
        logMalformedPayload.mockClear();
        sanitizeAndLogError.mockClear();
    });

    it('prevents authorization code replay (sequential)', async () => {
        const app = makeApp();
        const body = 'grant_type=authorization_code&code=mycode&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&client_id=cli&client_secret=sec';

        const r1 = await request(app).post('/api/oauth/token').set('Content-Type', 'application/x-www-form-urlencoded').send(body);
        expect(r1.status).toBe(200);
        expect(r1.body).toHaveProperty('access_token');

        const r2 = await request(app).post('/api/oauth/token').set('Content-Type', 'application/x-www-form-urlencoded').send(body);
        expect(r2.status).toBe(400);
        expect(r2.body).toHaveProperty('error', 'invalid_grant');
    });

    it('allows only one success in concurrent redemption', async () => {
        const app = makeApp();
        const body = 'grant_type=authorization_code&code=mycode&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&client_id=cli&client_secret=sec';

        const [a, b] = await Promise.all([
            request(app).post('/api/oauth/token').set('Content-Type', 'application/x-www-form-urlencoded').send(body),
            request(app).post('/api/oauth/token').set('Content-Type', 'application/x-www-form-urlencoded').send(body),
        ]);

        const statuses = [a.status, b.status];
        expect(statuses).toContain(200);
        expect(statuses).toContain(400);
    });

    it('logs invalid client without exposing secret', async () => {
        // Re-mock postgresql to return no client rows
        vi.doMock('../../services/postgresql.js', () => ({
            getPool: () => ({
                connect: async () => ({
                    query: async (sql: string) => ({ rows: [] }),
                    release() { },
                }),
            }),
        }), { virtual: true });

        const freshOauth = (await import('../../routes/oauthRoutes.js')).default;
        const app = express();
        app.use(express.json());
        app.use(express.urlencoded({ extended: false }));
        app.use('/api/oauth', freshOauth);

        const res = await request(app)
            .post('/api/oauth/token')
            .set('Content-Type', 'application/x-www-form-urlencoded')
            .send('grant_type=authorization_code&code=mycode&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&client_id=cli&client_secret=very-secret');

        expect(res.status).toBe(401);
        expect(logInvalidApiKey).toHaveBeenCalled();
        const combined = logInvalidApiKey.mock.calls.map((c) => JSON.stringify(c)).join(' ');
        expect(combined).not.toContain('very-secret');
    });
});
