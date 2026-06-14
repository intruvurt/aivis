/**
 * Query Matrix Generator
 *
 * Generates 100-1000 deterministic query nodes
 * Run at build time: npx tsx scripts/generateQueries.ts
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface Query {
  slug: string;
  intent: string;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  seed: string;
  canonical: string;
  source: 'core_product_seed' | 'public_gsc_seed';
  dataset: 'public_marketing';
}

const CORE_QUERY_INTENTS = [
  'ai visibility audit tool',
  'citation readiness test',
  'machine readability score',
  'entity authority checker',
  'schema validation for ai',
  'ai crawl audit',
  'content structuring audit',
  'json-ld markup',
  'why wont ai cite my website',
  'ai citation tracking definition',
  'answer inclusion platform',
  'semantic telemetry for ai visibility',
  'cite ledger for ai answers',
  'evidence-backed system',
  'niche discovery',
  'citation rate benchmarking',
  'authority grounding',
  'content audit for ai visibility',
  'structured data for ai answers',
  'i rank top 10 on google but can not be found in chatgpt claude or perplexity',
  'why is my website not being cited by ai',
  'how to get my website cited and attributed by ai',
  'what can AiVIS Cite Ledger do for my website',
  'how to use ai citation tracking to improve my website',
  'how to optimize my content for ai visibility',
  'i use AiVIS Cite Ledger to track citations of my website in ai answers',
  'extractability framework check',
  'visibility in chatgpt',
  'visibility in perplexity',
  'visibility in claude ai',
  'visibility in google ai overviews',
];

// Public market-query dataset from Search Console. This list is intentionally
// static and public-facing, and must remain separate from tenant/workspace data.
const GSC_QUERY_INTENTS = [
  'why might ai systems skip citing a website',
  'how do llms choose sources for answers',
  'how llms read content',
  'how to audit content for answer engine readiness',
  'how does heading structure impact ai extractability',
  'what role does structured data play in improving ai citations',
  'how can i measure extractability of a blog post',
  'how long should content be to get cited by ai',
  'optimal content length for ai citations',
  'why chatgpt ignores your site even if it is ranked on google',
  'how do i get my saas mentioned in chatgpt responses',
  'tool to track citation sources in ai answers',
  'ai citation tracking definition',
  'introduction to ai citation tracking and its importance for website visibility',
  'competitor monitoring and agentic citation testing for your brand',
  'ai citation audit service',
  'compare top 20 ai search visibility monitoring tools with cite ledger and evidence-backed deterministic system',
  'automated Github fix for ai visibility issues',
  'ai search visibility monitoring tools comparison',
  'ai visibility platform api documentation',
  'indexing consistency audit',
  'entity resolution ai',
  'semantic consistency meaning',
  'platform with ai readiness audit and ai citation tracking',
  'ai visibility auto repair',
  'audit scorefix thru github pull request',
  'seo platforms vs AiVIS Cite LEdger',
  'evidence ledger with Based Retrieval Auditable Grading or BRAG',
  'agent to agent mcp access for agentic workflows',
  'ask your seo agency about evidence-backed ai visibility monitoring and auto-repair with AiVIS Cite Ledger',
  'aivis premium api',
];

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

function generateCanonical(seed: string, modifier: string): string {
  // Generate full canonical URL matching the slug format
  const slug = normalize(`${seed} ${modifier}`);
  return `https://aivis.biz/query/${slug}`;
}

function inferType(intent: string): 'audit' | 'checker' | 'report' | 'analysis' | 'tool' {
  const i = intent.toLowerCase();
  if (i.includes('audit')) return 'audit';
  if (i.includes('checker') || i.includes('check')) return 'checker';
  if (i.includes('report') || i.includes('score')) return 'report';
  if (
    i.includes('how ') ||
    i.includes('why ') ||
    i.includes('meaning') ||
    i.includes('definition') ||
    i.includes('comparison')
  ) {
    return 'analysis';
  }
  return 'tool';
}

function generateQueries(): Query[] {
  const queries: Query[] = [];
  const seen = new Set<string>();

  const allIntents = [
    ...CORE_QUERY_INTENTS.map((intent) => ({
      intent,
      source: 'core_product_seed' as const,
      dataset: 'public_marketing' as const,
    })),
    ...GSC_QUERY_INTENTS.map((intent) => ({
      intent,
      source: 'public_gsc_seed' as const,
      dataset: 'public_marketing' as const,
    })),
  ];

  for (const row of allIntents) {
    const slug = normalize(row.intent);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    queries.push({
      slug,
      seed: row.intent,
      intent: row.intent,
      type: inferType(row.intent),
      canonical: `https://aivis.biz/query/${slug}`,
      source: row.source,
      dataset: row.dataset,
    });
  }

  return queries;
}

function main() {
  console.log('[QueryGen] Generating query matrix...');

  const queries = generateQueries();
  const outputDir = path.join(__dirname, '../src/generated');
  const outputFile = path.join(outputDir, 'queries.json');

  // Ensure output directory exists
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  // Write queries.json
  fs.writeFileSync(outputFile, JSON.stringify(queries, null, 2));

  console.log(`[QueryGen] Generated ${queries.length} query nodes`);
  console.log(`[QueryGen] Written to ${outputFile}`);

  // Write TypeScript types
  const typesFile = path.join(outputDir, 'queries.d.ts');
  fs.writeFileSync(
    typesFile,
    `export interface Query {
  slug: string;
  intent: string;
  type: 'audit' | 'checker' | 'report' | 'analysis' | 'tool';
  seed: string;
  canonical: string;
      source: 'core_product_seed' | 'public_gsc_seed';
      dataset: 'public_marketing';
}

export declare const queries: Query[];
`
  );

  // Write index file
  const indexFile = path.join(outputDir, 'index.ts');
  fs.writeFileSync(
    indexFile,
    `// Auto-generated by scripts/generateQueries.ts
export * from './queries.d.js';
export { default as queries } from './queries.json' assert { type: 'json' };
`
  );
console.log(`\n=== Query Matrix Summary ===`);
console.log(`Total queries: ${queries.length}`);
console.log(`Audit type: ${queries.filter(q => q.type === 'audit').length}`);
console.log(`Analysis type: ${queries.filter(q => q.type === 'analysis').length}`);
  console.log('[QueryGen] Complete');
}

main();
