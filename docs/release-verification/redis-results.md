# Redis / Queue / Worker Verification Evidence

> **Updated per verified runtime run.** Redis environment label, queue/worker roles, command, exit code, redacted output.

## Run 1

**Environment:** ___________  
**Operator:** ___________  
**Timestamp:** ___________  
**Commit SHA:** ___________

### Redis Connectivity

| Command                          | Exit Code | Redacted Output |
| -------------------------------- | --------- | --------------- |
| `redis-cli -u "$REDIS_URL" PING` |           |                 |

### Queue Readiness

| Queue                         | Command                                           | Exit Code | Redacted Output |
| ----------------------------- | ------------------------------------------------- | --------- | --------------- |
| `audit-queue`                 | `redis-cli -u "$REDIS_URL" LLEN audit-queue`      |           |                 |
| `audit-queue` (high priority) | `redis-cli -u "$REDIS_URL" LLEN audit-queue:high` |           |                 |
| `graph-rag-queue`             | `redis-cli -u "$REDIS_URL" LLEN graph-rag-queue`  |           |                 |
| `export-queue`                | `redis-cli -u "$REDIS_URL" LLEN export-queue`     |           |                 |
| `probe-queue`                 | `redis-cli -u "$REDIS_URL" LLEN probe-queue`      |           |                 |

### Worker Readiness

| Worker Role     | Command | Exit Code               | Redacted Output |
| --------------- | ------- | ----------------------- | --------------- |
| Audit worker    | `ps aux | grep auditWorker`       |                 |     |
| GraphRAG worker | `ps aux | grep graphRagWorker`    |                 |     |
| Export worker   | `ps aux | grep exportQueueWorker` |                 |     |
| Probe worker    | `ps aux | grep probeQueueWorker`  |                 |     |

### Job Processing

| Test                          | Command | Exit Code | Redacted Output |
| ----------------------------- | ------- | --------- | --------------- |
| Enqueue controlled audit job  |         |           |                 |
| Worker claims job             |         |           |                 |
| Job progresses through stages |         |           |                 |
| Job completes successfully    |         |           |                 |
| Result persists in PostgreSQL |         |           |                 |

### Retry Behavior

| Test                               | Command | Exit Code | Redacted Output |
| ---------------------------------- | ------- | --------- | --------------- |
| Job fails → retry count increments |         |           |                 |
| Max retries exceeded → dead letter |         |           |                 |

### Graceful Shutdown

| Test                                | Command | Exit Code | Redacted Output |
| ----------------------------------- | ------- | --------- | --------------- |
| Worker receives SIGTERM             |         |           |                 |
| In-flight job completes or requeues |         |           |                 |
| Worker exits cleanly                |         |           |                 |

### Queue Recovery

| Test                  | Command | Exit Code | Redacted Output |
| --------------------- | ------- | --------- | --------------- |
| Stalled job detection |         |           |                 |
| Stalled job requeue   |         |           |                 |

---

## Run 2

**Environment:** ___________  
**Operator:** ___________  
**Timestamp:** ___________  
**Commit SHA:** ___________

### Redis Connectivity

| Command                          | Exit Code | Redacted Output |
| -------------------------------- | --------- | --------------- |
| `redis-cli -u "$REDIS_URL" PING` |           |                 |

### Queue Readiness

| Queue                         | Command                                           | Exit Code | Redacted Output |
| ----------------------------- | ------------------------------------------------- | --------- | --------------- |
| `audit-queue`                 | `redis-cli -u "$REDIS_URL" LLEN audit-queue`      |           |                 |
| `audit-queue` (high priority) | `redis-cli -u "$REDIS_URL" LLEN audit-queue:high` |           |                 |
| `graph-rag-queue`             | `redis-cli -u "$REDIS_URL" LLEN graph-rag-queue`  |           |                 |
| `export-queue`                | `redis-cli -u "$REDIS_URL" LLEN export-queue`     |           |                 |
| `probe-queue`                 | `redis-cli -u "$REDIS_URL" LLEN probe-queue`      |           |                 |

### Worker Readiness

| Worker Role     | Command | Exit Code               | Redacted Output |
| --------------- | ------- | ----------------------- | --------------- |
| Audit worker    | `ps aux | grep auditWorker`       |                 |     |
| GraphRAG worker | `ps aux | grep graphRagWorker`    |                 |     |
| Export worker   | `ps aux | grep exportQueueWorker` |                 |     |
| Probe worker    | `ps aux | grep probeQueueWorker`  |                 |     |

### Job Processing

| Test                          | Command | Exit Code | Redacted Output |
| ----------------------------- | ------- | --------- | --------------- |
| Enqueue controlled audit job  |         |           |                 |
| Worker claims job             |         |           |                 |
| Job progresses through stages |         |           |                 |
| Job completes successfully    |         |           |                 |
| Result persists in PostgreSQL |         |           |                 |

### Retry Behavior

| Test                               | Command | Exit Code | Redacted Output |
| ---------------------------------- | ------- | --------- | --------------- |
| Job fails → retry count increments |         |           |                 |
| Max retries exceeded → dead letter |         |           |                 |

### Graceful Shutdown

| Test                                | Command | Exit Code | Redacted Output |
| ----------------------------------- | ------- | --------- | --------------- |
| Worker receives SIGTERM             |         |           |                 |
| In-flight job completes or requeues |         |           |                 |
| Worker exits cleanly                |         |           |                 |

### Queue Recovery

| Test                  | Command | Exit Code | Redacted Output |
| --------------------- | ------- | --------- | --------------- |
| Stalled job detection |         |           |                 |
| Stalled job requeue   |         |           |                 |

---

## Sanitization Rules Applied

- No `REDIS_URL` values
- No raw queue contents that could contain customer data
- Worker PIDs only, no process environment details
- Queue lengths only, no job payloads
- Retry counts only, no error details that could leak customer data
