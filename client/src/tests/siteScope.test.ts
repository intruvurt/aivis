import { describe, expect, it } from 'vitest';
import { siteHostOf, siteTargetUrl, urlBelongsToSite, withSiteId } from '../utils/siteScope';

const SITE = '11111111-2222-4333-8444-555555555555';

describe('withSiteId', () => {
  it('adds site_id with the right separator', () => {
    expect(withSiteId('/api/aloe/gaps', SITE)).toBe(`/api/aloe/gaps?site_id=${SITE}`);
    expect(withSiteId('/api/audits?limit=40', SITE)).toBe(`/api/audits?limit=40&site_id=${SITE}`);
  });

  it('leaves the path alone when no site is picked', () => {
    expect(withSiteId('/api/aloe/gaps', null)).toBe('/api/aloe/gaps');
    expect(withSiteId('/api/aloe/gaps', '  ')).toBe('/api/aloe/gaps');
  });
});

describe('urlBelongsToSite', () => {
  it('matches the domain and its subdomains, like the server trigger', () => {
    expect(siteHostOf('https://www.Example.com/a')).toBe('example.com');
    expect(urlBelongsToSite('https://example.com/x', 'example.com')).toBe(true);
    expect(urlBelongsToSite('blog.example.com/post', 'example.com')).toBe(true);
    expect(urlBelongsToSite('https://notexample.com', 'example.com')).toBe(false);
    expect(urlBelongsToSite('https://example.com.evil.io', 'example.com')).toBe(false);
    expect(urlBelongsToSite('', 'example.com')).toBe(false);
  });
});

describe('siteTargetUrl', () => {
  it("uses the last analysed URL only when it is the picked site's", () => {
    expect(siteTargetUrl('shop.com', 'https://shop.com/pricing')).toBe('https://shop.com/pricing');
    expect(siteTargetUrl('shop.com', 'https://other.io/')).toBe('https://shop.com/');
    expect(siteTargetUrl('shop.com', null)).toBe('https://shop.com/');
    expect(siteTargetUrl(null, 'https://other.io/')).toBe('');
  });
});
