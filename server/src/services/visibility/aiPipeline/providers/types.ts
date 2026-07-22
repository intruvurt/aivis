export interface LLMRequest {
    prompt: string;
    model?: string;
    temperature?: number;
    responseFormat?: 'json' | 'text';
    maxTokens?: number;
}

export interface LLMResponse {
    text: string; // raw text fallback
    json?: any; // parsed JSON if responseFormat === 'json'
    model: { provider: string; model: string };
}

export interface LLMProvider {
    complete(req: LLMRequest): Promise<LLMResponse>;
}

export default LLMProvider;
