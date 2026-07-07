import { readFile } from 'fs/promises';
import { getAgentDefinitionById, loadAgentDefinitions } from './agentRegistry.js';
import { callAIProvider, SIGNAL_AI1 } from './aiProviders.js';
import { validateAgentOutput } from './agentValidators.js';

export type RunResult = {
    agent: { id: string; name: string; title?: string };
    raw: string;
    parsed?: unknown | null;
};

export async function runAgent(
    agentId: string,
    input: unknown,
    opts?: { userId?: string; providerInput?: string },
): Promise<RunResult> {
    const agent = (await getAgentDefinitionById(agentId)) || (await loadAgentDefinitions()).find((a) => a.id === agentId);
    if (!agent) throw new Error(`Unknown agent: ${agentId}`);

    const skillContent = String(await readFile(agent.skillPath, 'utf8') || '').trim();

    const prompt = typeof input === 'string' ? input : `Execute agent '${agent.id}' with input:\n${JSON.stringify(input, null, 2)}`;

    const provider = opts?.providerInput ?? SIGNAL_AI1.model;
    const apiKey = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';

    const raw = await callAIProvider({
        providerInput: provider,
        prompt,
        apiKey,
        opts: {
            max_tokens: 1500,
            timeoutMs: 40_000,
            systemPrompt: skillContent,
            responseFormat: 'text',
            monitorContext: {
                userId: opts?.userId,
                workflow: `agent:${agent.id}`,
            },
        },
    });

    let parsed: unknown | null = null;
    try {
        parsed = JSON.parse(raw);
    } catch {
        parsed = null;
    }

    // Strict validation: if the SKILL documents an output format, enforce it.
    const validation = await validateAgentOutput(agent.id, skillContent, raw);
    if (!validation.ok) {
        const err = new Error('AgentValidationFailed');
        (err as any).validationErrors = validation.errors;
        throw err;
    }

    return {
        agent: { id: agent.id, name: agent.name, title: agent.title },
        raw,
        parsed,
    };
}
