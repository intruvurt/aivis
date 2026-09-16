#!/bin/bash
#
# Railway Internal DNS Verification for Python Citation Service
#
# This script should be run INSIDE a Railway environment:
# - Railway SSH shell
# - Railway run command: railway run bash
# - Railway service container
#
# It verifies that the python service is resolvable and reachable
# via Railway's internal DNS (*.railway.internal).

set -e

SERVICE_NAME="${1:-python}"
SERVICE_HOST="${SERVICE_NAME}.railway.internal"
SERVICE_PORT="${2:-8000}"
SERVICE_URL="http://${SERVICE_HOST}:${SERVICE_PORT}"
HEALTH_ENDPOINT="${SERVICE_URL}/health"

echo "🔍 Railway Internal DNS Verification"
echo "======================================"
echo ""
echo "Service Name: ${SERVICE_NAME}"
echo "Hostname: ${SERVICE_HOST}"
echo "Port: ${SERVICE_PORT}"
echo "Health URL: ${HEALTH_ENDPOINT}"
echo ""

# Step 1: DNS Resolution
echo "📡 Step 1: DNS Resolution"
if command -v nslookup &> /dev/null; then
    echo "Using nslookup:"
    nslookup "${SERVICE_HOST}" || echo "⚠️  nslookup failed"
elif command -v dig &> /dev/null; then
    echo "Using dig:"
    dig "${SERVICE_HOST}" || echo "⚠️  dig failed"
elif command -v getent &> /dev/null; then
    echo "Using getent:"
    getent hosts "${SERVICE_HOST}" || echo "⚠️  getent failed"
else
    echo "⚠️  No DNS resolution tool available (nslookup, dig, getent)"
fi
echo ""

# Step 2: Connectivity Test (ping)
echo "🔗 Step 2: Connectivity Test"
if command -v ping &> /dev/null; then
    ping -c 1 "${SERVICE_HOST}" 2>&1 | grep -q "1 packets received" && echo "✅ Ping successful" || echo "⚠️  Ping failed"
elif command -v nc &> /dev/null; then
    echo "Testing with netcat..."
    (nc -w 2 -z "${SERVICE_HOST}" "${SERVICE_PORT}" 2>&1 && echo "✅ Connection successful") || echo "❌ Connection failed"
else
    echo "⚠️  No connectivity test tool available (ping, nc)"
fi
echo ""

# Step 3: HTTP Health Check
echo "🏥 Step 3: HTTP Health Check"
if command -v curl &> /dev/null; then
    echo "Requesting: ${HEALTH_ENDPOINT}"
    RESPONSE=$(curl -s -w "\n%{http_code}" "${HEALTH_ENDPOINT}")
    HTTP_CODE=$(echo "${RESPONSE}" | tail -n1)
    BODY=$(echo "${RESPONSE}" | sed '$d')
    
    if [ "${HTTP_CODE}" = "200" ]; then
        echo "✅ HTTP ${HTTP_CODE} OK"
        echo ""
        echo "Response body:"
        echo "${BODY}" | jq . 2>/dev/null || echo "${BODY}"
    else
        echo "❌ HTTP ${HTTP_CODE} Error"
        echo "Response: ${BODY}"
    fi
elif command -v wget &> /dev/null; then
    echo "Using wget:"
    wget -q -O - "${HEALTH_ENDPOINT}" || echo "❌ wget failed"
else
    echo "❌ No HTTP client available (curl, wget)"
fi
echo ""

# Step 4: Performance Check
echo "⚡ Step 4: Performance Check"
if command -v curl &> /dev/null; then
    echo "Testing response time..."
    START=$(date +%s%N)
    curl -s -o /dev/null "${HEALTH_ENDPOINT}"
    END=$(date +%s%N)
    DURATION_MS=$(( (END - START) / 1000000 ))
    
    if [ "${DURATION_MS}" -lt 200 ]; then
        echo "✅ Fast response: ${DURATION_MS}ms"
    elif [ "${DURATION_MS}" -lt 500 ]; then
        echo "⚠️  Moderate response: ${DURATION_MS}ms"
    else
        echo "❌ Slow response: ${DURATION_MS}ms"
    fi
else
    echo "⚠️  Cannot measure response time (curl not available)"
fi
echo ""

# Step 5: Summary
echo "======================================"
echo "✅ Railway DNS Verification Complete"
echo ""
echo "Next steps:"
echo "1. If DNS resolution failed: Check Railway service linking"
echo "2. If connectivity failed: Verify firewall/network policies"
echo "3. If HTTP failed: Check python service logs (railway logs -s python)"
echo "4. If slow: Check python service resource limits"
