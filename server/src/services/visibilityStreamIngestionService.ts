import { randomUUID, createHmac } from 'crypto';
import { getPool } from './postgresql.js';

export type StreamRecord = {
  record_id: string;
  topic: string;
  key: string | null;
  partition_key: string | null;
  value: Record<string, unknown>;
  headers: Record<string, unknown>;
  produced_at: string;
  cursor: string;
};

let offsetsTableEnsured = false;
let idempotencyTableEnsured = false;

async function ensureOffsetsTable(): Promise<void> {
  if (offsetsTableEnsured) return;
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS stream_consumer_offsets (
      topic TEXT NOT NULL,
      consumer_group TEXT NOT NULL,
      cursor TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(topic, consumer_group)
    )`,
  );
  offsetsTableEnsured = true;
}

async function ensureIdempotencyTable(): Promise<void> {
  if (idempotencyTableEnsured) return;
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS stream_idempotency_keys (
      topic TEXT NOT NULL,
      tenant_scope TEXT NOT NULL,
      idempotency_digest TEXT NOT NULL,
      stream_record_id UUID NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY(topic, tenant_scope, idempotency_digest)
    )`,
  );
  idempotencyTableEnsured = true;
}

function sanitizeTopic(value: string): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 120);
}

function digestToUuid(digest: string): string {
  const h = digest.slice(0, 32).padEnd(32, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function buildIdempotencyDigest(params: {
  tenantScope: string;
  actorId: string;
  topic: string;
  idempotencyKey: string;
}): string {
  const secret =
    process.env.STREAM_IDEMPOTENCY_SECRET
    || process.env.SESSION_SECRET
    || process.env.JWT_SECRET
    || 'aivis-stream-idempotency-secret';

  const material = `${params.tenantScope}|${params.actorId}|${params.topic}|${params.idempotencyKey}`;
  return createHmac('sha256', secret).update(material).digest('hex');
}

export async function produceStreamRecord(params: {
  topic: string;
  tenantScope: string;
  actorId: string;
  idempotencyKey?: string;
  key?: string;
  partitionKey?: string;
  value: Record<string, unknown>;
  headers?: Record<string, unknown>;
}): Promise<StreamRecord> {
  const topic = sanitizeTopic(params.topic);
  const tenantScope = String(params.tenantScope || '').trim();
  const actorId = String(params.actorId || '').trim();
  if (!topic) {
    throw new Error('Invalid topic');
  }
  if (!tenantScope) {
    throw new Error('tenantScope is required');
  }
  if (!actorId) {
    throw new Error('actorId is required');
  }

  const digest = params.idempotencyKey
    ? buildIdempotencyDigest({
      tenantScope,
      actorId,
      topic,
      idempotencyKey: String(params.idempotencyKey),
    })
    : null;

  const recordId = digest ? digestToUuid(digest) : randomUUID();
  const producedAt = new Date().toISOString();

  const payload = {
    topic,
    record_id: recordId,
    key: params.key || null,
    partition_key: params.partitionKey || null,
    tenant_scope: tenantScope,
    actor_id: actorId,
    idempotency_digest: digest,
    headers: params.headers || {},
    value: params.value,
    produced_at: producedAt,
  };

  const pool = getPool();
  const { rows } = await pool.query<{ id: string; created_at: string }>(
    `INSERT INTO scan_events (scan_id, event_type, payload)
     VALUES ($1::uuid, $2, $3::jsonb)
     ON CONFLICT (scan_id) DO NOTHING
     RETURNING id, created_at`,
    [recordId, 'StreamEvent', JSON.stringify(payload)],
  );

  let row = rows[0];
  if (!row) {
    const existing = await pool.query<{ id: string; created_at: string }>(
      `SELECT id, created_at
       FROM scan_events
       WHERE scan_id = $1::uuid
         AND event_type = 'StreamEvent'
       LIMIT 1`,
      [recordId],
    );
    row = existing.rows[0];
  }

  if (!row) {
    throw new Error('Unable to persist stream record');
  }

  if (digest) {
    await ensureIdempotencyTable();
    await pool.query(
      `INSERT INTO stream_idempotency_keys (topic, tenant_scope, idempotency_digest, stream_record_id)
       VALUES ($1, $2, $3, $4::uuid)
       ON CONFLICT (topic, tenant_scope, idempotency_digest) DO NOTHING`,
      [topic, tenantScope, digest, recordId],
    );
  }

  const cursor = `${row.created_at}|${row.id}`;

  return {
    record_id: recordId,
    topic,
    key: params.key || null,
    partition_key: params.partitionKey || null,
    value: params.value,
    headers: params.headers || {},
    produced_at: producedAt,
    cursor,
  };
}

export async function consumeStreamRecords(params: {
  topic: string;
  tenantScope: string;
  limit?: number;
  afterCursor?: string;
  consumerGroup?: string;
}): Promise<{ topic: string; records: StreamRecord[]; next_cursor: string | null }> {
  const topic = sanitizeTopic(params.topic);
  const tenantScope = String(params.tenantScope || '').trim();
  if (!topic) throw new Error('Invalid topic');
  if (!tenantScope) throw new Error('tenantScope is required');

  const limit = Math.max(1, Math.min(params.limit ?? 100, 1000));
  const pool = getPool();

  let effectiveCursor = String(params.afterCursor || '').trim();

  if (!effectiveCursor && params.consumerGroup) {
    await ensureOffsetsTable();
    const saved = await pool.query<{ cursor: string }>(
      `SELECT cursor FROM stream_consumer_offsets WHERE topic = $1 AND consumer_group = $2 LIMIT 1`,
      [topic, params.consumerGroup],
    );
    effectiveCursor = saved.rows[0]?.cursor || '';
  }

  const hasCursor = effectiveCursor.includes('|');
  const [cursorTs, cursorId] = hasCursor ? effectiveCursor.split('|') : ['', ''];

  const { rows } = await pool.query<{ id: string; payload: Record<string, unknown>; created_at: string }>(
    `SELECT id, payload, created_at
     FROM scan_events
     WHERE event_type = 'StreamEvent'
       AND payload->>'topic' = $1
       AND payload->>'tenant_scope' = $5
       AND (
         $2::text = '' OR created_at > $2::timestamptz OR (created_at = $2::timestamptz AND id::text > $3)
       )
     ORDER BY created_at ASC, id ASC
     LIMIT $4`,
    [topic, cursorTs || '', cursorId || '', limit, tenantScope],
  );

  const records: StreamRecord[] = rows.map((row) => {
    const payload = row.payload || {};
    return {
      record_id: String(payload.record_id || ''),
      topic,
      key: payload.key ? String(payload.key) : null,
      partition_key: payload.partition_key ? String(payload.partition_key) : null,
      value: (payload.value || {}) as Record<string, unknown>,
      headers: (payload.headers || {}) as Record<string, unknown>,
      produced_at: String(payload.produced_at || row.created_at),
      cursor: `${row.created_at}|${row.id}`,
    };
  });

  const nextCursor = records.length > 0 ? records[records.length - 1].cursor : null;

  if (nextCursor && params.consumerGroup) {
    await ensureOffsetsTable();
    await pool.query(
      `INSERT INTO stream_consumer_offsets (topic, consumer_group, cursor)
       VALUES ($1, $2, $3)
       ON CONFLICT (topic, consumer_group)
       DO UPDATE SET cursor = EXCLUDED.cursor, updated_at = NOW()`,
      [topic, params.consumerGroup, nextCursor],
    );
  }

  return { topic, records, next_cursor: nextCursor };
}
