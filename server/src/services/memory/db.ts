/**
 * Memory module DB helpers.
 *
 * Wraps the platform's tenant-scoped query helpers with idempotent table
 * creation (mirrors the evidenceLedgerDb pattern) and graceful degradation
 * when the DB is unavailable (in-memory fallback for dev/test).
 */
import { tenantQuery, withDatabaseGuard, isDatabaseAvailable } from '../postgresql.js';

let tablesEnsured = false;

const CREATE_TABLES = [
  `CREATE TABLE IF NOT EXISTS active_memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL DEFAULT 'general',
    memory_type TEXT NOT NULL DEFAULT 'active',
    priority NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    facts JSONB NOT NULL DEFAULT '[]'::jsonb,
    entities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    file_refs TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    commit_ref TEXT,
    confidence NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    status TEXT NOT NULL DEFAULT 'active',
    supersedes UUID REFERENCES active_memories(id) ON DELETE SET NULL,
    superseded_by UUID REFERENCES active_memories(id) ON DELETE SET NULL,
    importance NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    recency NUMERIC(6,4) NOT NULL DEFAULT 1.0,
    project_relevance NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    reuse_probability NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    risk NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    value_score NUMERIC(6,4) NOT NULL DEFAULT 0.5,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '72 hours',
    last_accessed_at TIMESTAMPTZ,
    access_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS memory_archives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL DEFAULT 'general',
    summary TEXT NOT NULL,
    entities TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "references" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    file_refs TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    recoverable BOOLEAN NOT NULL DEFAULT TRUE,
    source_memory_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[],
    embedding VECTOR(768),
    token_estimate INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS memory_graph_nodes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'concept',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, label)
  )`,
  `CREATE TABLE IF NOT EXISTS memory_graph_edges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    from_node UUID NOT NULL REFERENCES memory_graph_nodes(id) ON DELETE CASCADE,
    to_node UUID NOT NULL REFERENCES memory_graph_nodes(id) ON DELETE CASCADE,
    relation TEXT NOT NULL DEFAULT 'related_to',
    weight NUMERIC(6,4) NOT NULL DEFAULT 1.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (from_node, to_node, relation)
  )`,
  `CREATE TABLE IF NOT EXISTS memory_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID REFERENCES workspaces(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    memory_id UUID,
    archive_id UUID,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
];

async function ensureTables(): Promise<void> {
  if (tablesEnsured || !isDatabaseAvailable()) return;
  try {
    for (const stmt of CREATE_TABLES) {
      await tenantQuery(stmt);
    }
    tablesEnsured = true;
  } catch (err) {
    // Non-fatal: tables may be created by the migration runner instead.
    console.warn('[MemoryDb] ensureTables failed (non-fatal):', (err as Error).message);
  }
}

/** Run a query with graceful degradation when the DB is unavailable. */
export async function memoryQuery<R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  values?: unknown[],
): Promise<R[]> {
  if (!isDatabaseAvailable()) return [];
  await ensureTables();
  try {
    const res = await withDatabaseGuard(() => tenantQuery<R>(text, values ?? []));
    return res.rows;
  } catch (err) {
    console.warn('[MemoryDb] query failed (degraded):', (err as Error).message);
    return [];
  }
}

/** Run a single-row query, returning null when no row matches. */
export async function memoryQueryOne<
  R extends Record<string, unknown> = Record<string, unknown>,
>(text: string, values?: unknown[]): Promise<R | null> {
  const rows = await memoryQuery<R>(text, values);
  return rows[0] ?? null;
}

/** Insert a memory event (append-only audit trail). */
export async function recordMemoryEvent(
  eventType: string,
  payload: Record<string, unknown>,
  opts: { memoryId?: string | null; archiveId?: string | null } = {},
): Promise<void> {
  await memoryQuery(
    `INSERT INTO memory_events (event_type, memory_id, archive_id, payload)
     VALUES ($1, $2, $3, $4)`,
    [eventType, opts.memoryId ?? null, opts.archiveId ?? null, JSON.stringify(payload)],
  );
}