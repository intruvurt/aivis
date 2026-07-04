export type AIProvider = 'openrouter' | 'ollama';
export type AIModel = string;
export interface ProviderConfig {
    provider: AIProvider;
    model: string;
    label: string;
    isFree: boolean;
    endpoint?: string;
}
export declare const PROVIDERS: ProviderConfig[];
export declare function callAIProvider({ provider, model, prompt, apiKey, endpoint, opts, }: {
    provider: AIProvider;
    model: AIModel;
    prompt: string;
    apiKey: string;
    endpoint?: string;
    opts?: Record<string, any>;
}): Promise<string>;
//# sourceMappingURL=aiProviders.d.ts.map