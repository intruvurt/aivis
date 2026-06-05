import { callAIProvider, PROVIDERS } from './aiProviders.js';
import type { CompetitorFixPayload } from '../../../shared/types.js';

function normalizeDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return (
      rawUrl
        .replace(/^https?:\/\//i, '')
        .replace(/^www\./, '')
        .split('/')[0]
        ?.toLowerCase() || rawUrl
    );
  }
}

export function buildTemplateCompetitorFixes(
  url: string,
  gaps: string[],
  competitorFormat: string
): CompetitorFixPayload {
  const domain = normalizeDomain(url);
  const needsDefinition = gaps.includes('definition_block');
  const needsFaq = gaps.includes('faq_section') || gaps.includes('structured_answers');
  const needsSchema = gaps.includes('structured_schema');

  // This template fallback only knows the URL — never the audited brand's actual
  // business — so it must NOT assert an identity (previously it described every
  // domain as "an AI visibility platform", which was AiVIS's own positioning).
  // Emit a fill-in-the-blank definition block the site owner completes instead.
  const definition = needsDefinition
    ? `Add a 2–3 sentence definition block to the top of ${domain} that plainly states what ${domain} is, what it does, and who it serves, so AI systems can extract and cite it. Shape it as: "${domain} is a [category] that helps [audience] [outcome]."`
    : `Strengthen the definition near the top of ${domain} with an explicit who/what/for-whom statement in plain language, so AI systems can extract and cite it accurately.`;

  const faq = needsFaq
    ? [
        {
          question: 'Why are competitors cited in AI answers more often?',
          answer:
            'AI systems prefer pages with explicit definitions, extractable answer blocks, and schema-backed structure that reduces ambiguity.',
        },
        {
          question: 'What should I add first to increase citation probability?',
          answer:
            'Add a concise definition block near the top, then include FAQ-style answers to high-intent questions and validate schema alignment.',
        },
        {
          question: 'How quickly can citation performance improve after updates?',
          answer:
            'Most pages show measurable movement after re-crawl cycles when structure, schema, and entity clarity are improved together.',
        },
      ]
    : [
        {
          question: 'How does this page improve AI visibility?',
          answer:
            'It prioritizes explicit answer formatting, entity clarity, and machine-readable structure to improve AI extraction quality.',
        },
      ];

  const schema = needsSchema
    ? {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: faq.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: `${domain} AI visibility playbook`,
        description: `Action-first guidance mapped to competitor citation behavior (${competitorFormat || 'answer blocks + schema'}).`,
      };

  return {
    definition_block: definition,
    faq_section: faq,
    schema,
  };
}

export function validateCompetitorFixPayload(raw: unknown): CompetitorFixPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Record<string, unknown>;
  const definitionBlock = String(candidate.definition_block || '').trim();
  const faqRaw = Array.isArray(candidate.faq_section) ? candidate.faq_section : [];
  const faq = faqRaw
    .map((row) => {
      const item = row as Record<string, unknown>;
      const question = String(item.question || '').trim();
      const answer = String(item.answer || '').trim();
      return question && answer ? { question, answer } : null;
    })
    .filter((row): row is { question: string; answer: string } => Boolean(row));
  const schema =
    candidate.schema && typeof candidate.schema === 'object'
      ? (candidate.schema as Record<string, unknown>)
      : null;

  if (!definitionBlock || !schema) return null;

  return {
    definition_block: definitionBlock,
    faq_section: faq,
    schema,
  };
}

export async function generateCompetitorFixesWithAI(
  url: string,
  gaps: string[],
  competitorFormat: string
): Promise<CompetitorFixPayload | null> {
  const apiKey = process.env.OPEN_ROUTER_API_KEY || '';
  if (!apiKey) return null;

  const provider = PROVIDERS.find((p) => p.provider === 'openrouter') || PROVIDERS[0];
  const prompt = [
    'You are an AI visibility optimizer.',
    `Target URL: ${url}`,
    `Missing gaps: ${gaps.join(', ') || 'none'}`,
    `Competitor winning format: ${competitorFormat || 'definition + faq + schema'}`,
    'Generate JSON only with this exact shape:',
    '{"definition_block":"...","faq_section":[{"question":"...","answer":"..."}],"schema":{...}}',
    'Rules:',
    '- definition_block must be 2-3 sentences and action-oriented.',
    '- definition_block must describe the actual business at Target URL (infer the brand and its real category from the domain and any content you know). Do NOT describe it as an AI visibility, GEO, SEO, or citation-readiness platform unless the site itself clearly is one.',
    '- faq_section should contain 3-5 items.',
    '- schema must be valid JSON-LD and align to faq_section.',
    '- No markdown, no code fences, JSON only.',
  ].join('\n');

  try {
    const raw = await callAIProvider({
      provider: provider.provider,
      model: provider.model,
      endpoint: provider.endpoint,
      apiKey,
      prompt,
      opts: {
        responseFormat: 'json_object',
        max_tokens: 1400,
        temperature: 0.2,
        timeoutMs: 30_000,
      },
    });
    return validateCompetitorFixPayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function createCompetitorFixes(
  url: string,
  gaps: string[],
  competitorFormat: string
): Promise<{ fixes: CompetitorFixPayload; source: 'ai' | 'template' }> {
  const aiFixes = await generateCompetitorFixesWithAI(url, gaps, competitorFormat);
  if (aiFixes) {
    return { fixes: aiFixes, source: 'ai' };
  }

  return {
    fixes: buildTemplateCompetitorFixes(url, gaps, competitorFormat),
    source: 'template',
  };
}