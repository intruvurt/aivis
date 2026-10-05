#!/usr/bin/env bash
# Master Release Verification Runner
# Executes all gates in dependency order. Exits on first failure.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RESULTS_FILE="${SCRIPT_DIR}/verification-results-$(date +%Y%m%d-%H%M%S).log"

echo "=== AiVIS Release Verification ===" | tee "${RESULTS_FILE}"
echo "Started: $(date)" | tee -a "${RESULTS_FILE}"
echo "" | tee -a "${RESULTS_FILE}"

run_gate() {
    local gate_name="$1"
    local script_path="$2"
    shift 2
    local args=("$@")

    echo "" | tee -a "${RESULTS_FILE}"
    echo "========================================" | tee -a "${RESULTS_FILE}"
    echo "Running: ${gate_name}" | tee -a "${RESULTS_FILE}"
    echo "========================================" | tee -a "${RESULTS_FILE}"

    if "${script_path}" "${args[@]}" 2>&1 | tee -a "${RESULTS_FILE}"; then
        echo "✅ ${gate_name}: PASS" | tee -a "${RESULTS_FILE}"
        return 0
    else
        echo "❌ ${gate_name}: FAIL" | tee -a "${RESULTS_FILE}"
        return 1
    fi
}

# Gate 0: API Origin (must pass first)
run_gate "Gate 0 - API Origin" "${SCRIPT_DIR}/verify-api-origin.sh" || exit 1

# Gate 1: Database
run_gate "Gate 1 - PostgreSQL" "${SCRIPT_DIR}/verify-database.sh" || exit 1

# Gate 2: Redis + Worker
run_gate "Gate 2 - Redis + Worker" "${SCRIPT_DIR}/verify-redis-worker.sh" || exit 1

# Gate 3: Prompt Intelligence (requires JWT_TOKEN for Alignment+ user)
if [[ -n "${JWT_TOKEN:-}" ]]; then
    run_gate "Gate 3 - Prompt Intelligence" "${SCRIPT_DIR}/verify-prompt-intelligence.sh" || exit 1
else
    echo "⚠️  SKIP Gate 3 - Prompt Intelligence (JWT_TOKEN not set)" | tee -a "${RESULTS_FILE}"
fi

# Gate 4: Complete Audit Journey (requires TEST_EMAIL, TEST_PASSWORD)
if [[ -n "${TEST_EMAIL:-}" && -n "${TEST_PASSWORD:-}" ]]; then
    run_gate "Gate 4 - Audit Journey" "${SCRIPT_DIR}/verify-audit-journey.sh" || exit 1
else
    echo "⚠️  SKIP Gate 4 - Audit Journey (TEST_EMAIL/TEST_PASSWORD not set)" | tee -a "${RESULTS_FILE}"
fi

# Gate 5: Authorization (requires JWT_TOKEN_A, JWT_TOKEN_B)
if [[ -n "${JWT_TOKEN_A:-}" && -n "${JWT_TOKEN_B:-}" ]]; then
    run_gate "Gate 5 - Authorization" "${SCRIPT_DIR}/verify-authorization.sh" || exit 1
else
    echo "⚠️  SKIP Gate 5 - Authorization (JWT_TOKEN_A/JWT_TOKEN_B not set)" | tee -a "${RESULTS_FILE}"
fi

echo "" | tee -a "${RESULTS_FILE}"
echo "========================================" | tee -a "${RESULTS_FILE}"
echo "All executed gates PASSED" | tee -a "${RESULTS_FILE}"
echo "Results saved to: ${RESULTS_FILE}" | tee -a "${RESULTS_FILE}"
echo "Completed: $(date)" | tee -a "${RESULTS_FILE}"
exit 0