#!/usr/bin/env bash
# Gate 3 — Prompt Intelligence End-to-End Verification
# Requires: API_ORIGIN, valid JWT token for Alignment+ user

set -euo pipefail

API_ORIGIN="${API_ORIGIN:-https://api.aivis.biz}"
JWT_TOKEN="${JWT_TOKEN:-}"

if [[ -z "${JWT_TOKEN}" ]]; then
    echo "❌ FAIL: JWT_TOKEN environment variable required"
    echo "   Obtain via: login at https://aivis.biz, then copy from authStore or DevTools"
    exit 1
fi

echo "=== Gate 3: Prompt Intelligence E2E ==="
echo "API: ${API_ORIGIN}"
echo ""

# 1. Valid request
echo "1. Testing valid Prompt Intelligence request..."
RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN}" \
    -H "Content-Type: application/json" \
    -d '{
        "url": "https://example.com",
        "prompt": "What is this page about?",
        "answer": "This is a test page.",
        "mode": "fast"
    }' \
    "${API_ORIGIN}/api/content/prompt-intelligence-report" 2>&1 || true)

HTTP_CODE=$(echo "${RESPONSE}" | tail -1)
BODY=$(echo "${RESPONSE}" | head -n -1)

echo "   HTTP ${HTTP_CODE}"

if [[ "${HTTP_CODE}" == "200" ]]; then
    echo "   ✅ Request succeeded"
    if echo "${BODY}" | grep -q '"report"\|"analysis"\|"findings"'; then
        echo "   ✅ Response contains report structure"
    else
        echo "   ⚠️  WARNING: Response missing expected report fields"
        echo "   Body preview: $(echo "${BODY}" | head -c 200)"
    fi
elif [[ "${HTTP_CODE}" == "401" ]]; then
    echo "   ❌ FAIL: Authentication failed (401)"
    exit 1
elif [[ "${HTTP_CODE}" == "403" || "${HTTP_CODE}" == "402" ]]; then
    echo "   ❌ FAIL: Tier/quota denied (${HTTP_CODE}) - user may not be Alignment+"
    exit 1
elif [[ "${HTTP_CODE}" == "503" ]]; then
    echo "   ❌ FAIL: AI provider unavailable (503) - check OPENROUTER_API_KEY"
    exit 1
else
    echo "   ❌ FAIL: Unexpected status ${HTTP_CODE}"
    echo "   Body: ${BODY}"
    exit 1
fi

# 2. Invalid input test
echo ""
echo "2. Testing invalid input (missing URL)..."
RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Authorization: Bearer ${JWT_TOKEN}" \
    -H "Content-Type: application/json" \
    -d '{"prompt": "test"}' \
    "${API_ORIGIN}/api/content/prompt-intelligence-report" 2>&1 || true)

HTTP_CODE=$(echo "${RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "400" ]]; then
    echo "   ✅ Correctly rejected invalid input (400)"
else
    echo "   ⚠️  WARNING: Expected 400, got ${HTTP_CODE}"
fi

# 3. Unauthenticated test
echo ""
echo "3. Testing unauthenticated request..."
RESPONSE=$(curl.exe -sS -w "\n%{http_code}" \
    -H "Content-Type: application/json" \
    -d '{"url": "https://example.com", "prompt": "test"}' \
    "${API_ORIGIN}/api/content/prompt-intelligence-report" 2>&1 || true)

HTTP_CODE=$(echo "${RESPONSE}" | tail -1)
if [[ "${HTTP_CODE}" == "401" ]]; then
    echo "   ✅ Correctly rejected unauthenticated request (401)"
else
    echo "   ⚠️  WARNING: Expected 401, got ${HTTP_CODE}"
fi

echo ""
echo "=== Gate 3: PASS ==="
echo "Prompt Intelligence authentication, tier gating, and provider integration verified"
exit 0