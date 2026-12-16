import { describe, expect, it } from 'vitest';
import { detectStartAuditIntent } from '../controllers/assistantController.js';

describe('BIX "audit <url>" goes to a real audit, not a chat reply', () => {
  it.each([
    ['audit aivis.biz', 'aivis.biz'],
    ['Audit https://aivis.biz', 'https://aivis.biz'],
    ['can you audit aivis.biz?', 'aivis.biz'],
    ['please run an audit on aivis.biz/pricing', 'aivis.biz/pricing'],
    ['scan example.com', 'example.com'],
  ])('%s', (msg, url) => {
    expect(detectStartAuditIntent(msg)).toEqual({ url });
  });

  it.each([
    'schedule audit for a.com, b.com',
    'audit a.com and b.com',
    'audit files for aivis.biz',
    'fetch robots.txt for aivis.biz',
    'is my audit of aivis.biz done?',
    'what is the status of the aivis.biz scan',
    'test citations for best ai seo tool',
    'how do audits work',
    'schedule rescan for aivis.biz weekly',
  ])('leaves "%s" to other handlers', (msg) => {
    expect(detectStartAuditIntent(msg)).toBeNull();
  });
});
