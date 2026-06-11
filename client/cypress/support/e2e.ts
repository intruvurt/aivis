// Cypress support file for global hooks and commands.
// Kept intentionally minimal for deterministic smoke checks.

Cypress.on('uncaught:exception', (err) => {
  const message = String(err?.message || '').toLowerCase();
  if (message.includes('resizeobserver loop limit exceeded')) {
    return false;
  }
  return true;
});

// Stub resources that block window.load in headless Chrome but are not
// relevant to functional correctness: the Cloudflare JS Bot Management
// challenge (injects a hidden iframe that loads /cdn-cgi/challenge-platform/*)
// and the Google Fonts @import in the CSS bundle. Both are external and
// timing-sensitive; stubbing them lets window.load fire promptly so
// cy.visit() doesn't hit the pageLoadTimeout.
beforeEach(() => {
  cy.intercept('/cdn-cgi/**', { statusCode: 200, body: '' });
  cy.intercept('https://fonts.googleapis.com/**', { statusCode: 200, body: '' });
});
