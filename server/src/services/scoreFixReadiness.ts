import { SCOREFIX_CODE_GEN_CHAIN } from './aiProviders.js';

export type ScoreFixAiGenerationReadiness = {
    codegen_chain: string[];
    active_codegen_model: string | null;
    includes_requested_model: boolean;
    cross_reference_enabled: boolean;
    cross_reference_models: string[];
};

export function getScoreFixAiGenerationReadiness(): ScoreFixAiGenerationReadiness {
    const codeGenChain = SCOREFIX_CODE_GEN_CHAIN.map((m) => m.model);
    const crossReferenceEnabled = !['0', 'false', 'off', 'no'].includes(
        String(process.env.SCOREFIX_ENABLE_CROSS_REFERENCE ?? 'true').toLowerCase().trim(),
    );
    const crossReferenceModels = ['anthropic/claude-sonnet-4.5', 'openai/gpt-5-codex'];

    return {
        codegen_chain: codeGenChain,
        active_codegen_model: codeGenChain[0] || null,
        includes_requested_model: codeGenChain.includes('cohere/north-mini-code:free'),
        cross_reference_enabled: crossReferenceEnabled,
        cross_reference_models: crossReferenceModels,
    };
}
