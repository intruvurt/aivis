import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useWorkspaceStore } from '../stores/workspaceStore';

// Per-site isolation on the Cite Ledger page: the ledger and the site layer of
// the Pattern Registry read only the picked site's audits; the global layer
// reads all sites and names where each pattern came from.

const SITE = '11111111-2222-4333-8444-555555555555';
const SITE_AUDIT = 'aaaaaaaa-2222-4333-8444-555555555555';
const OTHER_AUDIT = 'bbbbbbbb-2222-4333-8444-555555555555';

const apiFetch = vi.hoisted(() => vi.fn());
vi.mock('../utils/api.js', () => ({ default: apiFetch, apiFetch }));
vi.mock('../components/AppPageFrame.js', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import EvidenceRegistryPage from '../views/EvidenceRegistryPage';

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (path: string) => {
    if (path.startsWith('/api/audits') && path.includes(`site_id=${SITE}`)) {
      return json({ audits: [{ id: SITE_AUDIT, url: 'https://shop.com/', recommendations: [{ title: 'Shop only fix' }] }] });
    }
    if (path.startsWith('/api/audits')) {
      return json({
        audits: [
          { id: OTHER_AUDIT, url: 'https://other.io/', recommendations: [{ title: 'Other site fix' }] },
          { id: SITE_AUDIT, url: 'https://shop.com/', recommendations: [{ title: 'Shop only fix' }] },
        ],
      });
    }
    if (path.includes('/projection')) return json({}, 404);
    return json({});
  });
  useWorkspaceStore.setState({ sites: [{ id: SITE, domain: 'shop.com', label: null }], activeSiteId: SITE });
});

describe('Cite Ledger page per site', () => {
  it("reads the picked site's latest audit for the ledger, not the newest audit anywhere", async () => {
    render(<EvidenceRegistryPage />);
    await waitFor(() => screen.getByText('Site Pattern Registry'));
    const paths = apiFetch.mock.calls.map(([p]) => String(p));
    expect(paths).toContain(`/api/audits?limit=40&site_id=${SITE}`);
    expect(paths.some((p) => p.includes(`/audit/${SITE_AUDIT}/projection`))).toBe(true);
    expect(paths.some((p) => p.includes(`/audit/${OTHER_AUDIT}/projection`))).toBe(false);
  });

  it('shows only the site layer by default and the labelled global layer on request', async () => {
    render(<EvidenceRegistryPage />);
    await waitFor(() => screen.getByText('Shop only fix'));
    expect(screen.getByText('Site Pattern Registry')).toBeTruthy();
    expect(screen.queryByText('Other site fix')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'All my sites (global)' }));
    await waitFor(() => screen.getByText('Other site fix'));
    expect(screen.getByText('Cross-site Pattern Registry')).toBeTruthy();
    expect(screen.getByText(/not verified findings for any one site/)).toBeTruthy();
    expect(screen.getByText(/Seen on other\.io/)).toBeTruthy();
  });

  it('without a picked site, sends no site_id and shows the global layer', async () => {
    useWorkspaceStore.setState({ sites: [], activeSiteId: null });
    render(<EvidenceRegistryPage />);
    await waitFor(() => screen.getByText('Other site fix'));
    const paths = apiFetch.mock.calls.map(([p]) => String(p));
    expect(paths.some((p) => p.includes('site_id='))).toBe(false);
    expect(screen.queryByRole('button', { name: 'All my sites (global)' })).toBeNull();
  });
});
