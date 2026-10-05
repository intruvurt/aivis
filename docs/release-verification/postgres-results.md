# PostgreSQL Verification Evidence

> **Updated per verified runtime run.** Database environment label, migration version, command, exit code, redacted output.

## Run 1

**Environment:** ___________  
**Operator:** ___________  
**Timestamp:** ___________  
**Commit SHA:** ___________  
**Migration Version:** ___________

### Connectivity

| Command                              | Exit Code | Redacted Output |
| ------------------------------------ | --------- | --------------- |
| `psql "$DATABASE_URL" -c "SELECT 1"` |           |                 |

### Migration Status

| Command               | Exit Code | Redacted Output |
| --------------------- | --------- | --------------- |
| `npm run migrate:dry` |           |                 |
| `npm run migrate`     |           |                 |

### Ownership/Isolation

| Test                                  | Command | Exit Code | Redacted Output |
| ------------------------------------- | ------- | --------- | --------------- |
| Cross-workspace audit access denied   |         |           |                 |
| Same-workspace audit access allowed   |         |           |                 |
| Direct ownership audit access allowed |         |           |                 |
| Unauthenticated audit access denied   |         |           |                 |

### Audit Persistence

| Test                                       | Command | Exit Code | Redacted Output |
| ------------------------------------------ | ------- | --------- | --------------- |
| Create audit → retrieve by ID              |         |           |                 |
| Audit result JSONB integrity               |         |           |                 |
| Audit lineage (run_group_id, prior_run_id) |         |           |                 |
| Audit status transitions                   |         |           |                 |

### Migration Version

| Command                                                                                   | Exit Code | Redacted Output |
| ----------------------------------------------------------------------------------------- | --------- | --------------- |
| `psql "$DATABASE_URL" -c "SELECT * FROM schema_migrations ORDER BY version DESC LIMIT 5"` |           |                 |

---

## Run 2

**Environment:** ___________  
**Operator:** ___________  
**Timestamp:** ___________  
**Commit SHA:** ___________  
**Migration Version:** ___________

### Connectivity

| Command                              | Exit Code | Redacted Output |
| ------------------------------------ | --------- | --------------- |
| `psql "$DATABASE_URL" -c "SELECT 1"` |           |                 |

### Migration Status

| Command               | Exit Code | Redacted Output |
| --------------------- | --------- | --------------- |
| `npm run migrate:dry` |           |                 |
| `npm run migrate`     |           |                 |

### Ownership/Isolation

| Test                                  | Command | Exit Code | Redacted Output |
| ------------------------------------- | ------- | --------- | --------------- |
| Cross-workspace audit access denied   |         |           |                 |
| Same-workspace audit access allowed   |         |           |                 |
| Direct ownership audit access allowed |         |           |                 |
| Unauthenticated audit access denied   |         |           |                 |

### Audit Persistence

| Test                                       | Command | Exit Code | Redacted Output |
| ------------------------------------------ | ------- | --------- | --------------- |
| Create audit → retrieve by ID              |         |           |                 |
| Audit result JSONB integrity               |         |           |                 |
| Audit lineage (run_group_id, prior_run_id) |         |           |                 |
| Audit status transitions                   |         |           |                 |

### Migration Version

| Command                                                                                   | Exit Code | Redacted Output |
| ----------------------------------------------------------------------------------------- | --------- | --------------- |
| `psql "$DATABASE_URL" -c "SELECT * FROM schema_migrations ORDER BY version DESC LIMIT 5"` |           |                 |

---

## Sanitization Rules Applied

- No `DATABASE_URL` values
- No raw connection strings
- No raw user emails/IDs in output (use hashed/redacted identifiers)
- No raw audit content that could contain customer data
- Migration version numbers only, no schema DDL
