import { randomUUID } from 'crypto';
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

function sanitizeTopic(value: string): string {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 120);
}

export async function produceStreamRecord(params: {
  topic: string;
  key?: string;
  partitionKey?: string;
  value: Record<string, unknown>;
  headers?: Record<string, unknown>;
}): Promise<StreamRecord> {
  const topic = sanitizeTopic(params.topic);
  if (!topic) {
    throw new Error('Invalid topic');
  }

  const recordId = randomUUID();
  const producedAt = new Date().toISOString();

  const payload = {
    topic,
    record_id: recordId,
    key: params.key || null,
    partition_key: params.partitionKey || null,
    headers: params.headers || {},
    value: params.value,
    produced_at: producedAt,
  };

  const pool = getPool();
  const { rows } = await pool.query<{ id: string; created_at: string }>(
    `INSERT INTO scan_events (scan_id, event_type, payload)
     VALUES ($1::uuid, $2, $3::jsonb)
     RETURNING id, created_at`,
    [recordId, 'StreamEvent', JSON.stringify(payload)],
  );

  const row = rows[0];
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
  limit?: number;
  afterCursor?: string;
  consumerGroup?: string;
}): Promise<{ topic: string; records: StreamRecord[]; next_cursor: string | null }> {
  const topic = sanitizeTopic(params.topic);
  if (!topic) throw new Error('Invalid topic');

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
       AND (
         $2::text = '' OR created_at > $2::timestamptz OR (created_at = $2::timestamptz AND id::text > $3)
       )
     ORDER BY created_at ASC, id ASC
     LIMIT $4`,
    [topic, cursorTs || '', cursorId || '', limit],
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
