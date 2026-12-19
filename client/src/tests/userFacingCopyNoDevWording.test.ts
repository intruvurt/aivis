import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Files cleaned of developer wording on 18 Dec. Visible text must not mention
// internal endpoints, backend plumbing or payload/shell terms.
const FILES = [
  'views/CrossPageVisibilityForgePage.tsx',
  'views/PricingPage.tsx',
  'views/ALOEGapIntelligencePage.tsx',
  'pages/AboutPage.tsx',
  'pages/PublicReportPage.tsx',
  'components/scan/ResultView.tsx',
  'views/ScoreFixPage.tsx',
  'views/ALOEDashboardPage.tsx',
  'views/EvidenceRegistryPage.tsx',
  'components/SystemStatusTiles.tsx',
];

const BANNED: RegExp[] = [
  /<code>\/api\//,
  /resolve from \/api\//,
  /enforced server-side via/,
  />\s*\/api\/aloe\/gaps\s*</,
  /via \/api\/simulate/,
  /backend-authoritative/i,
  /System Rules \(Authoritative\)/,
  /Feature Access Model/,
  /wired to live backend/i,
  /public (audit )?(shell|payload)/i,
  /backend support queue/i,
  /24\/7 BI&P/,
  /framework"/,
  /Live LLM Tracker/,
  /Redis/,
  /queue worker/i,
  /GitHub App configuration/,
];

describe('user-facing copy has no developer wording', () => {
  for (const file of FILES) {
    it(file, () => {
      const src = readFileSync(resolve(__dirname, '..', file), 'utf8');
      for (const re of BANNED) expect(src).not.toMatch(re);
    });
  }
});

describe('ALOE evidence ledger shows no hard-coded records', () => {
  it('has no fixed EV ids or fixed confidence values', () => {
    const src = readFileSync(resolve(__dirname, '..', 'views/ALOEDashboardPage.tsx'), 'utf8');
    expect(src).not.toMatch(/evId="EV-/);
    expect(src).not.toMatch(/conf="0\.\d+"/);
    expect(src).not.toMatch(/badge="Live"/);
  });
});
