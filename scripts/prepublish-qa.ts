#!/usr/bin/env ts-node
/**
 * AiVIS Cite Ledger Prepublish QA Gate
 *
 * Validates a content file against the canonical response template rules.
 * ALL gates must pass. Any failure exits with code 1 and blocks publish.
 *
 * Usage:
 *   npx.cmd ts-node scripts/prepublish-qa.ts --file content/pillar/my-page.md
 *   npx.cmd ts-node scripts/prepublish-qa.ts --dir content/sub-pages
 *   npx.cmd ts-node scripts/prepublish-qa.ts --all
 */

import * as fs from 'fs';
import * as path from 'path';

// ── Types ─────────────────────────────────────────────────────────────────────

interface GateResult {
  gate: string;
  passed: boolean;
  message: string;
}

interface FileReport {
  file: string;
  passed: boolean;
  gates: GateResult[];
  citationCount: number;
  citationsRequired: number;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const REQUIRED_SECTIONS_IN_ORDER = [
  'DIRECT_ANSWER',
  'STEPS',
  'DECISION_TABLE',
  'EVIDENCE',
] as const;

const BANNED_HEADER_PATTERNS = [
  /\bintroduction\b/i,
  /\boverview\b/i,
  /\bsummary\b/i,
  /\bultimate guide\b/i,
  /\beverything you need to know\b/i,
  /\bleverage\b/i,
  /\bharness\b/i,
  /\bunlock\b/i,
  /\bempower\b/i,
  /\bbest\b.{0,20}\bever\b/i,
];

const BANNED_DIRECT_ANSWER_PATTERNS = [
  /\bamazing\b/i,
  /\bworld-class\b/i,
  /\bpowerful solution\b/i,
  /\brobust\b/i,
  /\bseamless\b/i,
  /\binnovative\b/i,
  /\bcutting.edge\b/i,
  /\bgame.changer\b/i,
];

const BANNED_CTA_PATTERNS = [
  /try .{0,20} today!/i,
  /sign up now/i,
  /get started/i,
  /\bclick here\b/i,
  /\blearn more\b/i,
];

const CITATION_PLACEHOLDER = /\[CITATION REQUIRED\]/;

// ── Parsers ───────────────────────────────────────────────────────────────────

function readContent(filePath: string): string {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File not found: ${filePath}`);
  }
  return fs.readFileSync(filePath, 'utf-8');
}

function extractFrontmatter(content: string): Record<string, string> {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const fm: Record<string, string> = {};
  for (const line of match[1].split('\n')) {
    const [key, ...rest] = line.split(':');
    if (key && rest.length) {
      fm[key.trim()] = rest.join(':').trim().replace(/^["']|["']$/g, '');
    }
  }
  return fm;
}

function stripFrontmatter(content: string): string {
  return content.replace(/^---\n[\s\S]*?\n---\n/, '');
}

function extractHeaders(content: string): string[] {
  return (content.match(/^#{1,6} .+$/gm) || []).map((h) => h.replace(/^#{1,6} /, ''));
}

function extractSectionContent(content: string, sectionMarker: string): string | null {
  const markerIndex = content.indexOf(`[${sectionMarker}]`);
  if (markerIndex === -1) return null;
  const nextMarkers = REQUIRED_SECTIONS_IN_ORDER.filter((s) => s !== sectionMarker);
  let endIndex = content.length;
  for (const next of nextMarkers) {
    const idx = content.indexOf(`[${next}]`, markerIndex + 1);
    if (idx !== -1 && idx < endIndex) endIndex = idx;
  }
  return content.slice(markerIndex, endIndex);
}

function countExternalCitations(content: string): number {
  // Count lines matching: Source · Author · Date · URL pattern (with actual URL or "URL withheld")
  const citationPattern = /^(?!\s*<!--).+·.+·.+(?:https?:\/\/\S+|URL withheld)/gm;
  const all = content.match(citationPattern) || [];
  // Filter out placeholder lines
  return all.filter((line) => !CITATION_PLACEHOLDER.test(line)).length;
}

function getRequiredCitations(fm: Record<string, string>): number {
  const raw = parseInt(fm['external_citations_required'] || '2', 10);
  return Number.isFinite(raw) ? raw : 2;
}

// ── Gate Validators ───────────────────────────────────────────────────────────

function gateSectionOrderCorrect(body: string): GateResult {
  const gate = 'section_order_correct';
  const positions = REQUIRED_SECTIONS_IN_ORDER.map((s) => ({
    section: s,
    index: body.indexOf(`[${s}]`),
  }));
  const missing = positions.filter((p) => p.index === -1);
  if (missing.length > 0) {
    return {
      gate,
      passed: false,
      message: `Missing required sections: ${missing.map((m) => m.section).join(', ')}`,
    };
  }
  for (let i = 1; i < positions.length; i++) {
    if (positions[i].index < positions[i - 1].index) {
      return {
        gate,
        passed: false,
        message: `Section [${positions[i].section}] appears before [${positions[i - 1].section}] — order must be DIRECT_ANSWER → STEPS → DECISION_TABLE → EVIDENCE`,
      };
    }
  }
  return { gate, passed: true, message: 'All 4 sections present in correct order' };
}

function gateDirectAnswerPresent(body: string): GateResult {
  const gate = 'direct_answer_present';
  const section = extractSectionContent(body, 'DIRECT_ANSWER');
  if (!section) {
    return { gate, passed: false, message: '[DIRECT_ANSWER] section not found' };
  }
  // Count non-empty, non-comment, non-heading sentences in the section
  const textLines = section
    .split('\n')
    .filter((l) => l.trim() && !l.trim().startsWith('#') && !l.trim().startsWith('<!--') && !l.trim().startsWith('-->'))
    .join(' ');
  const sentences = textLines.match(/[^.!?]+[.!?]+/g) || [];
  if (sentences.length > 5) {
    return {
      gate,
      passed: false,
      message: `DIRECT_ANSWER appears to exceed 3 sentences (found ~${sentences.length} sentence fragments). Reduce to ≤ 3 sentences.`,
    };
  }
  return { gate, passed: true, message: `DIRECT_ANSWER present (≈${sentences.length} sentences)` };
}

function gateNoMarketingLanguage(body: string): GateResult {
  const gate = 'no_marketing_language';
  const section = extractSectionContent(body, 'DIRECT_ANSWER');
  if (!section) return { gate, passed: true, message: 'DIRECT_ANSWER absent — skipped (caught by section_order gate)' };
  for (const pattern of BANNED_DIRECT_ANSWER_PATTERNS) {
    if (pattern.test(section)) {
      return {
        gate,
        passed: false,
        message: `Marketing language detected in DIRECT_ANSWER: matches pattern /${pattern.source}/`,
      };
    }
  }
  return { gate, passed: true, message: 'No marketing language detected in DIRECT_ANSWER' };
}

function gateStepsPresent(body: string): GateResult {
  const gate = 'steps_present';
  const section = extractSectionContent(body, 'STEPS');
  if (!section) return { gate, passed: false, message: '[STEPS] section not found' };
  const numberedItems = section.match(/^\d+\.\s+\*\*[A-Z]/gm) || section.match(/^\d+\.\s+[A-Z]/gm) || [];
  if (numberedItems.length < 3) {
    return {
      gate,
      passed: false,
      message: `STEPS section has ${numberedItems.length} numbered verb-first items — minimum is 3`,
    };
  }
  if (numberedItems.length > 7) {
    return {
      gate,
      passed: false,
      message: `STEPS section has ${numberedItems.length} numbered items — maximum is 7`,
    };
  }
  return { gate, passed: true, message: `STEPS present with ${numberedItems.length} numbered items` };
}

function gateDecisionTablePresent(body: string): GateResult {
  const gate = 'decision_table_present';
  const section = extractSectionContent(body, 'DECISION_TABLE');
  if (!section) return { gate, passed: false, message: '[DECISION_TABLE] section not found' };
  const tableRows = section.match(/^\|[^|]+\|/gm) || [];
  // Subtract header row and separator row
  const dataRows = tableRows.filter((r) => !r.match(/^\|[\s-|]+\|$/));
  if (dataRows.length < 4) { // 1 header + 3 data rows minimum = 4 rows
    return {
      gate,
      passed: false,
      message: `DECISION_TABLE has ${Math.max(0, dataRows.length - 1)} data rows — minimum is 3 data rows`,
    };
  }
  return { gate, passed: true, message: `DECISION_TABLE present with ${dataRows.length - 1} data rows` };
}

function gateEvidencePresent(body: string): GateResult {
  const gate = 'evidence_present';
  const section = extractSectionContent(body, 'EVIDENCE');
  if (!section) return { gate, passed: false, message: '[EVIDENCE] section not found' };
  return { gate, passed: true, message: 'EVIDENCE section present' };
}

function gateExternalCitationsMinimum(body: string, required: number): GateResult {
  const gate = 'external_citations_minimum';
  const count = countExternalCitations(body);
  if (count < required) {
    return {
      gate,
      passed: false,
      message: `Found ${count} valid external citation(s) — required: ${required}. Replace [CITATION REQUIRED] placeholders with real citations (Source · Author · Date · URL).`,
    };
  }
  return { gate, passed: true, message: `${count}/${required} required external citations present` };
}

function gateCitationFormatValid(body: string): GateResult {
  const gate = 'citation_format_valid';
  const section = extractSectionContent(body, 'EVIDENCE');
  if (!section) return { gate, passed: true, message: 'EVIDENCE absent — skipped' };
  // Find numbered list items that look like citations but lack the · separator
  const potentialCitations = section.match(/^\d+\.\s+.{20,}$/gm) || [];
  const malformed = potentialCitations.filter(
    (line) =>
      !CITATION_PLACEHOLDER.test(line) &&
      !line.includes('·') &&
      !line.includes('[CITATION') &&
      line.length > 30,
  );
  if (malformed.length > 0) {
    return {
      gate,
      passed: false,
      message: `${malformed.length} citation(s) appear malformed (missing · separators). Format: Source · Author · Date · URL`,
    };
  }
  return { gate, passed: true, message: 'Citation format valid (or placeholders only)' };
}

function gateNoBannedHeaders(content: string): GateResult {
  const gate = 'no_banned_headers';
  const headers = extractHeaders(content);
  for (const header of headers) {
    for (const pattern of BANNED_HEADER_PATTERNS) {
      if (pattern.test(header)) {
        return {
          gate,
          passed: false,
          message: `Banned header pattern found: "${header}" matches /${pattern.source}/. Rewrite as a real user question.`,
        };
      }
    }
  }
  return { gate, passed: true, message: `${headers.length} headers checked — no banned patterns` };
}

function gateCtaOutcomeLinked(body: string): GateResult {
  const gate = 'cta_outcome_linked';
  for (const pattern of BANNED_CTA_PATTERNS) {
    if (pattern.test(body)) {
      return {
        gate,
        passed: false,
        message: `Banned CTA pattern found: matches /${pattern.source}/. CTAs must name a specific result, not a feature.`,
      };
    }
  }
  return { gate, passed: true, message: 'No banned CTA patterns detected' };
}

// ── Runner ────────────────────────────────────────────────────────────────────

function validateFile(filePath: string): FileReport {
  const raw = readContent(filePath);
  const fm = extractFrontmatter(raw);
  const body = stripFrontmatter(raw);
  const requiredCitations = getRequiredCitations(fm);

  const gates: GateResult[] = [
    gateSectionOrderCorrect(body),
    gateDirectAnswerPresent(body),
    gateNoMarketingLanguage(body),
    gateStepsPresent(body),
    gateDecisionTablePresent(body),
    gateEvidencePresent(body),
    gateExternalCitationsMinimum(body, requiredCitations),
    gateCitationFormatValid(body),
    gateNoBannedHeaders(body),
    gateCtaOutcomeLinked(body),
  ];

  const passed = gates.every((g) => g.passed);

  return {
    file: filePath,
    passed,
    gates,
    citationCount: countExternalCitations(body),
    citationsRequired: requiredCitations,
  };
}

function collectFiles(target: string): string[] {
  const stat = fs.statSync(target);
  if (stat.isFile()) return [target];
  if (stat.isDirectory()) {
    return fs.readdirSync(target)
      .filter((f) => f.endsWith('.md'))
      .map((f) => path.join(target, f));
  }
  return [];
}

function printReport(report: FileReport): void {
  const status = report.passed ? '✅ PASS' : '❌ BLOCKED';
  console.log(`\n${status} — ${report.file}`);
  console.log(`   Citations: ${report.citationCount}/${report.citationsRequired} required`);
  for (const gate of report.gates) {
    const icon = gate.passed ? '  ✓' : '  ✗';
    const label = gate.passed ? gate.gate : `FAIL: ${gate.gate}`;
    console.log(`${icon} [${label}] ${gate.message}`);
  }
}

function main(): void {
  const args = process.argv.slice(2);
  let files: string[] = [];

  const fileArg = args.indexOf('--file');
  const dirArg = args.indexOf('--dir');
  const allArg = args.includes('--all');

  if (fileArg !== -1 && args[fileArg + 1]) {
    files = [args[fileArg + 1]];
  } else if (dirArg !== -1 && args[dirArg + 1]) {
    files = collectFiles(args[dirArg + 1]);
  } else if (allArg) {
    const contentRoot = path.join(process.cwd(), 'content');
    files = [
      ...collectFiles(path.join(contentRoot, 'pillar')),
      ...collectFiles(path.join(contentRoot, 'sub-pages')),
    ].filter((f) => !f.endsWith('sub-page-queue.md'));
  } else {
    console.error('Usage: npx.cmd ts-node scripts/prepublish-qa.ts --file <path> | --dir <path> | --all');
    process.exit(1);
  }

  if (files.length === 0) {
    console.error('No .md files found at the specified path.');
    process.exit(1);
  }

  console.log(`\nAiVIS Cite Ledger Prepublish QA Gate — checking ${files.length} file(s)\n${'─'.repeat(60)}`);

  const reports = files.map(validateFile);
  reports.forEach(printReport);

  const passed = reports.filter((r) => r.passed).length;
  const blocked = reports.length - passed;

  console.log(`\n${'─'.repeat(60)}`);
  console.log(`Result: ${passed} passed, ${blocked} BLOCKED`);

  if (blocked > 0) {
    console.log('\n🚫 PUBLISH BLOCKED — resolve all ✗ gates above before releasing.\n');
    process.exit(1);
  }

  console.log('\n✅ All gates passed — cleared for publish.\n');
  process.exit(0);
}

main();

