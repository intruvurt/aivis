describe('Landing CTA routes to scan workspace without AnalyzePage crash', () => {
  it('opens scan route and renders scan entry without OutletError/TDZ console crash', () => {
    cy.visit('/');

    cy.window().then((win) => {
      cy.stub(win.console, 'error').as('consoleError');
    });

    cy.contains('a,button', /Run Free Audit/i, { timeout: 20000 })
      .first()
      .click({ force: true });

    cy.location('pathname', { timeout: 20000 }).should('match', /\/app\/(scan|analyze)/);

    cy.get('body', { timeout: 20000 }).should('not.contain.text', 'Page failed to load');
    cy.get('body', { timeout: 20000 }).should(($body) => {
      const text = $body.text();
      const hasScanEntry =
        /URL|domain|website|analy/i.test(text) && !/Page failed to load/i.test(text);
      expect(hasScanEntry, 'scan entry form/inputs should be visible').to.equal(true);
    });

    cy.get('@consoleError').should((stub: any) => {
      const calls = stub.getCalls().map((call: any) => call.args.map(String).join(' '));
      const hasTdz = calls.some((msg: string) =>
        /Cannot access .* before initialization/i.test(msg)
      );
      expect(hasTdz, 'no TDZ initialization crash should be logged').to.equal(false);
    });
  });
});
