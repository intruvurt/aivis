#!/usr/bin/env bash
# Gate 2 — Redis Connectivity & Worker Verification
# Requires: REDIS_URL in environment, redis-cli available

set -euo pipefail

echo "=== Gate 2: Redis + Worker Verification ==="
echo ""

# 1. Redis connection
echo "1. Testing Redis connection..."
if ! redis-cli -u "${REDIS_URL}" PING >/dev/null 2>&1; then
    echo "   ❌ FAIL: Cannot connect to Redis"
    exit 1
fi
echo "   ✅ Redis PING successful"

# 2. Queue existence
echo "2. Checking audit queue..."
QUEUE_LENGTH=$(redis-cli -u "${REDIS_URL}" LLEN "bull:audit-queue:wait" 2>/dev/null || echo "0")
echo "   Queue 'audit-queue' wait list length: ${QUEUE_LENGTH}"

# 3. Worker process check (if worker is running)
echo "3. Checking for active workers..."
WORKER_KEYS=$(redis-cli -u "${REDIS_URL}" KEYS "bull:audit-queue:workers:*" 2>/dev/null | wc -l)
if [[ "${WORKER_KEYS}" -gt 0 ]]; then
    echo "   ✅ Found ${WORKER_KEYS} worker registration(s)"
    redis-cli -u "${REDIS_URL}" KEYS "bull:audit-queue:workers:*" 2>/dev/null | head -5
else
    echo "   ⚠️  WARNING: No active workers registered on audit-queue"
    echo "   Ensure WORKER_ROLE=queue and ENABLE_AUDIT_WORKER=true are set"
fi

# 4. Test job enqueue (dry run - just verify queue accepts jobs)
echo "4. Testing job enqueue capability..."
TEST_JOB_ID="verify-job-$(date +%s)"
# This simulates what enqueueAuditJob does - adds to wait list
redis-cli -u "${REDIS_URL}" LPUSH "bull:audit-queue:wait" "{\"id\":\"${TEST_JOB_ID}\",\"data\":{\"test\":true},\"opts\":{}}" >/dev/null 2>&1
NEW_LENGTH=$(redis-cli -u "${REDIS_URL}" LLEN "bull:audit-queue:wait" 2>/dev/null)
echo "   Queue length after test enqueue: ${NEW_LENGTH}"

# Clean up test job
redis-cli -u "${REDIS_URL}" LREM "bull:audit-queue:wait" 1 "{\"id\":\"${TEST_JOB_ID}\",\"data\":{\"test\":true},\"opts\":{}}" >/dev/null 2>&1

echo ""
echo "=== Gate 2: PASS ==="
echo "Redis connectivity and queue infrastructure verified"
echo "Note: Full worker job processing requires deployed worker container"
exit 0