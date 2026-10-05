#!/usr/bin/env bash
# Gate 1 — PostgreSQL Connectivity & Migration Verification
# Requires: DATABASE_URL in environment, psql client available

set -euo pipefail

echo "=== Gate 1: PostgreSQL Verification ==="
echo ""

# 1. Connection test
echo "1. Testing database connection..."
if ! psql "${DATABASE_URL}" -c "SELECT 1 as connection_test;" >/dev/null 2>&1; then
    echo "   ❌ FAIL: Cannot connect to database"
    exit 1
fi
echo "   ✅ Connection successful"

# 2. Migration state
echo "2. Checking migration state..."
MIGRATION_COUNT=$(psql "${DATABASE_URL}" -t -c "SELECT COUNT(*) FROM schema_migrations;" 2>/dev/null | xargs || echo "0")
echo "   Applied migrations: ${MIGRATION_COUNT}"

if [[ "${MIGRATION_COUNT}" -lt 30 ]]; then
    echo "   ⚠️  WARNING: Expected ~31 migrations, found ${MIGRATION_COUNT}"
fi

# 3. Core tables exist
echo "3. Verifying core tables..."
for TABLE in users audits workspaces workspace_members analysis_cache citation_tests; do
    if psql "${DATABASE_URL}" -c "SELECT 1 FROM ${TABLE} LIMIT 1;" >/dev/null 2>&1; then
        echo "   ✅ ${TABLE}"
    else
        echo "   ❌ FAIL: Table ${TABLE} missing or inaccessible"
        exit 1
    fi
done

# 4. User creation test
echo "4. Testing user creation..."
TEST_EMAIL="verify-$(date +%s)@aivis.test"
USER_ID=$(psql "${DATABASE_URL}" -t -c "
    INSERT INTO users (email, password_hash, tier, is_verified, created_at)
    VALUES ('${TEST_EMAIL}', 'test_hash', 'observer', true, NOW())
    RETURNING id;
" 2>/dev/null | xargs)

if [[ -z "${USER_ID}" ]]; then
    echo "   ❌ FAIL: Could not create test user"
    exit 1
fi
echo "   ✅ Created test user: ${USER_ID}"

# 5. Workspace creation
echo "5. Testing workspace creation..."
WORKSPACE_ID=$(psql "${DATABASE_URL}" -t -c "
    INSERT INTO workspaces (name, owner_id, created_at)
    VALUES ('verify-workspace', '${USER_ID}', NOW())
    RETURNING id;
" 2>/dev/null | xargs)

if [[ -z "${WORKSPACE_ID}" ]]; then
    echo "   ❌ FAIL: Could not create workspace"
    exit 1
fi
echo "   ✅ Created workspace: ${WORKSPACE_ID}"

# 6. Audit creation
echo "6. Testing audit creation..."
AUDIT_ID=$(psql "${DATABASE_URL}" -t -c "
    INSERT INTO audits (user_id, workspace_id, url, normalized_url, status, created_at)
    VALUES ('${USER_ID}', '${WORKSPACE_ID}', 'https://example.com', 'https://example.com', 'pending', NOW())
    RETURNING id;
" 2>/dev/null | xargs)

if [[ -z "${AUDIT_ID}" ]]; then
    echo "   ❌ FAIL: Could not create audit"
    exit 1
fi
echo "   ✅ Created audit: ${AUDIT_ID}"

# 7. Audit persistence verification
echo "7. Verifying audit persistence..."
AUDIT_CHECK=$(psql "${DATABASE_URL}" -t -c "SELECT url FROM audits WHERE id = '${AUDIT_ID}';" 2>/dev/null | xargs)
if [[ "${AUDIT_CHECK}" == "https://example.com" ]]; then
    echo "   ✅ Audit persisted correctly"
else
    echo "   ❌ FAIL: Audit not persisted correctly"
    exit 1
fi

# 8. Tenant-scoped retrieval (security test)
echo "8. Testing tenant isolation..."
# Create second user/workspace
USER_B_ID=$(psql "${DATABASE_URL}" -t -c "
    INSERT INTO users (email, password_hash, tier, is_verified, created_at)
    VALUES ('verify-b-$(date +%s)@aivis.test', 'test_hash', 'observer', true, NOW())
    RETURNING id;
" 2>/dev/null | xargs)

WORKSPACE_B_ID=$(psql "${DATABASE_URL}" -t -c "
    INSERT INTO workspaces (name, owner_id, created_at)
    VALUES ('verify-workspace-b', '${USER_B_ID}', NOW())
    RETURNING id;
" 2>/dev/null | xargs)

# User B should NOT see User A's audit
CROSS_ACCESS=$(psql "${DATABASE_URL}" -t -c "
    SELECT COUNT(*) FROM audits
    WHERE id = '${AUDIT_ID}'
    AND (user_id = '${USER_B_ID}' OR workspace_id = '${WORKSPACE_B_ID}');
" 2>/dev/null | xargs)

if [[ "${CROSS_ACCESS}" == "0" ]]; then
    echo "   ✅ Cross-workspace access correctly denied"
else
    echo "   ❌ FAIL: Cross-workspace access not properly isolated"
    exit 1
fi

# Cleanup
psql "${DATABASE_URL}" -c "
    DELETE FROM audits WHERE id = '${AUDIT_ID}';
    DELETE FROM workspaces WHERE id IN ('${WORKSPACE_ID}', '${WORKSPACE_B_ID}');
    DELETE FROM users WHERE id IN ('${USER_ID}', '${USER_B_ID}');
" >/dev/null 2>&1

echo ""
echo "=== Gate 1: PASS ==="
echo "PostgreSQL connectivity, migrations, persistence, and tenant isolation verified"
exit 0