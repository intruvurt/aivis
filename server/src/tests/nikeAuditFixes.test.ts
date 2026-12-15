import { afterEach, describe, expect, it, vi } from 'vitest';
import { headingsEvidence } from '../services/audit/evidenceLedger.js';
import { fetchSameSiteFollow, fetchSitemap } from '../services/scraper.js';
import { stripBrandDomainArtifacts } from '../services/answerPresenceService.js';

describe('stripBrandDomainArtifacts', () => {
  it('removes domain leftovers from brand names', () => {
    expect(stripBrandDomainArtifacts('Nike com', 'nike.com')).toBe('Nike');
    expect(stripBrandDomainArtifacts('Acme.com', 'acme.com')).toBe('Acme');
    expect(stripBrandDomainArtifacts('www.Acme.io', 'acme.io')).toBe('Acme');
  });

  it('keeps real names that only look like TLDs', () => {
    expect(stripBrandDomainArtifacts('Comcast', 'comcast.com')).toBe('Comcast');
    expect(stripBrandDomainArtifacts('Nike', 'nike.com')).toBe('Nike');
    expect(stripBrandDomainArtifacts('co', 'co.com')).toBe('co');
  });
});

function redirect(location: string, status = 301): Response {
  return new Response(null, { status, headers: { location } });
}

describe('fetchSameSiteFollow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows an apex to www redirect on the same site', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://www.nike.com/robots.txt'))
      .mockResolvedValueOnce(new Response('User-agent: *', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSameSiteFollow('https://nike.com/robots.txt', {});
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('https://www.nike.com/robots.txt');
  });

  it('does not follow a redirect to another site', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(redirect('https://evil.example/robots.txt'));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSameSiteFollow('https://nike.com/robots.txt', {});
    expect(res.status).toBe(301);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not follow a redirect to a private address', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(redirect('http://127.0.0.1/robots.txt'));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSameSiteFollow('https://nike.com/robots.txt', {});
    expect(res.status).toBe(301);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('fetchSitemap reads robots.txt Sitemap: lines', () => {
  afterEach(() => vi.unstubAllGlobals());
  const index = '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://www.nike.com/a.xml</loc></sitemap><sitemap><loc>https://www.nike.com/b.xml</loc></sitemap></sitemapindex>';

  it('falls back to a declared sitemap when /sitemap.xml is a 404', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://nike.com/sitemap.xml') return redirect('https://www.nike.com/sitemap.xml');
      if (url === 'https://www.nike.com/sitemap.xml') return new Response('<!DOCTYPE html><html>not found</html>', { status: 404 });
      if (url === 'https://www.nike.com/sitemap-v2-pdp-index.xml') return new Response(index, { status: 200 });
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchSitemap('https://nike.com', ['https://www.nike.com/sitemap-v2-pdp-index.xml']);
    expect(r.present).toBe(true);
    expect(r.source).toBe('robots_directive');
    expect(r.isIndex).toBe(true);
    expect(r.indexCount).toBe(2);
  });

  it('ignores declared sitemaps on other sites and HTML soft-404s', async () => {
    const fetchMock = vi.fn(async () => new Response('<html>home</html>', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchSitemap('https://nike.com', ['https://evil.example/sitemap.xml']);
    expect(r.present).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('fetchSitemap picks the most useful declared sitemap', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('prefers an index, then the freshest, and reports its real URL', async () => {
    const help = '<urlset><url><loc>https://www.nike.com/help/a</loc><lastmod>2019-02-06</lastmod></url></urlset>';
    const idx = '<sitemapindex><sitemap><loc>https://www.nike.com/p1.xml</loc><lastmod>2026-12-14</lastmod></sitemap></sitemapindex>';
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.endsWith('/sitemap-us-help.xml')) return new Response(help, { status: 200 });
      if (url.endsWith('/sitemap-v2-pdp-index.xml')) return new Response(idx, { status: 200 });
      return new Response('', { status: 404 });
    }));
    const r = await fetchSitemap('https://www.nike.com', ['https://www.nike.com/sitemap-us-help.xml', 'https://www.nike.com/sitemap-v2-pdp-index.xml']);
    expect(r.url).toBe('https://www.nike.com/sitemap-v2-pdp-index.xml');
    expect(r.freshestMod).toBe('2026-12-14');
    expect(r.declaredCount).toBe(2);
  });
});

describe('fetchSitemap follows a sitemap index into its children', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('counts URLs and freshness from same-site child sitemaps only', async () => {
    const idx = '<sitemapindex><sitemap><loc>https://www.nike.com/lp-1.xml</loc></sitemap><sitemap><loc>https://evil-nike.com/x.xml</loc></sitemap><sitemap><loc>https://www.nike.com/lp-2.xml</loc></sitemap></sitemapindex>';
    const child = (d: string) => `<urlset><url><loc>https://www.nike.com/a</loc><lastmod>${d}</lastmod></url><url><loc>https://www.nike.com/b</loc></url></urlset>`;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/sitemap-v2-landingpage-index.xml')) return new Response(idx, { status: 200 });
      if (url === 'https://www.nike.com/lp-1.xml') return new Response(child('2026-12-10'), { status: 200 });
      if (url === 'https://www.nike.com/lp-2.xml') return new Response(child('2026-12-13'), { status: 200 });
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchSitemap('https://www.nike.com', ['https://www.nike.com/sitemap-v2-landingpage-index.xml']);
    expect(r.isIndex).toBe(true);
    expect(r.urlCount).toBe(4);
    expect(r.freshestMod).toBe('2026-12-13');
    expect(r.childrenSampled).toBe(2);
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('evil-nike'))).toBe(false);
  });
});

describe('H1 evidence: scored from raw HTML, flagged when the rendered page differs', () => {
  it('scores the raw H1 and warns about the script-injected one', () => {
    const ev = headingsEvidence({ h1: ['GIFTS THAT SHINE', 'NikeAI'], h2: ['x'], h3: [], h1Raw: ['GIFTS THAT SHINE'], h1Rendered: ['GIFTS THAT SHINE', 'NikeAI'] });
    const v = ev.value as Record<string, unknown>;
    expect(v.h1).toEqual(['GIFTS THAT SHINE']);
    expect(v.h1_source).toBe('raw_html');
    expect(v.h1_rendered_differs).toBe(true);
    expect(ev.notes.join(' ')).toContain('after JavaScript runs the page shows 2 H1');
  });

  it('falls back to the selected capture and adds no warning when only one capture exists', () => {
    const ev = headingsEvidence({ h1: ['A', 'B'], h2: [], h3: [] });
    const v = ev.value as Record<string, unknown>;
    expect(v.h1).toEqual(['A', 'B']);
    expect(v.h1_rendered_differs).toBe(false);
    expect(ev.notes.join(' ')).toContain('Multiple H1 tags (2)');
  });
});
