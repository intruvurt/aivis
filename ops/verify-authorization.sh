#!/usr/bin/env bash
# Gate 5 — Cross-Workspace Authorization Verification
# Requires: API_ORIGIN, two valid JWT tokens for users in different workspaces

set -euo pipefail

API_ORIGIN="${API_ORIGIN:-https://api.aivis.biz}"
JWT_TOKEN_A="${JWT_TOKEN_A:-}"
JWT_TOKEN_B="${JWT_TOKEN_B:-}"

if [[ -z "${JWT_TOKEN_A}" || -z "${JWT_TOKEN_B}" ]]; then
    echo "❌ FAIL: JWT_TOKEN_A and JWT_TOKEN_B required"
    echo "   Create two users in different workspaces, login both, extract tokens"
    exit 1
fi

echo "=== Gate 5: Cross-Workspace Authorization ==="
echo "API: ${API_ORIGIN}"
echo ""

# 1. User A creates audit
echo "1. User A creates audit..."
CREATE_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN_A}" \
    -H "Content-Type: application/json" \
    -d '{"url":"https://example.com","pagesPerScan":1}' \
    "${API_ORIGIN}/api/analyze" 2>&1 || true)

HTTP_CODE=$(echo "${CREATE_RESPONSE}" | tail -1)
BODY=$(echo "${CREATE_RESPONSE}" | head -n -1)

if [[ "${HTTP_CODE}" == "200" || "${HTTP_CODE}" == "202" ]]; then
    AUDIT_ID=$(echo "${BODY}" | grep -o '"auditId":"[^"]*"' | cut -d'"' -f4)
    echo "   ✅ User A created audit: ${AUDIT_ID}"
else
    echo "   ❌ FAIL: User A audit creation returned ${HTTP_CODE}"
    exit 1
fi

# Wait for completion
echo "2. Waiting for audit completion..."
MAX_WAIT=120
ELAPSED=0
while [[ ${ELAPSED} -lt ${MAX_WAIT} ]]; do
    TIMELINE_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
        -H "Authorization: Bearer ${JWT_TOKEN_A}" \
        "${API_ORIGIN}/api/analyze/timeline/$(echo "${BODY}" | grep -o '"scanId":"[^"]*"' | cut -d'"' -f4)" 2>&1 || true)

    HTTP_CODE=$(echo "${TIMELINE_RESPONSE}" | tail -1)
    BODY=$(echo "${TIMELINE_RESPONSE}" | head -n -1)

    if [[ "${HTTP_CODE}" == "200" ]]; then
        STATUS=$(echo "${BODY}" | grep -o '"status":"[^"]*"' | cut -d'"' -f4)
        if [[ "${STATUS}" == "completed" ]]; then
            echo "   ✅ Audit completed"
            break
        elif [[ "${STATUS}" == "failed" ]]; then
            echo "   ❌ FAIL: Audit failed"
            exit 1
        fi
    fi
    sleep 5
    ELAPSED=$((ELAPSED + 5))
done

# 3. User A can access their own audit
echo "3. User A accesses own audit..."
ACCESS_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN_A}" \
    "${API_ORIGIN}/api/audits/${AUDIT_ID}" 2>&1 || true)

HTTP_CODE=$(echo "${ACCESS_RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "200" ]]; then
    echo "   ✅ User A can access own audit"
else
    echo "   ❌ FAIL: User A cannot access own audit (${HTTP_CODE})"
    exit 1
fi

# 4. User B (different workspace) CANNOT access User A's audit
echo "4. User B attempts to access User A's audit..."
CROSS_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN_B}" \
    "${API_ORIGIN}/api/audits/${AUDIT_ID}" 2>&1 || true)

HTTP_CODE=$(echo "${CROSS_RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "403" || "${HTTP_CODE}" == "404" ]]; then
    echo "   ✅ Cross-workspace access correctly denied (${HTTP_CODE})"
else
    echo "   ❌ FAIL: Cross-workspace access not denied (got ${HTTP_CODE})"
    exit 1
fi

# 5. Unauthenticated access denied
echo "5. Unauthenticated access attempt..."
UNAUTH_RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    "${API_ORIGIN}/api/audits/${AUDIT_ID}" 2>&1 || true)

HTTP_CODE=$(echo "${UNAUTH_RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "401" ]]; then
    echo "   ✅ Unauthenticated access correctly denied (401)"
else
    echo "   ❌ FAIL: Unauthenticated access not denied (got ${HTTP_CODE})"
    exit 1
fi

echo ""
echo "=== Gate 5: PASS ==="
echo "Authorization isolation verified: own access allowed, cross-workspace denied, unauthenticated denied"
exit 0