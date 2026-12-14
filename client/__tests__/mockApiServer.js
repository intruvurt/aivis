import http from 'http';
import { URL } from 'url';

let server = null;
const PORT = 3001;

const users = new Map();
const audits = new Map();

function json(res, status, body, req) {
  const payload = JSON.stringify(body);
  const origin = req && req.headers && req.headers.origin ? req.headers.origin : '*';
  const headers = {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PUT, DELETE',
  };
  if (origin && origin !== '*') {
    headers['Access-Control-Allow-Credentials'] = 'true';
  }
  res.writeHead(status, headers);
  res.end(payload);
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => (data += chunk));
    req.on('end', () => {
      try {
        if (!data) return resolve(null);
        return resolve(JSON.parse(data));
      } catch (err) {
        return reject(err);
      }
    });
    req.on('error', reject);
  });
}

function findUserByToken(token) {
  for (const user of users.values()) {
    if (user.token === token) return user;
  }
  return null;
}

export function startMockApiServer(port = PORT) {
  return new Promise((resolve) => {
    if (server) return resolve(server);
    server = http.createServer(async (req, res) => {
      try {
        const url = new URL(req.url, `http://localhost:${port}`);
        console.log(`[mockApi] ${req.method} ${url.pathname}`);
        // Handle CORS preflight
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Headers': 'Content-Type, Authorization',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PUT, DELETE',
            'Access-Control-Allow-Credentials': 'true',
          });
          return res.end();
        }

        // proceed to request handling below
      } catch (err) {
        // fall through to main handler to preserve behavior
      }
      const url = new URL(req.url, `http://localhost:${port}`);
      try {
        if (req.method === 'POST' && url.pathname === '/api/auth/signup') {
          const body = await parseBody(req);
          const email = String(body?.email || '').toLowerCase();
          if (users.has(email)) {
            return json(res, 409, { message: 'User exists' }, req);
          }
          const id = `user-${Date.now()}`;
          const token = `token-${Date.now()}`;
          const workspaceId = `ws-${Date.now()}`;
          const user = {
            id,
            email,
            workspace_id: workspaceId,
            password: body?.password || 'pwd',
            token,
          };
          users.set(email, user);
          return json(res, 201, { token, user, workspace: { id: workspaceId } }, req);
        }

        if (req.method === 'POST' && url.pathname === '/api/auth/signin') {
          const body = await parseBody(req);
          const email = String(body?.email || '').toLowerCase();
          const user = users.get(email);
          if (!user || user.password !== body?.password) {
            return json(res, 401, { error: 'Invalid credentials' }, req);
          }
          return json(res, 200, { token: user.token, user }, req);
        }

        if (req.method === 'GET' && url.pathname === '/api/analytics') {
          const auth = req.headers.authorization || '';
          const token = auth.split(' ')[1];
          const user = findUserByToken(token);
          if (!user) return json(res, 401, { error: 'Unauthorized' }, req);
          return json(res, 200, { usage_this_month: 1 }, req);
        }

        if (req.method === 'POST' && url.pathname === '/api/analyze') {
          const auth = req.headers.authorization || '';
          const token = auth.split(' ')[1];
          const user = findUserByToken(token);
          if (!user) return json(res, 401, { error: 'Unauthorized' }, req);
          const body = await parseBody(req);
          const auditId = `audit-${Date.now()}`;
          const result = {
            id: auditId,
            url: body?.url || 'https://example.com',
            visibility_score: 50,
            analyzed_at: new Date().toISOString(),
            evidence: [],
            user_id: user.id,
            analysis_integrity: { mode: 'live', model_count: 1, evidence_items: 0 },
          };
          audits.set(auditId, { id: auditId, status: 'completed', result, user_id: user.id });
          console.log(`[mockApi] created audit ${auditId} for user ${user.id}`);
          return json(res, 200, { success: true, id: auditId, result: { audit_id: auditId } }, req);
        }

        if (req.method === 'GET' && url.pathname.startsWith('/api/audits/')) {
          const parts = url.pathname.split('/');
          const id = parts[3];
          const auth = req.headers.authorization || '';
          const token = auth.split(' ')[1];
          console.log(`[mockApi] GET /api/audits/${id} auth=${String(auth).slice(0, 20)}`);
          const user = findUserByToken(token);
          if (!user) return json(res, 401, { error: 'Unauthorized' }, req);
          const audit = audits.get(id);
          if (!audit) return json(res, 404, { error: 'Not found' }, req);
          return json(
            res,
            200,
            {
              status: audit.status,
              result: audit.result,
              id: audit.id,
              user_id: audit.user_id,
              userId: audit.user_id,
            },
            req
          );
        }

        return json(res, 404, { error: 'Not found' }, req);
      } catch (err) {
        return json(res, 500, { error: String(err?.message || err) }, req);
      }
    });

    server.listen(port, '127.0.0.1', () => {
      console.log(`[mockApi] listening on 127.0.0.1:${port}`);
      resolve(server);
    });
  });
}

export function stopMockApiServer() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.close(() => {
      server = null;
      users.clear();
      audits.clear();
      resolve();
    });
  });
}
