import { auditModelChain, callAIProvider, normalizeAiProvider } from './aiProviders.js';

export type ModelResult = {
  model: string; // Use string as auditModelChain elements are strings
  content: string;
  reasoning?: string;
  usage?: any;
  error?: string;
};

export async function runParallelAudit(prompt: string, options: { timeout?: number } = {}) {
  const timeoutMs = options.timeout || 45000;

  const promises = auditModelChain.map(async (model) => {
    try {
      const providerInput = normalizeAiProvider(model);
      const content = await callAIProvider({
        providerInput,
        prompt,
        apiKey: process.env.OPEN_ROUTER_API_KEY || '',
        opts: {
          temperature: 0.1,
          max_tokens: 8000,
          timeoutMs,
        },
      });

      return {
        model,
        content,
      } as ModelResult;
    } catch (err: any) {
      return { model, content: '', error: err.message } as ModelResult;
    }
  });

  const results = await Promise.all(promises);
  return { bestResult: results[0], allResults: results, consensus: { evidence: [], score: 50 }, meta: { modelsUsed: results.map(r => normalizeAiProvider(r.model).model) } };
}