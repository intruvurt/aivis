import type { AnalysisResponse } from "../src/types.js";
import type { ScrapedData } from "./scraper.js";
export declare function geminiFreeViaOpenRouter(prompt: string, apiKey: string, opts?: {
    timeoutMs?: number;
    maxAttempts?: number;
}): Promise<string>;
export declare function analyzeUrlWithOpenRouter(url: string, scraped: ScrapedData, apiKey: string): Promise<AnalysisResponse>;
export declare function analyzeUrlWithPipeline(url: string, scraped: ScrapedData, apiKey: string): Promise<AnalysisResponse>;
//# sourceMappingURL=openrouter.d.ts.map