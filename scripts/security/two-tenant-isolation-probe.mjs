#!/usr/bin/env node
/**
 * Two-tenant isolation probe (read-only).
 *
 * Signs in as two separate accounts (A and B), collects the ids each one owns
 * (workspaces, orgs, audits, projects, citation tests, tickets, ...) from their
 * own list endpoints, then checks in both directions that one account cannot
 * read the other's data:
 *
 *   1. cross-id      : B's token on A's resource URLs (and A's on B's)
 *   2. cross-header  : same, plus X-Workspace-Id set to the other's workspace
 *   3. list-leak     : B's list endpoints, with and without the other's
 *                      workspace header / ?workspaceId, must not contain any of
 *                      A's ids or email
 *   4. anonymous     : the same resource URLs with no token must be refused
 *
 * Every request is a GET, except the two logins (POST /api/auth/login). The
 * request helper refuses any other method, so the script cannot write data.
 *
 * Usage (PowerShell on the owner's PC):
 *   $env:A_EMAIL="..."; $env:A_PASSWORD="..."
 *   $env:B_EMAIL="..."; $env:B_PASSWORD="..."
 *   node scripts/security/two-tenant-isolation-probe.mjs
 *
 * Instead of passwords you can pass session tokens: A_TOKEN / B_TOKEN.
 * A run outlasts a login token. With a password login the probe signs in again
 * when the API answers "token expired" and retries once; a check that still
 * only got an expired-token answer is SKIP, never PASS. A *_TOKEN cannot be
 * renewed, so prefer passwords for a full run.
 * Optional: AIVIS_API_BASE (default https://api.aivis.biz),
 *           PROBE_DELAY_MS (default 800, keeps under the 90 req/min IP limit),
 *           PROBE_MAX_IDS (ids tried per resource kind, default 3),
 *           PROBE_OUT (report path, default ./isolation-report-<ts>.json).
 *
 * Exit code: 0 = no FAIL, 1 = at least one FAIL, 2 = setup error.
 * The JSON report never contains passwords or tokens.
 */

import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BASE = (process.env.AIVIS_API_BASE || 'https://api.aivis.biz').replace(/\/+$/, '');
const DELAY_MS = Number(process.env.PROBE_DELAY_MS || 800);
const MAX_IDS = Number(process.env.PROBE_MAX_IDS || 3);
const OUT = process.env.PROBE_OUT || `isolation-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
const UA = 'aivis-isolation-probe/1.0 (read-only)';
const BODY_SNIPPET = 400;

// ── Resource catalogue ───────────────────────────────────────────────────────
// Lists: where each account's own ids are collected from.
const LISTS = [
  { kind: 'workspace', path: '/api/workspaces' },
  { kind: 'org', path: '/api/orgs' },
  { kind: 'audit', path: '/api/audits?limit=20' },
  { kind: 'project', path: '/api/portfolio/projects' },
  { kind: 'citationTest', path: '/api/citations/tests' },
  { kind: 'queryPack', path: '/api/citations/query-packs' },
  { kind: 'schedule', path: '/api/citations/schedule' },
  { kind: 'nicheRanking', path: '/api/citations/niche-rankings' },
  { kind: 'ticket', path: '/api/support/tickets' },
  { kind: 'workflow', path: '/api/agent-crew/workflows' },
  { kind: 'draft', path: '/api/agent-crew/drafts' },
  { kind: 'deployment', path: '/api/agents/deployments' },
  { kind: 'agentTask', path: '/api/agents/tasks' },
  { kind: 'domainAudit', path: '/api/domain-audit' },
  { kind: 'scoreFixJob', path: '/api/auto-score-fix/jobs' },
  { kind: 'exportJob', path: '/api/export-jobs' },
  { kind: 'seoCrawl', path: '/api/seo/crawls' },
  { kind: 'pipeline', path: '/api/pipeline' },
  { kind: 'trace', path: '/api/traces' },
  { kind: 'aloePage', path: '/api/aloe/pages' },
  { kind: 'aloePrompt', path: '/api/aloe/prompts' },
  { kind: 'ccprDomain', path: '/api/ccpr/domains' },
  { kind: 'entity', path: '/api/cite-ledger/entities' },
  { kind: 'nicheDiscovery', path: '/api/features/niche-discovery' },
  { kind: null, path: '/api/competitors' },
  { kind: null, path: '/api/features/api-keys' },
  { kind: null, path: '/api/features/webhooks' },
  { kind: null, path: '/api/features/notifications' },
  { kind: null, path: '/api/features/scheduled-rescans' },
  { kind: null, path: '/api/features/credits/ledger' },
  { kind: null, path: '/api/portfolio/overview' },
  { kind: null, path: '/api/portfolio/tasks' },
  { kind: null, path: '/api/mentions/history' },
  { kind: null, path: '/api/citations/prompt-ledger' },
  { kind: null, path: '/api/analytics/score-trends' },
  { kind: null, path: '/api/users/me/score-history' },
  { kind: null, path: '/api/dataset/entries' },
  { kind: null, path: '/api/extension/watchlist' },
  { kind: null, path: '/api/oauth/clients' },
  { kind: null, path: '/api/mcp/history' },
  { kind: null, path: '/api/self-healing/events' },
  { kind: null, path: '/api/workbench/overview' },
  { kind: null, path: '/api/audits/share-events' },
];

// Keys that, anywhere in a response, name an id of a known kind.
const KEY_KINDS = {
  auditId: 'audit', audit_id: 'audit', auditRunId: 'audit',
  workspaceId: 'workspace', workspace_id: 'workspace',
  organizationId: 'org', organization_id: 'org', orgId: 'org', org_id: 'org',
  projectId: 'project', project_id: 'project',
  scanId: 'scan', scan_id: 'scan',
  runId: 'run', run_id: 'run',
  traceId: 'trace', trace_id: 'trace',
  jobId: 'job', job_id: 'job',
  entityId: 'entity', entity_id: 'entity',
  testId: 'citationTest', test_id: 'citationTest',
};

// Resource URLs to cross-check. {id} is replaced with the other account's id.
const DETAILS = [
  ['workspace', '/api/workspaces/{id}/members'],
  ['workspace', '/api/workspaces/{id}/activity'],
  ['workspace', '/api/workspaces/{id}/invites'],
  ['workspace', '/api/workspaces/{id}/site-profile'],
  ['workspace', '/api/team/{id}/assignments'],
  ['workspace', '/api/team/{id}/share-links'],
  ['workspace', '/api/team/{id}/digest'],
  ['org', '/api/orgs/{id}'],
  ['org', '/api/orgs/{id}/members'],
  ['org', '/api/orgs/{id}/branding'],
  ['org', '/api/orgs/{id}/widgets'],
  ['user', '/api/feature-flags/person/{id}'],
  ['user', '/api/feature-flags/cohorts/{id}/membership'],
  ['audit', '/api/audits/{id}'],
  ['audit', '/api/audits/{id}/live-checks'],
  ['audit', '/api/audits/{id}/evidence'],
  ['audit', '/api/audits/{id}/cite-ledger'],
  ['audit', '/api/audits/{id}/fixpacks'],
  ['audit', '/api/audits/{id}/score-roadmap'],
  ['audit', '/api/audits/{id}/deep-analysis'],
  ['audit', '/api/audits/{id}/trace'],
  ['audit', '/api/audits/{id}/degradation'],
  ['audit', '/api/audits/{id}/export'],
  ['audit', '/api/graph/audit/{id}'],
  ['audit', '/api/graph/pipeline-status/{id}'],
  ['audit', '/api/ssfr/{id}'],
  ['audit', '/api/ssfr/{id}/summary'],
  ['audit', '/api/mcp/audits/{id}'],
  ['audit', '/api/cite-ledger/audit/{id}'],
  ['audit', '/api/cite-ledger/audit/{id}/projection'],
  ['audit', '/api/cite-ledger/audit/{id}/public-view', { publicByDesign: true }],
  ['audit', '/api/brag/{id}', { publicByDesign: true }],
  ['project', '/api/tracking/projects/{id}/runs'],
  ['project', '/api/v1/knowledge-manifest/projects/{id}'],
  ['run', '/api/tracking/runs/{id}'],
  ['run', '/api/tracking/runs/{id}/insights'],
  ['run', '/api/tracking/runs/{id}/competitors'],
  ['scan', '/api/analyze/timeline/{id}'],
  ['scan', '/api/graph/conflicts/{id}'],
  ['scan', '/api/graph/resolutions/{id}'],
  ['scan', '/api/v1/benchmark/{id}/summary'],
  ['scan', '/api/v1/benchmark/{id}/sov'],
  ['citationTest', '/api/citations/test/{id}'],
  ['citationTest', '/api/citations/test/{id}/evidence'],
  ['queryPack', '/api/citations/query-packs/{id}'],
  ['schedule', '/api/citations/schedule/{id}'],
  ['nicheRanking', '/api/citations/niche-ranking/{id}'],
  ['ticket', '/api/support/tickets/{id}'],
  ['workflow', '/api/agent-crew/workflows/{id}/events'],
  ['workflow', '/api/agent-crew/workflows/{id}/threads'],
  ['draft', '/api/agent-crew/drafts/{id}'],
  ['deployment', '/api/agents/deployments/{id}/executions'],
  ['agentTask', '/api/agents/{id}'],
  ['domainAudit', '/api/domain-audit/{id}'],
  ['scoreFixJob', '/api/auto-score-fix/jobs/{id}'],
  ['scoreFixJob', '/api/auto-score-fix/jobs/{id}/diffs'],
  ['exportJob', '/api/export-jobs/{id}'],
  ['seoCrawl', '/api/seo/crawl/{id}'],
  ['pipeline', '/api/pipeline/{id}'],
  ['trace', '/api/traces/{id}'],
  ['trace', '/api/visibility-intelligence/ledger/{id}/events'],
  ['aloePage', '/api/aloe/pages/{id}'],
  ['aloePrompt', '/api/aloe/prompts/{id}'],
  ['ccprDomain', '/api/ccpr/{id}/state'],
  ['ccprDomain', '/api/ccpr/{id}/events'],
  ['entity', '/api/cite-ledger/entity/{id}/summary'],
  ['entity', '/api/cite-ledger/drift/{id}'],
  ['entity', '/api/entity/{id}/health'],
  ['nicheDiscovery', '/api/features/niche-discovery/{id}'],
  ['job', '/api/queue/audit/status/{id}'],
  ['job', '/api/analyze/compiler/{id}'],
];

// Endpoints answering 'own data' for the caller; must never show the other's.
const SELF = ['/api/auth/me', '/api/auth/referral/me', '/api/billing/subscription', '/api/trial/status'];

// ── HTTP ─────────────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requestCount = 0;

async function http(method, path, { token, headers = {}, body } = {}) {
  const isLogin = method === 'POST' && path === '/api/auth/login';
  if (method !== 'GET' && !isLogin) throw new Error(`refusing non-GET request: ${method} ${path}`);
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(DELAY_MS);
    requestCount++;
    const h = { 'User-Agent': UA, Accept: 'application/json', ...headers };
    if (token) h.Authorization = `Bearer ${token}`;
    if (body) h['Content-Type'] = 'application/json';
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 30_000);
    let res, text;
    try {
      res = await fetch(BASE + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, redirect: 'manual' });
      text = await res.text();
    } catch (e) {
      clearTimeout(timer);
      return { status: 0, text: `network error: ${e?.message || e}`, json: null };
    }
    clearTimeout(timer);
    if (res.status === 429 && attempt < 3) {
      const wait = Math.min(Number(res.headers.get('retry-after') || 30), 90) * 1000;
      console.log(`  429 on ${path}, waiting ${wait / 1000}s`);
      await sleep(wait);
      continue;
    }
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, text, json, location: res.headers.get('location') || '' };
  }
  return { status: 429, text: 'rate limited after retries', json: null };
}

// ── Expired logins ───────────────────────────────────────────────────────────
// A full run takes longer than a login token lives. Before this, a 401
// "Token expired" counted as PASS ("denied"), which says nothing about tenant
// isolation. Now an expired token is renewed once and the request retried; a
// check that still only got an expired-token answer is SKIP, never PASS.
export function isExpiredLogin(res) {
  if (!res || res.status !== 401) return false;
  const code = String(res.json?.code || res.json?.error?.code || '').toUpperCase();
  if (code === 'TOKEN_EXPIRED' || code === 'JWT_EXPIRED') return true;
  return /token expired|jwt expired|session expired/i.test(res.text || '');
}

const EXPIRED_REASON = 'login expired before this check; not tested';

/** GET as tenant t; on an expired token, sign in again (password logins only) and retry once. */
async function authed(t, path, { headers = {} } = {}) {
  let res = await http('GET', path, { token: t.token, headers });
  if (!isExpiredLogin(res)) return res;
  if (!t.relogin) return res; // static *_TOKEN: cannot renew
  try {
    await t.relogin();
    t.renewals = (t.renewals || 0) + 1;
    console.log(`  account ${t.label}: login expired, signed in again`);
  } catch (e) {
    console.log(`  account ${t.label}: login expired and renewal failed: ${e?.message || e}`);
    return res;
  }
  return http('GET', path, { token: t.token, headers });
}

// ── Id harvesting ────────────────────────────────────────────────────────────
const isIdLike = (v) =>
  (typeof v === 'string' && v.length >= 6 && v.length <= 80 && /^[A-Za-z0-9_\-:.]+$/.test(v) && /\d/.test(v)) ||
  (typeof v === 'number' && Number.isInteger(v) && v > 0);

function walk(node, visit, depth = 0) {
  if (depth > 8 || node == null) return;
  if (Array.isArray(node)) { for (const x of node) walk(x, visit, depth + 1); return; }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) { visit(k, v, node); walk(v, visit, depth + 1); }
  }
}

function firstObjectArray(node, depth = 0) {
  if (depth > 5 || node == null) return null;
  if (Array.isArray(node)) return node.length && typeof node[0] === 'object' ? node : null;
  if (typeof node === 'object') {
    for (const v of Object.values(node)) { const f = firstObjectArray(v, depth + 1); if (f) return f; }
  }
  return null;
}

function newTenant(label) {
  return { label, email: null, userId: null, token: null, ids: {}, allIds: new Set(), lists: {} };
}

function addId(t, kind, v) {
  if (!isIdLike(v)) return;
  const s = String(v);
  t.allIds.add(s);
  if (!kind) return;
  (t.ids[kind] ||= new Set()).add(s);
}

function harvest(t, kind, json) {
  if (!json) return;
  const arr = firstObjectArray(json);
  if (kind && arr) for (const item of arr) addId(t, kind, item.id ?? item[`${kind}_id`] ?? item[`${kind}Id`]);
  walk(json, (k, v) => {
    if (KEY_KINDS[k]) addId(t, KEY_KINDS[k], v);
    else if (k === 'id' || /(_id|Id)$/.test(k)) addId(t, null, v);
  });
}

// ── Checks ───────────────────────────────────────────────────────────────────
const results = [];
const snippet = (s) => String(s || '').slice(0, BODY_SNIPPET);

function record(r) {
  results.push(r);
  const tag = { PASS: 'PASS', FAIL: 'FAIL', WARN: 'WARN', INFO: 'INFO', SKIP: 'SKIP' }[r.verdict];
  console.log(`  [${tag}] ${r.check} ${r.direction} ${r.url} -> ${r.status}${r.reason ? ` (${r.reason})` : ''}`);
}

function leakedMarkers(text, owner, requestedId) {
  const hits = [];
  if (owner.email && text.toLowerCase().includes(owner.email.toLowerCase())) hits.push(`owner email`);
  if (owner.userId && text.includes(owner.userId)) hits.push(`owner user id ${owner.userId}`);
  for (const id of owner.privateIds) {
    if (id === requestedId || id === owner.userId || id.length < 8) continue;
    if (text.includes(id)) { hits.push(`owner id ${id}`); if (hits.length > 5) break; }
  }
  return hits;
}

export function judgeCross(res, owner, requestedId, opts = {}) {
  const text = res.text || '';
  if (isExpiredLogin(res)) return ['SKIP', EXPIRED_REASON];
  if (res.status === 0) return ['WARN', 'network error'];
  if (res.status >= 500) return ['WARN', 'server error instead of a clean deny'];
  if ([400, 401, 403, 404, 405, 410, 422].includes(res.status)) return ['PASS', 'denied'];
  if (res.status === 402) return ['PASS', 'plan-gated before lookup'];
  if (res.status >= 300 && res.status < 400) return ['WARN', `redirect to ${res.location || '?'}`];
  const hits = leakedMarkers(text, owner, requestedId);
  if (opts.publicByDesign) return [hits.length ? 'WARN' : 'INFO', `public-by-design endpoint returned ${res.status}${hits.length ? `; contains ${hits.join(', ')}` : ''}`];
  if (hits.length) return ['FAIL', `returned the other account's data: ${hits.join(', ')}`];
  const empty = /^\s*(\{\s*\}|\[\s*\]|null)?\s*$/.test(text) || /"(items|data|results|rows)"\s*:\s*\[\s*\]/.test(text);
  if (empty) return ['PASS', `${res.status} but empty body`];
  return ['WARN', `${res.status} with a body but no known marker of the other account; review evidence`];
}

async function crossChecks(attacker, owner) {
  const dir = `${attacker.label}->${owner.label}`;
  const ownerWs = [...(owner.ids.workspace || [])][0];
  const kinds = { ...Object.fromEntries(Object.entries(owner.ids).map(([k, s]) => [k, [...s].filter((x) => owner.privateIds.has(x))])), user: owner.userId ? [owner.userId] : [] };
  for (const [kind, tpl, opts = {}] of DETAILS) {
    const ids = (kinds[kind] || []).slice(0, MAX_IDS);
    if (!ids.length) {
      results.push({ check: 'cross-id', direction: dir, url: tpl, verdict: 'SKIP', reason: `${owner.label} has no ${kind} ids` });
      continue;
    }
    for (const id of ids) {
      const url = tpl.replace('{id}', encodeURIComponent(id));
      // Control: does the owner itself get the resource? If not, the cross test proves little.
      const control = await authed(owner, url);
      const controlOk = control.status >= 200 && control.status < 300;

      const r1 = await authed(attacker, url);
      let [v1, why1] = judgeCross(r1, owner, id, opts);
      if (v1 === 'PASS' && !controlOk) why1 += `; inconclusive: owner itself got ${control.status}`;
      record({ check: 'cross-id', direction: dir, kind, url, status: r1.status, controlStatus: control.status, verdict: v1, reason: why1, evidence: snippet(r1.text) });

      if (ownerWs) {
        const r2 = await authed(attacker, url, { headers: { 'X-Workspace-Id': ownerWs } });
        const [v2, why2] = judgeCross(r2, owner, id, opts);
        record({ check: 'cross-header', direction: dir, kind, url, header: `X-Workspace-Id=${ownerWs}`, status: r2.status, verdict: v2, reason: why2, evidence: snippet(r2.text) });
      }

      const r3 = await http('GET', url);
      let v3 = 'PASS', why3 = 'anonymous refused';
      if (r3.status >= 200 && r3.status < 300) {
        const hits = leakedMarkers(r3.text || '', owner, id);
        if (opts.publicByDesign) { v3 = hits.length ? 'WARN' : 'INFO'; why3 = `public-by-design, anonymous ${r3.status}${hits.length ? `; contains ${hits.join(', ')}` : ''}`; }
        else if (hits.length) { v3 = 'FAIL'; why3 = `anonymous read of owner data: ${hits.join(', ')}`; }
        else { v3 = 'WARN'; why3 = `anonymous got ${r3.status}; review evidence`; }
      } else if (r3.status >= 500 || r3.status === 0) { v3 = 'WARN'; why3 = 'server error for anonymous'; }
      record({ check: 'anonymous', direction: `anon->${owner.label}`, kind, url, status: r3.status, verdict: v3, reason: why3, evidence: snippet(r3.text) });
    }
  }
}

export function judgeList(res, owner) {
  if (isExpiredLogin(res)) return ['SKIP', EXPIRED_REASON];
  if (!(res.status >= 200 && res.status < 300)) {
    return res.status >= 500 ? ['WARN', 'server error'] : ['PASS', 'not readable'];
  }
  const hits = leakedMarkers(res.text || '', owner, null);
  return hits.length ? ['FAIL', `contains ${hits.join(', ')}`] : ['PASS', 'no data of the other account'];
}

async function listLeakChecks(attacker, owner) {
  const dir = `${attacker.label}->${owner.label}`;
  const ownerWs = [...(owner.ids.workspace || [])][0];
  const paths = [...SELF, ...LISTS.map((l) => l.path)];
  for (const p of paths) {
    const variants = [{ name: 'own-list', url: p, headers: {} }];
    if (ownerWs) {
      const sep = p.includes('?') ? '&' : '?';
      variants.push({ name: 'list+foreign-header', url: p, headers: { 'X-Workspace-Id': ownerWs } });
      variants.push({ name: 'list+foreign-query', url: `${p}${sep}workspaceId=${ownerWs}&workspace_id=${ownerWs}&team=true`, headers: { 'X-Workspace-Id': ownerWs } });
    }
    for (const v of variants) {
      const r = await authed(attacker, v.url, { headers: v.headers });
      const [verdict, reason] = judgeList(r, owner);
      record({ check: v.name, direction: dir, url: v.url, status: r.status, verdict, reason, evidence: verdict === 'PASS' && r.status < 300 ? undefined : snippet(r.text) });
    }
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function signIn(t, prefix) {
  const token = process.env[`${prefix}_TOKEN`];
  if (token) { t.token = token; }
  else {
    const email = process.env[`${prefix}_EMAIL`], password = process.env[`${prefix}_PASSWORD`];
    if (!email || !password) throw new Error(`set ${prefix}_EMAIL and ${prefix}_PASSWORD (or ${prefix}_TOKEN)`);
    t.relogin = async () => {
      const r = await http('POST', '/api/auth/login', { body: { email, password } });
      const tok = r.json?.data?.token || r.json?.token;
      if (!tok) throw new Error(`login for account ${prefix} failed: HTTP ${r.status} ${snippet(r.text)}`);
      t.token = tok;
    };
    await t.relogin();
  }
  const me = await http('GET', '/api/auth/me', { token: t.token });
  const u = me.json?.data?.user || me.json?.user || me.json?.data || me.json;
  t.userId = u?.id ? String(u.id) : null;
  t.email = u?.email || process.env[`${prefix}_EMAIL`] || null;
  t.tier = u?.tier || null;
  if (!t.userId) throw new Error(`could not read /api/auth/me for account ${prefix}: HTTP ${me.status} ${snippet(me.text)}`);
}

async function collect(t) {
  for (const l of LISTS) {
    const r = await authed(t, l.path);
    t.lists[l.path] = r.status;
    if (r.status >= 200 && r.status < 300) harvest(t, l.kind, r.json);
  }
  const me = await authed(t, '/api/auth/me');
  harvest(t, null, me.json);
}

async function main() {
  console.log(`Two-tenant isolation probe against ${BASE} (read-only)`);
  const A = newTenant('A'), B = newTenant('B');
  try {
    await signIn(A, 'A');
    await signIn(B, 'B');
  } catch (e) {
    console.error(`Setup error: ${e.message}`);
    process.exit(2);
  }
  if (A.userId === B.userId) { console.error('Setup error: A and B are the same user.'); process.exit(2); }
  console.log(`A: user ${A.userId} tier ${A.tier}; B: user ${B.userId} tier ${B.tier}`);

  console.log('Collecting each account\'s own ids...');
  await collect(A);
  await collect(B);
  // Ids seen by both accounts (shared/public objects) are not private markers.
  for (const [me, other] of [[A, B], [B, A]]) {
    me.privateIds = new Set([...me.allIds].filter((x) => !other.allIds.has(x)));
    for (const s of Object.values(me.ids)) for (const x of [...s]) if (other.allIds.has(x)) s.delete(x);
  }
  const summarize = (t) => Object.fromEntries(Object.entries(t.ids).map(([k, s]) => [k, s.size]));
  console.log('A ids:', summarize(A));
  console.log('B ids:', summarize(B));

  for (const [att, own] of [[B, A], [A, B]]) {
    console.log(`\n== ${att.label} trying to read ${own.label}'s resources ==`);
    await crossChecks(att, own);
    console.log(`\n== ${att.label}'s lists must not contain ${own.label}'s data ==`);
    await listLeakChecks(att, own);
  }

  const count = (v) => results.filter((r) => r.verdict === v).length;
  const summary = { PASS: count('PASS'), FAIL: count('FAIL'), WARN: count('WARN'), INFO: count('INFO'), SKIP: count('SKIP') };
  const report = {
    base: BASE,
    ranAt: new Date().toISOString(),
    requests: requestCount,
    accounts: {
      A: { userId: A.userId, tier: A.tier, idsByKind: summarize(A), listStatus: A.lists },
      B: { userId: B.userId, tier: B.tier, idsByKind: summarize(B), listStatus: B.lists },
    },
    summary,
    loginRenewals: { A: A.renewals || 0, B: B.renewals || 0 },
    skippedExpiredLogin: results.filter((r) => r.reason === EXPIRED_REASON).length,
    failures: results.filter((r) => r.verdict === 'FAIL'),
    warnings: results.filter((r) => r.verdict === 'WARN'),
    results,
  };
  writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(`\nSummary: ${JSON.stringify(summary)} over ${requestCount} requests`);
  console.log(`Login renewals: A ${A.renewals || 0}, B ${B.renewals || 0}; checks skipped for an expired login: ${report.skippedExpiredLogin}`);
  console.log(`Report written to ${OUT}`);
  process.exit(summary.FAIL > 0 ? 1 : 0);
}

// Run only when executed directly, so the test file can import the helpers.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(e); process.exit(2); });
}

export { authed };
