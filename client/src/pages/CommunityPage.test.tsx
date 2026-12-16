// @vitest-environment happy-dom
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../hooks/usePageMeta.js', () => ({ usePageMeta: () => undefined }));

const api = vi.hoisted(() => ({
  access: vi.fn(),
  listWorkflows: vi.fn(),
  listDrafts: vi.fn(),
  listCredentials: vi.fn(),
  listThreads: vi.fn(),
  runDiscovery: vi.fn(),
  generateDraft: vi.fn(),
  approveDraft: vi.fn(),
  rejectDraft: vi.fn(),
  publishDraft: vi.fn(),
  checkCitations: vi.fn(),
  createWorkflow: vi.fn(),
  connectCredential: vi.fn(),
  revokeCredential: vi.fn(),
}));
vi.mock('../services/agentCrewApi.js', () => ({
  agentCrewApi: api,
  listRecentAudits: vi.fn(async () => []),
}));

import CommunityPage from './CommunityPage.js';

const ok = <T,>(data: T) => ({ ok: true, status: 200, data, error: null });
const access = (over: Record<string, unknown> = {}) =>
  ok({
    feature_status: 'closed_beta',
    has_access: true,
    tier_ok: true,
    required_tier: 'signal',
    citation_models: ['perplexity/sonar'],
    discovery_providers: { reddit: true, x: false },
    ...over,
  });

const wf = {
  id: 'wf-1',
  name: 'AI search',
  pipeline_mode: 'audit',
  topical_clusters: ['ai search'],
  status: 'active',
  created_at: '',
};
const draft = {
  id: 'd-1',
  workflow_id: 'wf-1',
  discovery_thread_id: 't-1',
  scan_id: null,
  brag_ids: [],
  content: 'Draft body text',
  platform: 'reddit',
  status: 'pending_review',
  auditor_notes: null,
  compliance_result: { passed: true, score: 88, issues: [] },
  published_url: null,
  created_at: '2026-12-15T10:00:00Z',
};

function renderPage() {
  return render(
    <MemoryRouter>
      <CommunityPage />
    </MemoryRouter>
  );
}

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.listWorkflows.mockResolvedValue(ok({ workflows: [wf] }));
  api.listDrafts.mockResolvedValue(ok({ drafts: [draft] }));
  api.listCredentials.mockResolvedValue(ok({ credentials: [] }));
  api.listThreads.mockResolvedValue(ok({ threads: [] }));
});

describe('CommunityPage', () => {
  it('shows the closed-beta notice and loads nothing else for non-testers', async () => {
    api.access.mockResolvedValue(access({ has_access: false }));
    renderPage();
    expect(await screen.findByText('Request beta access')).toBeTruthy();
    expect(api.listWorkflows).not.toHaveBeenCalled();
  });

  it('asks for Signal when the tester is on a lower plan', async () => {
    api.access.mockResolvedValue(access({ tier_ok: false }));
    renderPage();
    expect(await screen.findByText('Signal plan required')).toBeTruthy();
  });

  it('lets a beta tester see workflows and approve a draft', async () => {
    api.access.mockResolvedValue(access());
    api.approveDraft.mockResolvedValue(ok({ draft: { ...draft, status: 'approved' } }));
    renderPage();
    expect(await screen.findByText('AI search')).toBeTruthy();
    fireEvent.click(await screen.findByRole('tab', { name: /Drafts \(1 to review\)/ }));
    expect(await screen.findByText('Draft body text')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Approve/ }));
    await waitFor(() => expect(api.approveDraft).toHaveBeenCalledWith('d-1', undefined));
  });

  it('says Reddit search is unavailable and disables Search instead of failing on click', async () => {
    api.access.mockResolvedValue(access({ discovery_providers: { reddit: false, x: false } }));
    renderPage();
    expect(await screen.findByText(/Reddit search is not available yet/)).toBeTruthy();
    const search = screen.getByRole('button', { name: /^Search$/ }) as HTMLButtonElement;
    expect(search.disabled).toBe(true);
    expect(api.runDiscovery).not.toHaveBeenCalled();
  });

  it("shows the server's error when an action fails", async () => {
    api.access.mockResolvedValue(access());
    api.approveDraft.mockResolvedValue({
      ok: false,
      status: 409,
      data: null,
      error: 'Only drafts waiting for review can be approved',
    });
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: /Drafts/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Only drafts waiting for review can be approved'
    );
  });
});
