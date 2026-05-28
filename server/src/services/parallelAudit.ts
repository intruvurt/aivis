import OpenRouter from 'openrouter'; // or however you import it in other files
import { aiModels, auditModelChain, AiProviderConfig, normalizeAiProvider } from './aiProviders.js';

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
      const response = await OpenRouter.chat.completions.create({  // Fix: use capital O if that's your import
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        max_tokens: 8000,
      });

      return {
        model,
        content: response.choices?.[0]?.message?.content || '',
        usage: response.usage,
      } as ModelResult;
    } catch (err: any) {
      return { model, content: '', error: err.message } as ModelResult;
    }
  });

  const results = await Promise.all(promises);
  return { bestResult: results[0], allResults: results, consensus: { evidence: [], score: 50 }, meta: { modelsUsed: results.map(r => normalizeAiProvider(r.model).model) } };
}