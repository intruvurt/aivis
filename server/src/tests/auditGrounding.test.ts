import { describe, it, expect } from 'vitest';
import type { SSFREvidenceItem } from '@aivis/shared-types';
import {
  buildGroundedAudit,
  generateGroundedFindings,
  scanForSelfReferences,
  validateGrounding,
  sanitizeNarrative,
  computeEntityClarity,
} from '../services/audit/grounding/index.js';

function ev(key: string, value: unknown, status: SSFREvidenceItem['status'], family: SSFREvidenceItem['family'] = 'source'): SSFREvidenceItem {
  return { family, evidence_key: key, value, source: 'scraper', status, confidence: 1 };
}

// A realistic foreign-target evidence set (NOT aivis.biz).
function foreignEvidence(): SSFREvidenceItem[] {
  return [
    ev('json_ld_schemas', ['WebSite', 'BreadcrumbList'], 'present', 'signal'),
    ev('organization_schema', false, 'missing'),
    ev('same_as_links', [], 'missing'),
    ev('title_tag', 'Acme Widgets, Industrial Supplies', 'present', 'signal'),
    ev('meta_description', '', 'missing', 'signal'),
    ev('robots_txt', true, 'present'),
    ev('ai_crawler_access', { GPTBot: false, ClaudeBot: true, 'Google-Extended': true }, 'partial'),
    ev('llms_txt', false, 'missing'),
    ev('ai_txt', { aiTraining: 'disallow', citationRequired: true }, 'present'),
    ev('content_signals', { search: 'yes', aiInput: 'no', aiTrain: 'no' }, 'present'),
    ev('sitemap', true, 'present', 'signal'),
    ev('word_count', 1240, 'present', 'fact'),
  ];
}

describe('grounded finding generator', () => {
  it('lists a key once even when it is both scored and display-only (appscout.co, 16 Dec 2026)', () => {
    const findings = generateGroundedFindings('https://appscout.co/', [
      ev('robots_txt', true, 'present'),
      ev('cf_markdown_agents', false, 'missing'),
    ]);
    const all = findings.map((f) => f.statement).join('\n');
    const hits = all.split('Cloudflare Markdown for Agents not enabled').length - 1;
    expect(hits).toBe(1);
  });

  it('produces target-specific, value-bearing findings that name the host', () => {
    const findings = generateGroundedFindings('https://acme-widgets.com/', foreignEvidence());
    expect(findings.length).toBeGreaterThan(0);
    const all = findings.map((f) => f.statement).join('\n');
    expect(all).toContain('acme-widgets.com');
    // Real values interpolated, not generic templates:
    expect(all).toContain('Acme Widgets'); // the actual title
    expect(all).toMatch(/JSON-LD type/i);
    expect(all).toMatch(/blocks 1 AI crawler|GPTBot/); // blocked crawler named
  });

  it('reports ai.txt and content-signals state (the previously-missing checks)', () => {
    const { findings, validation } = buildGroundedAudit('https://acme-widgets.com/', foreignEvidence());
    const all = findings.map((f) => f.statement).join('\n');
    expect(all).toMatch(/ai\.txt/i);
    expect(all).toMatch(/content-signals/i);
    expect(validation.checkedFiles.ai_txt).toBe(true);
    expect(validation.checkedFiles.content_signals).toBe(true);
  });

  it('NEVER references AiVIS for a foreign target', () => {
    const { findings, validation } = buildGroundedAudit('https://acme-widgets.com/', foreignEvidence());
    const all = findings.map((f) => f.statement).join(' ').toLowerCase();
    expect(all).not.toContain('aivis');
    expect(all).not.toContain('ryan mason');
    expect(validation.contaminationFlag).toBe(false);
    expect(validation.valid).toBe(true);
  });
});

describe('self-reference guard', () => {
  it('flags AiVIS contamination on a foreign target', () => {
    const res = scanForSelfReferences('https://acme-widgets.com/', [
      'This page is operated by AiVIS Cite Ledger, founded by Ryan Mason.',
    ]);
    expect(res.contaminated).toBe(true);
    expect(res.matchedTokens).toContain('AiVIS Cite Ledger');
  });

  it('allows AiVIS references when the target IS aivis.biz (dogfood)', () => {
    const res = scanForSelfReferences('https://aivis.biz/', ['AiVIS Cite Ledger entity Q140074484']);
    expect(res.isSelfTarget).toBe(true);
    expect(res.contaminated).toBe(false);
  });

  it('sanitizes self tokens for foreign targets only', () => {
    expect(sanitizeNarrative('https://acme-widgets.com/', 'Built by AiVIS Cite Ledger')).not.toMatch(/AiVIS/);
    expect(sanitizeNarrative('https://aivis.biz/', 'Built by AiVIS Cite Ledger')).toMatch(/AiVIS/);
  });
});

describe('deterministic entity clarity', () => {
  it('scores LOW for a bare site with no entity signals (not a constant 100)', () => {
    const bare: SSFREvidenceItem[] = [
      ev('organization_schema', false, 'missing'),
      ev('author_entity', false, 'missing'),
      ev('same_as_links', [], 'missing'),
      ev('json_ld_schemas', [], 'missing', 'signal'),
    ];
    const r = computeEntityClarity('https://bare-site.example/', bare);
    expect(r.score).toBeLessThan(20);
    expect(r.signals.organizationSchema).toBe(false);
    expect(r.statement).toContain('bare-site.example');
  });

  it('scores HIGH for a fully-anchored entity (Org + author + 5 sameAs incl. Wikidata)', () => {
    const anchored: SSFREvidenceItem[] = [
      ev('organization_schema', true, 'present'),
      ev('author_entity', true, 'present'),
      ev('same_as_links', [
        'https://www.wikidata.org/wiki/Q1', 'https://x.com/a', 'https://linkedin.com/company/a',
        'https://github.com/a', 'https://dev.to/a',
      ], 'present'),
      ev('json_ld_schemas', ['Organization', 'WebSite'], 'present', 'signal'),
    ];
    const r = computeEntityClarity('https://anchored.example/', anchored);
    expect(r.score).toBeGreaterThanOrEqual(90);
    expect(r.signals.hasWikidata).toBe(true);
  });

  it('is deterministic (identical evidence → identical score)', () => {
    const e: SSFREvidenceItem[] = [ev('organization_schema', true, 'present'), ev('same_as_links', ['https://x.com/a'], 'present')];
    expect(computeEntityClarity('https://x.example/', e).score).toBe(computeEntityClarity('https://x.example/', e).score);
  });
});

describe('grounding validator', () => {
  it('rejects contaminated narrative as invalid', () => {
    const evidence = foreignEvidence();
    const findings = generateGroundedFindings('https://acme-widgets.com/', evidence);
    const v = validateGrounding('https://acme-widgets.com/', evidence, findings, [
      'AiVIS Cite Ledger scores this page', // injected contamination
    ]);
    expect(v.valid).toBe(false);
    expect(v.contaminationFlag).toBe(true);
  });
});
