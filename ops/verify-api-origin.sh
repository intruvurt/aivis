#!/usr/bin/env bash
# Gate 0 — API Origin Health Check
# Run from any machine with curl. Exits 0 on PASS, non-zero on FAIL.

set -euo pipefail

API_ORIGIN="https://api.aivis.biz"
HEALTH_ENDPOINT="${API_ORIGIN}/api/health"

echo "=== Gate 0: API Origin Health ==="
echo "Target: ${HEALTH_ENDPOINT}"
echo ""

# 1. TLS + HTTP response
echo "1. TLS handshake + HTTP response..."
HTTP_RESPONSE=$(curl.exe -sS -w "\n%{http_code}\n%{time_total}" "${HEALTH_ENDPOINT}" 2>&1 || true)
HTTP_CODE=$(echo "${HTTP_RESPONSE}" | tail -2 | head -1)
TOTAL_TIME=$(echo "${HTTP_RESPONSE}" | tail -1)
BODY=$(echo "${HTTP_RESPONSE}" | head -n -2)

echo "   HTTP ${HTTP_CODE} (${TOTAL_TIME}s)"

if [[ "${HTTP_CODE}" != "200" ]]; then
    echo "   ❌ FAIL: Expected 200, got ${HTTP_CODE}"
    echo "   Response body:"
    echo "${BODY}" | head -20
    exit 1
fi

# 2. Validate response structure
echo "2. Validating response structure..."
if echo "${BODY}" | grep -q '"status"'; then
    echo "   ✅ Response contains 'status' field"
else
    echo "   ❌ FAIL: Response missing 'status' field"
    echo "   Body: ${BODY}"
    exit 1
fi

# 3. Check for application-level health (not just proxy)
if echo "${BODY}" | grep -q '"ok"\|"healthy"\|"ready"'; then
    echo "   ✅ Application reports healthy"
else
    echo "   ⚠️  WARNING: No explicit healthy/ok/ready indicator"
fi

# 4. Verify it's not a Cloudflare/Railway error page
if echo "${BODY}" | grep -qi "cloudflare\|railway\|502\|bad gateway\|error"; then
    echo "   ❌ FAIL: Response appears to be an error page"
    exit 1
fi

echo ""
echo "=== Gate 0: PASS ==="
echo "API origin is healthy at ${API_ORIGIN}"
exit 0