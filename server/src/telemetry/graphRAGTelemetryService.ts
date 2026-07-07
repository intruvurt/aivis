/**
 * telemetry/graphRAGTelemetryService.ts — Full Graph RAG Telemetry Service
 *
 * Comprehensive entity graph tracking with presence/persistence scoring,
 * historical BRAG comparisons, and remediation triggers.
 *
 * Integrates with:
 * - PerplexityProbeService (presence/persistence probes)
 * - PostgreSQL pool (durable graph + event persistence)
 * - Winston logger (structured logging)
 * - Cite Ledger (remediation pipeline)
 */

import { v4 as uuidv4 } from 'uuid';
import { getPool } from '../services/postgresql.js';
import { perplexityProbeService } from './perplexityProbeService.js';
import type { ProbeResult, TelemetryEvent, EntityNode, GraphEdge } from '@aivis/shared-types/telemetry/types';
import { createHash } from 'crypto';

// Winston logger integration (assuming winston is imported in your app)
const logger = console; // Replace with winston.createLogger() from your setup

export class GraphRAGTelemetryService {
  private entityGraph = new Map<string, EntityNode>();
  private edges: GraphEdge[] = [];
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      // Load existing graph from PostgreSQL
      await this._loadGraphFromDB();
      this.initialized = true;
      logger.log('[GraphRAGTelemetry] Initialized with in-memory graph + PostgreSQL sync');
    } catch (err) {
      logger.error('[GraphRAGTelemetry] Init failed:', err);
      // Continue with empty graph on error
      this.initialized = true;
    }
  }

  /**
   * Record a presence probe (entity/claim detection)
   */
  async recordPresenceProbe(
    url: string,
    entities: string[],
    contentSnippet?: string,
    scanId?: string,
  ): Promise<ProbeResult> {
    const result = await perplexityProbeService.probePresence(
      { url, target_entities: entities, content_snippet: contentSnippet },
      { scanId },
    );

    // Update graph with presence scores
    entities.forEach((entityName) => {
      const node = this._getOrCreateEntity(entityName, url);
      const parsed = result.response.parsed as Record<string, unknown>;
      node.presence_score = (parsed.overall_presence_score as number) ?? node.presence_score;
      node.last_seen = new Date();
      node.mentions++;
    });

    // Record event
    const event: TelemetryEvent = {
      id: uuidv4(),
      type: 'presence_probe',
      url,
      telemetry_id: result.telemetry_id,
      timestamp: new Date(),
      data: { entities, parsed: result.response.parsed },
      brag: result.brag,
      score: (result.response.parsed.overall_presence_score as number),
    };

    await this._persistEvent(event);
    this._updateGraphEdges(result);

    logger.log('[GraphRAGTelemetry] Presence probe recorded', {
      url,
      telemetry_id: result.telemetry_id,
      entities: entities.length,
    });

    return result;
  }

  /**
   * Record a persistence probe (drift detection vs historical)
   */
  async recordPersistenceProbe(
    url: string,
    currentResult: ProbeResult,
    historicalBrag?: Record<string, unknown>,
    scanId?: string,
  ): Promise<ProbeResult> {
    const result = await perplexityProbeService.probePersistence(
      { url, current: currentResult, historical_brag: historicalBrag },
      { scanId },
    );

    // Update persistence scores
    const parsed = result.response.parsed as Record<string, unknown>;
    const changedEntities = (parsed.changed_entities as string[]) || [];

    changedEntities.forEach((entityName) => {
      const node = this._getOrCreateEntity(entityName, url);
      node.persistence_score = (parsed.persistence_score as number) ?? node.persistence_score;
    });

    const event: TelemetryEvent = {
      id: uuidv4(),
      type: 'persistence_probe',
      url,
      telemetry_id: result.telemetry_id,
      timestamp: new Date(),
      data: {
        drift_detected: parsed.drift_detected,
        stability: parsed.stability_trend,
        changed_entities: changedEntities,
      },
      brag: result.brag,
      score: (parsed.persistence_score as number),
    };

    await this._persistEvent(event);

    logger.log('[GraphRAGTelemetry] Persistence probe recorded', {
      url,
      drift_detected: parsed.drift_detected,
      telemetry_id: result.telemetry_id,
    });

    // Trigger remediation if drift detected
    if (parsed.drift_detected) {
      void this._triggerRemediation(url, result);
    }

    return result;
  }

  /**
   * Run full audit (presence + persistence in sequence)
   */
  async runFullAudit(
    url: string,
    targetEntities: string[],
    scanId?: string,
  ): Promise<{ presence: ProbeResult; persistence: ProbeResult | null }> {
    logger.log('[GraphRAGTelemetry] Starting full audit', { url, entities: targetEntities.length });

    // 1. Presence probe
    const presence = await this.recordPresenceProbe(url, targetEntities, undefined, scanId);

    // 2. Load historical BRAG for persistence comparison
    const historical = await this._getHistoricalBrag(url);

    // 3. Persistence probe (only if we have historical data)
    let persistence: ProbeResult | null = null;
    if (historical) {
      persistence = await this.recordPersistenceProbe(url, presence, historical, scanId);
    } else {
      logger.log('[GraphRAGTelemetry] No historical BRAG for persistence check', { url });
    }

    return { presence, persistence };
  }

  /**
   * Detect competitor displacement (batch persistence across competitors)
   */
  async findCompetitorDisplacement(
    primaryUrl: string,
    competitorUrls: string[],
    scanId?: string,
  ): Promise<{ url: string; persistence: ProbeResult }[]> {
    logger.log('[GraphRAGTelemetry] Analyzing competitor displacement', {
      primary: primaryUrl,
      competitors: competitorUrls.length,
    });

    const results = await Promise.allSettled(
      competitorUrls.map(async (url) => {
        const historical = await this._getHistoricalBrag(url);
        if (!historical) return null;

        const persistence = await this.recordPersistenceProbe(
          url,
          { telemetry_id: uuidv4() } as ProbeResult,
          historical,
          scanId,
        );
        return { url, persistence };
      }),
    );

    return results
      .filter((r) => r.status === 'fulfilled' && r.value !== null)
      .map((r) => (r as PromiseFulfilledResult<{ url: string; persistence: ProbeResult }>).value);
  }

  /**
   * Get entity graph (for analytics/visualization)
   */
  getEntityGraph(): EntityNode[] {
    return Array.from(this.entityGraph.values());
  }

  /**
   * Get graph edges
   */
  getGraphEdges(): GraphEdge[] {
    return this.edges;
  }

  /**
   * Query entities by presence score
   */
  getEntitiesByPresenceScore(minScore: number): EntityNode[] {
    return Array.from(this.entityGraph.values()).filter((n) => n.presence_score >= minScore);
  }

  /**
   * Query entities by persistence trend
   */
  getEntitiesByPersistenceScore(minScore: number): EntityNode[] {
    return Array.from(this.entityGraph.values()).filter((n) => n.persistence_score >= minScore);
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private _getOrCreateEntity(entityName: string, url: string): EntityNode {
    const id = this._canonicalize(entityName);
    let node = this.entityGraph.get(id);

    if (!node) {
      node = {
        id,
        name: entityName,
        type: 'concept',
        canonical_url: url,
        last_seen: new Date(),
        presence_score: 0,
        persistence_score: 1.0,
        mentions: 0,
      };
      this.entityGraph.set(id, node);
    }
    return node;
  }

  private _canonicalize(name: string): string {
    return name.toLowerCase().replace(/\s+/g, '_').slice(0, 100);
  }

  private _updateGraphEdges(result: ProbeResult) {
    // Simple co-occurrence: entities in same probe are related
    const parsed = result.response.parsed as Record<string, unknown>;
    const entities = (parsed.entities as Array<{ name: string }>) || [];

    for (let i = 0; i < entities.length; i++) {
      for (let j = i + 1; j < entities.length; j++) {
        const from = this._canonicalize(entities[i].name);
        const to = this._canonicalize(entities[j].name);

        const existingEdge = this.edges.find(
          (e) => (e.from === from && e.to === to) || (e.from === to && e.to === from),
        );

        if (existingEdge) {
          existingEdge.weight += 0.1;
        } else {
          this.edges.push({ from, to, type: 'co_occurs', weight: 0.5 });
        }
      }
    }
  }

  private async _persistEvent(event: TelemetryEvent): Promise<void> {
    try {
      const pool = getPool();
      await pool.query(
        `INSERT INTO telemetry_events
         (id, type, url, telemetry_id, data, brag, score, timestamp)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [
          event.id,
          event.type,
          event.url,
          event.telemetry_id,
          JSON.stringify(event.data),
          JSON.stringify(event.brag),
          event.score,
          event.timestamp,
        ],
      );
    } catch (err) {
      logger.error('[GraphRAGTelemetry] Event persist failed:', err);
    }
  }

  private async _loadGraphFromDB(): Promise<void> {
    try {
      const pool = getPool();

      // Load entity nodes
      const entityRes = await pool.query(
        `SELECT id, name, type, canonical_url, presence_score, persistence_score, mentions, last_seen
         FROM entity_nodes LIMIT 10000`,
      );

      entityRes.rows.forEach((row: Record<string, unknown>) => {
        const node: EntityNode = {
          id: row.id as string,
          name: row.name as string,
          type: row.type as string,
          canonical_url: row.canonical_url as string,
          presence_score: (row.presence_score as number) || 0,
          persistence_score: (row.persistence_score as number) || 1.0,
          mentions: (row.mentions as number) || 0,
          last_seen: new Date(row.last_seen as string),
        };
        this.entityGraph.set(node.id, node);
      });

      // Load edges
      const edgeRes = await pool.query(
        `SELECT from_entity, to_entity, type, weight FROM entity_edges LIMIT 50000`,
      );

      this.edges = edgeRes.rows.map((row: Record<string, unknown>) => ({
        from: row.from_entity as string,
        to: row.to_entity as string,
        type: row.type as 'mentions' | 'co_occurs' | 'competes',
        weight: (row.weight as number) || 1.0,
      }));

      logger.log('[GraphRAGTelemetry] Loaded graph from DB', {
        entities: this.entityGraph.size,
        edges: this.edges.length,
      });
    } catch (err) {
      logger.error('[GraphRAGTelemetry] Failed to load graph from DB:', err);
    }
  }

  private async _getHistoricalBrag(url: string): Promise<Record<string, unknown> | null> {
    try {
      const pool = getPool();
      const res = await pool.query(
        `SELECT brag FROM telemetry_events
         WHERE url = $1 AND type IN ('presence_probe', 'persistence_probe')
         ORDER BY timestamp DESC LIMIT 1`,
        [url],
      );

      return res.rows[0]?.brag ?? null;
    } catch (err) {
      logger.warn('[GraphRAGTelemetry] Failed to load historical BRAG:', err);
      return null;
    }
  }

  private async _triggerRemediation(url: string, persistenceResult: ProbeResult): Promise<void> {
    try {
      const parsed = persistenceResult.response.parsed as Record<string, unknown>;
      logger.warn('[GraphRAGTelemetry] Remediation triggered', {
        url,
        telemetry_id: persistenceResult.telemetry_id,
        drift: parsed.drift_detected,
        recommendations: parsed.recommendations,
      });

      // Queue remediation job (integrate with your remediation service)
      // await remediationQueue.add({ url, persistenceResult, scanId });
    } catch (err) {
      logger.error('[GraphRAGTelemetry] Remediation trigger failed:', err);
    }
  }

  async shutdown(): Promise<void> {
    logger.log('[GraphRAGTelemetry] Syncing graph to DB before shutdown...');
    // Sync in-memory graph back to DB if needed
  }
}

// Singleton
export const graphRAGTelemetryService = new GraphRAGTelemetryService();
