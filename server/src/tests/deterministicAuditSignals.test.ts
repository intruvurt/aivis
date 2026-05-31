import { describe, expect, it } from 'vitest';
import { extractContent } from '../utils/contentExtractor.js';
import { analyzeContentClarity } from '../utils/contentAnalyzer.js';
import { performTechnicalChecks } from '../utils/technicalChecker.js';
import { calculateScores } from '../utils/scoringEngine.js';

describe('deterministic audit signal extraction', () => {
  const url = 'https://example.com/';
  const html = `<!doctype html>
    <html>
      <head>
        <title>Example AI Visibility Platform for Evidence Audits</title>
        <meta name="description" content="Example provides an evidence-based audit workflow that helps teams verify schema, FAQ coverage, contact signals, and readable answer blocks.">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <meta property="og:title" content="Example AI Visibility Platform">
        <meta property="og:description" content="Evidence audits for answer engines">
        <meta name="twitter:card" content="summary_large_image">
        <link rel="canonical" href="https://example.com/">
        <script type="application/ld+json">
          {
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                "name": "Example",
                "description": "Example helps teams run deterministic visibility audits.",
                "sameAs": ["https://www.linkedin.com/company/example"],
                "dateModified": "2026-05-31"
              },
              {
                "@type": "FAQPage",
                "mainEntity": []
              }
            ]
          }
        </script>
      </head>
      <body>
        <h1>Example AI Visibility Platform</h1>
        <h2>About Example</h2>
        <p>Example is a platform that helps organizations verify answer engine visibility.</p>
        <h2>Pricing</h2>
        <p>Pricing plans include starter and signal coverage.</p>
        <h2>Frequently Asked Questions</h2>
        <p>Example provides structured audits. The service includes contact support.</p>
        <a href="/about">About</a>
        <a href="https://external.example/reference">Reference</a>
      </body>
    </html>`;

  it('measures schema, metadata, FAQ, and answer-first signals without model inference', () => {
    const extraction = extractContent(html, url);
    const technical = performTechnicalChecks({ headers: {}, redirectChain: [] }, extraction.extractedData, url);
    const clarity = analyzeContentClarity(extraction.extractedData, url);

    expect(technical.technicalData.meta.titleLength).toBeGreaterThan(30);
    expect(technical.technicalData.meta.descriptionLength).toBeGreaterThan(80);
    expect(technical.technicalData.schema.hasName).toBe(true);
    expect(technical.technicalData.schema.hasDescription).toBe(true);
    expect(technical.technicalData.schema.hasSameAs).toBe(true);
    expect(technical.technicalData.schema.hasFaqSchema).toBe(true);
    expect(clarity.contentData.hasFAQ).toBe(true);
    expect(clarity.contentData.directAnswerDensity).toBeGreaterThanOrEqual(2);

    const scores = calculateScores([], { robotsTxt: 'User-agent: *' }, technical.technicalData, clarity.contentData);
    expect(scores.schemaStructuredData).toBeGreaterThanOrEqual(90);
    expect(scores.aiReadability).toBeGreaterThanOrEqual(60);
  });
});
