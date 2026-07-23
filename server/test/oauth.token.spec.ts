import { describe, it, expect, vi, beforeAll } from 'vitest';
import request from 'supertest';
import express from 'express';

// Mock the postgres pool so the route can be mounted without touching a real DB.
vi.mock('../src/services/postgresql.js', () => {
    return {
        getPool: () => ({
            connect: async () => ({
                query: async () => ({ rows: [] }),
                release: () => { },
            }),
        }),
    };
});

import oauthRoutes from '../src/routes/oauthRoutes.js';

const app = express();
// Mount router at same base path used in production
app.use('/api/oauth', oauthRoutes);

describe('OAuth /token Content-Type guard', () => {
    it('returns 400 for application/json Content-Type', async () => {
        const res = await request(app)
            .post('/api/oauth/token')
            .set('Content-Type', 'application/json')
            .send(JSON.stringify({}));

        expect(res.status).toBe(400);
        expect(res.body).toHaveProperty('error', 'invalid_request');
        expect(res.body).toHaveProperty('error_description');
    });

    it('does not return 400 for application/x-www-form-urlencoded (reaches token validation)', async () => {
        const res = await request(app)
            .post('/api/oauth/token')
            .set('Content-Type', 'application/x-www-form-urlencoded')
            .send('grant_type=authorization_code');

        // We don't assert a successful token issuance here — only that the request
        // passed the Content-Type guard and reached token validation logic.
        expect(res.status).not.toBe(400);
    });
});
