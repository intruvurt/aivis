import { callAIProvider, normalizeAiProvider, type AiProviderInput } from '../aiProviders.js';
import type {
    ProbeModelCapability as ModelCapability,
    ProbeRouter,
    ProbeModelSnapshot,
    ProbeResultRecord,
    ProbeType,
} from '@aivis/shared-types/probeLab';

export interface ProbeModelSelection {
    provider: string;
    model: string;
    temperature?: number;
    router?: ProbeRouter;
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
    BLIND_DISCOVERY: { provider: 'openrouter', model: 'openai/gpt-5-mini', temperature: 0.2, router: 'openrouter' },
    ASSISTED_EVALUATION: { provider: 'openrouter', model: 'anthropic/claude-sonnet-4.5', temperature: 0.2, router: 'openrouter' },
    USER_SCENARIO: { provider: 'openrouter', model: 'google/gemini-3.8-flash', temperature: 0.3, router: 'openrouter' },
};

const DIRECT_NATIVE_PROVIDERS = new Set(['deepseek', 'ollama']);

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
    router: ProbeRouter;
    reason: string;
} {
    const capability = CAPABILITY_MAP[probeType];
    const selected = requestedModels?.[0] || DEFAULT_MODEL_BY_PROBE[probeType];
    const router: ProbeRouter = selected.router || 'openrouter';
    const reason = requestedModels?.length
        ? `User-selected model matched probe capability profile (${probeType}) via ${router}.`
        : `Default OpenRouter router selected ${selected.provider}/${selected.model} for ${probeType} capability profile.`;
    return { selected, capability, router, reason };
}

function toProviderInput(selected: ProbeModelSelection, router: ProbeRouter): {
    providerInput: AiProviderInput;
    requestedModel: string;
} {
    const provider = String(selected.provider || '').trim();
    const model = String(selected.model || '').trim();
    const hasNamespacedModel = model.includes('/');
    const requestedModel = hasNamespacedModel ? model : `${provider}/${model}`;

    if (router === 'direct') {
        if (!DIRECT_NATIVE_PROVIDERS.has(provider)) {
            throw new Error(
                `Direct probe override for provider '${provider}' is not available on this node. Use OpenRouter for this model namespace.`
            );
        }
        return {
            providerInput: { provider: provider as any, model },
            requestedModel,
        };
    }

    if (provider === 'openrouter') {
        return { providerInput: requestedModel, requestedModel };
    }

    return { providerInput: requestedModel, requestedModel };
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
    const { selected, capability, router, reason } = selectModel(input.probeType, input.requestedModels);
    const { providerInput, requestedModel } = toProviderInput(selected, router);
    const normalizedProvider = normalizeAiProvider(providerInput);
    const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';

    const responseText = await callAIProvider({
        prompt: buildPrompt(input.probeType, input.normalizedPrompt),
        providerInput,
        apiKey,
        opts: {
            temperature: selected.temperature ?? 0.2,
            max_tokens: 1200,
            timeoutMs: 30_000,
            // buildPrompt asks for plain text sections, not JSON.
            responseFormat: 'text',
        },
    });

    const mentions = extractMentions(responseText);
    const citations = extractUrls(responseText);
    const rankPosition = extractRankPosition(responseText);

    return {
        modelSnapshot: {
            requestedProvider: selected.provider,
            provider: normalizedProvider.provider,
            model: normalizedProvider.model,
            temperature: selected.temperature,
            resolution: {
                requestedModel,
                resolvedProvider: normalizedProvider.provider,
                resolvedModel: normalizedProvider.model,
                router,
            },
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
