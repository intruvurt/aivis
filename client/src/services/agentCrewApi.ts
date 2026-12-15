// Thin client for /api/agent-crew. Every call returns { ok, status, data, error }
// so screens can show the server's own message instead of a generic failure.
import apiFetch from '../utils/api.js';

export type CrewStatus = 'pending_review' | 'approved' | 'rejected' | 'published' | 'failed';
export type CrewPlatform = 'reddit' | 'linkedin' | 'devto' | 'medium' | 'twitter' | 'bluesky';

export interface CrewAccess {
  feature_status: 'closed_beta' | 'enabled';
  has_access: boolean;
  tier_ok: boolean;
  required_tier: string;
  citation_models: string[];
  discovery_providers: Record<string, boolean>;
}

export interface CrewWorkflow {
  id: string;
  name: string;
  pipeline_mode: 'audit' | 'velocity' | 'growth';
  topical_clusters: string[];
  status: string;
  created_at: string;
}

export interface CrewThread {
  id: string;
  platform: string;
  thread_url: string;
  thread_title: string | null;
  thread_body: string | null;
  comment_count: number;
  score: number;
  discovered_at: string;
  draft_count?: number;
}

export interface CrewCompliance {
  passed?: boolean;
  score?: number;
  issues?: string[];
  verdict?: string;
}

export interface CrewDraft {
  id: string;
  workflow_id: string;
  discovery_thread_id: string | null;
  scan_id: string | null;
  brag_ids: string[];
  content: string;
  platform: string;
  status: CrewStatus;
  auditor_notes: string | null;
  compliance_result: CrewCompliance | null;
  published_url: string | null;
  created_at: string;
}

export interface CrewCitationResult {
  query: string;
  model: string;
  found: boolean;
  match: 'url' | 'host_path' | 'none' | 'error';
  context: string;
}

export interface CrewCredential {
  platform: CrewPlatform;
  connected: boolean;
  connected_at: string;
  expires_at: string | null;
}

export interface CrewResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

function errorText(body: any, status: number): string {
  if (typeof body?.error === 'string') return body.error;
  if (body?.error?.fieldErrors) {
    const first = Object.entries(body.error.fieldErrors as Record<string, string[]>)[0];
    if (first) return `${first[0]}: ${first[1]?.[0] ?? 'invalid'}`;
  }
  if (typeof body?.message === 'string') return body.message;
  if (status === 503) return 'Agent Crew is in closed beta.';
  return `Request failed (${status}).`;
}

async function call<T>(path: string, init?: RequestInit): Promise<CrewResult<T>> {
  try {
    const res = await apiFetch(`/api/agent-crew${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok)
      return { ok: false, status: res.status, data: null, error: errorText(body, res.status) };
    return { ok: true, status: res.status, data: body as T, error: null };
  } catch (err: any) {
    return { ok: false, status: 0, data: null, error: err?.message || 'Network error' };
  }
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body ?? {}) });

export const agentCrewApi = {
  access: () => call<CrewAccess>('/access'),
  listWorkflows: () => call<{ workflows: CrewWorkflow[] }>('/workflows'),
  createWorkflow: (input: {
    name: string;
    pipelineMode: CrewWorkflow['pipeline_mode'];
    topicalClusters: string[];
  }) => call<{ workflow: CrewWorkflow }>('/workflows', post(input)),
  listThreads: (workflowId: string) =>
    call<{ threads: CrewThread[] }>(`/workflows/${encodeURIComponent(workflowId)}/threads`),
  runDiscovery: (input: {
    workflowId: string;
    keywords: string[];
    minComments: number;
    minAgeHours: number;
  }) =>
    call<{ threads_discovered: number; threads: CrewThread[] }>(
      '/discovery/run',
      post({ ...input, providers: ['reddit'] })
    ),
  generateDraft: (input: { workflowId: string; discoveryThreadId: string; scanId?: string }) =>
    call<{ draft: CrewDraft }>('/drafts/generate', post({ ...input, forensicMode: true })),
  listDrafts: () => call<{ drafts: CrewDraft[] }>('/drafts'),
  approveDraft: (id: string, notes?: string) =>
    call<{ draft: CrewDraft }>(
      `/drafts/${encodeURIComponent(id)}/approve`,
      post(notes ? { notes } : {})
    ),
  rejectDraft: (id: string, notes: string) =>
    call<{ draft: CrewDraft }>(`/drafts/${encodeURIComponent(id)}/reject`, post({ notes })),
  publishDraft: (id: string) =>
    call<{ draft: CrewDraft; published_url: string }>(
      `/drafts/${encodeURIComponent(id)}/publish`,
      post({})
    ),
  checkCitations: (input: {
    workflowId: string;
    postId: string;
    modelProviders: string[];
    queries: string[];
  }) =>
    call<{ results: CrewCitationResult[]; total: number; found: number }>(
      '/citation-hits/check',
      post(input)
    ),
  listCredentials: () => call<{ credentials: CrewCredential[] }>('/credentials'),
  connectCredential: (platform: CrewPlatform, accessToken: string) =>
    call<{ connected: boolean }>('/credentials/connect', post({ platform, accessToken })),
  revokeCredential: (platform: CrewPlatform) =>
    call<{ revoked: boolean }>(`/credentials/${encodeURIComponent(platform)}`, {
      method: 'DELETE',
    }),
};

/** Audits the user can attach as evidence (their own, newest first). */
export async function listRecentAudits(): Promise<
  Array<{ id: string; url: string; score: number | null; created_at: string }>
> {
  try {
    const res = await apiFetch('/api/audits?limit=20');
    if (!res.ok) return [];
    const body: any = await res.json().catch(() => ({}));
    const raw: any[] = Array.isArray(body) ? body : (body?.audits ?? body?.data ?? []);
    return raw
      .map((a) => ({
        id: String(a?.id ?? a?._id ?? ''),
        url: String(a?.url ?? ''),
        score:
          typeof a?.visibility_score === 'number'
            ? a.visibility_score
            : typeof a?.overallScore === 'number'
              ? a.overallScore
              : null,
        created_at: String(a?.created_at ?? a?.createdAt ?? ''),
      }))
      .filter((a) => a.id && a.url);
  } catch {
    return [];
  }
}
