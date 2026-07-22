import { test, expect } from 'vitest';
import { analyzeSchemaInventory, findEntitySchema } from '../../services/visibility/evidenceValidation/SchemaEvidenceValidator.js';
import { validateH1, validateStructuredData } from '../../services/visibility/evidenceValidation/HtmlEvidenceValidator.js';
import { extractHeadingHierarchy } from '../../services/visibility/evidenceValidation/ContentEvidenceValidator.js';
import type { EvidenceItem } from '../../services/visibility/evidenceValidation/types.js';

function assertEvidenceItem(item: EvidenceItem) {
    expect(item).toBeTruthy();
    expect(typeof item.id).toBe('string');
    expect(item.id.length).toBeGreaterThan(0);
    expect(typeof item.hash).toBe('string');
    expect(item.hash.length).toBeGreaterThan(0);
    expect(typeof item.type).toBe('string');
    expect(typeof item.source).toBe('string');
    expect(typeof item.collector).toBe('string');
    expect(typeof item.collectorVersion).toBe('string');
    expect(typeof item.status).toBe('string');
    expect(typeof item.collectedAt).toBe('string');
}

const snapshot = {
    html: `
    <html>
      <head>
        <script type="application/ld+json">{ "@context": "https://schema.org", "@type": "WebSite", "name": "Example" }</script>
      </head>
      <body>
        <h1>Test Title</h1>
        <h2>Subtitle</h2>
      </body>
    </html>
  `,
    url: 'https://example.com',
};

test('schema analyzer returns EvidenceItem shape', () => {
    const inv = analyzeSchemaInventory(snapshot as any);
    assertEvidenceItem(inv as EvidenceItem);
});

test('html h1 validator returns EvidenceItem shape', () => {
    const h1 = validateH1(snapshot as any);
    assertEvidenceItem(h1 as EvidenceItem);
});

test('structured data validator returns EvidenceItem shape', () => {
    const sd = validateStructuredData(snapshot as any);
    assertEvidenceItem(sd as EvidenceItem);
});

test('content extractor returns EvidenceItem shape', () => {
    const hh = extractHeadingHierarchy(snapshot as any);
    assertEvidenceItem(hh as EvidenceItem);
});
