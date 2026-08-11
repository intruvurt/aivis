import type { AuditSnapshot, AIPipelineResult } from './types.js';
import { evaluateCitationEvaluation } from '../scoring/engine.js';
import type { CitationScoreResult } from '../scoring/types.js';
import { interpretAnswerAsCitation, ModelAnswerSnippet } from './citationInterpreter.js';
import { generatePromptsForAudit } from './agents/promptGenerator.js';
import { buildEntityGraphAgent } from './agents/entityAnalyzer.js';
import OpenRouterProvider from './providers/openrouter.js';
import { testCitation } from './evaluators/citationTester.js';
import { analyzeAnswerPresence } from './evaluators/answerPresence.js';
import { analyzeEntityAssociation } from './evaluators/entityAssociation.js';
import { detectMisconceptions } from './evaluators/misconceptionDetector.js';
import { verifyDetection } from '../../visibility/evidenceValidation/verifyDetection.js';
import { recordFinding } from '../../visibility/evidenceValidation/evidenceLedger.js';
import { createActiveMemory, attachMemoryToGraph } from '../../memory/index.js';

/**
 * Lightweight orchestrator that composes small AI-agent stubs into a
 * deterministic pipeline. Intentionally does not replace the existing
 * audit engine — it augments it by producing structured signals consumed
 * by the scoring engine.
 */
export async function runAIPipeline(snapshot: AuditSnapshot): Promise<AIPipelineResult & { finalScores: CitationScoreResult[] }> {
    // 1. Prompt generation (structured prompt objects)
    const prompts = await generatePromptsForAudit({ snapshot, promptVersion: 'v1' });

    // 2. Entity graph (agent boundary)
    const entityGraph = await buildEntityGraphAgent(snapshot);

    // 3. Use provider to generate answers and run evaluators (citationTester, presence, association, misconception)
    const provider = new OpenRouterProvider();
    const citationEvaluations = [] as any[];
    const presenceResults = [] as any[];
    const associationResults = [] as any[];
    const misconceptionSignals = [] as any[];

    for (const p of prompts) {
        // include known keywords in the provider prompt to improve simulated-answer determinism
        const providerKeywords = Array.isArray(snapshot.metadata?.keywords) ? snapshot.metadata.keywords.join(', ') : '';
        const providerPrompt = providerKeywords ? `${p.prompt}\n\nKnown keywords: ${providerKeywords}` : p.prompt;
        const res = await provider.complete({ prompt: providerPrompt, responseFormat: 'text' });
        const answerText = res.text;

        // 3.a Citation test
        const citationEval = testCitation({ query: p.prompt, answer: answerText, entityLabel: snapshot.title || '' });
        citationEval.model = res.model;
        citationEval.promptVersion = p.promptVersion || citationEval.promptVersion || 'v1';
        citationEvaluations.push(citationEval as any);

        // 3.b Answer presence analysis (combine model + scraped page)
        const keywords = Array.isArray(snapshot.metadata?.keywords) ? snapshot.metadata.keywords as string[] : [];
        const presence = analyzeAnswerPresence(answerText, keywords, snapshot);
        presenceResults.push(presence);

        // 3.c Entity association
        const assoc = analyzeEntityAssociation(answerText, snapshot.metadata?.category, keywords, snapshot);
        associationResults.push(assoc);

        // 3.d Misconception detection
        const miscon = detectMisconceptions(answerText, snapshot.metadata?.category, snapshot);
        misconceptionSignals.push(...miscon);
    }

    // 4. Build discovered detections from signals (DISCOVERED) then verify
    const discovered: Array<{ key: string; data?: any }> = [];
    // Example mapping: if misconceptionSignals include h1_missing, detect missing_h1
    for (const m of misconceptionSignals) {
        if (m.issue === 'h1_missing') {
            discovered.push({ key: 'missing_h1', data: { reason: 'model_suggested_h1_missing' } });
        }
    }

    const findings = [] as any[];
    for (const d of discovered) {
        const verified = await verifyDetection(d, snapshot);
        // persist to ledger (in-memory for now)
        recordFinding(verified);
        findings.push(verified);

        // Feed the finding into agent memory (best-effort, never blocks the pipeline).
        try {
            const entities = [
                snapshot.title || '',
                snapshot.metadata?.category || '',
                ...(Array.isArray(snapshot.metadata?.keywords) ? snapshot.metadata.keywords : []),
            ].filter(Boolean);
            await createActiveMemory({
                scope: 'audit_pipeline',
                memoryType: 'bug',
                priority: verified.severity === 'high' ? 0.9 : 0.6,
                facts: [
                    {
                        text: `Audit finding: ${verified.key}${verified.reason ? ` — ${verified.reason}` : ''}`,
                        confidence: verified.confidence,
                        source: snapshot.url,
                    },
                ],
                entities,
                fileRefs: [],
                confidence: verified.confidence,
                importance: verified.severity === 'high' ? 0.9 : 0.6,
                projectRelevance: 0.8,
                reuseProbability: 0.7,
                risk: verified.severity === 'high' ? 0.9 : 0.5,
            });
            await attachMemoryToGraph(entities, 'audit_pipeline');
        } catch (err) {
            // Memory is best-effort; a failure must never break the audit pipeline.
            console.warn('[AIPipeline] memory record failed (non-fatal):', (err as Error).message);
        }
    }

    // 4. Misunderstanding analyzer (simple pattern checks)
    const misunderstandings = detectMisunderstandings(snapshot, entityGraph);

    // 5. Run deterministic scoring for each citation evaluation
    const finalScores = citationEvaluations.map(e => evaluateCitationEvaluation(e));

    const result: AIPipelineResult & { finalScores: CitationScoreResult[] } = {
        prompts,
        entityGraph,
        citationEvaluations,
        answerPresence: presenceResults,
        associationResults,
        misconceptionSignals,
        misunderstandings,
        findings,
        finalScores,
    };

    return result;
}

// Note: prompt generation is handled by `promptGen.ts` (generatePromptsFromSnapshot)

function buildEntityGraph(snapshot: AuditSnapshot) {
    const title = snapshot.title || 'unknown';
    const rootId = `entity:${title.replace(/\s+/g, '-').toLowerCase()}`;
    const root = { id: rootId, label: title, category: snapshot.metadata?.category || 'unknown', sources: [snapshot.url] };
    const nodes = [root];
    const edges: Array<{ from: string; to: string; rel?: string }> = [];

    // Heuristic: if metadata has keywords, add them as nodes
    const keywords = Array.isArray(snapshot.metadata?.keywords) ? snapshot.metadata.keywords as string[] : [];
    keywords.slice(0, 5).forEach((k, i) => {
        const id = `${rootId}:kw:${i}`;
        nodes.push({ id, label: k, category: 'topic', sources: [snapshot.url] });
        edges.push({ from: rootId, to: id, rel: 'has_topic' });
    });

    return { root, nodes, edges };
}

function detectMisunderstandings(snapshot: AuditSnapshot, entityGraph: any) {
    const out: Array<{ problem: string; confidence: number; fix?: string }> = [];
    const text = (snapshot.html || snapshot.title || '').toLowerCase();
    // simple pattern: if text contains "keyword" and also "ai" treat as possible confusion
    if (text.includes('keyword') && text.includes('ai')) {
        out.push({ problem: 'category_confusion', confidence: 0.85, fix: 'Clarify product category and schema.org/Organization' });
    }
    return out;
}
