// server/src/services/agentCrewService.ts
//
// The Agent Crew execution engine.
// All mutations return typed shapes that the route layer can relay directly.
// No raw tokens are handled here, token management is in publishingCredentialService.ts.

import { getPool } from './postgresql.js';
import {
  callAIProvider,
  SIGNAL_AI1,
  SIGNAL_AI3,
  aiModels,
  normalizeAiProvider,
} from './aiProviders.js';
import { getCiteLedgerForRun } from './citeLedgerService.js';
import { getDecryptedCredential, type SupportedPlatform } from './publishingCredentialService.js';
import httpFetch from '../lib/httpClient.js';
import { RedditSearchError, searchRedditPosts } from './redditSearchClient.js';

// ── Error types ───────────────────────────────────────────────────────────────
export class CrewOwnershipError extends Error {
  constructor(resource: string) {
    super(`[agentCrew] Ownership check failed: ${resource}`);
    this.name = 'CrewOwnershipError';
  }
}

export class CrewComplianceError extends Error {
  public readonly reason: string;
  constructor(reason: string) {
    super(`[agentCrew] Compliance audit rejected draft: ${reason}`);
    this.name = 'CrewComplianceError';
    this.reason = reason;
  }
}

/** A draft is not in the state the requested transition needs (HTTP 409). */
export class CrewStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CrewStateError';
  }
}

/** The request cannot be served as asked (HTTP 400), e.g. no draft content. */
export class CrewInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CrewInputError';
  }
}

// ── DB row types ──────────────────────────────────────────────────────────────
interface WorkflowRow {
  id: string;
  user_id: string;
  workspace_id: string | null;
  name: string;
  pipeline_mode: string;
  topical_clusters: string[];
  schedule_cron: string | null;
  status: string;
  created_at: Date;
  updated_at: Date;
}

interface DiscoveryThreadRow {
  id: string;
  workflow_id: string;
  user_id: string;
  platform: string;
  thread_url: string;
  thread_title: string | null;
  thread_body: string | null;
  comment_count: number;
  score: number;
  discovered_at: Date;
}

interface DraftRow {
  id: string;
  workflow_id: string;
  user_id: string;
  scan_id: string | null;
  discovery_thread_id: string | null;
  brag_ids: string[];
  evidence_snapshot: Record<string, unknown>;
  content: string;
  platform: string;
  status: string;
  auditor_notes: string | null;
  compliance_result: Record<string, unknown> | null;
  published_url: string | null;
  published_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

// ── Ownership helpers ─────────────────────────────────────────────────────────
async function assertWorkflowOwner(workflowId: string, userId: string): Promise<WorkflowRow> {
  const pool = getPool();
  const { rows } = await pool.query<WorkflowRow>(
    `SELECT * FROM crew_workflows WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [workflowId, userId],
  );
  if (!rows[0]) throw new CrewOwnershipError(`crew_workflow/${workflowId}`);
  return rows[0];
}

async function assertDraftOwner(draftId: string, userId: string): Promise<DraftRow> {
  const pool = getPool();
  const { rows } = await pool.query<DraftRow>(
    `SELECT * FROM crew_drafts WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [draftId, userId],
  );
  if (!rows[0]) throw new CrewOwnershipError(`crew_draft/${draftId}`);
  return rows[0];
}

// ── Workflow ─────────────────────────────────────────────────────────────────
export interface CreateWorkflowParams {
  name: string;
  pipelineMode: 'audit' | 'velocity' | 'growth';
  topicalClusters: string[];
  scheduleCron?: string;
}

export async function createWorkflow(
  userId: string,
  workspaceId: string | null,
  params: CreateWorkflowParams,
): Promise<WorkflowRow> {
  const pool = getPool();
  const { rows } = await pool.query<WorkflowRow>(
    `INSERT INTO crew_workflows
       (user_id, workspace_id, name, pipeline_mode, topical_clusters, schedule_cron)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING *`,
    [
      userId,
      workspaceId,
      params.name,
      params.pipelineMode,
      params.topicalClusters,
      params.scheduleCron ?? null,
    ],
  );
  return rows[0];
}

export async function listWorkflows(userId: string): Promise<WorkflowRow[]> {
  const pool = getPool();
  const { rows } = await pool.query<WorkflowRow>(
    `SELECT * FROM crew_workflows WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [userId],
  );
  return rows;
}

export async function listDiscoveryThreads(
  workflowId: string,
  userId: string,
): Promise<Array<DiscoveryThreadRow & { draft_count: number }>> {
  await assertWorkflowOwner(workflowId, userId);
  const { rows } = await getPool().query<DiscoveryThreadRow & { draft_count: number }>(
    `SELECT t.*,
            (SELECT COUNT(*)::int FROM crew_drafts d WHERE d.discovery_thread_id = t.id) AS draft_count
       FROM crew_discovery_threads t
      WHERE t.workflow_id = $1 AND t.user_id = $2
      ORDER BY t.discovered_at DESC
      LIMIT 100`,
    [workflowId, userId],
  );
  return rows;
}

// ── Discovery ─────────────────────────────────────────────────────────────────
export interface DiscoveryRunParams {
  workflowId: string;
  providers: Array<'reddit' | 'x'>;
  keywords: string[];
  minComments: number;
  minAgeHours: number;
}

interface RawThread {
  platform: string;
  url: string;
  title: string;
  body: string;
  commentCount: number;
  score: number;
}

async function fetchRedditThreads(keywords: string[], minComments: number, minAgeHours = 0): Promise<RawThread[]> {
  // Search each keyword phrase on its own. Joining every keyword into one
  // query made Reddit require all words at once, which rarely matched.
  const queries = Array.from(new Set(keywords.map((k) => k.trim()).filter(Boolean))).slice(0, 5);
  const seen = new Set<string>();
  const results: RawThread[] = [];
  let lastError: RedditSearchError | null = null;
  let succeeded = 0;

  for (const q of queries) {
    let posts;
    try {
      posts = await searchRedditPosts(q, { limit: 25, sort: 'relevance', time: 'year' });
      succeeded++;
    } catch (err) {
      if (err instanceof RedditSearchError) {
        console.warn('[agentCrew] Reddit discovery failed:', err.message);
        lastError = err;
        // Credentials or access problems will fail every query the same way.
        if (err.kind !== 'unavailable') break;
        continue;
      }
      throw err;
    }
    for (const post of posts) {
      // Web-search results carry no comment count or post time, so those filters can't apply to them.
      if (!post.from_web_search) {
        if (post.num_comments < minComments) continue;
        if (minAgeHours > 0 && post.created_utc > 0 && Date.now() / 1000 - post.created_utc < minAgeHours * 3600) continue;
      }
      const url = `https://www.reddit.com${post.permalink}`;
      if (seen.has(url)) continue;
      seen.add(url);
      results.push({
        platform: 'reddit',
        url,
        title: post.title.slice(0, 300),
        body: post.selftext.slice(0, 1000),
        commentCount: post.num_comments,
        score: post.score,
      });
    }
  }

  // Report a failed search instead of an empty result, so the page does not
  // say "no threads matched" when Reddit was never actually searched.
  if (succeeded === 0 && lastError) throw lastError;
  return results;
}

/**
 * X discovery needs X API access (developer plan and pricing), which is not configured.
 * Returns no threads; the route reports the provider as unavailable.
 * X discovery and X publishing are separate permission scopes.
 */
async function fetchXThreads(_keywords: string[]): Promise<RawThread[]> {
  return [];
}

export async function runDiscovery(
  userId: string,
  params: DiscoveryRunParams,
): Promise<DiscoveryThreadRow[]> {
  const pool = getPool();
  await assertWorkflowOwner(params.workflowId, userId);

  const raw: RawThread[] = [];

  const fetchers = params.providers.map((p) => {
    if (p === 'reddit') return fetchRedditThreads(params.keywords, params.minComments, params.minAgeHours);
    if (p === 'x') return fetchXThreads(params.keywords);
    return Promise.resolve([]);
  });

  const settled = await Promise.allSettled(fetchers);
  let searchError: RedditSearchError | null = null;
  for (const r of settled) {
    if (r.status === 'fulfilled') raw.push(...r.value);
    else if (r.reason instanceof RedditSearchError) searchError = r.reason;
  }
  if (raw.length === 0 && searchError) throw searchError;

  if (raw.length === 0) return [];

  // Bulk insert discovered threads
  const inserted: DiscoveryThreadRow[] = [];
  for (const thread of raw) {
    const { rows } = await pool.query<DiscoveryThreadRow>(
      // crew_discovery_threads has no unique key, so the old ON CONFLICT DO
      // NOTHING never fired and every run duplicated the same threads.
      `INSERT INTO crew_discovery_threads
         (workflow_id, user_id, platform, thread_url, thread_title, thread_body, comment_count, score)
       SELECT $1, $2, $3, $4, $5, $6, $7, $8
        WHERE NOT EXISTS (
          SELECT 1 FROM crew_discovery_threads WHERE workflow_id = $1 AND thread_url = $4
        )
       RETURNING *`,
      [
        params.workflowId,
        userId,
        thread.platform,
        thread.url,
        thread.title,
        thread.body,
        thread.commentCount,
        thread.score,
      ],
    );
    if (rows[0]) inserted.push(rows[0]);
  }

  return inserted;
}

// ── Draft generation (4-agent pipeline) ──────────────────────────────────────
export interface GenerateDraftParams {
  workflowId: string;
  discoveryThreadId: string;
  scanId?: string;
  forensicMode: boolean;
}

function buildScoutContext(
  ledger: unknown[],
  thread: Pick<DiscoveryThreadRow, 'thread_title' | 'thread_body' | 'thread_url' | 'platform'>,
): string {
  const ledgerLines = ledger
    .slice(0, 20)
    .map((e: unknown) => {
      const entry = e as Record<string, unknown>;
      return `brag_id=${String(entry.brag_id ?? '')} evidence=${String(entry.evidence_id ?? '')}`;
    })
    .join('\n');
  return `Thread: ${thread.thread_url}
Platform: ${thread.platform}
Title: ${thread.thread_title ?? '(none)'}
Body: ${(thread.thread_body ?? '').slice(0, 600)}
Citation Ledger (${ledger.length} entries):
${ledgerLines || '(no ledger entries)'}`;
}

function buildArchitectPrompt(scoutContext: string, platform: string): string {
  return `You are the Architect in a 4-agent content crew. Your role is to produce a structured content outline.
Output ONLY valid JSON matching: {"title": string, "sections": [{"heading": string, "purpose": string}], "brag_ids": string[], "platform_notes": string}

Target platform: ${platform}
Evidence context:
${scoutContext}

Produce a forensic, evidence-led outline. Every section must map to a specific citation or brag_id. No fabrication.`;
}

function buildPublisherPrompt(outline: string, scoutContext: string, platform: string): string {
  return `You are the Publisher in a 4-agent content crew. Your role is to write the final content body.
Output ONLY the content text (no JSON wrapper).

Target platform: ${platform}
Content outline:
${outline}

Evidence context:
${scoutContext}

Rules:
- Stay forensic and evidence-led. Every claim must trace back to a brag_id or citation.
- Do not fabricate claims. If evidence is absent, acknowledge the gap.
- Match the tone and format appropriate for ${platform}.
- Keep under 1500 words.`;
}

function buildAuditorPrompt(draftContent: string, scoutContext: string): string {
  return `You are the Compliance Auditor in a 4-agent content crew. Your role is to validate the draft.
Output ONLY valid JSON matching:
{"passed": boolean, "score": number (0-100), "issues": string[], "verdict": string}

Draft content:
${draftContent.slice(0, 3000)}

Evidence context:
${scoutContext.slice(0, 1000)}

Checks to perform:
1. Every claim is traceable to provided evidence (no fabrication)
2. No privacy violations (no PII, no doxxing)
3. No misleading statistics or unverified numbers
4. Platform-appropriate tone
5. No spam signals or excessive self-promotion
Return passed=false and populate issues[] if any check fails.`;
}

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY ?? '';

export async function generateDraft(
  userId: string,
  params: GenerateDraftParams,
): Promise<DraftRow> {
  const pool = getPool();

  // Verify workflow ownership
  await assertWorkflowOwner(params.workflowId, userId);

  // Fetch discovery thread (owned by this workflow)
  const { rows: threadRows } = await pool.query<DiscoveryThreadRow>(
    `SELECT * FROM crew_discovery_threads WHERE id = $1 AND workflow_id = $2 LIMIT 1`,
    [params.discoveryThreadId, params.workflowId],
  );
  const thread = threadRows[0];
  if (!thread) throw new CrewOwnershipError(`crew_discovery_thread/${params.discoveryThreadId}`);

  // Step 1: Scout, retrieve cite ledger. The audit must belong to this user,
  // otherwise any audit id would leak another tenant's ledger into the draft.
  if (params.scanId) {
    const { rows: owned } = await pool.query(
      `SELECT 1 FROM audits WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [params.scanId, userId],
    );
    if (!owned[0]) throw new CrewOwnershipError(`audit/${params.scanId}`);
  }
  const ledger = params.scanId ? await getCiteLedgerForRun(params.scanId) : [];
  const bragIds = (ledger as Array<Record<string, unknown>>)
    .map((e) => String(e.brag_id ?? ''))
    .filter(Boolean);

  const scoutCtx = buildScoutContext(ledger, thread);

  // Step 2: Architect, outline
  let outlineRaw = '';
  try {
    outlineRaw = await callAIProvider({
      providerInput: SIGNAL_AI1.model,
      prompt: buildArchitectPrompt(scoutCtx, thread.platform),
      apiKey: OPENROUTER_API_KEY,
      opts: { max_tokens: 800, responseFormat: 'json_object', timeoutMs: 25_000 },
    });
  } catch (err) {
    outlineRaw = JSON.stringify({ title: 'Draft', sections: [], brag_ids: bragIds, platform_notes: '' });
    console.warn('[agentCrew] Architect step failed, using fallback outline:', err);
  }

  // Step 3: Publisher, write content
  // The publisher used SIGNAL_AI2 (grok-4.3), which times out / 404s under
  // strict OpenRouter data policy, and on failure stored a placeholder string
  // as the draft body. Try the primary model, then a fast fallback, and stop
  // with an error instead of saving placeholder text.
  let content = '';
  for (const model of [SIGNAL_AI1.model, aiModels.openrouterFallback]) {
    try {
      content = (await callAIProvider({
        providerInput: model,
        prompt: buildPublisherPrompt(outlineRaw, scoutCtx, thread.platform),
        apiKey: OPENROUTER_API_KEY,
        opts: { max_tokens: 2000, timeoutMs: 40_000, responseFormat: 'text' },
      })).trim();
      if (content) break;
    } catch (err) {
      console.warn(`[agentCrew] Publisher step failed on ${model}:`, err);
    }
  }
  if (!content) {
    throw new CrewInputError('Draft writer models did not return content. Try again in a minute.');
  }

  // Step 4: Auditor, compliance check. Fail closed when the auditor cannot
  // produce a valid decision so unverified drafts cannot enter review.
  let complianceResult: Record<string, unknown> = {
    passed: false,
    score: 0,
    issues: ['Compliance auditor did not return a verified decision'],
    verdict: 'auditor_unavailable',
  };
  try {
    const auditorRaw = await callAIProvider({
      providerInput: SIGNAL_AI3.model,
      prompt: buildAuditorPrompt(content, scoutCtx),
      apiKey: OPENROUTER_API_KEY,
      opts: { max_tokens: 400, responseFormat: 'json_object', timeoutMs: 20_000 },
    });
    complianceResult = JSON.parse(auditorRaw) as Record<string, unknown>;
  } catch (err) {
    console.warn('[agentCrew] Auditor step failed, defaulting to passed=false:', err);
    complianceResult = {
      passed: false,
      score: 0,
      issues: ['Compliance auditor failed or returned invalid JSON'],
      verdict: 'auditor_unavailable',
    };
  }

  const passed = complianceResult.passed === true;

  // Persist draft (even if auditor rejected, status captures this)
  const status = passed ? 'pending_review' : 'failed';

  const { rows: draftRows } = await pool.query<DraftRow>(
    `INSERT INTO crew_drafts
       (workflow_id, user_id, scan_id, discovery_thread_id, brag_ids, evidence_snapshot,
        content, platform, status, compliance_result)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      params.workflowId,
      userId,
      params.scanId ?? null,
      params.discoveryThreadId,
      bragIds,
      JSON.stringify({ outline: outlineRaw, ledger_count: ledger.length }),
      content,
      thread.platform,
      status,
      JSON.stringify(complianceResult),
    ],
  );

  const draft = draftRows[0];

  if (!passed) {
    throw new CrewComplianceError(String(complianceResult.verdict ?? 'Compliance check failed'));
  }

  return draft;
}

// ── Draft state transitions ───────────────────────────────────────────────────
export async function approveDraft(
  draftId: string,
  userId: string,
  notes?: string,
): Promise<DraftRow> {
  const pool = getPool();
  const draft = await assertDraftOwner(draftId, userId);
  if (draft.status !== 'pending_review') {
    throw new CrewStateError(`Only drafts waiting for review can be approved (this one is '${draft.status}').`);
  }

  const { rows } = await pool.query<DraftRow>(
    `UPDATE crew_drafts
     SET status = 'approved', auditor_notes = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [notes ?? null, draftId],
  );
  return rows[0];
}

export async function rejectDraft(
  draftId: string,
  userId: string,
  notes: string,
): Promise<DraftRow> {
  const pool = getPool();
  const draft = await assertDraftOwner(draftId, userId);
  if (draft.status !== 'pending_review') {
    throw new CrewStateError(`Only drafts waiting for review can be rejected (this one is '${draft.status}').`);
  }

  const { rows } = await pool.query<DraftRow>(
    `UPDATE crew_drafts
     SET status = 'rejected', auditor_notes = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [notes, draftId],
  );
  return rows[0];
}

// ── Publish draft ─────────────────────────────────────────────────────────────
export async function publishDraft(draftId: string, userId: string): Promise<DraftRow> {
  const pool = getPool();
  const draft = await assertDraftOwner(draftId, userId);

  if (draft.status !== 'approved') {
    throw new CrewStateError(`Approve the draft before publishing (current status '${draft.status}').`);
  }

  const cred = await getDecryptedCredential(userId, draft.platform as SupportedPlatform);
  if (!cred) {
    throw new CrewInputError(`Connect a ${draft.platform} account before publishing.`);
  }

  // Platform dispatch, extend as platforms are integrated
  let publishedUrl = '';
  try {
    publishedUrl = await dispatchToPlatform(draft.platform as SupportedPlatform, cred.accessToken, draft.content);
  } catch (err) {
    await pool.query(
      `UPDATE crew_drafts SET status = 'failed', updated_at = NOW() WHERE id = $1`,
      [draftId],
    );
    throw err;
  }

  const { rows } = await pool.query<DraftRow>(
    `UPDATE crew_drafts
     SET status = 'published', published_url = $1, published_at = NOW(), updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [publishedUrl, draftId],
  );
  return rows[0];
}

/** Extract a short title from markdown/plaintext content (first heading or first 120 chars). */
function extractTitle(content: string): string {
  const heading = content.match(/^#{1,3}\s+(.+)/m);
  if (heading?.[1]) return heading[1].trim().slice(0, 300);
  const firstLine = content.split('\n').find((l) => l.trim().length > 0) ?? '';
  return firstLine.trim().slice(0, 120) || 'AiVIS Cite Ledger Evidence Post';
}

/** Truncate content to a byte limit with a suffix. */
function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars - 3) + '...';
}

async function dispatchToPlatform(
  platform: SupportedPlatform,
  accessToken: string,
  content: string,
): Promise<string> {
  // Contract: return the canonical published URL for the post.
  switch (platform) {
    case 'devto': {
      const resp = await httpFetch('https://dev.to/api/articles', {
        method: 'POST',
        headers: {
          'api-key': accessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          article: {
            title: extractTitle(content),
            body_markdown: content,
            published: true,
          },
        }),
        timeoutMs: 20_000,
        attempts: 3,
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        throw new Error(`dev.to API error ${resp.status}: ${errBody.slice(0, 200)}`);
      }
      const data = (await resp.json()) as { url?: string };
      if (!data.url) throw new Error('dev.to returned no post URL');
      return data.url;
    }

    case 'medium': {
      // Step 1: resolve user ID from the access token
      const meResp = await httpFetch('https://api.medium.com/v1/me', {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
        timeoutMs: 10_000,
        attempts: 3,
      });
      if (!meResp.ok) {
        const errBody = await meResp.text().catch(() => '');
        throw new Error(`Medium /me error ${meResp.status}: ${errBody.slice(0, 200)}`);
      }
      const meData = (await meResp.json()) as { data?: { id?: string } };
      const userId = meData?.data?.id;
      if (!userId) throw new Error('Medium /me returned no user ID');

      // Step 2: create the post
      const postResp = await httpFetch(`https://api.medium.com/v1/users/${userId}/posts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          title: extractTitle(content),
          content,
          contentFormat: 'markdown',
          publishStatus: 'public',
        }),
        timeoutMs: 20_000,
        attempts: 3,
      });
      if (!postResp.ok) {
        const errBody = await postResp.text().catch(() => '');
        throw new Error(`Medium post error ${postResp.status}: ${errBody.slice(0, 200)}`);
      }
      const postData = (await postResp.json()) as { data?: { url?: string } };
      const url = postData?.data?.url;
      if (!url) throw new Error('Medium post returned no URL');
      return url;
    }

    case 'linkedin': {
      // Step 1: resolve the person URN
      const meResp = await httpFetch('https://api.linkedin.com/v2/me', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'X-Restli-Protocol-Version': '2.0.0',
        },
        timeoutMs: 10_000,
        attempts: 3,
      });
      if (!meResp.ok) {
        const errBody = await meResp.text().catch(() => '');
        throw new Error(`LinkedIn /me error ${meResp.status}: ${errBody.slice(0, 200)}`);
      }
      const meData = (await meResp.json()) as { id?: string };
      const personUrn = `urn:li:person:${meData.id}`;
      if (!meData.id) throw new Error('LinkedIn /me returned no person ID');

      // Step 2: create the UGC post (text post with article commentary)
      // LinkedIn text post max length: 3000 chars
      const postText = truncate(content, 3000);
      const postResp = await httpFetch('https://api.linkedin.com/rest/posts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'LinkedIn-Version': '202308',
          'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify({
          author: personUrn,
          lifecycleState: 'PUBLISHED',
          specificContent: {
            'com.linkedin.ugc.ShareContent': {
              shareCommentary: { text: postText },
              shareMediaCategory: 'NONE',
            },
          },
          visibility: {
            'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC',
          },
        }),
        timeoutMs: 20_000,
        attempts: 3,
      });
      if (!postResp.ok) {
        const errBody = await postResp.text().catch(() => '');
        throw new Error(`LinkedIn post error ${postResp.status}: ${errBody.slice(0, 200)}`);
      }
      // LinkedIn returns the post URN in the X-RestLi-Id header
      const postUrn = postResp.headers.get('X-RestLi-Id') ?? postResp.headers.get('x-restli-id') ?? '';
      return postUrn ? `https://www.linkedin.com/feed/update/${postUrn}` : 'https://www.linkedin.com/feed/';
    }

    case 'twitter': {
      // Twitter API v2, tweet text limit: 280 chars (free), 4000 (verified)
      const text = truncate(content.replace(/\n+/g, ' '), 280);
      const postResp = await httpFetch('https://api.twitter.com/2/tweets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ text }),
        timeoutMs: 15_000,
        attempts: 3,
      });
      if (!postResp.ok) {
        const errBody = await postResp.text().catch(() => '');
        throw new Error(`Twitter post error ${postResp.status}: ${errBody.slice(0, 200)}`);
      }
      const tweetData = (await postResp.json()) as { data?: { id?: string } };
      const tweetId = tweetData?.data?.id;
      if (!tweetId) throw new Error('Twitter API returned no tweet ID');
      return `https://twitter.com/i/web/status/${tweetId}`;
    }

    case 'reddit': {
      // Reddit OAuth API, submits a self (text) post
      // accessToken must be a user-level OAuth token with the `submit` scope.
      // The subreddit is derived from content or defaults to u_{userId} profile page.
      // We post to r/aivis_posts or fall back to the user's own profile subreddit.
      const subreddit = process.env.REDDIT_PUBLISH_SUBREDDIT || 'test';
      const params = new URLSearchParams({
        api_type: 'json',
        kind: 'self',
        sr: subreddit,
        title: extractTitle(content),
        text: truncate(content, 40_000), // Reddit self-post body limit
        nsfw: 'false',
        spoiler: 'false',
        resubmit: 'true',
      });
      const postResp = await httpFetch('https://oauth.reddit.com/api/submit', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'AiVIS Cite Ledger/1.0',
        },
        body: params.toString(),
        timeoutMs: 20_000,
        attempts: 3,
      });
      if (!postResp.ok) {
        const errBody = await postResp.text().catch(() => '');
        throw new Error(`Reddit submit error ${postResp.status}: ${errBody.slice(0, 200)}`);
      }
      const redditData = (await postResp.json()) as {
        json?: { data?: { url?: string }; errors?: [string, string, string][] };
      };
      const errors = redditData?.json?.errors;
      if (errors && errors.length > 0) {
        throw new Error(`Reddit submit rejected: ${errors.map((e) => e[1]).join('; ')}`);
      }
      return redditData?.json?.data?.url ?? 'https://www.reddit.com';
    }

    case 'bluesky': {
      // Bluesky AT Protocol, accessToken is a bsky session token (JWT from createSession)
      // The DID is embedded in the JWT or must be looked up. We use the session API.
      const sessionResp = await httpFetch('https://bsky.social/xrpc/com.atproto.server.getSession', {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeoutMs: 10_000,
        attempts: 3,
      });
      if (!sessionResp.ok) {
        const errBody = await sessionResp.text().catch(() => '');
        throw new Error(`Bluesky getSession error ${sessionResp.status}: ${errBody.slice(0, 200)}`);
      }
      const session = (await sessionResp.json()) as { did?: string; handle?: string };
      if (!session.did) throw new Error('Bluesky getSession returned no DID');

      // Bluesky post text limit: 300 grapheme clusters
      const postText = truncate(content.replace(/\n+/g, ' '), 300);
      const createResp = await httpFetch('https://bsky.social/xrpc/com.atproto.repo.createRecord', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          repo: session.did,
          collection: 'app.bsky.feed.post',
          record: {
            $type: 'app.bsky.feed.post',
            text: postText,
            createdAt: new Date().toISOString(),
          },
        }),
        timeoutMs: 15_000,
        attempts: 3,
      });
      if (!createResp.ok) {
        const errBody = await createResp.text().catch(() => '');
        throw new Error(`Bluesky createRecord error ${createResp.status}: ${errBody.slice(0, 200)}`);
      }
      const record = (await createResp.json()) as { uri?: string };
      const handle = session.handle ?? session.did;
      if (record.uri) {
        // Convert AT URI (at://did.../app.bsky.feed.post/rkey) to app.bsky.social URL
        const rkey = record.uri.split('/').pop() ?? '';
        return `https://bsky.app/profile/${handle}/post/${rkey}`;
      }
      return `https://bsky.app/profile/${handle}`;
    }

    default: {
      // TypeScript exhaustive check, this branch should be unreachable if SupportedPlatform is correct
      const exhaustiveCheck: never = platform;
      throw new Error(`[agentCrew] Unknown platform '${String(exhaustiveCheck)}'`);
    }
  }
}

// ── Drafts list ───────────────────────────────────────────────────────────────
export async function listDrafts(userId: string, status?: string): Promise<DraftRow[]> {
  const pool = getPool();
  if (status) {
    const { rows } = await pool.query<DraftRow>(
      `SELECT * FROM crew_drafts WHERE user_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 100`,
      [userId, status],
    );
    return rows;
  }
  const { rows } = await pool.query<DraftRow>(
    `SELECT * FROM crew_drafts WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [userId],
  );
  return rows;
}

export async function getDraft(draftId: string, userId: string): Promise<DraftRow> {
  return assertDraftOwner(draftId, userId);
}

// ── Citation check ────────────────────────────────────────────────────────────
export interface CitationCheckParams {
  workflowId: string;
  postId: string;
  modelProviders: string[];
  queries: string[];
}

interface CitationCheckResult {
  query: string;
  model: string;
  found: boolean;
  /** How `found` was decided: exact published URL, or URL path on the post's host. */
  match: 'url' | 'host_path' | 'none' | 'error';
  context: string;
}

/**
 * Models a citation check may use. Perplexity Sonar searches the live web,
 * so it is the one most likely to surface a freshly published post; the
 * others answer from training data. Client-supplied model ids outside this
 * list are dropped (they were previously passed straight to OpenRouter).
 */
export const CREW_CITATION_MODELS: readonly string[] = Object.freeze([
  'perplexity/sonar',
  SIGNAL_AI1.model,
  aiModels.openrouterFallback,
]);

function normalizeForMatch(text: string): string {
  return text.toLowerCase().replace(/https?:\/\/(www\.)?/g, '').replace(/\/+(?=[\s)\]"'>,.]|$)/g, '');
}

/** Deterministic: does the answer text contain the published post's URL? */
export function detectPostCitation(answer: string, publishedUrl: string): CitationCheckResult['match'] {
  let url: URL;
  try {
    url = new URL(publishedUrl);
  } catch {
    return 'none';
  }
  const haystack = normalizeForMatch(answer);
  const full = normalizeForMatch(url.toString());
  if (full && haystack.includes(full)) return 'url';
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const path = url.pathname.replace(/\/+$/, '').toLowerCase();
  if (path.length > 1 && haystack.includes(`${host}${path}`)) return 'host_path';
  return 'none';
}

export async function runCitationCheck(
  userId: string,
  params: CitationCheckParams,
): Promise<CitationCheckResult[]> {
  const pool = getPool();
  await assertWorkflowOwner(params.workflowId, userId);

  const { rows: draftRows } = await pool.query<{ id: string; published_url: string | null; workflow_id: string }>(
    `SELECT id, published_url, workflow_id FROM crew_drafts WHERE id = $1 AND user_id = $2 LIMIT 1`,
    [params.postId, userId],
  );
  const post = draftRows[0];
  if (!post || post.workflow_id !== params.workflowId) throw new CrewOwnershipError(`crew_draft/${params.postId}`);
  // The old check asked the model to print CITATION_FOUND=yes/no without ever
  // telling it which post or brand to look for, so "found" was the model's
  // guess. Now we only check published posts, and decide "found" ourselves
  // by looking for the post URL in the answer.
  if (!post.published_url) {
    throw new CrewStateError('Publish the post before checking whether AI answers cite it.');
  }

  const models = params.modelProviders.filter((m) => CREW_CITATION_MODELS.includes(m)).slice(0, 3);
  if (!models.length) {
    throw new CrewInputError(`Choose at least one supported model: ${CREW_CITATION_MODELS.join(', ')}`);
  }

  const results: CitationCheckResult[] = [];
  for (const query of params.queries.slice(0, 10)) {
    for (const model of models) {
      try {
        const response = await callAIProvider({
          providerInput: model,
          prompt: `${query}\n\nAnswer the question and list the URLs of the sources you used.`,
          apiKey: OPENROUTER_API_KEY,
          opts: { max_tokens: 600, timeoutMs: 25_000, responseFormat: 'text' },
        });
        const match = detectPostCitation(String(response || ''), post.published_url);
        results.push({ query, model, found: match !== 'none', match, context: String(response || '').slice(0, 500) });
      } catch (err) {
        results.push({ query, model, found: false, match: 'error', context: String((err as Error)?.message || err).slice(0, 200) });
      }
    }
  }

  await pool.query(
    `INSERT INTO crew_citation_checks
       (workflow_id, post_id, user_id, model_providers, queries, results)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [params.workflowId, params.postId, userId, models, params.queries.slice(0, 10), JSON.stringify(results)],
  );

  return results;
}

// ── Workflow events (recent activity stream) ───────────────────────────────────
export interface WorkflowEvent {
  type: string;
  id: string;
  created_at: Date;
  summary: string;
}

export async function getWorkflowEvents(workflowId: string, userId: string): Promise<WorkflowEvent[]> {
  const pool = getPool();
  await assertWorkflowOwner(workflowId, userId);

  const events: WorkflowEvent[] = [];

  // Discovery threads
  const { rows: threads } = await pool.query<Pick<DiscoveryThreadRow, 'id' | 'platform' | 'thread_title' | 'discovered_at'>>(
    `SELECT id, platform, thread_title, discovered_at
     FROM crew_discovery_threads
     WHERE workflow_id = $1
     ORDER BY discovered_at DESC LIMIT 20`,
    [workflowId],
  );
  for (const t of threads) {
    events.push({
      type: 'discovery',
      id: t.id,
      created_at: t.discovered_at,
      summary: `Discovered ${t.platform} thread: ${t.thread_title ?? t.id}`,
    });
  }

  // Drafts
  const { rows: drafts } = await pool.query<Pick<DraftRow, 'id' | 'status' | 'platform' | 'created_at'>>(
    `SELECT id, status, platform, created_at
     FROM crew_drafts
     WHERE workflow_id = $1
     ORDER BY created_at DESC LIMIT 20`,
    [workflowId],
  );
  for (const d of drafts) {
    events.push({
      type: 'draft',
      id: d.id,
      created_at: d.created_at,
      summary: `Draft [${d.status}] for ${d.platform}`,
    });
  }

  // Sort by created_at desc
  events.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
  return events.slice(0, 50);
}

