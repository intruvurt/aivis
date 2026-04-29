type JsonLd = Record<string, unknown>;

function parseJsonLd(): Cypress.Chainable<JsonLd[]> {
  return cy.document().then((doc) => {
    const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
    const parsed = scripts
      .map((node) => {
        try {
          return JSON.parse(node.textContent || '{}') as JsonLd;
        } catch {
          return null;
        }
      })
      .filter((entry): entry is JsonLd => Boolean(entry));
    return parsed;
  });
}

function collectTypes(entry: JsonLd): string[] {
  if (Array.isArray(entry['@graph'])) {
    return (entry['@graph'] as JsonLd[]).flatMap(collectTypes);
  }
  const rawType = entry['@type'];
  if (Array.isArray(rawType)) return rawType.map((value) => String(value));
  if (rawType) return [String(rawType)];
  return [];
}

describe('Schema smoke coverage', () => {
  it('homepage exposes required AEO schema blocks', () => {
    cy.visit('/');

    parseJsonLd().then((blocks) => {
      expect(blocks.length).to.be.greaterThan(0);
      const types = blocks.flatMap(collectTypes);

      expect(types).to.include('Organization');
      expect(types).to.include('SoftwareApplication');
      expect(types).to.include('FAQPage');
      expect(types).to.include('WebSite');
    });
  });

  it('core public pages expose parseable JSON-LD', () => {
    const pages = ['/methodology', '/guide', '/dataset'];

    pages.forEach((path) => {
      cy.visit(path);
      parseJsonLd().then((blocks) => {
        expect(blocks.length, `json-ld count for ${path}`).to.be.greaterThan(0);
      });
    });
  });
});
