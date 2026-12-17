import { describe, it, expect } from 'vitest';
import { normalizeSiteDomain } from '../utils/siteDomain.js';

describe('normalizeSiteDomain', () => {
  it('accepts bare domains and URLs, lowercased, www and path stripped', () => {
    expect(normalizeSiteDomain('Example.com')).toBe('example.com');
    expect(normalizeSiteDomain('https://www.Example.com/blog/post?x=1')).toBe('example.com');
    expect(normalizeSiteDomain('  appscout.co  ')).toBe('appscout.co');
  });

  it('rejects empty, single-label, and malformed input', () => {
    expect(normalizeSiteDomain('')).toBeNull();
    expect(normalizeSiteDomain('localhost')).toBeNull();
    expect(normalizeSiteDomain('exa mple.com')).toBeNull();
    expect(normalizeSiteDomain('example.c')).toBeNull();
    expect(normalizeSiteDomain(null)).toBeNull();
  });

  it('rejects over-long input', () => {
    expect(normalizeSiteDomain('a'.repeat(260) + '.com')).toBeNull();
  });
});
