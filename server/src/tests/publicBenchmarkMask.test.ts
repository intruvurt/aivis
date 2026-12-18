import { describe, it, expect } from 'vitest';
import { maskPublicDomain } from '../services/publicBenchmarkService.js';

describe('maskPublicDomain', () => {
  it('hides the customer hostname but keeps first letter and TLD', () => {
    expect(maskPublicDomain('www.acme-widgets.com')).toBe('a*****.com');
    expect(maskPublicDomain('shop.example.co.uk')).toBe('s*****.uk');
  });
  it('never returns the original hostname', () => {
    for (const host of ['peerpush.net', 'aivis.biz', 'x.io']) {
      expect(maskPublicDomain(host)).not.toContain(host.split('.')[0].slice(1) || '__');
    }
  });
  it('handles empty input', () => {
    expect(maskPublicDomain('')).toBe('site');
  });
});
