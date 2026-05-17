import { describe, expect, it } from 'vitest';
import { isLikelyPublicUrl, normalizePublicUrlInput } from './targetKey';

describe('targetKey URL normalization', () => {
  it('normalizes host casing and strips trailing slash', () => {
    expect(normalizePublicUrlInput('HTTPS://Example.COM/')).toBe('https://example.com/');
  });

  it('adds https for bare domains', () => {
    expect(normalizePublicUrlInput('example.com')).toBe('https://example.com/');
  });
});

describe('isLikelyPublicUrl', () => {
  it('accepts public URLs', () => {
    expect(isLikelyPublicUrl('https://example.com')).toBe(true);
    expect(isLikelyPublicUrl('example.com/path')).toBe(true);
  });

  it('rejects invalid and private targets', () => {
    expect(isLikelyPublicUrl('not-a-url')).toBe(false);
    expect(isLikelyPublicUrl('http://localhost:3000')).toBe(false);
    expect(isLikelyPublicUrl('http://192.168.1.10')).toBe(false);
    expect(isLikelyPublicUrl('http://10.0.0.5')).toBe(false);
  });
});
