# PgBouncer Pooling Behavior — Expected vs. Actual

## What We Know (Static Proof) ✅

1. **Application is compatible**: No code changes needed, parameterized queries only
2. **No transaction-mode traps**: No `SET`, `LISTEN`, `NOTIFY`, `pg_advisory_lock` found
3. **Pool configuration is reasonable**: `max: 10`, `statement_timeout: 120000`, `allowExitOnIdle: false`
4. **Dual-URL pattern is correct**: `DATABASE_URL` (PgBouncer) vs. `DATABASE_DIRECT_URL` (Direct Postgres)

---

## What We Cannot Predict (Requires Measurement)

The actual number of PostgreSQL connections depends on several runtime factors that are outside the codebase:

| Factor                               | Control                | Dependency                               |
| ------------------------------------ | ---------------------- | ---------------------------------------- |
| **PgBouncer pool_mode**              | Railway config         | Must be `transaction` mode               |
| **PgBouncer default_pool_size**      | Railway config         | Determines multiplexing ratio            |
| **Railway Postgres max_connections** | Railway plan           | Fixed per database tier                  |
| **Number of services**               | Deployment count       | API, Worker, Automation, MCP, etc.       |
| **Service pool size (max)**          | Code config (ours: 10) | Potential client connections per service |
| **Worker concurrency**               | BullMQ config          | Number of parallel jobs                  |
| **API concurrency**                  | Request load           | HTTP connection count                    |
| **Migration lock time**              | Schema operations      | Direct connection exclusivity period     |

---

## Example Scenario

### Configuration

```
Services:
  - API service                 (max: 10 connections)
  - Queue worker                (max: 10 connections)
  - Automation worker           (max: 10 connections)
  - MCP gateway                 (max: 10 connections)
────────────────────────────────────────
  Potential total client pool: ~40 connections

PgBouncer (assumed Railway defaults):
  - pool_mode = transaction
  - default_pool_size = ~5–10 per service

Railway Postgres (depends on plan):
  - max_connections = 100–200 (varies by tier)
```

### Expected Multiplexing

```
40 client connections → PgBouncer → 12–20 actual Postgres connections
                        (multiplexing ratio ~2–3x)
```

### Why This Matters

- **Before**: 40 concurrent services = 40 PostgreSQL connections (high resource usage)
- **After**: 40 concurrent services = 12–20 PostgreSQL connections (lower resource usage, better reuse)
- **Exact ratio**: Unknown until measured in production

---

## Measurement Protocol

### When to Measure

1. After deploying all services with PgBouncer URLs
2. During peak traffic hours (when concurrent connections are highest)
3. During scheduled audit batches (when workers are active)

### How to Measure

#### Query 1: PostgreSQL Connection Count

```sql
-- Inside Railway psql or Railway CLI
SELECT count(*) as total_connections
FROM pg_stat_activity;

-- Breakdown by application
SELECT
  application_name,
  count(*) as connections
FROM pg_stat_activity
WHERE datname = 'aivis'
GROUP BY application_name
ORDER BY connections DESC;
```

**Expected Output Example**:

```
application_name | connections
─────────────────┼────────────
aivis-server     | 8
aivis-worker     | 4
aivis-automation | 3
aivis-mcp        | 2
─────────────────┼────────────
TOTAL            | 17
```

#### Query 2: PgBouncer Pool Statistics

```sql
-- Inside Railway psql
SHOW POOLS;
SHOW STATS;
```

**Expected Output Example** (from `SHOW POOLS`):

```
database | user | cl_active | cl_waiting | sv_active | sv_idle
─────────┼──────┼───────────┼────────────┼───────────┼─────────
aivis    | app  | 5         | 0          | 3         | 7
```

Meaning:

- 5 client connections currently active
- 0 clients waiting for connection
- 3 server (Postgres) connections in use
- 7 server connections idle

#### Query 3: Connection Stability Over Time

```sql
-- Run this query every 5 minutes for 1 hour and log results
SELECT
  now() as measured_at,
  count(*) as active_connections
FROM pg_stat_activity
WHERE datname = 'aivis'
GROUP BY now();
```

**Expected Pattern**:

```
measured_at         | active_connections
────────────────────┼────────────────────
2026-09-13 14:00:00 | 18
2026-09-13 14:05:00 | 15
2026-09-13 14:10:00 | 19
2026-09-13 14:15:00 | 17
2026-09-13 14:20:00 | 16
────────────────────┼────────────────────
Average: ~17 connections (stable, not growing)
```

---

## Interpretation Guide

### Good Indicators ✅

- **Stable connection count**: Doesn't grow over time (PgBouncer is recycling connections)
- **Multiplexing ratio 2–3x**: 40 clients → 12–20 Postgres (typical for transaction pooling)
- **PgBouncer SHOW POOLS**: `sv_idle > sv_active` (idle connections available for reuse)
- **No prepared statement errors**: Confirms parameterized queries working correctly

### Warning Signs ⚠️

- **Growing connection count**: May indicate connection leak (connections not being recycled)
- **Multiplexing ratio 1:1**: `40 clients → 40 Postgres` means PgBouncer isn't pooling (misconfiguration)
- **High `cl_waiting` in SHOW POOLS**: Clients waiting for connections (may need larger pool_size)
- **Frequent "connection discarded" in logs**: Normal at 45s idle timeout, but watch for patterns

### Failure Indicators ❌

- **Connection timeout errors** in application logs
- **Transaction state errors** (`SET` statement failed mid-transaction)
- **Prepared statement not found** errors
- **Connection count growing unbounded**: Pool leak

---

## Troubleshooting Template

If actual behavior does not match expectation:

### Check 1: PgBouncer Configuration

```sql
-- Verify Railway has correct settings
SHOW POOL SETTINGS;
```

Look for:

- `pool_mode = transaction` ✅
- `default_pool_size = N` (should be 5–10 per service)
- `max_client_conn` (should allow all services to connect)

### Check 2: PostgreSQL Settings

```sql
-- Verify Postgres is not running out of connections
SHOW max_connections;

-- Check for idle-in-transaction connections (PgBouncer should prevent this)
SELECT count(*) FROM pg_stat_activity WHERE state = 'idle in transaction';
```

### Check 3: Application Configuration

```bash
# Verify environment variables were injected correctly
echo $DATABASE_URL      # Should contain pgbouncer.railway.internal
echo $DATABASE_DIRECT_URL  # Should contain postgres.railway.internal

# Verify pool configuration was loaded
grep "DB_POOL" .env     # Should show env overrides, if any
```

### Check 4: Actual vs. Expected Load

```bash
# Count concurrent HTTP requests during audit run
curl -s https://api.aivis.biz/api/health | jq '.connections'

# Monitor PgBouncer in real-time (if available)
watch -n 5 'psql -c "SHOW POOLS;"'
```

---

## Final Proof of Success

**PgBouncer deployment is complete when**:

1. ✅ No code changes required (pooling is transparent)
2. ✅ All P0 tests pass in Railway (runtime proof)
3. ✅ PgBouncer `SHOW POOLS` shows active multiplexing
4. ✅ PostgreSQL connection count is stable and < client connection potential
5. ✅ Zero connection timeouts or transaction-mode errors for 24+ hours
6. ✅ Documented multiplexing ratio for future reference

---

## Document This for the Team

After completing measurement, record:

```markdown
# PgBouncer Deployment Results — [DATE]

## Configuration

- Services: 4 (API, Worker, Automation, MCP)
- Pool size per service: 10
- PgBouncer pool_mode: transaction

## Measured Behavior

- Peak client connections: 40
- Peak Postgres connections: 18
- Multiplexing ratio: ~2.2x
- Stable: Yes (no growth over 24h)
- Errors: None

## Conclusion

PgBouncer is reducing connection pressure as expected. Deployment successful.
```

This document becomes the baseline for future monitoring and capacity planning.
