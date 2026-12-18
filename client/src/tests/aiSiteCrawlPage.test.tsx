import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  getSiteCrawlQuota: vi.fn(),
  listSiteCrawlJobs: vi.fn(async () => ({ success: true, data: [] })),
  startSiteCrawlJob: vi.fn(),
  getSiteCrawlJobProgress: vi.fn(),
  getSiteCrawlResults: vi.fn(),
  cancelSiteCrawlJob: vi.fn(),
}));
vi.mock('../api.js', () => api);

const auth = vi.hoisted(() => ({ isAuthenticated: true }));
vi.mock('../stores/authStore.js', () => ({
  useAuthStore: (sel: (s: any) => unknown) =>
    sel({ isAuthenticated: auth.isAuthenticated, user: { tier: 'alignment' } }),
}));

const ws = vi.hoisted(() => ({
  activeWorkspaceId: 'w1',
  sites: [{ id: 's1', domain: 'example.com', label: null }],
  activeSiteId: 's1',
  setActiveSiteId: vi.fn(),
  fetchSites: vi.fn(async () => undefined),
}));
vi.mock('../stores/workspaceStore.js', () => ({
  useWorkspaceStore: (sel: (s: any) => unknown) => sel(ws),
}));
vi.mock('../hooks/usePageMeta.js', () => ({ usePageMeta: () => undefined }));
vi.mock('../components/UpgradeWall.js', () => ({
  default: ({ feature }: { feature: string }) => <div>Upgrade for {feature}</div>,
}));
vi.mock('../components/NistRmfProfileCard.js', () => ({
  NistRmfProfileCard: () => <div>NIST card</div>,
}));

import AiSiteCrawlPage from '../views/AiSiteCrawlPage';

const quota = {
  success: true,
  enabled: true,
  allowed: true,
  tier: 'alignment',
  page_cap: 35,
  max_depth: 4,
  max_active_crawls: 1,
  active_crawls: 0,
  trial: null,
};

const result = {
  job: {
    id: 'j1',
    site_id: 's1',
    root_url: 'https://example.com/',
    status: 'completed',
    discovery_method: 'hybrid',
    page_cap: 35,
    tier: 'alignment',
    created_at: '',
    started_at: null,
    completed_at: null,
    elapsed_ms: 12000,
    error: null,
  },
  counts: { discovered: 1, analyzed: 1, failed: 0, skipped: 0, pending: 0 },
  aggregate: {
    avg_readiness: 31,
    pages_scored: 1,
    pages_below_40: 1,
    nist_profiled: 0,
    avg_transparency: null,
    avg_interpretability: null,
    avg_reliability: null,
    avg_composite_trustworthiness: null,
    top_failing_rules: [{ rule_id: 'S01', title: 'No Organization schema', pages: 1 }],
    top_remediations: [],
  },
  navigation_graph: { root: 'https://example.com/', nodes: 1, edges: 0, max_depth: 0 },
  pages: [
    {
      url: 'https://example.com/',
      depth: 0,
      status: 'ok',
      title: 'Home',
      canonical_url: null,
      http_status_code: 200,
      word_count: 300,
      links_discovered: 0,
      scrape_method: 'fetch',
      readiness_score: 31,
      failing_rules: [
        {
          rule_id: 'S01',
          title: 'No Organization schema',
          severity: 'high',
          evidence_ids: ['EV-1'],
        },
      ],
      issues: [],
      audit: null,
      nist_rmf_profile: null,
      error: null,
    },
  ],
  calculation_version: 'site-crawl-v1',
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <AiSiteCrawlPage />
    </MemoryRouter>
  );

describe('AI Site Crawl page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.isAuthenticated = true;
    api.getSiteCrawlQuota.mockResolvedValue(quota);
  });

  it('no longer shows the launch hold or a disabled button', async () => {
    renderPage();
    const button = await screen.findByRole('button', { name: /Start AI Site Crawl/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByText(/launch authorization/i)).toBeNull();
    expect(screen.queryByText(/Disabled/)).toBeNull();
    expect(screen.getByText(/your plan: up to 35/)).toBeTruthy();
  });

  it('starts a crawl for the picked site, polls, and shows evidence-backed results', async () => {
    api.startSiteCrawlJob.mockResolvedValue({ success: true, job_id: 'j1' });
    api.getSiteCrawlJobProgress.mockResolvedValue({
      status: 'completed',
      total: 1,
      completed: 1,
      failed: 0,
      skipped: 0,
      running: 0,
      pending: 0,
      percent: 100,
    });
    api.getSiteCrawlResults.mockResolvedValue({ success: true, data: result });

    renderPage();
    const button = await screen.findByRole('button', { name: /Start AI Site Crawl/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);

    await waitFor(() => expect(api.startSiteCrawlJob).toHaveBeenCalled());
    expect(api.startSiteCrawlJob.mock.calls[0][0]).toMatchObject({
      siteId: 's1',
      rootUrl: 'https://example.com/',
      pageCap: 35,
      maxDepth: 3,
      discoveryMethod: 'hybrid',
    });
    await screen.findByText('Fix these first (most pages affected)');
    // No audited pages: say so instead of showing 0% trust.
    expect(screen.getByText(/Insufficient validated evidence collected/)).toBeTruthy();
  });

  it('shows the server error when the crawl cannot start', async () => {
    api.startSiteCrawlJob.mockRejectedValue(new Error('The start address must be on example.com.'));
    renderPage();
    const button = await screen.findByRole('button', { name: /Start AI Site Crawl/ });
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await screen.findByText('The start address must be on example.com.');
  });

  it('shows the upgrade wall below Alignment', async () => {
    api.getSiteCrawlQuota.mockResolvedValue({ ...quota, allowed: false, page_cap: 0 });
    renderPage();
    await screen.findByText('Upgrade for AI Site Crawl');
  });

  it('blocks starting when the trial allowance is used up', async () => {
    api.getSiteCrawlQuota.mockResolvedValue({
      ...quota,
      page_cap: 17,
      trial: {
        used_this_week: 2,
        used_total: 2,
        weekly_limit: 2,
        total_limit: 4,
        can_start: false,
        message: 'Try again in a few days.',
      },
    });
    renderPage();
    await screen.findByText('Try again in a few days.');
    expect(
      (screen.getByRole('button', { name: /Start AI Site Crawl/ }) as HTMLButtonElement).disabled
    ).toBe(true);
  });

  it('asks signed-out visitors to sign in instead of showing a form', () => {
    auth.isAuthenticated = false;
    renderPage();
    expect(screen.getByText('Sign in to crawl your site')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Start AI Site Crawl/ })).toBeNull();
  });
});
