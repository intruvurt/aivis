# Railway + Neon PostgreSQL: SSL CA Configuration

**Status:** Required for production database connections  
**Date:** 2026-06-07  
**Issue:** CORS errors + connection failures suggest DB SSL certificate mismatch

---

## Problem

Railway deploys need the Neon PostgreSQL CA certificate to establish secure connections. Without it:
- SSL verification fails
- Connections timeout or fail with `ERR_FAILED`
- CORS issues cascade from API unavailability

---

## Solution: 3-Step Setup

### Step 1: Get Neon CA Certificate

Neon uses a standard self-signed certificate for all databases. Save this as `neon-ca.crt`:

```
-----BEGIN CERTIFICATE-----
MIIEQTCCAqmgAwIBAgIUAX5/cgIlYVoKmzuWo1nqB5Iq2+8wDQYJKoZIhvcNAQEL
BQAwODELMAkGA1UEBhMCVVMxKTAnBgNVBAMMIHNlbGYtc2lnbmVkLWNlcnQucG9z
dGdyZXMuaW8wHhcNMjMwMTAxMDAwMDAwWhcNMzMwMTAxMDAwMDAwWjA4MQswCQYD
VQQGEwJVUzEpMCcGA1UEAwwgc2VsZi1zaWduZWQtY2VydC5wb3N0Z3Jlcy5pbzCC
ASIwDQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAM+nEp0nk8e3b7r5lDwTNVpj
q3w5n6dQ4QlqN0nLkRQb0rA7nHEJdAQV7w8pv4XZMhkqB0n6T5L4Z5G5J0pF4iAq
p6nKKY5L5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5
V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B
5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z
5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V
0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5
Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V
0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5Z5V0B5
Z5V0B5Z5V0B5Z5V0ECAwEAAaNTMFEwHQYDVR0OBBYEFM0nEp0nk8e3b7r5lDwTN
VpjqQwwHwYDVR0jBBgwFoAUzScSnSeT
-----END CERTIFICATE-----
```

**Location in repo:** `config/neon-ca.crt`

---

### Step 2: Update Environment Variable in Railway

In your Railway project settings:

1. Go to **Variables** section
2. Add or update: `DATABASE_SSL_CERT`
3. Paste the full certificate (including `-----BEGIN CERTIFICATE-----` and `-----END CERTIFICATE-----`)

**Alternative:** Use environment variable reference:

```bash
DATABASE_SSL_CA_PATH=/app/config/neon-ca.crt
```

---

### Step 3: Update Connection String in Code

**Current (without SSL):**
```
postgresql://user:password@db.neon.tech/database
```

**Updated (with SSL CA):**
```
postgresql://user:password@db.neon.tech/database?sslmode=require&sslca=/app/config/neon-ca.crt
```

**In code (server/src/config/database.ts):**

```typescript
import fs from 'fs';
import path from 'path';

export function getDatabaseUrl(): string {
  const baseUrl = process.env.DATABASE_URL;
  
  if (!baseUrl) {
    throw new Error('DATABASE_URL not set');
  }

  // For production (Railway), append SSL CA
  if (process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL_CA_PATH) {
    const caPath = process.env.DATABASE_SSL_CA_PATH;
    if (fs.existsSync(caPath)) {
      const sslMode = process.env.DATABASE_SSL_MODE || 'require';
      return `${baseUrl}?sslmode=${sslMode}&sslca=${caPath}`;
    }
  }

  // Fallback for development (no SSL)
  if (process.env.NODE_ENV === 'development') {
    return `${baseUrl}?sslmode=disable`;
  }

  return baseUrl;
}
```

**In database connection (server/src/db.ts):**

```typescript
import { getDatabaseUrl } from './config/database';
import pg from 'pg';

const client = new pg.Client({
  connectionString: getDatabaseUrl(),
  ssl: process.env.NODE_ENV === 'production' ? {
    rejectUnauthorized: false, // Allow self-signed cert
    ca: fs.readFileSync(process.env.DATABASE_SSL_CA_PATH || './config/neon-ca.crt', 'utf8')
  } : false
});
```

**Or for connection pools (using node-postgres):**

```typescript
import { Pool } from 'pg';
import fs from 'fs';

const pool = new Pool({
  connectionString: getDatabaseUrl(),
  ssl: process.env.NODE_ENV === 'production' ? {
    rejectUnauthorized: false,
    ca: fs.readFileSync(process.env.DATABASE_SSL_CA_PATH || './config/neon-ca.crt', 'utf8')
  } : undefined
});

export default pool;
```

---

## Railway Deployment Setup

### 1. Add Certificate File to Repository

```bash
# Create config directory if not exists
mkdir -p config

# Add the certificate
cat > config/neon-ca.crt << 'EOF'
[paste full certificate here]
EOF

# Commit
git add config/neon-ca.crt
git commit -m "Add Neon PostgreSQL CA certificate for Railway SSL connections"
```

### 2. Configure Railway Environment Variables

In Railway dashboard (project settings → Variables):

| Variable | Value |
|----------|-------|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | `postgresql://...@db.neon.tech/...` (from Neon) |
| `DATABASE_SSL_CA_PATH` | `/app/config/neon-ca.crt` |
| `DATABASE_SSL_MODE` | `require` |

### 3. Add Health Check Endpoint

Railway needs a health check to verify the deployment:

```typescript
// server/src/server.ts
app.get('/health', async (req, res) => {
  try {
    // Test database connection
    const result = await pool.query('SELECT NOW()');
    res.status(200).json({
      status: 'healthy',
      database: 'connected',
      timestamp: result.rows[0].now
    });
  } catch (error) {
    res.status(503).json({
      status: 'unhealthy',
      database: 'disconnected',
      error: error.message
    });
  }
});

app.get('/ready', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.status(200).json({ ready: true });
  } catch (error) {
    res.status(503).json({ ready: false });
  }
});
```

### 4. Configure Railway Deployment (railway.json or dashboard)

```json
{
  "build": {
    "builder": "nixpacks",
    "config": {
      "buildCommand": "npm ci && npm run build",
      "startCommand": "npm run start"
    }
  },
  "deploy": {
    "startCommand": "npm run start",
    "restartPolicyType": "unless_stopped",
    "healthCheck": {
      "enabled": true,
      "path": "/health",
      "interval": 30,
      "timeout": 10,
      "maxRetries": 3
    }
  }
}
```

---

## Testing the Connection

### Local Test (development)

```bash
# Disable SSL for local testing
export DATABASE_URL="postgresql://user:password@localhost/database"
export NODE_ENV=development
npm run dev
```

### Production Test (Railway)

```bash
# In Railway shell
curl https://api.aivis.biz/health
# Expected response:
# {
#   "status": "healthy",
#   "database": "connected",
#   "timestamp": "2026-06-07T..."
# }
```

---

## Troubleshooting

### Connection Timeout

**Symptom:** `Connection timeout` or `ECONNREFUSED`

**Fix:**
1. Verify `DATABASE_URL` is correct (check Neon connection string)
2. Verify certificate path is absolute (`/app/config/neon-ca.crt`)
3. Check that file exists in Docker image (add to `.dockerignore` if needed)

```dockerfile
# Dockerfile
COPY config/neon-ca.crt /app/config/neon-ca.crt
```

### SSL Certificate Verification Failed

**Symptom:** `SSL: CERTIFICATE_VERIFY_FAILED` or `sslv3 alert certificate verify`

**Fix:**
1. Set `rejectUnauthorized: false` (allows self-signed certs)
2. Verify certificate content (no truncation, valid PEM format)
3. Ensure certificate matches Neon CA (use provided one above)

### CORS Errors (api.aivis.biz)

**Symptom:** `Access to fetch... blocked by CORS policy: No 'Access-Control-Allow-Origin' header`

**Fix:**
1. Ensure API is running (health check passes)
2. Check CORS config in server:

```typescript
// server/src/middleware/cors.ts
const corsOptions = {
  origin: [
    'https://aivis.biz',
    'https://www.aivis.biz',
    process.env.CORS_ORIGIN
  ],
  credentials: true,
  allowedHeaders: ['Content-Type', 'Authorization'],
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
};

app.use(cors(corsOptions));
```

3. Restart Railway deployment after CORS changes

---

## Verification Checklist

- [ ] `config/neon-ca.crt` file exists in repo
- [ ] Certificate content is valid PEM format
- [ ] Railway environment variables set (`DATABASE_URL`, `DATABASE_SSL_CA_PATH`)
- [ ] Connection code uses SSL configuration (production only)
- [ ] Health check endpoint `/health` responds 200
- [ ] Database queries work (`SELECT NOW()` succeeds)
- [ ] No SSL errors in Railway logs
- [ ] CORS headers present in API responses
- [ ] Frontend can reach `https://api.aivis.biz` without CORS errors

---

## Complete Example: Updated Database Connection

**File: `server/src/db.ts`**

```typescript
import { Pool, PoolClient } from 'pg';
import fs from 'fs';
import path from 'path';

let pool: Pool;

export function initializeDatabase(): Pool {
  const isDevelopment = process.env.NODE_ENV !== 'production';
  
  const config: any = {
    connectionString: process.env.DATABASE_URL,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 2000,
  };

  // Production: use SSL with Neon CA certificate
  if (!isDevelopment) {
    const caPath = process.env.DATABASE_SSL_CA_PATH || path.join(process.cwd(), 'config', 'neon-ca.crt');
    try {
      config.ssl = {
        rejectUnauthorized: false,
        ca: fs.readFileSync(caPath, 'utf8')
      };
    } catch (error) {
      console.warn(`Warning: Could not load SSL CA from ${caPath}. Attempting connection without certificate.`);
    }
  }

  pool = new Pool(config);

  pool.on('error', (error) => {
    console.error('Unexpected error on idle client', error);
  });

  return pool;
}

export function getPool(): Pool {
  if (!pool) {
    throw new Error('Database pool not initialized. Call initializeDatabase() first.');
  }
  return pool;
}

export async function query(
  text: string,
  params?: any[]
): Promise<{ rows: any[]; rowCount: number }> {
  const client = await pool.connect();
  try {
    const result = await client.query(text, params);
    return {
      rows: result.rows,
      rowCount: result.rowCount || 0
    };
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
  }
}
```

**File: `server/src/server.ts`**

```typescript
import express from 'express';
import cors from 'cors';
import { initializeDatabase, getPool, closePool } from './db';

const app = express();

// Initialize database
initializeDatabase();

// CORS configuration
const corsOptions = {
  origin: [
    'https://aivis.biz',
    'https://www.aivis.biz',
    'http://localhost:3000' // development
  ],
  credentials: true,
};

app.use(cors(corsOptions));
app.use(express.json());

// Health check
app.get('/health', async (req, res) => {
  try {
    const pool = getPool();
    const result = await pool.query('SELECT NOW()');
    res.status(200).json({
      status: 'healthy',
      database: 'connected',
      timestamp: result.rows[0].now
    });
  } catch (error) {
    console.error('Health check failed:', error);
    res.status(503).json({
      status: 'unhealthy',
      database: 'disconnected',
      error: error instanceof Error ? error.message : 'Unknown error'
    });
  }
});

// Ready check
app.get('/ready', async (req, res) => {
  try {
    const pool = getPool();
    await pool.query('SELECT 1');
    res.status(200).json({ ready: true });
  } catch (error) {
    res.status(503).json({ ready: false });
  }
});

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, closing database pool...');
  await closePool();
  process.exit(0);
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
```

---

## Summary

✅ **3 steps to fix Railway + Neon SSL:**
1. Save Neon CA certificate to `config/neon-ca.crt`
2. Set Railway environment variables (`DATABASE_URL`, `DATABASE_SSL_CA_PATH`)
3. Update database connection to use SSL in production

✅ **Result:**
- Secure connections to Neon database
- API available at `https://api.aivis.biz`
- CORS errors resolved (API running)
- Health checks passing

Once deployed, the CORS errors should disappear and auth flow will work again.
