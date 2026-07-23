import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import express from 'express';

vi.mock('../../services/postgresql.js', () => ({
    getPool: () => ({
        connect: async () => ({
            query: async (sql: string) => {
                const s = String(sql || '').toLowerCase();
                // Return a valid client for client lookup so we reach code validation
                if (s.includes('from oauth_clients')) {
                    return { rows: [{ id: 1, client_id: 'cli' }] };
                }
                // For code lookup and others, return empty to simulate not-found code
                return { rows: [] };
            },
            release: () => { },
        }),
    }),
}));

import oauthRoutes from '../../routes/oauthRoutes.js';

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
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
        // Send a well-formed form request but with an unknown authorization code
        const res = await request(app)
            .post('/api/oauth/token')
            .set('Content-Type', 'application/x-www-form-urlencoded')
            .send('grant_type=authorization_code&code=unknowncode&redirect_uri=https%3A%2F%2Fapp.example%2Fcb&client_id=cli&client_secret=sek');

        // The request should pass the Content-Type gate and reach token validation
        // Since the code does not exist, token endpoint should return invalid_grant
        expect(res.status).toBe(400);
        expect(res.body).toHaveProperty('error', 'invalid_grant');
    });
});
