import { z } from 'zod';

/**
 * Minimal, extensible agent output validator.
 *
 * This provides a pragmatic "strict by default" check for SKILLs that
 * document their expected output structure in the markdown (common markers
 * such as "Output format" or "Always output in this exact structure").
 *
 * For full production hardening, expand this to parse explicit JSON schema
 * embedded in the SKILL frontmatter and use Zod to validate the parsed output.
 */
export async function validateAgentOutput(
    agentId: string,
    skillContent: string,
    rawOutput: string,
): Promise<{ ok: boolean; errors?: string[] }> {
    const errors: string[] = [];
    const out = String(rawOutput || '').trim();
    if (!out || out.length < 20) {
        errors.push('Output empty or too short');
        return { ok: false, errors };
    }

    const lc = String(skillContent || '').toLowerCase();

    // If the SKILL explicitly demands a JSON output pattern, enforce valid JSON
    if (/output\s+(as\s+)?json|always output in json/i.test(lc)) {
        try {
            JSON.parse(out);
        } catch (e) {
            errors.push('Expected JSON output but parsing failed');
        }
    }

    // Heuristic: many AVS SKILLs require the BRAG / Composite structure.
    if (/always output in this exact structure|output format/i.test(lc)) {
        const mustContain = ['composite score', 'brag findings', 'priority fix order'];
        for (const m of mustContain) {
            if (!out.toLowerCase().includes(m)) errors.push(`Missing required section: ${m}`);
        }
    }

    // Generic sanity checks: no <script> tags, reasonable length
    if (/<script\b/i.test(out)) errors.push('Output contains script tags');
    if (out.length > 200_000) errors.push('Output too large');

    return { ok: errors.length === 0, errors: errors.length ? errors : undefined };
}

export const AgentValidationResult = z.object({
    ok: z.boolean(),
    errors: z.array(z.string()).optional(),
});

export type AgentValidation = z.infer<typeof AgentValidationResult>;
