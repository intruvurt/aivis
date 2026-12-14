const PROGRAMMATIC_ROUTES = [
  '/what-is-ai-visibility',
  '/what-is-structured-data',
  '/how-ai-reads-your-website',
  '/for-agencies',
  '/entity-resolution-audit',
  '/structured-data-audit-for-saas-companies',
];

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

describe('Programmatic pages granular quality checks', () => {
  PROGRAMMATIC_ROUTES.forEach((path) => {
    it(`validates anti-thin-content gates for ${path}`, () => {
      cy.request(path).its('status').should('eq', 200);
      cy.visit(path);

      cy.get('h1')
        .first()
        .invoke('text')
        .then((value) => {
          expect(normalizeText(value).length, 'h1 length').to.be.greaterThan(15);
        });

      cy.get('main')
        .invoke('text')
        .then((text) => {
          const normalized = normalizeText(text);
          const words = normalized.split(' ').filter(Boolean);

          expect(words.length, 'minimum word count').to.be.greaterThan(250);
          expect(normalized.toLowerCase()).to.not.include('lorem ipsum');
          expect(normalized.toLowerCase()).to.not.include('coming soon');
          expect(normalized.toLowerCase()).to.not.include('tbd');
        });

      cy.get('link[rel="canonical"]')
        .should('have.attr', 'href')
        .and(
          'match',
          new RegExp(`^https://aivis\\.biz${path.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`)
        );

      cy.get('script[type="application/ld+json"]').should('have.length.greaterThan', 0);
    });
  });
});
