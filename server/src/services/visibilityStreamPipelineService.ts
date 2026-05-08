import { randomUUID } from 'crypto';
import { z } from 'zod';
import { runAcrossModels } from './trackingService.js';
import { extractStructuredEvidence } from './deterministicSignalExtractor.js';
import { consumeStreamRecords, produceStreamRecord } from './visibilityStreamIngestionService.js';

export const STREAM_TOPICS = {
  queriesRaw: 'queries.raw',
  runsExecuted: 'runs.executed',
  responsesRaw: 'responses.raw',
  extractL1: 'extract.l1.entities',
  extractL2: 'extract.l2.structure',
  extractL3: 'extract.l3.validated',
  ledgerCitations: 'ledger.citations',
  metricsVisibility: 'metrics.visibility',
  alertsAnomalies: 'alerts.anomalies',
} as const;

const QueryEventSchema = z.object({
  type: z.literal('QueryEvent'),
  query_id: z.string().min(1),
  text: z.string().min(1),
  cluster: z.string().min(1),
  timestamp: z.number().int(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  competitor_domains: z.array(z.string()).optional(),
});

const ResponseEventSchema = z.object({
  type: z.literal('ResponseEvent'),
  run_id: z.string().min(1),
  query_id: z.string().min(1),
  engine: z.string().min(1),
  raw_response: z.string().min(1),
  timestamp: z.number().int(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  competitor_domains: z.array(z.string()).optional(),
});

const EntityEventSchema = z.object({
  type: z.literal('EntityEvent'),
  run_id: z.string().min(1),
  query_id: z.string().min(1),
  engine: z.string().min(1),
  timestamp: z.number().int(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  raw_response: z.string().min(1),
  entities: z.array(z.object({
    name: z.string().min(1),
    raw_text: z.string().min(1),
    raw_context: z.string().min(1),
  })),
});

const StructureEventSchema = z.object({
  type: z.literal('StructureEvent'),
  run_id: z.string().min(1),
  query_id: z.string().min(1),
  engine: z.string().min(1),
  timestamp: z.number().int(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  raw_response: z.string().min(1),
  entities: z.array(z.object({
    name: z.string().min(1),
    raw_text: z.string().min(1),
    raw_context: z.string().min(1),
  })),
  ranked_mentions: z.array(z.object({
    name: z.string().min(1),
    position: z.number().int().positive(),
    context: z.string().min(1),
    evidence_strength: z.enum(['direct', 'partial', 'weak']),
  })),
});

const ValidationEventSchema = z.object({
  type: z.literal('ValidationEvent'),
  run_id: z.string().min(1),
  query_id: z.string().min(1),
  engine: z.string().min(1),
  timestamp: z.number().int(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  valid_citations: z.array(z.object({
    name: z.string().min(1),
    confidence: z.number().min(0).max(1),
    reason: z.string().min(1),
  })),
  rejected: z.array(z.object({
    name: z.string().min(1),
    reason: z.string().min(1),
  })),
  citations: z.array(z.object({
    brand: z.string().min(1),
    position: z.number().int().positive(),
    confidence: z.number().min(0).max(1),
    context: z.string().min(1),
    source_strength: z.enum(['high', 'medium', 'low']),
  })),
  visibility_score: z.number().min(0).max(1),
  coverage_density: z.number().min(0).max(1),
});

type StageResult = { consumed: number; produced: number; rejected: number };
type StreamContext = { tenantScope: string; actorId: string };

function nowUnix(): number {
  return Math.floor(new Date().getTime() / 1000);
}

function scopedConsumerGroup(base: string, tenantScope: string): string {
  return `${base}:${tenantScope}`;
}

function hashQueryId(text: string, domain: string): string {
  const key = `${domain}:${text}`.toLowerCase().replace(/\s+/g, ' ').trim();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash << 5) - hash + key.charCodeAt(i);
    hash |= 0;
  }
  return `q_${Math.abs(hash)}`;
}

export async function produceQueryEvent(params: {
  text: string;
  cluster: string;
  domain: string;
  brand: string;
  competitorDomains?: string[];
  tenantScope: string;
  actorId: string;
  idempotencyKey?: string;
}): Promise<Record<string, unknown>> {
  const queryId = hashQueryId(params.text, params.domain);
  const queryEvent = {
    type: 'QueryEvent',
    query_id: queryId,
    text: params.text.trim(),
    cluster: params.cluster.trim() || 'general_intent',
    timestamp: nowUnix(),
    domain: params.domain.trim(),
    brand: params.brand.trim(),
    competitor_domains: params.competitorDomains || [],
  };

  const parsed = QueryEventSchema.safeParse(queryEvent);
  if (!parsed.success) {
    throw new Error(`Invalid QueryEvent: ${parsed.error.issues[0]?.message || 'schema error'}`);
  }

  await produceStreamRecord({
    topic: STREAM_TOPICS.queriesRaw,
    tenantScope: params.tenantScope,
    actorId: params.actorId,
    idempotencyKey: params.idempotencyKey,
    key: parsed.data.query_id,
    partitionKey: parsed.data.domain,
    value: parsed.data,
  });

  return parsed.data;
}

export async function processQueriesToRuns(ctx: StreamContext, limit = 50): Promise<StageResult> {
  const batch = await consumeStreamRecords({
    topic: STREAM_TOPICS.queriesRaw,
    tenantScope: ctx.tenantScope,
    consumerGroup: scopedConsumerGroup('runner.v1', ctx.tenantScope),
    limit,
  });

  let produced = 0;
  let rejected = 0;

  for (const record of batch.records) {
    const parsed = QueryEventSchema.safeParse(record.value);
    if (!parsed.success) {
      rejected++;
      continue;
    }

    const query = parsed.data;
    try {
      const responses = await runAcrossModels(query.text, query.domain);
      const selected = responses.find((r) => r.source_type === 'ai') || responses[0];

      const runId = `r_${randomUUID()}`;
      const runEvent = {
        type: 'RunEvent',
        run_id: runId,
        query_id: query.query_id,
        engine: selected.model,
        timestamp: nowUnix(),
        domain: query.domain,
        brand: query.brand,
      };

      const responseEvent = {
        type: 'ResponseEvent',
        run_id: runId,
        query_id: query.query_id,
        engine: selected.model,
        raw_response: selected.text,
        timestamp: nowUnix(),
        domain: query.domain,
        brand: query.brand,
        competitor_domains: query.competitor_domains || [],
      };

      await produceStreamRecord({
        topic: STREAM_TOPICS.runsExecuted,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: runEvent.run_id,
        partitionKey: query.domain,
        value: runEvent,
      });

      await produceStreamRecord({
        topic: STREAM_TOPICS.responsesRaw,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: responseEvent.run_id,
        partitionKey: query.domain,
        value: responseEvent,
      });

      produced += 2;
    } catch {
      rejected++;
    }
  }

  return { consumed: batch.records.length, produced, rejected };
}

export async function processResponsesToL1(ctx: StreamContext, limit = 100): Promise<StageResult> {
  const batch = await consumeStreamRecords({
    topic: STREAM_TOPICS.responsesRaw,
    tenantScope: ctx.tenantScope,
    consumerGroup: scopedConsumerGroup('extract-l1.v1', ctx.tenantScope),
    limit,
  });

  let produced = 0;
  let rejected = 0;

  for (const record of batch.records) {
    const parsed = ResponseEventSchema.safeParse(record.value);
    if (!parsed.success) {
      rejected++;
      continue;
    }

    const input = parsed.data;
    try {
      const contract = extractStructuredEvidence({
        queryId: input.query_id,
        engine: input.engine,
        text: input.raw_response,
        brand: input.brand,
        domain: input.domain,
        competitorDomains: input.competitor_domains || [],
      });

      const entityEvent = {
        type: 'EntityEvent',
        run_id: input.run_id,
        query_id: input.query_id,
        engine: input.engine,
        timestamp: nowUnix(),
        domain: input.domain,
        brand: input.brand,
        raw_response: input.raw_response,
        entities: contract.entities,
      };

      const validated = EntityEventSchema.safeParse(entityEvent);
      if (!validated.success) {
        rejected++;
        continue;
      }

      await produceStreamRecord({
        topic: STREAM_TOPICS.extractL1,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: entityEvent.run_id,
        partitionKey: input.domain,
        value: entityEvent,
      });
      produced++;
    } catch {
      rejected++;
    }
  }

  return { consumed: batch.records.length, produced, rejected };
}

export async function processL1ToL2(ctx: StreamContext, limit = 100): Promise<StageResult> {
  const batch = await consumeStreamRecords({
    topic: STREAM_TOPICS.extractL1,
    tenantScope: ctx.tenantScope,
    consumerGroup: scopedConsumerGroup('extract-l2.v1', ctx.tenantScope),
    limit,
  });

  let produced = 0;
  let rejected = 0;

  for (const record of batch.records) {
    const parsed = EntityEventSchema.safeParse(record.value);
    if (!parsed.success) {
      rejected++;
      continue;
    }

    const input = parsed.data;
    try {
      const contract = extractStructuredEvidence({
        queryId: input.query_id,
        engine: input.engine,
        text: input.raw_response,
        brand: input.brand,
        domain: input.domain,
      });

      const structureEvent = {
        type: 'StructureEvent',
        run_id: input.run_id,
        query_id: input.query_id,
        engine: input.engine,
        timestamp: nowUnix(),
        domain: input.domain,
        brand: input.brand,
        raw_response: input.raw_response,
        entities: input.entities,
        ranked_mentions: contract.ranked_mentions,
      };

      const validated = StructureEventSchema.safeParse(structureEvent);
      if (!validated.success) {
        rejected++;
        continue;
      }

      await produceStreamRecord({
        topic: STREAM_TOPICS.extractL2,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: structureEvent.run_id,
        partitionKey: input.domain,
        value: structureEvent,
      });
      produced++;
    } catch {
      rejected++;
    }
  }

  return { consumed: batch.records.length, produced, rejected };
}

export async function processL2ToL3(ctx: StreamContext, limit = 100): Promise<StageResult> {
  const batch = await consumeStreamRecords({
    topic: STREAM_TOPICS.extractL2,
    tenantScope: ctx.tenantScope,
    consumerGroup: scopedConsumerGroup('extract-l3.v1', ctx.tenantScope),
    limit,
  });

  let produced = 0;
  let rejected = 0;

  for (const record of batch.records) {
    const parsed = StructureEventSchema.safeParse(record.value);
    if (!parsed.success) {
      rejected++;
      continue;
    }

    const input = parsed.data;
    try {
      const contract = extractStructuredEvidence({
        queryId: input.query_id,
        engine: input.engine,
        text: input.raw_response,
        brand: input.brand,
        domain: input.domain,
      });

      const validationEvent = {
        type: 'ValidationEvent',
        run_id: input.run_id,
        query_id: input.query_id,
        engine: input.engine,
        timestamp: nowUnix(),
        domain: input.domain,
        brand: input.brand,
        valid_citations: contract.valid_citations,
        rejected: contract.rejected,
        citations: contract.citations,
        visibility_score: contract.visibility_score,
        coverage_density: contract.coverage_density,
      };

      const validated = ValidationEventSchema.safeParse(validationEvent);
      if (!validated.success) {
        rejected++;
        continue;
      }

      await produceStreamRecord({
        topic: STREAM_TOPICS.extractL3,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: validationEvent.run_id,
        partitionKey: input.domain,
        value: validationEvent,
      });
      produced++;
    } catch {
      rejected++;
    }
  }

  return { consumed: batch.records.length, produced, rejected };
}

export async function processL3ToLedger(ctx: StreamContext, limit = 100): Promise<StageResult> {
  const batch = await consumeStreamRecords({
    topic: STREAM_TOPICS.extractL3,
    tenantScope: ctx.tenantScope,
    consumerGroup: scopedConsumerGroup('ledger-writer.v1', ctx.tenantScope),
    limit,
  });

  let produced = 0;
  let rejected = 0;

  for (const record of batch.records) {
    const parsed = ValidationEventSchema.safeParse(record.value);
    if (!parsed.success) {
      rejected++;
      continue;
    }

    const input = parsed.data;
    try {
      const ledgerEvent = {
        type: 'LedgerEvent',
        query_id: input.query_id,
        run_id: input.run_id,
        brand: input.brand,
        engine: input.engine,
        timestamp: input.timestamp,
        citations: input.citations,
        valid_citations: input.valid_citations,
        rejected: input.rejected,
        visibility_score: input.visibility_score,
        coverage_density: input.coverage_density,
      };

      await produceStreamRecord({
        topic: STREAM_TOPICS.ledgerCitations,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: input.query_id,
        partitionKey: input.domain,
        value: ledgerEvent,
      });
      produced++;

      const metricsEvent = {
        type: 'MetricEvent',
        metric: 'visibility',
        query_id: input.query_id,
        brand: input.brand,
        timestamp: input.timestamp,
        visibility_score: input.visibility_score,
        coverage_density: input.coverage_density,
        valid_count: input.valid_citations.length,
        rejected_count: input.rejected.length,
      };

      await produceStreamRecord({
        topic: STREAM_TOPICS.metricsVisibility,
        tenantScope: ctx.tenantScope,
        actorId: ctx.actorId,
        key: input.query_id,
        partitionKey: input.domain,
        value: metricsEvent,
      });
      produced++;

      const shouldAlert = input.visibility_score <= 0.2 || input.valid_citations.length === 0;
      if (shouldAlert) {
        const alertEvent = {
          type: 'AlertEvent',
          anomaly: 'visibility_drop',
          severity: Number((1 - input.visibility_score).toFixed(2)),
          brand: input.brand,
          query_id: input.query_id,
          timestamp: nowUnix(),
          reason: input.valid_citations.length === 0 ? 'no_valid_citations' : 'low_visibility_score',
        };

        await produceStreamRecord({
          topic: STREAM_TOPICS.alertsAnomalies,
          tenantScope: ctx.tenantScope,
          actorId: ctx.actorId,
          key: input.query_id,
          partitionKey: input.domain,
          value: alertEvent,
        });
        produced++;
      }
    } catch {
      rejected++;
    }
  }

  return { consumed: batch.records.length, produced, rejected };
}

export async function processFullStreamingTick(ctx: StreamContext, maxPerStage = 100): Promise<{
  stages: Record<string, StageResult>;
  totals: StageResult;
}> {
  const stages = {
    query_to_run: await processQueriesToRuns(ctx, maxPerStage),
    response_to_l1: await processResponsesToL1(ctx, maxPerStage),
    l1_to_l2: await processL1ToL2(ctx, maxPerStage),
    l2_to_l3: await processL2ToL3(ctx, maxPerStage),
    l3_to_ledger: await processL3ToLedger(ctx, maxPerStage),
  };

  const totals = Object.values(stages).reduce<StageResult>((acc, cur) => ({
    consumed: acc.consumed + cur.consumed,
    produced: acc.produced + cur.produced,
    rejected: acc.rejected + cur.rejected,
  }), { consumed: 0, produced: 0, rejected: 0 });

  return { stages, totals };
}
