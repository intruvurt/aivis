import { callAIProvider } from '../aiProviders.js';
import type {
    ModelCapability,
    ProbeModelSnapshot,
    ProbeResultRecord,
    ProbeType,
} from '@aivis/shared-types/probeLab';

export interface ProbeModelSelection {
    provider: string;
    model: string;
    temperature?: number;
}

export interface ProbeExecutionInput {
    probeType: ProbeType;
    normalizedPrompt: string;
    requestedModels?: ProbeModelSelection[];
}

export interface ProbeExecutionOutput {
    modelSnapshot: ProbeModelSnapshot;
    whyThisModelWasSelected: string;
    responseText: string;
    mentions: string[];
    citations: string[];
    rankPosition: number | null;
    visibilitySignals: Record<string, unknown>;
}

const CAPABILITY_MAP: Record<ProbeType, ModelCapability> = {
    BLIND_DISCOVERY: {
        citationExtraction: true,
        structuredOutput: false,
        reasoningDepth: 'FAST',
        costTier: 'LOW',
    },
    ASSISTED_EVALUATION: {
        citationExtraction: true,
        structuredOutput: true,
        reasoningDepth: 'BALANCED',
        costTier: 'MEDIUM',
    },
    USER_SCENARIO: {
        citationExtraction: false,
        structuredOutput: true,
        reasoningDepth: 'DEEP',
        costTier: 'MEDIUM',
    },
};

const DEFAULT_MODEL_BY_PROBE: Record<ProbeType, ProbeModelSelection> = {
    BLIND_DISCOVERY: { provider: 'openai', model: 'gpt-5-mini', temperature: 0.2 },
    ASSISTED_EVALUATION: { provider: 'anthropic', model: 'claude-sonnet-4.5', temperature: 0.2 },
    USER_SCENARIO: { provider: 'google', model: 'gemini-2.5-flash', temperature: 0.3 },
};

function probeInstruction(probeType: ProbeType): string {
    if (probeType === 'BLIND_DISCOVERY') {
        return 'Evaluate natural mention likelihood for entities in this category. Provide concise rationale and any externally recognizable source types.';
    }
    if (probeType === 'ASSISTED_EVALUATION') {
        return 'Evaluate factual correctness, citation quality, and feature alignment. Explicitly note any hallucination risk.';
    }
    return 'Answer like a customer-facing assistant. Focus on practical usefulness and recommendation probability.';
}

function buildPrompt(probeType: ProbeType, normalizedPrompt: string): string {
    return [
        `Probe mode: ${probeType}`,
        probeInstruction(probeType),
        'Respond in plain text with sections: Answer, Signals, Citations (domains or urls if present).',
        `Prompt: ${normalizedPrompt}`,
    ].join('\n\n');
}

function selectModel(probeType: ProbeType, requestedModels?: ProbeModelSelection[]): {
    selected: ProbeModelSelection;
    capability: ModelCapability;
    reason: string;
} {
    const capability = CAPABILITY_MAP[probeType];
    const selected = requestedModels?.[0] || DEFAULT_MODEL_BY_PROBE[probeType];
    const reason = requestedModels?.length
        ? `User-selected model matched probe capability profile (${probeType}).`
        : `Default router selected ${selected.provider}/${selected.model} for ${probeType} capability profile.`;
    return { selected, capability, reason };
}

function extractUrls(text: string): string[] {
    return Array.from(new Set((text.match(/https?:\/\/[^\s)]+/gi) || []).slice(0, 20)));
}

function extractMentions(text: string): string[] {
    const hits = text.match(/\b[A-Z][a-zA-Z0-9_-]{2,}\b/g) || [];
    return Array.from(new Set(hits)).slice(0, 20);
}

function extractRankPosition(text: string): number | null {
    const m = text.match(/#\s*(\d{1,2})\b/);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) ? n : null;
}

export async function executeProbe(input: ProbeExecutionInput): Promise<ProbeExecutionOutput> {
    const { selected, capability, reason } = selectModel(input.probeType, input.requestedModels);
    const modelId = `${selected.provider}/${selected.model}`;
    const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';
    const responseText = await callAIProvider({
        prompt: buildPrompt(input.probeType, input.normalizedPrompt),
        providerInput: modelId,
        apiKey,
        opts: {
            temperature: selected.temperature ?? 0.2,
            max_tokens: 1200,
            timeoutMs: 30_000,
        },
    });

    const mentions = extractMentions(responseText);
    const citations = extractUrls(responseText);
    const rankPosition = extractRankPosition(responseText);

    return {
        modelSnapshot: {
            provider: selected.provider,
            model: selected.model,
            temperature: selected.temperature,
            capabilities: [
                capability.citationExtraction ? 'citationExtraction' : 'noCitationExtraction',
                capability.structuredOutput ? 'structuredOutput' : 'freeformOutput',
                capability.reasoningDepth,
                capability.costTier,
            ],
        },
        whyThisModelWasSelected: reason,
        responseText,
        mentions,
        citations,
        rankPosition,
        visibilitySignals: {
            probeType: input.probeType,
            responseLength: responseText.length,
            citationCount: citations.length,
            mentionCount: mentions.length,
            capability,
        },
    };
}

export function toProbeResultRecord(args: {
    id: string;
    probeRunId: string;
    responseText: string;
    mentions: string[];
    citations: string[];
    rankPosition: number | null;
    visibilitySignals: Record<string, unknown>;
    createdAt: string;
}): ProbeResultRecord {
    return {
        id: args.id,
        probeRunId: args.probeRunId,
        responseText: args.responseText,
        mentions: args.mentions,
        citations: args.citations,
        rankPosition: args.rankPosition,
        visibilitySignals: args.visibilitySignals,
        createdAt: args.createdAt,
        benchmarkEligible: false,
    };
}
