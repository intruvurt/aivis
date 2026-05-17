describe('Scan resilience and terminal-state guarantees', () => {
  it('shows actionable invalid URL feedback and retry path', () => {
    cy.visit('/');

    cy.get('input[aria-label="Website URL to analyze"]').clear().type('not-a-url');
    cy.contains('button', 'Initiate Extraction Audit').click();

    cy.contains('Enter a valid public website URL', { timeout: 10000 }).should('be.visible');
    cy.contains('button', 'Try another URL').should('be.visible').click();

    cy.get('input[aria-label="Website URL to analyze"]').should('be.visible');
  });

  it('reaches a terminal scan state within 90 seconds', () => {
    cy.visit('/');

    cy.get('input[aria-label="Website URL to analyze"]').clear().type('https://example.com');
    cy.contains('button', 'Initiate Extraction Audit').click();

    cy.contains('Running extraction audit...', { timeout: 10000 }).should('be.visible');

    cy.contains('Running extraction audit...', { timeout: 90000 }).should('not.exist');

    cy.get('body', { timeout: 90000 }).should(($body) => {
      const text = $body.text();
      const reachedTerminalState =
        text.includes('Mismatch detected') ||
        text.includes('Try another URL') ||
        text.includes('Scan timed out') ||
        text.includes('Connection lost') ||
        text.includes('Scan could not start') ||
        text.includes('pipeline complete');

      expect(
        reachedTerminalState,
        'scan should end in a result or explicit error state before timeout'
      ).to.equal(true);
    });
  });
});
