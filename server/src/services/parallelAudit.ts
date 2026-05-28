import OpenRouter from 'openrouter'; // or your existing client
import { aiModels } from '../config/aiProviders';

type ModelResult = {
  model: string;
  content: string;
  reasoning?: string;
  usage?: any;
  error?: string;
};

export async function runParallelAudit(prompt: string, options: { timeout?: number } = {}) {
  const models = [
    aiModels.primary,
    aiModels.grok,
    aiModels.fallback,
    aiModels.observer,
  ];

  const timeoutMs = options.timeout || 45000;

  // Run all models in parallel
  const promises = models.map(async (model) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await openrouter.chat.completions.create({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.1,
        max_tokens: 8000,
        stream: false,
      });

      clearTimeout(timeoutId);

      return {
        model,
        content: response.choices[0]?.message?.content || '',
        reasoning: (response as any).reasoning, // for models that support it
        usage: response.usage,
      } as ModelResult;
    } catch (err: any) {
      clearTimeout(timeoutId);
      return {
        model,
        content: '',
        error: err.message || 'Timeout/Failed',
      } as ModelResult;
    }
  });

  const results = await Promise.all(promises);

  // Aggregate & Synthesize
  const successfulResults = results.filter(r => !r.error && r.content.length > 50);
  
  if (successfulResults.length === 0) {
    throw new Error("All models failed. Check OpenRouter key/credits.");
  }

  // Simple but effective synthesis (you can replace with another LLM call)
  const synthesis = {
    bestResult: successfulResults[0], // or rank by usage + length + confidence
    allResults: results,
    consensus: generateConsensus(successfulResults), // your BRAG/evidence logic
    meta: {
      modelsUsed: successfulResults.map(r => r.model),
      // totalTime: Date.now() - startTime, // track overall time - startTime is not defined here
    }
  };

  return synthesis;
}

// Helper: Basic consensus (expand with your BRAG framework logic)
function generateConsensus(results: ModelResult[]) {
  // Majority vote on key findings, dedupe evidence, etc.
  return {
    evidence: [...new Set(results.flatMap(r => extractEvidence(r.content)))], // extractEvidence is not defined here
    score: calculateAverageScore(results), // calculateAverageScore is not defined here
  };
}

// Placeholder for extractEvidence - User needs to define this based on their BRAG/evidence logic
function extractEvidence(content: string): string[] {
  // Implement your logic to extract evidence from the model's content
  // For now, returning a dummy array
  return [`Evidence from: ${content.substring(0, 50)}...`];
}

// Placeholder for calculateAverageScore - User needs to define this
function calculateAverageScore(results: ModelResult[]): number {
  // Implement your logic to calculate an average score from the results
  // For now, returning a dummy score
  return results.length > 0 ? 100 : 0;
}