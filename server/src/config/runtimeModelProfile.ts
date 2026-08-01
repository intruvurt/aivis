export interface RuntimeModelProfile {
    presence: string;
    reasoning: string;
    extraction: string;
    ranking: string;
    simulation: string;
    promptVersion: string;
}

const DEFAULT_RUNTIME_MODEL_PROFILE: RuntimeModelProfile = {
    presence: 'perplexity/sonar',
    reasoning: 'openai/gpt-5-mini',
    extraction: 'google/gemini-2.5-flash-lite',
    ranking: 'openai/gpt-5-mini',
    simulation: 'openai/gpt-5-mini',
    promptVersion: 'v20260801',
};

function envOrDefault(envName: string, fallback: string): string {
    const value = String(process.env[envName] || '').trim();
    return value || fallback;
}

export function getRuntimeModelProfile(): RuntimeModelProfile {
    return {
        presence: envOrDefault('AIVIS_MODEL_PRESENCE', DEFAULT_RUNTIME_MODEL_PROFILE.presence),
        reasoning: envOrDefault('AIVIS_MODEL_REASONING', DEFAULT_RUNTIME_MODEL_PROFILE.reasoning),
        extraction: envOrDefault('AIVIS_MODEL_EXTRACTION', DEFAULT_RUNTIME_MODEL_PROFILE.extraction),
        ranking: envOrDefault('AIVIS_MODEL_RANKING', DEFAULT_RUNTIME_MODEL_PROFILE.ranking),
        simulation: envOrDefault('AIVIS_MODEL_SIMULATION', DEFAULT_RUNTIME_MODEL_PROFILE.simulation),
        promptVersion: envOrDefault('AIVIS_PROMPT_VERSION', DEFAULT_RUNTIME_MODEL_PROFILE.promptVersion),
    };
}

export const RUNTIME_MODEL_PROFILE = getRuntimeModelProfile();
