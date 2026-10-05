# Operational Release Verification Scripts

These scripts convert the release gates from `UNVERIFIED` to `PASS`/`FAIL`/`BLOCKED` using **actual deployed system evidence**.

## Prerequisites

### Required Environment Variables

```bash
# API origin (custom domain)
export API_ORIGIN="https://api.aivis.biz"

# Database (Railway PostgreSQL)
export DATABASE_URL="postgres://..."

# Redis (Railway Redis)
export REDIS_URL="redis://..."

# For Prompt Intelligence gate
export JWT_TOKEN="<alignment-tier-user-jwt>"

# For Audit Journey gate
export TEST_EMAIL="verify-$(date +%s)@aivis.test"
export TEST_PASSWORD="TestPass123!"

# For Authorization gate (two users in different workspaces)
export JWT_TOKEN_A="<user-a-jwt>"
export JWT_TOKEN_B="<user-b-jwt>"
```

### Required Tools

- `curl.exe` (Windows 10+ built-in) or `curl`
- `psql` (PostgreSQL client)
- `redis-cli` (Redis client)

## Gates (Run in Order)

| Gate | Script                          | Verifies                                                         |
| ---- | ------------------------------- | ---------------------------------------------------------------- |
| 0    | `verify-api-origin.sh` / `.ps1` | `https://api.aivis.biz/api/health` returns 200 + app response    |
| 1    | `verify-database.sh`            | PostgreSQL connection, migrations, persistence, tenant isolation |
| 2    | `verify-redis-worker.sh`        | Redis connection, queue infrastructure, worker registration      |
| 3    | `verify-prompt-intelligence.sh` | Auth → tier → provider → report (Alignment+ user)                |
| 4    | `verify-audit-journey.sh`       | Signup → login → analyze → queue → worker → persist → retrieve   |
| 5    | `verify-authorization.sh`       | Own access ✅, cross-workspace ❌, unauthenticated ❌            |

## Usage

### Run All Gates (Linux/macOS/Git Bash)

```bash
cd ops
chmod +x *.sh
./verify-all-gates.sh
```

### Run All Gates (PowerShell)

```powershell
cd ops
.\verify-api-origin.ps1
# ... other gates need bash equivalents or WSL
```

### Run Individual Gate

```bash
# Gate 0 - API Origin (always run first)
./verify-api-origin.sh

# Gate 1 - Database (requires DATABASE_URL)
./verify-database.sh

# Gate 2 - Redis (requires REDIS_URL)
./verify-redis-worker.sh

# Gate 3 - Prompt Intelligence (requires JWT_TOKEN for Alignment+ user)
JWT_TOKEN="..." ./verify-prompt-intelligence.sh

# Gate 4 - Audit Journey (requires TEST_EMAIL, TEST_PASSWORD)
TEST_EMAIL="..." TEST_PASSWORD="..." ./verify-audit-journey.sh

# Gate 5 - Authorization (requires two JWTs from different workspaces)
JWT_TOKEN_A="..." JWT_TOKEN_B="..." ./verify-authorization.sh
```

## Evidence Capture

Each gate produces:

- **Console output** showing each step
- **Exit code** (0 = PASS, non-zero = FAIL)
- **Log file** from `verify-all-gates.sh`: `verification-results-YYYYMMDD-HHMMSS.log`

## Converting Gates to PASS

Only mark a gate `PASS` in the release record when:

1. The script exits 0
2. You have the log output as evidence
3. You can reference specific HTTP responses, database records, queue states, worker logs

## Do Not

- ❌ Mark gates PASS from source inspection
- ❌ Use mocks, fixtures, or fabricated responses
- ❌ Skip Gate 0 (API origin) — nothing else works through a 502
- ❌ Assume Railway variables exist — verify them

## Next Steps After All Gates PASS

1. Run browser E2E (Playwright/Cypress) against deployed frontend
2. Update `docs/release-verification/final-gate-matrix.md` with actual PASS/FAIL
3. Update `docs/release-verification/releases/2026-10-01-release-record.md` with evidence references
4. Change release verdict from REJECTED to APPROVED
