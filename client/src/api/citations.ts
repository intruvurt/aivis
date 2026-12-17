/**
 * api/citations.ts — Citations API (queries, test, identity, authority)
 */
import { apiFetch } from './core.js';
import type { AuthorityCheckResponse, CitationIdentityResponse } from '@aivis/shared-types';

export type { CitationIdentityResponse } from '@aivis/shared-types';

export function generateCitationQueries(payload: { url: string }) {
  return apiFetch('/api/citations/generate-queries', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function startCitationTest(payload: { url: string; queries: string[] }) {
  return apiFetch('/api/citations/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function getCitationTest(id: string) {
  return apiFetch(`/api/citations/test/${encodeURIComponent(id)}`, {
    method: 'GET',
  });
}

export function listCitationTests() {
  return apiFetch('/api/citations/tests', { method: 'GET' });
}

export function getCitationIdentity(url: string) {
  return apiFetch<{ success?: boolean; identity?: CitationIdentityResponse }>(
    `/api/citations/identity?url=${encodeURIComponent(url)}`,
    { method: 'GET' }
  );
}

export function authorityCheck(payload: {
  target: string;
  officialUrl?: string;
  platforms?: string[];
}) {
  return apiFetch<{ success: boolean; report: AuthorityCheckResponse }>(
    '/api/citations/authority-check',
    { method: 'POST', body: JSON.stringify(payload) }
  );
}

export interface EntityConsoleAnswer {
  testId: string;
  query: string;
  engine: string;
  model: string | null;
  outcome: 'linked' | 'mentioned' | 'not_mentioned' | 'not_checked';
  position: number | null;
  excerpt: string;
  competitors: string[];
  checkedAt: string;
}

export interface EntityConsoleData {
  calculationVersion: string;
  sites: Array<{ url: string; lastTestedAt: string; tests: number }>;
  selectedUrl: string | null;
  tests: Array<{
    id: string;
    url: string;
    status: string;
    createdAt: string;
    completedAt: string | null;
    mentionRate: number | null;
  }>;
  running: boolean;
  totals: {
    testsIncluded: number;
    answersChecked: number;
    answersNotChecked: number;
    mentioned: number;
    linked: number;
    mentionRate: number | null;
    linkRate: number | null;
    avgPosition: number | null;
    shareOfVoice: number | null;
    lastCheckedAt: string | null;
  };
  engines: Array<{
    engine: string;
    checked: number;
    mentioned: number;
    linked: number;
    mentionRate: number | null;
    avgPosition: number | null;
  }>;
  competitors: Array<{ name: string; mentions: number }>;
  missedQueries: Array<{ query: string; enginesChecked: number }>;
  trend: Array<{ testId: string; at: string; mentionRate: number }>;
  answers: EntityConsoleAnswer[];
  alerts: Array<{
    id: string;
    previousRate: number;
    currentRate: number;
    drop: number;
    createdAt: string;
  }>;
}

/** Roll-up of the caller's own citation tests in the active workspace. */
export function getEntityConsole(url?: string) {
  const qs = url ? `?url=${encodeURIComponent(url)}` : '';
  return apiFetch<{ success: boolean; console: EntityConsoleData }>(`/api/citations/console${qs}`, {
    method: 'GET',
  });
}
