import { beforeEach, describe, expect, it } from 'vitest';
import { hasConsent, hasConsentDecision, revokeConsent, setConsentValue } from './CookieConsent.js';

describe('consent decision', () => {
  beforeEach(() => {
    revokeConsent();
  });

  it('has no decision before the visitor chooses', () => {
    expect(hasConsentDecision()).toBe(false);
    expect(hasConsent()).toBe(false);
  });

  it('remembers a rejection without enabling analytics', () => {
    setConsentValue('dismissed');
    expect(hasConsentDecision()).toBe(true);
    expect(hasConsent()).toBe(false);
  });

  it('remembers an acceptance and enables analytics', () => {
    setConsentValue('accepted');
    expect(hasConsentDecision()).toBe(true);
    expect(hasConsent()).toBe(true);
  });

  it('ignores unknown stored values', () => {
    setConsentValue('garbage');
    expect(hasConsentDecision()).toBe(false);
  });
});
