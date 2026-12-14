import { describe, expect, it } from 'vitest';
import { parseHtml } from '../services/scraper.js';

const html = `<html><head><title>T</title></head><body>
<noscript><h1>Fallback for non-JS crawlers</h1></noscript>
<main><h1>Rendered hero</h1><h2>Section</h2></main></body></html>`;

describe('parseHtml noscript headings', () => {
  it('ignores <noscript> headings in browser-rendered HTML', () => {
    const d = parseHtml(html, 'https://x.example.com/', { rendered: true });
    expect(d.headings.h1).toEqual(['Rendered hero']);
    expect(d.headings.sequence?.map((h) => h.text)).toEqual(['Rendered hero', 'Section']);
  });

  it('keeps them in raw HTML, which is what non-JS crawlers read', () => {
    const d = parseHtml(html, 'https://x.example.com/');
    expect(d.headings.h1).toEqual(['Fallback for non-JS crawlers', 'Rendered hero']);
  });
});
