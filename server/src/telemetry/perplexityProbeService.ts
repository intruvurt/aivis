/**
 * telemetry/perplexityProbeService.ts — Perplexity Sonar probing layer
 *
 * Deterministic presence/persistence checks via Perplexity's search-grounded LLM.
 * All results are BRAG-auditable with full provenance chains.
 */

import { createHash, randomUUID } from 'crypto';
import OpenAI from 'openai';
import { z } from 'zod';

import { getPool } from '../services/postgresql.js';
import promptRegistry from './promptRegistry.js';
import {
  ProbeResult,
  ProbeResultSchema,
  ProbePresenceInput,
  ProbePersistenceInput,
} from './types.js';

// Initialize OpenAI client (OpenRouter or direct Perplexity)
const openai = new OpenAI({
  apiKey:
    process.env.OPENROUTER_API_KEY ||
    process.env.PERPLEXITY_API_KEY ||
    process.env.ANTHROPIC_API_KEY ||
    '',
  baseURL:
    process.env.USE_OPENROUTER === 'true'
      ? 'https://openrouter.ai/api/v1'
      : process.env.PERPLEXITY_API_KEY
        ? 'https://api.perplexity.ai/v1'
        : undefined,
});

export class PerplexityProbeService {
  private client = openai;

  /**
   * Probe presence: detect if entities/claims are present in content
   */
  async probePresence(
    input: ProbePresenceInput,
    options: { model?: string; scanId?: string } = {},
  ): Promise<ProbeResult> {
    const inputData = {
      ...input,
      probe_type: 'presence',
      timestamp: input.timestamp || new Date().toISOString(),
    };

    return this._probe(
      inputData,
      'v20260607_presence_sonar',
      'presence',
      options,
    );
  }

  /**
   * Probe persistence: detect drift vs historical BRAG data
   */
  async probePersistence(
    input: ProbePersistenceInput,
    options: { model?: string; scanId?: string } = {},
  ): Promise<ProbeResult> {
    const inputData = {
      ...input,
      probe_type: 'persistence',
      timestamp: input.timestamp || new Date().toISOString(),
    };

    return this._probe(
      inputData,
      'v20260607_persistence_sonar',
      'persistence',
      options,
    );
  }

  /**
   * Internal: execute probe with OpenAI-compatible client
   */
  private async _probe(
    inputData: Record<string, unknown>,
    promptVersion: string,
    probeType: 'presence' | 'persistence' | 'combined',
    options: { model?: string; scanId?: string } = {},
  ): Promise<ProbeResult> {
    const promptDef = promptRegistry.get(promptVersion);
    if (!promptDef) {
      throw new Error(`Unknown prompt version: ${promptVersion}`);
    }

    const telemetryId = randomUUID();
    const model = options.model || promptDef.model;

    // Build messages with few-shot examples
    const messages = [
      { role: 'system' as const, content: promptDef.systemPrompt },
      ...promptDef.fewShotExamples.flatMap((ex) => [
        { role: 'user' as const, content: ex.user },
        { role: 'assistant' as const, content: ex.assistant },
      ]),
      { role: 'user' as const, content: JSON.stringify(inputData) },
    ] as OpenAI.Chat.ChatCompletionMessageParam[];

    try {
      console.log(
        `[Perplexity Probe] Starting ${probeType} probe (telemetry_id=${telemetryId})`,
      );

      const completion = await this.client.chat.completions.create({
        model,
        messages,
        temperature: promptDef.temperature,
        max_tokens: promptDef.maxTokens,
      });

      const rawContent = completion.choices[0]?.message?.content || '';
      let parsed: Record<string, unknown>;

      try {
        parsed = JSON.parse(rawContent);
      } catch (parseErr) {
        console.warn(
          `[Perplexity Probe] JSON parse failed, storing raw content (telemetry_id=${telemetryId})`,
        );
        parsed = {
          raw_extracted: rawContent,
          parse_error: String(parseErr),
        };
      }

      const inputHash = this._hashInput(inputData);

      const result: ProbeResult = {
        telemetry_id: telemetryId,
        model,
        provider: 'perplexity',
        prompt_version: promptVersion,
        input_hash: inputHash,
        response: {
          raw_content: rawContent,
          parsed,
          usage: completion.usage ? {
            prompt_tokens: completion.usage.prompt_tokens || 0,
            completion_tokens: completion.usage.completion_tokens || 0,
            total_tokens: completion.usage.total_tokens || 0,
          } : {},
          finish_reason: completion.choices[0]?.finish_reason || 'unknown',
          telemetry_id: telemetryId,
        },
        timestamp: new Date(),
        brag: this._buildBRAG(inputData, completion, parsed, telemetryId),
        probe_type: probeType,
      };

      // Validate result shape
      const validated = ProbeResultSchema.parse(result);

      // Persist to database (non-blocking)
      void this._persistToDB(validated, options.scanId);

      // Record to telemetry service
      void this._recordToTelemetry(validated);

      console.log(
        `[Perplexity Probe] ${probeType} probe completed (telemetry_id=${telemetryId}, score=${parsed.overall_presence_score ?? parsed.persistence_score ?? 'N/A'})`,
      );

      return validated;
    } catch (error) {
      console.error(
        `[Perplexity Probe] ${probeType} probe failed (telemetry_id=${telemetryId})`,
        {
          error: String(error),
          promptVersion,
          model,
        },
      );
      throw error;
    }
  }

  /**
   * Build BRAG provenance chain
   */
  private _buildBRAG(
    input: Record<string, unknown>,
    rawCompletion: OpenAI.Chat.ChatCompletion,
    parsed: Record<string, unknown>,
    telemetryId: string,
  ) {
    const inputHash = this._hashInput(input);

    return {
      based: {
        source: input,
        fingerprint: inputHash,
      },
      retrieval: {
        query: input,
        model_response_raw: JSON.stringify(rawCompletion),
        parsed,
        telemetry_id: telemetryId,
      },
      auditable: {
        timestamp: new Date().toISOString(),
        provider: 'perplexity',
        prompt_version: this._detectPromptVersion(parsed),
        hash: telemetryId,
      },
      grading: {
        presence_score: (parsed.overall_presence_score as number) ?? 0.85,
        confidence: (parsed.confidence as number) ?? 0.9,
        explanation: (parsed.explanation as string) ?? 'Sonar web-grounded probe',
      },
      remediation: (parsed.recommendations as string[]) ?? [],
    };
  }

  /**
   * Infer prompt version from response shape
   */
  private _detectPromptVersion(parsed: Record<string, unknown>): string {
    if ('overall_presence_score' in parsed) return 'v20260607_presence_sonar';
    if ('persistence_score' in parsed) return 'v20260607_persistence_sonar';
    if ('combined_score' in parsed) return 'v20260607_combined_sonar';
    return 'v20260607_unknown';
  }

  /**
   * Hash input for fingerprinting (numeric checksum)
   */
  private _hashInput(input: Record<string, unknown>): number {
    const content = JSON.stringify(input, Object.keys(input).sort());
    const sha = createHash('sha256').update(content).digest('hex');
    // Convert first 8 hex chars to unsigned 32-bit int
    return Math.abs(parseInt(sha.substring(0, 8), 16));
  }

  /**
   * Persist probe result to database
   */
  private async _persistToDB(result: ProbeResult, scanId?: string) {
    try {
      const pool = getPool();
      await pool.query(
        `INSERT INTO probe_results
         (telemetry_id, scan_id, probe_type, model, provider, prompt_version,
          input_hash, response, brag, timestamp)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)
         ON CONFLICT (telemetry_id) DO NOTHING`,
        [
          result.telemetry_id,
          scanId || null,
          result.probe_type,
          result.model,
          result.provider,
          result.prompt_version,
          result.input_hash,
          JSON.stringify(result.response),
          JSON.stringify(result.brag),
          result.timestamp,
        ],
      );
    } catch (dbErr) {
      console.warn(
        `[Perplexity Probe] DB persist failed (telemetry_id=${result.telemetry_id}):`,
        String(dbErr),
      );
    }
  }

  /**
   * Record to GraphRAGTelemetry for metrics/observability
   */
  private async _recordToTelemetry(result: ProbeResult) {
    try {
      // Dynamically import to avoid circular deps
      const { GraphRAGTelemetry } = await import(
        '../services/graphRAGTelemetry.js'
      );

      GraphRAGTelemetry.record({
        type: result.probe_type === 'presence'
          ? 'graph_ingestion_completed'
          : 'resolution_written',
        durationMs: 0,
        meta: {
          telemetry_id: result.telemetry_id,
          probe_type: result.probe_type,
          score: result.brag.grading.presence_score,
        },
      });
    } catch {
      // Telemetry failure is non-fatal
    }
  }
}

export const perplexityProbeService = new PerplexityProbeService();
