/**
 * AgentRegistry — central registration and orchestration for strategy agents.
 *
 * Usage:
 *   AgentRegistry.register(new SchemaAdvisorAgent());
 *   AgentRegistry.runOne('schema', context);
 *   AgentRegistry.runAll(context);              // ordered by dependency graph
 *   AgentRegistry.runSelected(['schema', 'answerability'], context);
 */

import type { AgentContext, AgentResult, FullAnalysisResult, AgentRecommendation, AgentForecast, CanonicalTier } from '@aivis/shared-types';
import { meetsMinimumTier, TIER_HIERARCHY } from '@aivis/shared-types/server';
import { StrategyAgent } from './StrategyAgent.js';

const registry = new Map<string, StrategyAgent>();

export const AgentRegistry = {
    register(agent: StrategyAgent): void {
        if (registry.has(agent.id)) {
            throw new Error(`Agent '${agent.id}' is already registered`);
        }
        registry.set(agent.id, agent);
    },

    get(id: string): StrategyAgent | undefined {
        return registry.get(id);
    },

    list(): Array<{ id: string; name: string; description: string; minimumTier: string; dependsOn: string[] }> {
        return [...registry.values()].map(a => ({
            id: a.id,
            name: a.name,
            description: a.description,
            minimumTier: a.minimumTier,
            dependsOn: a.dependsOn,
        }));
    },

    /** Run a single agent by ID. */
    async runOne(agentId: string, context: AgentContext): Promise<AgentResult> {
        const agent = registry.get(agentId);
        if (!agent) throw new Error(`Unknown agent: ${agentId}`);

        const tier = context.tier?.toLowerCase?.() ?? 'observer';

        // Validate minimumTier at runtime — a misspelled tier string silently falls through
        // meetsMinimumTier because TIER_HIERARCHY returns undefined (treated as 0 = everyone passes).
        if (!(agent.minimumTier in TIER_HIERARCHY)) {
            throw new Error(`Agent '${agentId}' has invalid minimumTier: '${agent.minimumTier}'. Must be a canonical tier.`);
        }

        if (!meetsMinimumTier(context.tier, agent.minimumTier as CanonicalTier)) {
            return {
                agentId,
                agentName: agent.name,
                url: context.content.source.url,
                executedAt: new Date().toISOString(),
                durationMs: 0,
                findings: [],
                recommendations: [],
                data: {},
                confidence: 0,
                error: `Agent '${agentId}' requires tier '${agent.minimumTier}' (current: ${context.tier})`,
            };
        }

        return agent.run(context);
    },

    /** Run a selected subset of agents in dependency order. */
    async runSelected(agentIds: string[], context: AgentContext): Promise<AgentResult[]> {
        const ordered = topoSort(agentIds);
        const results: AgentResult[] = [];

        for (const id of ordered) {
            const result = await AgentRegistry.runOne(id, context);
            results.push(result);
            context.priorResults.set(id, result);
        }

        return results;
    },

    /** Run all registered agents in dependency order. */
    async runAll(context: AgentContext): Promise<FullAnalysisResult> {
        const t0 = Date.now();
        const allIds = [...registry.keys()];
        const results = await AgentRegistry.runSelected(allIds, context);
        const topRecommendations = mergeRecommendations(results);
        const aggregateForecast = buildAggregateForecast(results);

        return {
            url: context.content.source.url,
            executedAt: new Date().toISOString(),
            totalDurationMs: Date.now() - t0,
            agentsRun: results.map(r => r.agentId),
            results,
            topRecommendations,
            aggregateForecast,
        };
    },
};

// ─── Dependency-ordered execution ─────────────────────────────────────────────

function topoSort(ids: string[]): string[] {
    const visited = new Set<string>();
    const inStack = new Set<string>(); // cycle detection
    const ordered: string[] = [];

    function visit(id: string) {
        if (visited.has(id)) return;
        if (inStack.has(id)) {
            throw new Error(`Circular dependency detected in AgentRegistry: '${id}' is part of a cycle`);
        }
        inStack.add(id);
        const agent = registry.get(id);
        if (agent) {
            for (const dep of agent.dependsOn) {
                visit(dep);
            }
        }
        inStack.delete(id);
        visited.add(id);
        ordered.push(id);
    }

    for (const id of ids) visit(id);
    return ordered;
}

// ─── Merge helpers ─────────────────────────────────────────────────────────────

function mergeRecommendations(results: AgentResult[]): AgentRecommendation[] {
    const all = results.flatMap(r => r.recommendations);
    // Sort by impact desc, then confidence desc
    const sorted = all.sort((a, b) => (b.expectedImpact * b.confidence) - (a.expectedImpact * a.confidence));
    // Deduplicate by title prefix similarity (basic)
    const seen = new Set<string>();
    return sorted.filter(r => {
        const key = r.title.toLowerCase().slice(0, 30);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    }).slice(0, 10);
}

function buildAggregateForecast(results: AgentResult[]): AgentForecast | undefined {
    const forecasts = results.map(r => r.forecast).filter(Boolean) as AgentForecast[];
    if (!forecasts.length) return undefined;

    const base = forecasts[0].currentScore;
    // Aggregate uplift = sum of individual projected gains, capped at 100
    const totalGain = forecasts.reduce((sum, f) => sum + (f.projectedScore - f.currentScore), 0);
    const projected = Math.min(100, base + totalGain);
    const avgConfidence = forecasts.reduce((s, f) => s + f.forecastConfidence, 0) / forecasts.length;

    return {
        currentScore: base,
        projectedScore: Math.round(projected),
        confidenceInterval: [Math.round(projected - 6), Math.min(100, Math.round(projected + 10))],
        forecastConfidence: Math.round(avgConfidence * 100) / 100,
    };
}
