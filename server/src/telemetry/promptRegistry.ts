/**
 * telemetry/promptRegistry.ts — Versioned Perplexity prompt definitions
 *
 * All prompts are deterministic (temp=0.0) and JSON-locked for reproducibility.
 * Versions map to specific BRAG provenance chains.
 */

import { RUNTIME_MODEL_PROFILE } from '../config/runtimeModelProfile.js';

export interface PromptVersion {
  version: string;
  systemPrompt: string;
  fewShotExamples: Array<{
    user: string;
    assistant: string;
  }>;
  temperature: number;
  maxTokens: number;
  model: string;
  description: string;
}

class PromptRegistry {
  private prompts = new Map<string, PromptVersion>();

  register(version: string, prompt: PromptVersion): void {
    this.prompts.set(version, prompt);
    console.log(
      `[PromptRegistry] Registered ${version} for model ${prompt.model}`,
    );
  }

  get(version: string): PromptVersion | undefined {
    return this.prompts.get(version);
  }

  all(): Map<string, PromptVersion> {
    return new Map(this.prompts);
  }
}

export const promptRegistry = new PromptRegistry();

// ── Presence Probe (v20260607) ─────────────────────────────────────────────

const PRESENCE_SYSTEM_PROMPT = `You are an expert AI Search Visibility Telemetry Extractor for AiVIS Cite Ledger at aivis.biz. Your task is to analyze the provided content and determine if specific entities, claims, or content are accurately extracted/present in the model's interpretation.


Analyze the provided content and respond ONLY with valid JSON matching this exact schema:
{
  "entities": [
    {
      "name": "entity name",
      "extracted": true/false,
      "quote": "exact quote from content or null",
      "confidence": 0.0-1.0
    }
  ],
  "claims": [
    {
      "claim": "factual claim",
      "present": true/false,
      "evidence": "supporting text from web or null",
      "confidence": 0.0-1.0
    }
  ],
  "overall_presence_score": 0.0-1.0,
  "explanation": "brief summary of findings"
}`;

promptRegistry.register('v20260607_presence_sonar', {
  version: 'v20260607_presence_sonar',
  model: RUNTIME_MODEL_PROFILE.presence,
  systemPrompt: PRESENCE_SYSTEM_PROMPT,
  temperature: 0.0,
  maxTokens: 1200,
  description: 'Presence probe: detect if entities/claims are present in content',
  fewShotExamples: [
    {
      user: JSON.stringify({
        url: 'https://example.com',
        target_entities: ['Example Corp', 'BRAG'],
        content_snippet:
          'Example Corp is a leading AI company. We use the BRAG protocol for validation.',
      }),
      assistant: JSON.stringify({
        entities: [
          {
            name: 'Example Corp',
            extracted: true,
            quote: 'Example Corp is a leading AI company',
            confidence: 0.98,
          },
          {
            name: 'BRAG',
            extracted: true,
            quote: 'BRAG protocol',
            confidence: 0.95,
          },
        ],
        claims: [
          {
            claim: 'Example Corp is a leading AI company',
            present: true,
            evidence: 'Example Corp is a leading AI company',
            confidence: 0.9,
          },
        ],
        overall_presence_score: 0.94,
        explanation:
          'Both entities found with high confidence. Strong presence signals.',
      }),
    },
  ],
});

// ── Persistence Probe (v20260607) ──────────────────────────────────────────

const PERSISTENCE_SYSTEM_PROMPT = `You are a Very Deterministic Expert Temporal AI Answer Reconstruction Analyst for AiVIS Cite Ledger.
Your real and focused task is to compare current model output against historical BRAG data to detect drift, instability or citation rate improvement.

Input will include:
- current: current extraction result
- historical_brag: previous BRAG chain for comparison

Respond ONLY with valid JSON:
{
  "persistence_score": 0.0-1.0,
  "drift_detected": true/false,
  "changed_entities": ["entity1", "entity2"],
  "stability_trend": "stable" | "degrading" | "improving",
  "temporal_comparison": {
    "entities_lost": ["..."],
    "entities_gained": ["..."],
    "confidence_delta": 0.0-1.0
  },
  "recommendations": ["remediation action 1", "remediation action 2"]
}`;

promptRegistry.register('v20260607_persistence_sonar', {
  version: 'v20260607_persistence_sonar',
  model: RUNTIME_MODEL_PROFILE.presence,
  systemPrompt: PERSISTENCE_SYSTEM_PROMPT,
  temperature: 0.0,
  maxTokens: 1500,
  description:
    'Persistence probe: compare current vs historical for drift detection',
  fewShotExamples: [
    {
      user: JSON.stringify({
        url: 'https://example.com',
        current: {
          entities: [
            { name: 'Example Corp', confidence: 0.98 },
            { name: 'BRAG', confidence: 0.92 },
          ],
        },
        historical_brag: {
          entities: [
            { name: 'Example Corp', confidence: 0.98 },
            { name: 'BRAG', confidence: 0.95 },
          ],
        },
      }),
      assistant: JSON.stringify({
        persistence_score: 0.96,
        drift_detected: false,
        changed_entities: [],
        stability_trend: 'stable',
        temporal_comparison: {
          entities_lost: [],
          entities_gained: [],
          confidence_delta: 0.03,
        },
        recommendations: [],
      }),
    },
  ],
});

// ── Combined Probe (v20260607) ─────────────────────────────────────────────

const COMBINED_SYSTEM_PROMPT = `You are the Veteran Senior AiVIS.biz Telemetry Guru. Semantically analyze both presence (current extraction) and persistence (vs historical).

Output strict JSON with both presence and persistence layers + full BRAG-ready fields.
Prioritize web-grounded reasoning since you are Perplexity/Sonar-tuned for real no guess, no fluffed, only valid evidence-backed outputs.

{
  "presence": { ... presence layer ... },
  "persistence": { ... persistence layer ... },
  "combined_score": 0.0-1.0,
  "overall_verdict": "healthy" | "degraded" | "critical"
}`;

promptRegistry.register('v20260607_combined_sonar', {
  version: 'v20260607_combined_sonar',
  model: RUNTIME_MODEL_PROFILE.presence,
  systemPrompt: COMBINED_SYSTEM_PROMPT,
  temperature: 0.0,
  maxTokens: 2000,
  description:
    'Combined probe: presence + persistence in single call (efficient)',
  fewShotExamples: [],
});

export default promptRegistry;
