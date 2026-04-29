// Cypress support file for global hooks and commands.
// Kept intentionally minimal for deterministic smoke checks.

Cypress.on('uncaught:exception', (err) => {
  const message = String(err?.message || '').toLowerCase();
  if (message.includes('resizeobserver loop limit exceeded')) {
    return false;
  }
  return true;
});
