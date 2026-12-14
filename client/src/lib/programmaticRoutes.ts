import longTailQueries from './longTailQueries.js';

export interface GeneratedPage {
  url: string;
  title: string;
  metaDescription: string;
  h1: string;
  featuredQuery: string;
  category: string;
}

const DEFAULT_TOPICS = [
  'small-business',
  'ecommerce',
  'saas',
  'local-restaurant',
  'blog',
  'agency',
  'consultant',
  'healthcare',
  'legal',
  'finance',
] as const;

export function generateProgrammaticPages(
  count = 500,
  topics: readonly string[] = DEFAULT_TOPICS
): GeneratedPage[] {
  const pages: GeneratedPage[] = [];

  for (let index = 0; index < count; index += 1) {
    const query = longTailQueries[index % longTailQueries.length];
    const topic = topics[index % topics.length] || 'business';

    pages.push({
      url: `/audit/${topic}/ai-visibility-${index}`,
      title: `${query.query}, Free CITE LEDGER Audit 2026`,
      metaDescription: `"${query.query}" Get an instant AI visibility report for your ${topic} website. See why competitors get cited and how to beat them.`,
      h1: query.query,
      featuredQuery: query.query,
      category: query.category,
    });
  }

  if (pages.length < 100) {
    throw new Error(`Only ${pages.length} pages generated. Minimum 100 required.`);
  }

  return pages;
}

export function getProgrammaticPaths(count = 750): string[] {
  return generateProgrammaticPages(count).map((page) => page.url);
}
