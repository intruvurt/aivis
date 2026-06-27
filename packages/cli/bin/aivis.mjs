#!/usr/bin/env node
/**
 * @aivis/cli — AiVIS Answer Inclusion CLI
 * npx @aivis/cli check --url https://yoursite.com
 * npx @aivis/cli manifest --file aivis.config.json
 * npx @aivis/cli score --url https://yoursite.com
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const API_BASE = process.env.AIVIS_API_URL || 'https://api.aivis.biz';
const API_KEY  = process.env.AIVIS_KEY || process.env.AIVIS_API_KEY || '';

const RESET  = '\x1b[0m';
const BOLD   = '\x1b[1m';
const GREEN  = '\x1b[32m';
const YELLOW = '\x1b[33m';
const RED    = '\x1b[31m';
const CYAN   = '\x1b[36m';
const GREY   = '\x1b[90m';
const DIM    = '\x1b[2m';

function color(c, s) { return `${c}${s}${RESET}`; }
function bold(s)  { return color(BOLD, s); }
function green(s) { return color(GREEN, s); }
function yellow(s){ return color(YELLOW, s); }
function red(s)   { return color(RED, s); }
function cyan(s)  { return color(CYAN, s); }
function grey(s)  { return color(GREY, s); }
function dim(s)   { return color(DIM, s); }

function printLogo() {
  console.log('');
  console.log(bold(cyan('  AiVIS.biz Cite Ledger')) + grey('  — Answer Inclusion CLI v0.1'));
  console.log(grey('  ─────────────────────────────────────────'));
}

function grade(score) {
  if (score >= 85) return green('A');
  if (score >= 70) return yellow('B');
  if (score >= 55) return yellow('C');
  return red('D');
}

function bar(score, max = 100, width = 20) {
  const filled = Math.round((score / max) * width);
  const g = score >= 85 ? GREEN : score >= 70 ? YELLOW : RED;
  return color(g, '█'.repeat(filled)) + grey('░'.repeat(width - filled));
}

async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}),
    ...(options.headers || {}),
  };
  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { error: text }; }
  if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
  return json;
}

// ── check ────────────────────────────────────────────────────────────────────

async function cmdCheck(args) {
  const urlArg = args.find(a => a.startsWith('--url='))?.slice(6)
    || args[args.indexOf('--url') + 1];

  if (!urlArg) {
    console.error(red('  ✗  --url is required'));
    console.log(grey('     Usage: npx @aivis/cli check --url https://yoursite.com'));
    process.exit(1);
  }

  console.log(grey(`  Checking citation readiness for ${urlArg}…`));
  console.log('');

  let result;
  try {
    result = await apiFetch('/api/aloe/quick-check', {
      method: 'POST',
      body: JSON.stringify({ url: urlArg }),
    });
  } catch (err) {
    // Fallback: derive score from manifest endpoint or public audit
    try {
      result = await apiFetch('/api/audits/latest', {
        method: 'POST',
        body: JSON.stringify({ url: urlArg }),
      });
    } catch {
      console.error(red(`  ✗  API error: ${err.message}`));
      if (!API_KEY) console.log(yellow('  ⚠  Set AIVIS_KEY env var for authenticated checks'));
      process.exit(1);
    }
  }

  const score = result?.visibility_score ?? result?.score ?? 0;
  const dims  = result?.category_grades  ?? result?.dimensions ?? [];
  const recs  = result?.recommendations  ?? [];

  console.log(`  ${bold('AiVIS Citation Readiness')}  ${grade(score)}  ${bar(score)}`);
  console.log('');
  console.log(`  ${bold('Overall')}   ${cyan(String(score).padStart(3))}/100`);
  console.log('');

  if (dims.length) {
    console.log(grey('  ─── Dimensions ───────────────────────────────'));
    for (const d of dims) {
      const s = d.score ?? 0;
      const m = d.max   ?? 100;
      const label = (d.label || d.name || '').padEnd(28);
      console.log(`  ${label} ${bar(s, m, 14)}  ${cyan(String(s).padStart(3))}/${m}`);
    }
    console.log('');
  }

  const issues = recs.filter(r => r.priority === 'high' || r.lift_pct >= 10).slice(0, 6);
  if (issues.length) {
    console.log(grey('  ─── Issues ───────────────────────────────────'));
    for (const r of issues) {
      const tag = r.priority === 'high' ? yellow('⚠') : dim('·');
      console.log(`  ${tag}  ${r.title || r.description || ''}`);
    }
    console.log('');
  }

  const lift = result?.estimated_citation_lift
    ?? (issues.reduce((s, r) => s + (r.lift_pct || 0), 0));
  if (lift) {
    console.log(`  ${bold('Estimated citation lift')}  ${green(`+${typeof lift === 'number' ? lift + '%' : lift}`)}`);
    console.log('');
  }

  console.log(grey('  Run a full audit at: ') + cyan(`https://aivis.biz/app/scan`));
  console.log('');
}

// ── manifest ─────────────────────────────────────────────────────────────────

async function cmdManifest(args) {
  const fileArg = args.find(a => a.startsWith('--file='))?.slice(7)
    || args[args.indexOf('--file') + 1];

  const configPath = resolve(process.cwd(), fileArg || 'aivis.config.json');

  if (!existsSync(configPath)) {
    console.error(red(`  ✗  Config file not found: ${configPath}`));
    console.log(grey('     Create aivis.config.json or pass --file path/to/config.json'));
    process.exit(1);
  }

  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  console.log(grey(`  Generating manifest from ${configPath}…`));
  console.log('');

  if (!API_KEY) {
    console.error(red('  ✗  AIVIS_KEY required for manifest generation'));
    console.log(yellow('     Get a free key at: https://aivis.biz/app/settings'));
    process.exit(1);
  }

  const result = await apiFetch('/api/v1/knowledge-manifest', {
    method: 'POST',
    body: JSON.stringify(config),
  });

  const score = result?.readiness?.total ?? 0;
  console.log(`  ${bold('Manifest generated')}   ${grade(score)}  ${bar(score)}`);
  console.log(`  ${bold('Project ID')}    ${cyan(result.project_id)}`);
  console.log(`  ${bold('Readiness')}     ${cyan(String(score))}/100`);
  console.log(`  ${bold('Citation lift')} ${green(result.estimated_citation_lift || '+?%')}`);
  console.log('');

  if (result?.recommendations?.length) {
    console.log(grey('  ─── Top fixes ────────────────────────────────'));
    for (const r of result.recommendations.slice(0, 4)) {
      const tag = r.priority === 'high' ? yellow('⚠') : dim('·');
      console.log(`  ${tag}  ${r.title}`);
    }
    console.log('');
  }

  if (result?.next_steps?.length) {
    console.log(grey('  ─── Next steps ───────────────────────────────'));
    result.next_steps.forEach((s, i) => console.log(`  ${grey(String(i + 1) + '.')} ${s}`));
    console.log('');
  }

  console.log(grey('  Dashboard: ') + cyan('https://aivis.biz/app/answer-sdk'));
  console.log('');
}

// ── score ─────────────────────────────────────────────────────────────────────

async function cmdScore(args) {
  const urlArg = args.find(a => a.startsWith('--url='))?.slice(6)
    || args[args.indexOf('--url') + 1];

  if (!urlArg) {
    console.error(red('  ✗  --url is required'));
    process.exit(1);
  }

  if (!API_KEY) {
    console.error(red('  ✗  AIVIS_KEY required'));
    console.log(yellow('     Get a free key at: https://aivis.biz/app/settings'));
    process.exit(1);
  }

  console.log(grey(`  Queuing audit for ${urlArg}…`));

  const queued = await apiFetch('/api/webmcp/audit', {
    method: 'POST',
    body: JSON.stringify({ url: urlArg }),
    headers: { 'x-aivis-agent': 'true' },
  });

  console.log(`  ${bold('Audit queued')}   ${cyan(queued.audit_id)}`);
  console.log(grey('  Poll status: ') + cyan(`${API_BASE}/api/mcp/async/${queued.audit_id}/status`));
  console.log('');
  console.log(grey('  Full report: ') + cyan(`https://aivis.biz/app/scan`));
  console.log('');
}

// ── help ──────────────────────────────────────────────────────────────────────

function cmdHelp() {
  console.log('');
  console.log(bold('  Commands'));
  console.log('');
  console.log(`  ${cyan('check')}     ${grey('--url <url>')}     Check AI citation readiness (no key needed for public check)`);
  console.log(`  ${cyan('manifest')} ${grey('--file <path>')}   Generate AI asset manifest from aivis.config.json`);
  console.log(`  ${cyan('score')}    ${grey('--url <url>')}     Queue a full CITE LEDGER audit (AIVIS_KEY required)`);
  console.log('');
  console.log(bold('  Environment'));
  console.log('');
  console.log(`  ${cyan('AIVIS_KEY')}         API key from aivis.biz/app/settings`);
  console.log(`  ${cyan('AIVIS_API_URL')}     Override API base (default: https://api.aivis.biz)`);
  console.log('');
  console.log(bold('  Examples'));
  console.log('');
  console.log(`  ${grey('npx @aivis/cli check --url https://yoursite.com')}`);
  console.log(`  ${grey('AIVIS_KEY=avis_xxx npx @aivis/cli manifest --file aivis.config.json')}`);
  console.log(`  ${grey('AIVIS_KEY=avis_xxx npx @aivis/cli score --url https://yoursite.com')}`);
  console.log('');
}

// ── Entry ─────────────────────────────────────────────────────────────────────

const [,, cmd, ...rest] = process.argv;

printLogo();

switch (cmd) {
  case 'check':    await cmdCheck(rest);    break;
  case 'manifest': await cmdManifest(rest); break;
  case 'score':    await cmdScore(rest);    break;
  case 'help':
  case '--help':
  case '-h':       cmdHelp();               break;
  default:
    if (!cmd) { cmdHelp(); break; }
    console.error(red(`  ✗  Unknown command: ${cmd}`));
    cmdHelp();
    process.exit(1);
}
