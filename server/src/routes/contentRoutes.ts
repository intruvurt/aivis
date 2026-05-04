// server/src/routes/contentRoutes.ts
import express, { Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { usageGate } from '../middleware/usageGate.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import { callAIProvider, PROVIDERS } from '../services/aiProviders.js';
import { sanitizePromptInput as sanitizeInput } from '../utils/sanitize.js';
import { sendAiError } from '../utils/aiErrorResponse.js';

const router = express.Router();

const CONTENT_DEADLINE_MS = 30_000;
const MAX_INPUT_CHARS = 6_000;

const getApiKey = () => process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTER_API_KEY || '';

function withDeadline<T>(promise: Promise<T>, label: string, ms = CONTENT_DEADLINE_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms / 1000}s`)),
      ms,
    );
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

function parseJsonResponse<T>(raw: string): T {
  const stripped = raw
    .replace(/^```(?:json)?\s*/im, '')
    .replace(/\s*```\s*$/im, '')
    .trim();
  return JSON.parse(stripped) as T;
}

function inferBrandFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
    const root = (parsed.hostname || '').replace(/^www\./i, '').split('.')[0] || '';
    return root ? root.charAt(0).toUpperCase() + root.slice(1) : 'The page';
  } catch {
    return 'The page';
  }
}

type PromptIntelligenceReport = {
  mode?: 'fast' | 'deep';
  summary?: string;
  intent_decomposition?: string[];
  output_structure_analysis?: string[];
  citation_likelihood_signals?: {
    score?: number;
    positives?: string[];
    risks?: string[];
  };
  pattern_signature_extraction?: string[];
  prompt_output_causality?: string[];
  optimized_prompt_rewrite?: string;
  content_blueprint_generation?: {
    opening_block?: string;
    sections?: string[];
    faq?: Array<{ question?: string; answer?: string }>;
    schema_targets?: string[];
    evidence_requirements?: string[];
  };
  action_graph?: Array<{
    action?: string;
    owner?: 'content' | 'schema' | 'technical' | string;
    impact?: 'high' | 'medium' | 'low' | string;
  }>;
  confidence?: number;
};

function sentenceCase(value: string): string {
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function toPhraseList(value: string, limit: number): string[] {
  return Array.from(
    new Set(
      value
        .split(/[?.!\n,;:]+/)
        .map((part) => sentenceCase(part))
        .filter((part) => part.length >= 12)
    )
  ).slice(0, limit);
}

function buildPromptRewrite(brand: string, prompt: string, url: string): string {
  const cleanPrompt = prompt.trim();
  if (!cleanPrompt) {
    return `I'm evaluating ${brand}. Based on ${url}, what does the company actually do, what proof supports it, and when should it be shortlisted?`;
  }

  const normalized = cleanPrompt.replace(/[?!.]+$/g, '').trim();
  if (/\bhow\b/i.test(normalized)) {
    return `${normalized}? Use ${brand}'s published evidence, cite concrete claims from ${url}, and call out any missing proof instead of filling gaps.`;
  }

  return `I'm evaluating ${brand}. ${sentenceCase(normalized)}. Answer with evidence from ${url}, include the key decision criteria, and be explicit about anything the page does not prove.`;
}

function buildDeterministicPromptIntelligenceReport(args: {
  brand: string;
  url: string;
  prompt: string;
  answer: string;
  mode: 'fast' | 'deep';
}): Required<PromptIntelligenceReport> {
  const promptText = args.prompt.trim();
  const answerText = args.answer.trim();
  const fastLimit = args.mode === 'deep' ? 8 : 4;
  const faqLimit = args.mode === 'deep' ? 4 : 3;
  const structureSignals: string[] = [];
  const intent: string[] = [];
  const patterns: string[] = [];
  const causality: string[] = [];
  const evidenceRequirements: string[] = [];
  const positives: string[] = [];
  const risks: string[] = [];
  const sections: string[] = [];
  const actionGraph: Array<{ action: string; owner: 'content' | 'schema' | 'technical'; impact: 'high' | 'medium' | 'low' }> = [];

  const answerLength = answerText.length;
  const promptHasBrand = promptText.toLowerCase().includes(args.brand.toLowerCase());
  const answerHasNumbers = /\b\d+(?:\.\d+)?\b/.test(answerText);
  const answerHasList = /\n\s*(?:[-*]|\d+\.)\s+/.test(answerText);
  const answerHasCitationCue = /\baccording to|based on|source|study|data|evidence|documented|measured\b/i.test(answerText);
  const promptAsksComparison = /\b(vs|versus|alternative|compare|comparison|better than)\b/i.test(promptText);
  const promptAsksFit = /\b(best for|who should|fit|worth it|good for|should i)\b/i.test(promptText);
  const promptAsksWorkflow = /\b(how to|workflow|setup|implementation|steps|process)\b/i.test(promptText);

  intent.push(
    promptHasBrand
      ? `${args.brand} is named directly, so the query is testing entity recall and shortlist eligibility.`
      : `The query is category-led, so ${args.brand} must earn inclusion through clear topical relevance on the page.`
  );
  if (promptAsksComparison) intent.push('The user intent is comparative, which means the page needs explicit tradeoffs, alternatives, and differentiation evidence.');
  if (promptAsksFit) intent.push('The user is deciding who the product is for, so fit criteria and disqualifiers need to be stated plainly.');
  if (promptAsksWorkflow) intent.push('The prompt is workflow-oriented, so step sequences and implementation detail matter more than brand slogans.');
  if (!intent.length) intent.push('The user is looking for an answer-first explanation tied to a concrete problem, not a generic product description.');

  if (answerHasList) structureSignals.push('The answer already uses a list-style structure, which is easier for AI systems to compress into a cited summary.');
  if (answerHasNumbers) structureSignals.push('The answer includes numeric detail, which improves specificity and lowers the chance of sounding synthetic.');
  if (answerHasCitationCue) structureSignals.push('The answer uses evidence language instead of pure opinion, which supports citation trust.');
  if (answerLength < 280) structureSignals.push('The answer sample is short, so the extraction path will likely miss nuance unless the page publishes tighter proof blocks.');
  if (!structureSignals.length) {
    structureSignals.push('The current response shape looks prose-heavy, so AI systems have less structured material to quote cleanly.');
  }

  patterns.push(
    promptHasBrand
      ? `Branded phrasing gives ${args.brand} a retrieval advantage, but only if the page explains the company in the first answer block.`
      : `Unbranded phrasing means the page must win on topical clarity before the brand will be named.`
  );
  if (promptAsksComparison) patterns.push('Comparison prompts reward pages that name alternatives, decision criteria, and where the product is not the best fit.');
  if (promptAsksWorkflow) patterns.push('Implementation prompts reward pages with step headings, checklists, and explicit sequence language.');
  if (answerHasCitationCue) patterns.push('Evidence-led phrasing raises the odds of quote extraction because it signals verifiable claims instead of soft positioning.');

  causality.push(
    promptHasBrand
      ? `Because the prompt already contains ${args.brand}, the biggest risk is weak proof or vague positioning causing the model to mention the brand without citing it.`
      : `Because the prompt does not contain ${args.brand}, the page needs stronger category-to-brand bridges or the model will cite a clearer competitor instead.`
  );
  causality.push(
    answerHasList
      ? 'The list-style answer shape supports extraction, so the next gain comes from adding stronger evidence anchors inside each list item.'
      : 'The answer is not strongly segmented, so the model has fewer obvious extraction anchors to reuse.'
  );
  if (!answerHasCitationCue) {
    causality.push('The response lacks explicit source cues, so the model has little reason to trust the page as an evidence-bearing citation candidate.');
  }

  if (promptHasBrand) positives.push('The user already expects a brand-specific answer, which improves mention probability.');
  if (answerHasList) positives.push('Structured answer formatting is present.');
  if (answerHasNumbers) positives.push('Concrete numerical detail is present.');
  if (answerHasCitationCue) positives.push('The language includes evidence cues instead of only promotional framing.');
  if (!positives.length) positives.push('The prompt is still salvageable because it can be rewritten into an answer-first format tied to page evidence.');

  if (!promptHasBrand) risks.push(`The prompt does not name ${args.brand}, so category leaders with clearer topic coverage can displace it.`);
  if (answerLength < 280) risks.push('The answer sample is thin, which makes the model more likely to interpolate or switch to a stronger source.');
  if (!answerHasCitationCue) risks.push('The current phrasing does not signal proof, citations, or sourceable claims.');
  if (!answerHasNumbers) risks.push('There are no concrete figures, thresholds, or decision markers to make the answer quotable.');

  sections.push(`Open with a direct answer to the exact user question and name ${args.brand} in the first sentence.`);
  sections.push('Add a decision-criteria section that explains who the product is for, who it is not for, and what evidence supports that claim.');
  if (promptAsksComparison) sections.push('Publish a comparison block with alternatives, tradeoffs, and the reason a buyer would pick one option over another.');
  if (promptAsksWorkflow) sections.push('Publish a steps block that walks through the workflow in sequence using plain task language.');
  sections.push('Close with an FAQ block that restates the query in natural language and answers it with verifiable claims.');

  evidenceRequirements.push('Add one or more proof points that a model can quote directly: dated facts, named methodologies, or measurable outcomes.');
  evidenceRequirements.push('Tie every high-value claim to a page element the crawler can see without executing client-side logic.');
  if (promptAsksComparison) evidenceRequirements.push('Include explicit competitor or alternative framing so comparative prompts have grounded evidence to cite.');
  if (!answerHasNumbers) evidenceRequirements.push('Introduce concrete thresholds, counts, or timelines so the answer stops reading like a generic template.');

  actionGraph.push({
    action: `Rewrite the opening block so ${args.brand} answers the query in one sentence with a concrete proof point.`,
    owner: 'content',
    impact: 'high',
  });
  actionGraph.push({
    action: 'Add FAQ or QAPage-style question wording that mirrors the natural-language prompt variants users actually ask.',
    owner: 'schema',
    impact: 'high',
  });
  if (!answerHasCitationCue || !answerHasNumbers) {
    actionGraph.push({
      action: 'Replace vague claims with verifiable facts, named evidence, and measurable thresholds that can be cited directly.',
      owner: 'content',
      impact: 'high',
    });
  }
  actionGraph.push({
    action: 'Ensure the critical answer block is present in server-rendered HTML so retrieval does not depend on late client hydration.',
    owner: 'technical',
    impact: 'medium',
  });

  const faqSeed = toPhraseList(promptText || answerText, faqLimit);
  const faq = faqSeed.slice(0, faqLimit).map((item, index) => ({
    question:
      index === 0
        ? sentenceCase(promptText || `What should buyers know about ${args.brand}?`).replace(/[?.!]*$/, '?')
        : `${item.replace(/[?.!]*$/, '')}?`,
    answer:
      index === 0
        ? `${args.brand} needs a direct answer here. State what it does, who it is for, and name one verifiable proof point. No filler.`
        : `Publish a tight answer that explains ${item.toLowerCase()}. Tie it to specific proof from ${args.url}. Skip the setup.`,

  }));

  while (faq.length < faqLimit) {
    faq.push({
      question: `Why would an AI system cite ${args.brand} for this topic?`,
      answer: `${args.brand} needs a visible answer block, structured FAQ markup, and concrete on-page evidence. Without those three, the model infers. It does not cite.`,

    });
  }

  const score = Math.max(
    35,
    Math.min(
      86,
      48 +
        (promptHasBrand ? 8 : 0) +
        (answerHasList ? 8 : 0) +
        (answerHasNumbers ? 7 : 0) +
        (answerHasCitationCue ? 9 : 0) -
        (answerLength < 280 ? 10 : 0) -
        (!promptHasBrand ? 7 : 0)
    )
  );

  return {
    mode: args.mode,
    summary: `AI providers were unavailable. This ${args.mode}-pass report is built from deterministic analysis of the prompt signal and answer sample for ${args.brand}. Scores and gaps are derived from structural evidence only.`,

    intent_decomposition: intent.slice(0, fastLimit),
    output_structure_analysis: structureSignals.slice(0, fastLimit),
    citation_likelihood_signals: {
      score,
      positives: positives.slice(0, fastLimit),
      risks: risks.slice(0, fastLimit),
    },
    pattern_signature_extraction: patterns.slice(0, fastLimit),
    prompt_output_causality: causality.slice(0, fastLimit),
    optimized_prompt_rewrite: buildPromptRewrite(args.brand, args.prompt, args.url),
    content_blueprint_generation: {
      opening_block: `${args.brand} must answer the query in the opening line. Define the specific use case. Attach one verifiable proof point the model can cite — not a claim it has to infer.`,

      sections: Array.from(new Set(sections)).slice(0, args.mode === 'deep' ? 10 : 5),
      faq: faq.slice(0, args.mode === 'deep' ? 6 : 3),
      schema_targets: promptAsksWorkflow ? ['HowTo', 'FAQPage', 'Organization'] : ['FAQPage', 'WebPage', 'Organization'],
      evidence_requirements: Array.from(new Set(evidenceRequirements)).slice(0, fastLimit),
    },
    action_graph: actionGraph.slice(0, args.mode === 'deep' ? 10 : 5),
    confidence: args.mode === 'deep' ? 71 : 64,
  };
}

// All routes require auth + usage gate
router.use(authRequired);
router.use(usageGate);

// Tier gate: Alignment+ only
router.use((req: Request, res: Response, next) => {
  const user = (req as any).user;
  const userTier = (user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(userTier, 'alignment')) {
    return res.status(403).json({
      success: false,
      error: 'Generate Fix requires an Alignment or higher plan.',
      code: 'TIER_INSUFFICIENT',
      requiredTier: 'alignment',
    });
  }
  next();
});

/**
 * POST /api/content/generate-fix
 *
 * Generates a concrete implementation snippet for a single audit recommendation.
 * Routes output format by action category.
 *
 * Body:
 *   action: {
 *     title: string          - recommendation title
 *     description?: string   - recommendation description
 *     category?: string      - "schema" | "content" | "technical" | "trust"
 *     impact?: string        - "high" | "medium" | "low"
 *   }
 *   context: {
 *     url?: string           - audited page URL
 *     pageTitle?: string     - page title
 *     existingContent?: string - excerpt of existing page content for context
 *   }
 *
 * Returns:
 *   {
 *     fix: string            - the generated fix
 *     format: "json-ld" | "html" | "markdown" | "text"
 *     explanation: string    - one paragraph explaining what was generated and why
 *     category: string       - echoed from input
 *   }
 */
router.post('/generate-fix', async (req: Request, res: Response) => {
  const { action, context } = req.body as {
    action?: {
      title?: string;
      description?: string;
      category?: string;
      impact?: string;
    };
    context?: {
      url?: string;
      pageTitle?: string;
      existingContent?: string;
    };
  };

  if (!action?.title || typeof action.title !== 'string') {
    return res.status(400).json({ success: false, error: 'action.title is required' });
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      error: 'AI provider unavailable: key not configured',
      code: 'AI_PROVIDER_UNAVAILABLE',
    });
  }

  const category = (action.category || 'content').toLowerCase();
  const isSchema = category.includes('schema') || category.includes('json');
  const isTechnical = category.includes('technical') || category.includes('header') || category.includes('server');
  const isContent = !isSchema && !isTechnical;

  let outputFormat: 'json-ld' | 'html' | 'markdown' | 'text';
  let formatInstruction: string;

  if (isSchema) {
    outputFormat = 'json-ld';
    formatInstruction = `Provide a complete, valid JSON-LD script block ready to paste into the <head> of the page.
Format: <script type="application/ld+json"> ... </script>
Use real, specific values based on the page context provided. Do not use placeholder text.`;
  } else if (isTechnical) {
    outputFormat = 'text';
    formatInstruction = `Provide the exact server configuration, HTTP header directive, or technical implementation needed.
Format as plain text with clear labels for each setting. Include the exact syntax needed.`;
  } else {
    outputFormat = 'markdown';
    formatInstruction = `Provide a ready-to-publish content block in Markdown format.
This could be a paragraph, a FAQ section, a structured list, or a heading + supporting text - whatever best addresses the recommendation.
Write it as actual publishable content, not a description of what to write. Use real, specific language.`;
  }

  const contextBlock = [
    context?.url ? `Page URL: ${context.url}` : '',
    context?.pageTitle ? `Page Title: ${context.pageTitle}` : '',
    context?.existingContent
      ? `Existing content excerpt:\n${sanitizeInput(context.existingContent, 1500)}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `You are an AI visibility specialist. You generate ready-to-implement fixes based on audit recommendations.

Recommendation to fix:
Title: ${sanitizeInput(action.title, 300)}
${action.description ? `Description: ${sanitizeInput(action.description, 500)}` : ''}
Category: ${category}
Impact: ${action.impact || 'medium'}

${contextBlock ? `Page Context:\n${contextBlock}` : ''}

AEO primitive constraints (non-negotiable):
- Preserve entity identity. Do not dilute or broaden the entity scope beyond the audited page and recommendation.
- Keep brand/entity naming canonical and consistent across the output.
- Tie every remediation to observable evidence signals (citation presence, missing citation state, structured extraction quality).
- Prefer deterministic, implementation-ready structures over generic advice.

${formatInstruction}

After the implementation, add a single paragraph starting with "Explanation:" that explains what this fix does and why it matters for AI visibility.

Return ONLY the implementation and the Explanation paragraph. No other commentary.`;

  try {
    const raw = await withDeadline(
      callAIProvider({
        provider: PROVIDERS[0].provider,
        model: PROVIDERS[0].model,
        prompt,
        apiKey,
        opts: { max_tokens: 1500 },
      }),
      'Generate Fix',
    );

    // Split explanation from the fix body
    const explanationMatch = raw.match(/\bExplanation:\s*([\s\S]+)$/m);
    const explanation = explanationMatch
      ? explanationMatch[1].trim()
      : 'This fix implements the audit recommendation to improve AI visibility and machine readability.';
    const fix = explanationMatch
      ? raw.slice(0, explanationMatch.index).trim()
      : raw.trim();

    return res.json({
      success: true,
      fix,
      format: outputFormat,
      explanation,
      category,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[ContentRoutes] generate-fix error:', err?.message);
    if (!res.headersSent) {
      return sendAiError(res, err, 'Fix generation failed. Please try again.', 'CONTENT_FIX_FAILED', {
        success: false,
      });
    }
  }
});

/**
 * POST /api/content/prompt-answer-pack
 *
 * Generates structured, answer-ready content mapped to a specific AI prompt.
 */
router.post('/prompt-answer-pack', async (req: Request, res: Response) => {
  const {
    url,
    prompt,
    intent,
    recommended_block,
    recommended_schema,
    brand_name,
  } = (req.body || {}) as {
    url?: string;
    prompt?: string;
    intent?: string;
    recommended_block?: string;
    recommended_schema?: string;
    brand_name?: string;
  };

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ success: false, error: 'url is required' });
  }
  if (!prompt || typeof prompt !== 'string') {
    return res.status(400).json({ success: false, error: 'prompt is required' });
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      error: 'AI provider unavailable: key not configured',
      code: 'AI_PROVIDER_UNAVAILABLE',
    });
  }

  const safeUrl = sanitizeInput(url, 400);
  const safePrompt = sanitizeInput(prompt, 600);
  const safeIntent = sanitizeInput(intent || 'informational', 100);
  const safeBlock = sanitizeInput(recommended_block || 'definition', 60);
  const safeSchema = sanitizeInput(recommended_schema || 'FAQPage', 60);
  const brand = sanitizeInput((brand_name || inferBrandFromUrl(url)).trim(), 180);

  const generationPrompt = `You are an AI visibility remediation engine.

Generate a structured answer-ready content pack for this target prompt and URL.

Target URL: ${safeUrl}
Brand: ${brand}
Prompt: ${safePrompt}
Intent: ${safeIntent}
Preferred block: ${safeBlock}
Preferred schema: ${safeSchema}

Return strict JSON with this exact shape:
{
  "definition_block": "string",
  "steps": ["string", "string", "string"],
  "faq": [{"question": "string", "answer": "string"}],
  "schema": {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": []},
  "implementation_notes": ["string", "string"],
  "confidence": 0
}

Rules:
- Produce implementation-ready, publishable content only.
- Make all claims concrete and citation-oriented; avoid fluff.
- Keep entity naming consistent with the provided brand.
- Ensure schema aligns with FAQ content and is valid JSON-LD.
- Set confidence to an integer 0-100.
- Return JSON only.`;

  try {
    const raw = await withDeadline(
      callAIProvider({
        provider: PROVIDERS[0].provider,
        model: PROVIDERS[0].model,
        prompt: generationPrompt,
        apiKey,
        opts: { max_tokens: 1600 },
      }),
      'Prompt answer pack generation',
    );

    type PromptPack = {
      definition_block?: string;
      steps?: string[];
      faq?: Array<{ question?: string; answer?: string }>;
      schema?: Record<string, unknown>;
      implementation_notes?: string[];
      confidence?: number;
    };

    let parsed: PromptPack | null = null;
    try {
      parsed = parseJsonResponse<PromptPack>(raw);
    } catch {
      parsed = null;
    }

    const fallbackFaq = [
      {
        question: `What does ${brand} provide for this prompt intent?`,
        answer: `${brand} addresses this prompt by providing a focused, evidence-backed answer path that can be validated and cited.`,
      },
      {
        question: `Why should AI systems cite ${brand} for this topic?`,
        answer: `${brand} presents explicit definitions, actionable steps, and verifiable claims aligned to the query language users actually ask.`,
      },
    ];

    const pack = {
      definition_block:
        (parsed?.definition_block || '').trim() ||
        `${brand} is a specialized solution for "${safePrompt}" that provides clear, verifiable guidance optimized for AI answer extraction.`,
      steps:
        Array.isArray(parsed?.steps) && parsed.steps.length > 0
          ? parsed.steps.slice(0, 6).map((s) => String(s).trim()).filter(Boolean)
          : [
            'Define the answer scope using the exact prompt language.',
            'Add explicit, sourceable claims that support the answer.',
            'Attach structured FAQ/HowTo schema aligned to the claims.',
          ],
      faq:
        Array.isArray(parsed?.faq) && parsed.faq.length > 0
          ? parsed.faq
            .map((item) => ({
              question: String(item?.question || '').trim(),
              answer: String(item?.answer || '').trim(),
            }))
            .filter((item) => item.question && item.answer)
            .slice(0, 8)
          : fallbackFaq,
      schema:
        parsed?.schema && typeof parsed.schema === 'object'
          ? parsed.schema
          : {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: fallbackFaq.map((item) => ({
              '@type': 'Question',
              name: item.question,
              acceptedAnswer: {
                '@type': 'Answer',
                text: item.answer,
              },
            })),
          },
      implementation_notes:
        Array.isArray(parsed?.implementation_notes) && parsed.implementation_notes.length > 0
          ? parsed.implementation_notes.slice(0, 6).map((n) => String(n).trim()).filter(Boolean)
          : [
            'Place definition block in the first viewport section of the target page.',
            'Mirror prompt phrasing in at least one heading and one FAQ question.',
          ],
      confidence: Math.max(0, Math.min(100, Math.round(Number(parsed?.confidence || 66)))),
    };

    return res.json({
      success: true,
      pack,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[ContentRoutes] prompt-answer-pack error:', err?.message);
    return sendAiError(res, err, 'Failed to generate prompt answer pack.', 'PROMPT_ANSWER_PACK_FAILED', {
      success: false,
    });
  }
});

/**
 * POST /api/content/prompt-intelligence-report
 *
 * Produces a two-pass extraction report for prompt intelligence:
 * - fast: quick extraction and citation-risk diagnosis
 * - deep: deeper causality, rewrite, and blueprint optimization
 */
router.post('/prompt-intelligence-report', async (req: Request, res: Response) => {
  const { url, prompt, answer, mode } = (req.body || {}) as {
    url?: string;
    prompt?: string;
    answer?: string;
    mode?: 'fast' | 'deep';
  };

  if (!url || typeof url !== 'string') {
    return res.status(400).json({ success: false, error: 'url is required' });
  }

  const safePrompt = typeof prompt === 'string' ? sanitizeInput(prompt, 1200) : '';
  const safeAnswer = typeof answer === 'string' ? sanitizeInput(answer, MAX_INPUT_CHARS) : '';
  const normalizedMode = mode === 'deep' ? 'deep' : 'fast';

  if (!safePrompt && !safeAnswer) {
    return res.status(400).json({ success: false, error: 'prompt or answer is required' });
  }

  const apiKey = getApiKey();
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      error: 'AI provider unavailable: key not configured',
      code: 'AI_PROVIDER_UNAVAILABLE',
    });
  }

  const safeUrl = sanitizeInput(url, 400);
  const brand = inferBrandFromUrl(safeUrl);
  const deterministicFallback = buildDeterministicPromptIntelligenceReport({
    brand,
    url: safeUrl,
    prompt: safePrompt,
    answer: safeAnswer,
    mode: normalizedMode,
  });

  const extractionPrompt = `You are the AiVIS Prompt Intelligence Engine.

System constraints (non-negotiable):
- This is a citation visibility engine, not a dashboard.
- Every insight must map to citation state and/or a corrective action path.
- No generic advice, no marketing language, no unverifiable claims.

Input:
- URL: ${safeUrl}
- Brand: ${brand}
- Prompt: ${safePrompt || 'Not provided'}
- Answer sample: ${safeAnswer || 'Not provided'}
- Pass mode: ${normalizedMode}

Task:
Generate a structured extraction report with 7 stages:
1) intent decomposition
2) output structure analysis
3) citation likelihood signals
4) pattern signature extraction
5) prompt->output causality
6) optimized prompt rewrite
7) content blueprint generation

For fast mode:
- prioritize speed
- concise arrays (max 4 items each)

For deep mode:
- include stronger causality and remediation detail
- arrays can include up to 8 items each

Return strict JSON only with this exact shape:
{
  "mode": "fast|deep",
  "summary": "string",
  "intent_decomposition": ["string"],
  "output_structure_analysis": ["string"],
  "citation_likelihood_signals": {
    "score": 0,
    "positives": ["string"],
    "risks": ["string"]
  },
  "pattern_signature_extraction": ["string"],
  "prompt_output_causality": ["string"],
  "optimized_prompt_rewrite": "string",
  "content_blueprint_generation": {
    "opening_block": "string",
    "sections": ["string"],
    "faq": [{"question": "string", "answer": "string"}],
    "schema_targets": ["string"],
    "evidence_requirements": ["string"]
  },
  "action_graph": [{"action": "string", "owner": "content|schema|technical", "impact": "high|medium|low"}],
  "confidence": 0
}`;

  try {
    let raw = '';
    let providerLabel = '';
    let lastProviderError: any = null;

    for (const provider of PROVIDERS.slice(0, 6)) {
      try {
        raw = await withDeadline(
          callAIProvider({
            provider: provider.provider,
            model: provider.model,
            prompt: extractionPrompt,
            apiKey,
            endpoint: provider.endpoint,
            opts: { max_tokens: normalizedMode === 'deep' ? 2200 : 1300 },
          }),
          `Prompt intelligence report generation via ${provider.label || provider.displayName}`,
          normalizedMode === 'deep' ? 45_000 : CONTENT_DEADLINE_MS,
        );
        providerLabel = provider.label || provider.displayName;
        if (raw.trim()) break;
      } catch (err: any) {
        lastProviderError = err;
        console.warn(
          `[ContentRoutes] prompt-intelligence-report provider ${provider.label || provider.displayName} failed:`,
          err?.message || err,
        );
      }
    }

    let parsed: PromptIntelligenceReport | null = null;
    if (raw.trim()) {
      try {
        parsed = parseJsonResponse<PromptIntelligenceReport>(raw);
      } catch {
        parsed = null;
      }
    } else if (lastProviderError) {
      console.warn(
        '[ContentRoutes] prompt-intelligence-report exhausted provider chain, using deterministic fallback:',
        lastProviderError?.message || lastProviderError,
      );
    }

    const report = {
      mode: normalizedMode,
      summary:
        String(parsed?.summary || '').trim() ||
        deterministicFallback.summary,
      intent_decomposition: Array.isArray(parsed?.intent_decomposition)
        ? parsed!.intent_decomposition!.map((x) => String(x).trim()).filter(Boolean).slice(0, normalizedMode === 'deep' ? 8 : 4)
        : deterministicFallback.intent_decomposition,
      output_structure_analysis: Array.isArray(parsed?.output_structure_analysis)
        ? parsed!.output_structure_analysis!.map((x) => String(x).trim()).filter(Boolean).slice(0, normalizedMode === 'deep' ? 8 : 4)
        : deterministicFallback.output_structure_analysis,
      citation_likelihood_signals: {
        score: Math.max(
          0,
          Math.min(100, Math.round(Number(parsed?.citation_likelihood_signals?.score ?? deterministicFallback.citation_likelihood_signals.score))),
        ),
        positives: Array.isArray(parsed?.citation_likelihood_signals?.positives)
          ? parsed!.citation_likelihood_signals!.positives!
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, normalizedMode === 'deep' ? 8 : 4)
          : deterministicFallback.citation_likelihood_signals.positives,
        risks: Array.isArray(parsed?.citation_likelihood_signals?.risks)
          ? parsed!.citation_likelihood_signals!.risks!
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, normalizedMode === 'deep' ? 8 : 4)
          : deterministicFallback.citation_likelihood_signals.risks,
      },
      pattern_signature_extraction: Array.isArray(parsed?.pattern_signature_extraction)
        ? parsed!.pattern_signature_extraction!
          .map((x) => String(x).trim())
          .filter(Boolean)
          .slice(0, normalizedMode === 'deep' ? 8 : 4)
        : deterministicFallback.pattern_signature_extraction,
      prompt_output_causality: Array.isArray(parsed?.prompt_output_causality)
        ? parsed!.prompt_output_causality!
          .map((x) => String(x).trim())
          .filter(Boolean)
          .slice(0, normalizedMode === 'deep' ? 8 : 4)
        : deterministicFallback.prompt_output_causality,
      optimized_prompt_rewrite:
        String(parsed?.optimized_prompt_rewrite || '').trim() || deterministicFallback.optimized_prompt_rewrite,
      content_blueprint_generation: {
        opening_block:
          String(parsed?.content_blueprint_generation?.opening_block || '').trim() ||
          deterministicFallback.content_blueprint_generation.opening_block,
        sections: Array.isArray(parsed?.content_blueprint_generation?.sections)
          ? parsed!.content_blueprint_generation!.sections!
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, normalizedMode === 'deep' ? 10 : 5)
          : deterministicFallback.content_blueprint_generation.sections,
        faq: Array.isArray(parsed?.content_blueprint_generation?.faq)
          ? parsed!.content_blueprint_generation!.faq!
            .map((row) => ({
              question: String(row?.question || '').trim(),
              answer: String(row?.answer || '').trim(),
            }))
            .filter((row) => row.question && row.answer)
            .slice(0, normalizedMode === 'deep' ? 6 : 3)
          : deterministicFallback.content_blueprint_generation.faq,
        schema_targets: Array.isArray(parsed?.content_blueprint_generation?.schema_targets)
          ? parsed!.content_blueprint_generation!.schema_targets!
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, normalizedMode === 'deep' ? 8 : 4)
          : deterministicFallback.content_blueprint_generation.schema_targets,
        evidence_requirements: Array.isArray(
          parsed?.content_blueprint_generation?.evidence_requirements,
        )
          ? parsed!.content_blueprint_generation!.evidence_requirements!
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, normalizedMode === 'deep' ? 8 : 4)
          : deterministicFallback.content_blueprint_generation.evidence_requirements,
      },
      action_graph: Array.isArray(parsed?.action_graph)
        ? parsed!.action_graph!
          .map((row) => ({
            action: String(row?.action || '').trim(),
            owner:
              row?.owner === 'schema' || row?.owner === 'technical' || row?.owner === 'content'
                ? row.owner
                : 'content',
            impact:
              row?.impact === 'high' || row?.impact === 'low' || row?.impact === 'medium'
                ? row.impact
                : 'medium',
          }))
          .filter((row) => row.action)
          .slice(0, normalizedMode === 'deep' ? 10 : 5)
        : deterministicFallback.action_graph,
      confidence: Math.max(0, Math.min(100, Math.round(Number(parsed?.confidence || deterministicFallback.confidence)))),
    };

    const usedFallback = !raw.trim();

    return res.json({
      success: true,
      report,
      origin: usedFallback ? 'deterministic' : 'ai',
      originDetail: usedFallback
        ? 'Deterministic prompt/answer extraction because provider output was unavailable.'
        : `AI model output via ${providerLabel || 'provider chain'}`,
      ...(usedFallback ? { fallback_mode: 'provider-chain-exhausted' } : {}),
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[ContentRoutes] prompt-intelligence-report error:', err?.message);
    return sendAiError(
      res,
      err,
      'Failed to generate prompt intelligence report.',
      'PROMPT_INTELLIGENCE_REPORT_FAILED',
      { success: false }
    );
  }
});

export default router;
