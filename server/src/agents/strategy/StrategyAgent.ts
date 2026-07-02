/**
 * L3 StrategyAgent — abstract base class for all analysis-pipeline agents.
 *
 * Design constraints (enforced by architecture, not runtime checks):
 *   1. Receive a ContentModel (L1). Never call fetch(), cheerio.load(), or re-parse HTML.
 *   2. Return structured AgentResult — findings, recommendations, forecast, data.
 *   3. Be stateless. No DB connections, no shared mutable state, no side effects in execute().
 *   4. Never call another agent directly. Orchestration is AgentRegistry.runAll().
 *   5. Use normalizeScore() for any numeric output in the 0–100 range.
 *
 * Execution flow:
 *   ContentModel → AgentContext → StrategyAgent.run() → AgentResult → AgentRegistry
 */

import type {
    AgentContext,
    AgentResult,
    AgentRecommendation,
    AgentFinding,
    AgentForecast,
} from '@aivis/shared-types';

export abstract class StrategyAgent {
    /** Unique stable identifier used in API routes and dependency declarations */
    abstract readonly id: string;

    /** Human-readable name shown in UI */
    abstract readonly name: string;

    /** One-line description of what this agent analyzes */
    abstract readonly description: string;

    /** Minimum tier required to run this agent */
    abstract readonly minimumTier: string;

    /**
     * IDs of other agents whose results this agent benefits from.
     * The registry runs dependencies first when building a pipeline.
     */
    readonly dependsOn: string[] = [];

    /** Execute the agent and return a structured result. Never throws — returns error in result. */
    async run(context: AgentContext): Promise<AgentResult> {
        const t0 = Date.now();
        try {
            const result = await this.execute(context);
            return {
                ...result,
                agentId: this.id,
                agentName: this.name,
                url: context.content.source.url,
                executedAt: new Date().toISOString(),
                durationMs: Date.now() - t0,
            };
        } catch (err: any) {
            return {
                agentId: this.id,
                agentName: this.name,
                url: context.content.source.url,
                executedAt: new Date().toISOString(),
                durationMs: Date.now() - t0,
                findings: [],
                recommendations: [],
                data: {},
                confidence: 0,
                error: err?.message ?? 'Agent execution failed',
            };
        }
    }

    protected abstract execute(context: AgentContext): Promise<Omit<AgentResult, 'agentId' | 'agentName' | 'url' | 'executedAt' | 'durationMs'>>;

    // ── Shared scoring helpers ────────────────────────────────────────────────

    protected makeRecommendation(
        id: string,
        title: string,
        description: string,
        opts: {
            impact: number;
            effort: number;
            confidence: number;
            evidence: string;
            priority: number;
            implementation?: string;
        },
    ): AgentRecommendation {
        return {
            id: `${this.id}:${id}`,
            title,
            description,
            expectedImpact: Math.round(Math.max(0, Math.min(100, opts.impact))),
            effortMinutes: Math.round(Math.max(0, opts.effort)),
            confidence: Math.max(0, Math.min(1, opts.confidence)),
            evidenceSummary: opts.evidence,
            priority: opts.priority,
            implementation: opts.implementation,
        };
    }

    protected makeFinding(
        type: AgentFinding['type'],
        label: string,
        detail: string,
        opts?: { value?: number | string; confidence?: number },
    ): AgentFinding {
        return {
            type,
            label,
            detail,
            value: opts?.value,
            confidence: Math.max(0, Math.min(1, opts?.confidence ?? 0.9)),
        };
    }

    protected makeForecast(
        current: number,
        projected: number,
        forecastConfidence: number,
        opts?: { ci?: [number, number]; pages?: number; citationGain?: number; answerabilityGain?: number },
    ): AgentForecast {
        return {
            currentScore: Math.round(current),
            projectedScore: Math.round(projected),
            confidenceInterval: opts?.ci ?? [Math.round(projected - 5), Math.round(projected + 8)],
            forecastConfidence: Math.max(0, Math.min(1, forecastConfidence)),
            supportingPageCount: opts?.pages,
            estimatedCitationGain: opts?.citationGain,
            estimatedAnswerabilityGain: opts?.answerabilityGain,
        };
    }
}
