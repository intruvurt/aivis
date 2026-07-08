import React, { useMemo } from 'react';
import { getTopQueries } from '../lib/longTailQueries.js';

interface FAQSchemaProps {
  count?: number;
  path?: string;
}

export default function FAQSchema({ count = 8, path = '/' }: FAQSchemaProps) {
  const schema = useMemo(() => {
    const faqs = getTopQueries(count).map((entry) => ({
      '@type': 'Question',
      name: entry.query,
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Run a free CITE LEDGER audit on AiVIS Cite Ledger to see exactly why AI engines like ChatGPT, Perplexity, and Claude are (or are not) citing your site, then apply prioritized evidence-linked fixes.',
      },
    }));

    return {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      '@id': `https://aivis.biz${path}#long-tail-faq`,
      mainEntity: faqs,
    };
  }, [count, path]);

  return (
    <script
      id="aivis-long-tail-faq-schema"
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }}
    />
  );
}

