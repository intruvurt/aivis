import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const feature = vi.hoisted(() => ({
  status: {
    usage: { remainingThisMonth: 7, monthlyLimit: 10 },
    credits: { packCreditsRemaining: 0 },
  } as any,
}));
const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
const api = vi.hoisted(() => ({
  getSiteCrawlQuota: vi.fn(),
  listSiteCrawlJobs: vi.fn(async () => ({ success: true, data: [] })),
  startSiteCrawlJob: vi.fn(),
  getSiteCrawlJobProgress: vi.fn(),
  getSiteCrawlResults: vi.fn(),
  cancelSiteCrawlJob: vi.fn(),
  getSiteCrawlGraph: vi.fn(),
  listAuditLists: vi.fn(async () => ({ success: true, data: [] })),
  estimateAuditList: vi.fn(),
  startAuditList: vi.fn(),
  getAuditList: vi.fn(),
  cancelAuditList: vi.fn(),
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
vi.mock('cytoscape', () => ({
  default: vi.fn(() => {
    throw new Error('no canvas in tests');
  }),
}));
vi.mock('../hooks/useFeatureStatus.js', () => ({
  default: () => ({ status: feature.status, loading: false, error: null }),
}));
vi.mock('react-router-dom', async (orig) => {
  const actual = await (orig as any)();
  return { ...actual, useNavigate: () => nav.navigate };
});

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
      trust: { state: 'not_audited', audit_id: null, audited_at: null, stale: false, reason: null },
      error: null,
    },
  ],
  calculation_version: 'site-crawl-v1',
};

const R = 'https://example.com/';
const A = 'https://example.com/a';
const O = 'https://example.com/orphan';
const flags = {
  orphaned: false,
  highly_linked: false,
  deep: false,
  broken: false,
  unaudited: true,
};
const graph = {
  available: true,
  message: null,
  root: R,
  nodes: [
    {
      id: R,
      url: R,
      title: 'Home',
      depth: 0,
      status: 'crawled',
      crawl_status: 'checked',
      http_status_code: 200,
      inbound: 0,
      outbound: 1,
      readiness_score: 31,
      trust: result.pages[0].trust,
      flags,
    },
    {
      id: A,
      url: A,
      title: 'A',
      depth: 1,
      status: 'crawled',
      crawl_status: 'checked',
      http_status_code: 200,
      inbound: 1,
      outbound: 0,
      readiness_score: 50,
      trust: result.pages[0].trust,
      flags,
    },
    {
      id: O,
      url: O,
      title: 'Orphan',
      depth: 1,
      status: 'orphaned',
      crawl_status: 'checked',
      http_status_code: 200,
      inbound: 0,
      outbound: 0,
      readiness_score: 40,
      trust: result.pages[0].trust,
      flags: { ...flags, orphaned: true },
    },
  ],
  edges: [
    {
      source: R,
      target: A,
      provenance: {
        crawl_job_id: 'j1-abcdef',
        observed_on: R,
        observed_at: null,
        method: 'html_anchor',
      },
    },
  ],
  metrics: {
    pages: 3,
    links: 1,
    orphaned: 1,
    highly_linked: 0,
    deep: 0,
    broken: 0,
    unaudited: 3,
    max_depth: 1,
    highly_linked_threshold: 3,
  },
  truncated: false,
  calculation_version: 'nav-graph-v1',
};

async function openResult() {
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
  await screen.findByText('Fix these first (most pages affected)');
}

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
    api.getSiteCrawlGraph.mockResolvedValue({ success: true, data: graph });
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

  it('shows the Navigation Graph with filters and page details from observed links', async () => {
    await openResult();
    await screen.findByRole('group', { name: 'Filter pages' });
    fireEvent.click(screen.getByRole('button', { name: 'Orphaned (1)' }));
    const list = screen.getByText(/Pages in this view \(1\)/);
    expect(list).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /orphan/ }));
    await screen.findByText('No page in this crawl links here.');
    fireEvent.click(screen.getByRole('button', { name: 'All pages (3)' }));
    fireEvent.click(screen.getAllByRole('button', { name: new RegExp(A) })[0]);
    await screen.findByText('Linked from (1)');
    expect(screen.getByText(/during crawl j1-abcde/)).toBeTruthy();
  });

  it('says the graph is unavailable when no link relationships were collected', async () => {
    api.getSiteCrawlGraph.mockResolvedValue({
      success: true,
      data: {
        ...graph,
        available: false,
        nodes: [],
        edges: [],
        message:
          'Navigation data collected. Interactive graph unavailable until link relationships are analyzed.',
      },
    });
    await openResult();
    await screen.findByText(
      'Navigation data collected. Interactive graph unavailable until link relationships are analyzed.'
    );
  });

  it('shows the audit cost before starting an audit, and never audits on its own', async () => {
    await openResult();
    expect(nav.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Home/ }));
    expect(screen.getAllByText(/Only pages you've audited are eligible/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Audit this page' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toMatch(/uses 1 audit/);
    expect(dialog.textContent).toMatch(/You have 7 of 10 audits left this month/);
    fireEvent.click(screen.getByRole('button', { name: 'Use 1 audit and start' }));
    expect(nav.navigate).toHaveBeenCalledWith(
      '/app/scan?url=' + encodeURIComponent('https://example.com/')
    );
  });

  it('blocks the audit when no audits are left', async () => {
    feature.status = {
      usage: { remainingThisMonth: 0, monthlyLimit: 10 },
      credits: { packCreditsRemaining: 0 },
    };
    await openResult();
    fireEvent.click(screen.getByRole('button', { name: /Home/ }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Audit this page' })[0]);
    await screen.findByText(/no audits left this month/);
    expect(
      (screen.getByRole('button', { name: 'Use 1 audit and start' }) as HTMLButtonElement).disabled
    ).toBe(true);
    feature.status = {
      usage: { remainingThisMonth: 7, monthlyLimit: 10 },
      credits: { packCreditsRemaining: 0 },
    };
  });
});
