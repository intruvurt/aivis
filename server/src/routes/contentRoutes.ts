// server/src/routes/contentRoutes.ts
import express, { Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { usageGate } from '../middleware/usageGate.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import { callAIProvider, PROVIDERS } from '../services/aiProviders.js';
import { sanitizePromptInput as sanitizeInput } from '../utils/sanitize.js';
import { sendAiError } from '../utils/aiErrorResponse.js';
import { z } from 'zod';

const router = express.Router();

const CONTENT_DEADLINE_MS = 30_000;
const MAX_INPUT_CHARS = 6_000;

const AnswerPackSchema = z.object({
  query: z.string(),
  definition: z.object({
    text: z.string().max(300),
  }),
  quick_summary: z.object({
    bullets: z.array(z.string().max(120)).min(3).max(7),
  }),
  table: z.object({
    headers: z.array(z.string()).min(2).max(6),
    rows: z.array(z.array(z.string()).min(2).max(6)),
  }),
  sections: z.array(z.object({
    heading: z.string(),
    content: z.string(),
  })).min(2),
  context_boundaries: z.object({
    use_when: z.array(z.string()),
    avoid_when: z.array(z.string()),
    related: z.array(z.string()),
  }),
}).strict();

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

type StrictPromptAnswerPack = {
  title: string;
  definition_block: string;
  quick_summary: Array<{ pillar: string; description: string }>;
  how_ai_citation_works_table: Array<{
    metric: string;
    traditional_seo: string;
    ai_visibility: string;
  }>;
  optimization_steps: [string, string, string];
  why_this_structure_succeeds: [string, string, string, string];
  faq: Array<{ question: string; answer: string }>;
  schema: Record<string, unknown>;
  implementation_notes: string[];
  confidence: number;
};

function schemaInvalid(message: string): Error {
  return new Error(`PROMPT_ANSWER_PACK_SCHEMA_INVALID: ${message}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function readRequiredString(value: unknown, path: string): string {
  if (typeof value !== 'string') throw schemaInvalid(`${path} must be a string`);
  const trimmed = value.trim();
  if (!trimmed) throw schemaInvalid(`${path} must be non-empty`);
  return trimmed;
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

function validatePromptAnswerPackShape(payload: unknown): StrictPromptAnswerPack {
  if (!isPlainObject(payload)) throw schemaInvalid('root payload must be an object');

  const title = readRequiredString(payload.title, 'title');
  const definitionBlock = readRequiredString(payload.definition_block, 'definition_block');
  const definitionWordCount = countWords(definitionBlock);
  if (definitionWordCount > 100) {
    throw schemaInvalid('definition_block must be 100 words or fewer');
  }

  if (!Array.isArray(payload.quick_summary)) {
    throw schemaInvalid('quick_summary must be an array');
  }
  if (payload.quick_summary.length !== 3) {
    throw schemaInvalid('quick_summary must contain exactly 3 items');
  }
  const requiredPillars = ['Extraction Readiness', 'Answer-First Content', 'Schema Attribution'];
  const quickSummary = payload.quick_summary.map((item, index) => {
    if (!isPlainObject(item)) throw schemaInvalid(`quick_summary[${index}] must be an object`);
    const pillar = readRequiredString(item.pillar, `quick_summary[${index}].pillar`);
    const description = readRequiredString(item.description, `quick_summary[${index}].description`);
    if (pillar !== requiredPillars[index]) {
      throw schemaInvalid(
        `quick_summary[${index}].pillar must be \"${requiredPillars[index]}\"`,
      );
    }
    return { pillar, description };
  });

  if (!Array.isArray(payload.how_ai_citation_works_table)) {
    throw schemaInvalid('how_ai_citation_works_table must be an array');
  }
  if (payload.how_ai_citation_works_table.length !== 3) {
    throw schemaInvalid('how_ai_citation_works_table must contain exactly 3 rows');
  }
  const requiredMetrics = ['Primary Goal', 'Data Format', 'Ranking'];
  const citationTable = payload.how_ai_citation_works_table.map((row, index) => {
    if (!isPlainObject(row)) {
      throw schemaInvalid(`how_ai_citation_works_table[${index}] must be an object`);
    }
    const metric = readRequiredString(row.metric, `how_ai_citation_works_table[${index}].metric`);
    if (metric !== requiredMetrics[index]) {
      throw schemaInvalid(
        `how_ai_citation_works_table[${index}].metric must be \"${requiredMetrics[index]}\"`,
      );
    }
    return {
      metric,
      traditional_seo: readRequiredString(
        row.traditional_seo,
        `how_ai_citation_works_table[${index}].traditional_seo`,
      ),
      ai_visibility: readRequiredString(
        row.ai_visibility,
        `how_ai_citation_works_table[${index}].ai_visibility`,
      ),
    };
  });

  if (!Array.isArray(payload.optimization_steps) || payload.optimization_steps.length !== 3) {
    throw schemaInvalid('optimization_steps must contain exactly 3 items');
  }
  const optimizationSteps = payload.optimization_steps.map((step, index) =>
    readRequiredString(step, `optimization_steps[${index}]`),
  );
  if (!/definition block|first paragraph|first 100 words/i.test(optimizationSteps[0])) {
    throw schemaInvalid('optimization_steps[0] must include definition-first guidance');
  }
  if (!/h2|question-based|question/i.test(optimizationSteps[1])) {
    throw schemaInvalid('optimization_steps[1] must include question-based H2 guidance');
  }
  if (!/faqpage|faq schema|structured faq/i.test(optimizationSteps[2])) {
    throw schemaInvalid('optimization_steps[2] must include FAQPage schema guidance');
  }

  if (
    !Array.isArray(payload.why_this_structure_succeeds) ||
    payload.why_this_structure_succeeds.length !== 4
  ) {
    throw schemaInvalid('why_this_structure_succeeds must contain exactly 4 items');
  }
  const reasons = payload.why_this_structure_succeeds.map((value, index) =>
    readRequiredString(value, `why_this_structure_succeeds[${index}]`),
  );

  if (!Array.isArray(payload.faq) || payload.faq.length < 2) {
    throw schemaInvalid('faq must contain at least 2 items');
  }
  const faq = payload.faq.map((item, index) => {
    if (!isPlainObject(item)) throw schemaInvalid(`faq[${index}] must be an object`);
    return {
      question: readRequiredString(item.question, `faq[${index}].question`),
      answer: readRequiredString(item.answer, `faq[${index}].answer`),
    };
  });

  if (!isPlainObject(payload.schema)) {
    throw schemaInvalid('schema must be an object');
  }
  const schemaContext = readRequiredString(payload.schema['@context'], 'schema.@context');
  if (schemaContext !== 'https://schema.org') {
    throw schemaInvalid('schema.@context must be "https://schema.org"');
  }
  const schemaType = readRequiredString(payload.schema['@type'], 'schema.@type');
  if (schemaType !== 'FAQPage') {
    throw schemaInvalid('schema.@type must be "FAQPage"');
  }
  if (!Array.isArray(payload.schema.mainEntity) || payload.schema.mainEntity.length === 0) {
    throw schemaInvalid('schema.mainEntity must contain at least one entry');
  }
  const schemaMainEntity = payload.schema.mainEntity as unknown[];
  schemaMainEntity.forEach((entity, index) => {
    if (!isPlainObject(entity)) {
      throw schemaInvalid(`schema.mainEntity[${index}] must be an object`);
    }

    const questionType = readRequiredString(
      entity['@type'],
      `schema.mainEntity[${index}].@type`,
    );
    if (questionType !== 'Question') {
      throw schemaInvalid(`schema.mainEntity[${index}].@type must be "Question"`);
    }

    readRequiredString(entity.name, `schema.mainEntity[${index}].name`);

    if (!isPlainObject(entity.acceptedAnswer)) {
      throw schemaInvalid(`schema.mainEntity[${index}].acceptedAnswer must be an object`);
    }

    const acceptedType = readRequiredString(
      entity.acceptedAnswer['@type'],
      `schema.mainEntity[${index}].acceptedAnswer.@type`,
    );
    if (acceptedType !== 'Answer') {
      throw schemaInvalid(
        `schema.mainEntity[${index}].acceptedAnswer.@type must be "Answer"`,
      );
    }

    readRequiredString(
      entity.acceptedAnswer.text,
      `schema.mainEntity[${index}].acceptedAnswer.text`,
    );
  });

  if (!Array.isArray(payload.implementation_notes) || payload.implementation_notes.length < 2) {
    throw schemaInvalid('implementation_notes must contain at least 2 items');
  }
  const implementationNotes = payload.implementation_notes.map((note, index) =>
    readRequiredString(note, `implementation_notes[${index}]`),
  );

  if (!Number.isInteger(payload.confidence)) {
    throw schemaInvalid('confidence must be an integer');
  }
  const confidence = Number(payload.confidence);
  if (confidence < 0 || confidence > 100) {
    throw schemaInvalid('confidence must be between 0 and 100');
  }

  return {
    title,
    definition_block: definitionBlock,
    quick_summary: quickSummary,
    how_ai_citation_works_table: citationTable,
    optimization_steps: [optimizationSteps[0], optimizationSteps[1], optimizationSteps[2]],
    why_this_structure_succeeds: [reasons[0], reasons[1], reasons[2], reasons[3]],
    faq,
    schema: payload.schema,
    implementation_notes: implementationNotes,
    confidence,
  };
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

Generate an Answer-First content pack for this target prompt and URL.

Rules:
- Follow schema exactly.
- No extra fields.
- No markdown.
- No explanations outside JSON.
- Keep language precise and compressed.
- definition.text must be 1-3 sentences and <=300 characters.
- quick_summary.bullets must be 3-7 bullets; each bullet is one atomic fact.
- table must provide comparative or relational data with short standardized cell values.
- sections must contain distinct intent blocks with no repeated information.
- context_boundaries is required with use_when, avoid_when, and related arrays.

Input context:
- Query: ${safePrompt}
- URL: ${safeUrl}
- Brand: ${brand}
- Intent focus: ${safeIntent}
- Preferred block type: ${safeBlock}
- Preferred schema type: ${safeSchema}

Return strict JSON with this exact shape:
{
  "query": "${safePrompt}",
  "definition": {
    "text": ""
  },
  "quick_summary": {
    "bullets": []
  },
  "table": {
    "headers": [],
    "rows": []
  },
  "sections": [
    {
      "heading": "",
      "content": ""
    }
  ],
  "context_boundaries": {
    "use_when": [],
    "avoid_when": [],
    "related": []
  }
}`;
  "title": "What is ...?",
  "definition_block": "string",
  "quick_summary": [
    {"pillar": "Extraction Readiness", "description": "string"},
    {"pillar": "Answer-First Content", "description": "string"},
    {"pillar": "Schema Attribution", "description": "string"}
  ],
  "how_ai_citation_works_table": [
    {"metric": "Primary Goal", "traditional_seo": "Clicks/Traffic", "ai_visibility": "Citation/Synthesis"},
    {"metric": "Data Format", "traditional_seo": "Long-form articles", "ai_visibility": "Atomic data chunks"},
    {"metric": "Ranking", "traditional_seo": "Blue link position", "ai_visibility": "Presence in answer block"}
  ],
  "optimization_steps": ["string", "string", "string"],
  "why_this_structure_succeeds": ["string", "string", "string", "string"],
  "faq": [{"question": "string", "answer": "string"}],
  "schema": {"@context": "https://schema.org", "@type": "FAQPage", "mainEntity": []},
  "implementation_notes": ["string", "string"],
  "confidence": 0
}

Hard requirements:
- Lead with the direct answer in definition_block. Keep it concise (<= 100 words).
- The definition must answer the target query immediately; avoid filler intros and keyword padding.
- Keep one-query focus only. Do not broaden into unrelated subtopics.
- Keep quick_summary exactly three pillars using the names shown above.
- Keep the citation table exactly three rows and preserve the metric names.
- optimization_steps must include:
  1) definition block first paragraph guidance
  2) question-based H2 guidance
  3) FAQPage schema guidance
- why_this_structure_succeeds must explain extraction behavior and citation probability.
- Use clean extraction blocks: direct answers, lists/steps, and bounded paragraphs.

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
      query?: string;
      definition?: { text?: string };
      quick_summary?: { bullets?: string[] };
      table?: { headers?: string[]; rows?: string[][] };
      sections?: Array<{ heading?: string; content?: string }>;
      context_boundaries?: { use_when?: string[]; avoid_when?: string[]; related?: string[] };
    };

    let parsed: PromptPack | null = null;
    try {
      parsed = parseJsonResponse<PromptPack>(raw);
    } catch {
      parsed = null;
    }

    const fallbackPack = {
      query: safePrompt,
      definition: {
        text: `${brand} provides a direct answer path for "${safePrompt}" with evidence-ready claims that AI systems can extract and cite.`.slice(0, 300),
      },
      quick_summary: {
        bullets: [
          `Query focus is ${safeIntent.toLowerCase() || 'answer extraction'}`,
          `Brand anchor is ${brand}`,
          `Preferred structure uses ${safeBlock.toLowerCase() || 'answer-first'} blocks`,
        ],
      },
      table: {
        headers: ['Component', 'Status', 'Priority'],
        rows: [
          ['Definition', 'Present', 'Primary'],
          ['Evidence', 'Required', 'Primary'],
          ['Context Boundary', 'Required', 'Supporting'],
        ],
      },
      sections: [
        {
          heading: 'Direct answer strategy',
          content: `Answer ${safePrompt} in the opening sentence, name ${brand}, and include one verifiable proof point.`,
        },
        {
          heading: 'Evidence and structure requirements',
          content: 'Use short factual blocks, comparative data, and explicit boundaries so model extraction remains deterministic.',
        },
      ],
      context_boundaries: {
        use_when: ['Need deterministic answer extraction', 'Need concise evidence-backed outputs'],
        avoid_when: ['No reliable evidence is available', 'Query requires speculative opinions'],
        related: ['Prompt coverage analysis', 'Citation visibility optimization'],
      },
    };

    const candidatePack = {
      query: String(parsed?.query || safePrompt).trim() || safePrompt,
      definition: {
        text: String(parsed?.definition?.text || fallbackPack.definition.text).trim().slice(0, 300),
      },
      quick_summary: {
        bullets:
          Array.isArray(parsed?.quick_summary?.bullets) && parsed.quick_summary.bullets.length >= 3
            ? parsed.quick_summary.bullets.slice(0, 7).map((b) => String(b).trim()).filter(Boolean)
            : fallbackPack.quick_summary.bullets,
      },
      table: {
        headers:
          Array.isArray(parsed?.table?.headers) && parsed.table.headers.length >= 2
            ? parsed.table.headers.slice(0, 6).map((h) => String(h).trim()).filter(Boolean)
            : fallbackPack.table.headers,
        rows:
          Array.isArray(parsed?.table?.rows) && parsed.table.rows.length > 0
            ? parsed.table.rows
              .map((row) => (Array.isArray(row) ? row.slice(0, 6).map((cell) => String(cell).trim()) : []))
              .filter((row) => row.length >= 2)
            : fallbackPack.table.rows,
      },
      sections:
        Array.isArray(parsed?.sections) && parsed.sections.length >= 2
          ? parsed.sections
            .map((section) => ({
              heading: String(section?.heading || '').trim(),
              content: String(section?.content || '').trim(),
            }))
            .filter((section) => section.heading && section.content)
          : fallbackPack.sections,
      context_boundaries: {
        use_when:
          Array.isArray(parsed?.context_boundaries?.use_when) && parsed.context_boundaries.use_when.length > 0
            ? parsed.context_boundaries.use_when.slice(0, 8).map((v) => String(v).trim()).filter(Boolean)
            : fallbackPack.context_boundaries.use_when,
        avoid_when:
          Array.isArray(parsed?.context_boundaries?.avoid_when) && parsed.context_boundaries.avoid_when.length > 0
            ? parsed.context_boundaries.avoid_when.slice(0, 8).map((v) => String(v).trim()).filter(Boolean)
            : fallbackPack.context_boundaries.avoid_when,
        related:
          Array.isArray(parsed?.context_boundaries?.related) && parsed.context_boundaries.related.length > 0
            ? parsed.context_boundaries.related.slice(0, 8).map((v) => String(v).trim()).filter(Boolean)
            : fallbackPack.context_boundaries.related,
      },
    };

    const validatedPack = AnswerPackSchema.safeParse(candidatePack);
    const pack = validatedPack.success ? validatedPack.data : fallbackPack;

    return res.json({
      success: true,
      pack,
      generatedAt: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[ContentRoutes] prompt-answer-pack error:', err?.message);
    if (String(err?.message || '').startsWith('PROMPT_ANSWER_PACK_SCHEMA_INVALID:')) {
      return res.status(502).json({
        success: false,
        error: 'AI provider returned malformed AnswerPack schema',
        code: 'PROMPT_ANSWER_PACK_SCHEMA_INVALID',
        detail: String(err.message).replace('PROMPT_ANSWER_PACK_SCHEMA_INVALID:', '').trim(),
      });
    }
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
