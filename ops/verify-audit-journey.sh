#!/usr/bin/env bash
# Gate 4 — Complete Audit Journey (Signup → Analyze → Result → Persistence)
# Requires: API_ORIGIN, FRONTEND_ORIGIN, valid test user credentials

set -euo pipefail

API_ORIGIN="${API_ORIGIN:-https://api.aivis.biz}"
FRONTEND_ORIGIN="${FRONTEND_ORIGIN:-https://aivis.biz}"
TEST_EMAIL="${TEST_EMAIL:-verify-$(date +%s)@aivis.test}"
TEST_PASSWORD="${TEST_PASSWORD:-TestPass123!}"

echo "=== Gate 4: Complete Audit Journey ==="
echo "API: ${API_ORIGIN}"
echo "Frontend: ${FRONTEND_ORIGIN}"
echo "Test user: ${TEST_EMAIL}"
echo ""

# 1. Signup
echo "1. Testing signup..."
SIGNUP_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"${TEST_EMAIL}\",\"password\":\"${TEST_PASSWORD}\"}" \
    "${API_ORIGIN}/api/auth/signup" 2>&1 || true)

HTTP_CODE=$(echo "${SIGNUP_RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "201" || "${HTTP_CODE}" == "200" ]]; then
    echo "   ✅ Signup successful"
else
    echo "   ❌ FAIL: Signup returned ${HTTP_CODE}"
    echo "   Body: $(echo "${SIGNUP_RESPONSE}" | head -n -1)"
    exit 1
fi

# 2. Login (get JWT)
echo "2. Testing login..."
LOGIN_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"${TEST_EMAIL}\",\"password\":\"${TEST_PASSWORD}\"}" \
    "${API_ORIGIN}/api/auth/login" 2>&1 || true)

HTTP_CODE=$(echo "${LOGIN_RESPONSE}" | tail -1)
BODY=$(echo "${LOGIN_RESPONSE}" | head -n -1)

if [[ "${HTTP_CODE}" == "200" ]]; then
    JWT_TOKEN=$(echo "${BODY}" | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
    if [[ -n "${JWT_TOKEN}" ]]; then
        echo "   ✅ Login successful, JWT obtained"
    else
        echo "   ❌ FAIL: No token in response"
        exit 1
    fi
else
    echo "   ❌ FAIL: Login returned ${HTTP_CODE}"
    exit 1
fi

# 3. Verify /api/auth/me
echo "3. Verifying authenticated session..."
ME_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN}" \
    "${API_ORIGIN}/api/auth/me" 2>&1 || true)

HTTP_CODE=$(echo "${ME_RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "200" ]]; then
    echo "   ✅ Session valid"
else
    echo "   ❌ FAIL: /api/auth/me returned ${HTTP_CODE}"
    exit 1
fi

# 4. Create audit via /api/analyze
echo "4. Creating audit via /api/analyze..."
ANALYZE_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN}" \
    -H "Content-Type: application/json" \
    -d '{"url":"https://example.com","pagesPerScan":1}' \
    "${API_ORIGIN}/api/analyze" 2>&1 || true)

HTTP_CODE=$(echo "${ANALYZE_RESPONSE}" | tail -1)
BODY=$(echo "${ANALYZE_RESPONSE}" | head -n -1)

if [[ "${HTTP_CODE}" == "200" || "${HTTP_CODE}" == "202" ]]; then
    SCAN_ID=$(echo "${BODY}" | grep -o '"scanId":"[^"]*"' | cut -d'"' -f4)
    AUDIT_ID=$(echo "${BODY}" | grep -o '"auditId":"[^"]*"' | cut -d'"' -f4)
    echo "   ✅ Audit queued (scanId: ${SCAN_ID}, auditId: ${AUDIT_ID})"
else
    echo "   ❌ FAIL: /api/analyze returned ${HTTP_CODE}"
    echo "   Body: ${BODY}"
    exit 1
fi

# 5. Poll for completion (with timeout)
echo "5. Polling for audit completion (max 120s)..."
MAX_WAIT=120
ELAPSED=0
POLL_INTERVAL=5

while [[ ${ELAPSED} -lt ${MAX_WAIT} ]]; do
    TIMELINE_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
        -H "Authorization: Bearer ${JWT_TOKEN}" \
        "${API_ORIGIN}/api/analyze/timeline/${SCAN_ID}" 2>&1 || true)

    HTTP_CODE=$(echo "${TIMELINE_RESPONSE}" | tail -1)
    BODY=$(echo "${TIMELINE_RESPONSE}" | head -n -1)

    if [[ "${HTTP_CODE}" == "200" ]]; then
        STATUS=$(echo "${BODY}" | grep -o '"status":"[^"]*"' | cut -d'"' -f4)
        echo "   Status: ${STATUS} (${ELAPSED}s elapsed)"

        if [[ "${STATUS}" == "completed" ]]; then
            echo "   ✅ Audit completed"
            break
        elif [[ "${STATUS}" == "failed" ]]; then
            echo "   ❌ FAIL: Audit failed"
            exit 1
        fi
    fi

    sleep ${POLL_INTERVAL}
    ELAPSED=$((ELAPSED + POLL_INTERVAL))
done

if [[ ${ELAPSED} -ge ${MAX_WAIT} ]]; then
    echo "   ❌ FAIL: Audit did not complete within ${MAX_WAIT}s"
    exit 1
fi

# 6. Retrieve audit result
echo "6. Retrieving audit result..."
AUDIT_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN}" \
    "${API_ORIGIN}/api/audits/${AUDIT_ID}" 2>&1 || true)

HTTP_CODE=$(echo "${AUDIT_RESPONSE}" | tail -1)
BODY=$(echo "${AUDIT_RESPONSE}" | head -n -1)

if [[ "${HTTP_CODE}" == "200" ]]; then
    echo "   ✅ Audit result retrieved"
    if echo "${BODY}" | grep -q '"visibility_score"\|"result"'; then
        echo "   ✅ Result contains expected fields"
    else
        echo "   ⚠️  WARNING: Result missing expected fields"
    fi
else
    echo "   ❌ FAIL: Audit retrieval returned ${HTTP_CODE}"
    exit 1
fi

# 7. Verify persistence after "refresh" (re-fetch)
echo "7. Verifying persistence (re-fetch)..."
sleep 2
REFETCH_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN}" \
    "${API_ORIGIN}/api/audits/${AUDIT_ID}" 2>&1 || true)

HTTP_CODE=$(echo "${REFETCH_RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "200" ]]; then
    echo "   ✅ Audit still accessible after re-fetch"
else
    echo "   ❌ FAIL: Audit not accessible on re-fetch"
    exit 1
fi

echo ""
echo "=== Gate 4: PASS ==="
echo "Complete audit journey verified: signup → login → analyze → queue → worker → persistence → retrieval"
echo "Audit ID: ${AUDIT_ID}"
echo "Scan ID: ${SCAN_ID}"
exit 0