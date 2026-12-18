import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({
  listAuditLists: vi.fn(),
  estimateAuditList: vi.fn(),
  startAuditList: vi.fn(),
  getAuditList: vi.fn(),
  cancelAuditList: vi.fn(),
}));
vi.mock('../api.js', () => api);

import AuditListPanel from '../components/crawl/AuditListPanel.js';

function estimate(over: any = {}) {
  return {
    success: true,
    max_urls: 500,
    urls: ['https://a.com/', 'https://b.com/', 'https://c.com/'],
    invalid: [],
    duplicates: 1,
    over_limit: 0,
    running_lists: 0,
    cost: {
      count: 3,
      fromMonthly: 2,
      fromPackCredits: 1,
      notCovered: 0,
      monthlyRemaining: 2,
      packCredits: 4,
    },
    ...over,
  };
}

function renderPanel(props: any = {}) {
  return render(
    <MemoryRouter>
      <AuditListPanel {...props} />
    </MemoryRouter>
  );
}

describe('Audit a list of URLs', () => {
  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    api.listAuditLists.mockResolvedValue({ success: true, data: [] });
  });

  it('shows the cost before anything starts, then starts with the confirmed count', async () => {
    api.estimateAuditList.mockResolvedValue(estimate());
    api.startAuditList.mockResolvedValue({ success: true, data: { id: 'L1' } });
    api.getAuditList.mockResolvedValue({
      success: true,
      data: {
        id: 'L1',
        name: null,
        status: 'running',
        total: 3,
        stop_reason: null,
        created_at: '',
        finished_at: null,
        counts: { waiting: 3 },
        items: [],
      },
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Page addresses/), {
      target: { value: 'a.com\nb.com\nc.com\na.com' },
    });
    fireEvent.click(screen.getByText('Check cost'));
    await screen.findByText('3 pages ready to audit.');
    expect(
      screen.getByText(
        /Uses 3 audits, 1 per page: 2 audits from this month's plan and 1 pack credit\./
      )
    ).toBeTruthy();
    expect(screen.getByText(/1 duplicate removed/)).toBeTruthy();
    expect(api.startAuditList).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Use 3 audits and start'));
    await waitFor(() =>
      expect(api.startAuditList).toHaveBeenCalledWith(
        ['https://a.com/', 'https://b.com/', 'https://c.com/'],
        3,
        undefined
      )
    );
    await screen.findByText('0 of 3 pages done', { exact: false });
  });

  it('offers to audit only the covered pages when the plan runs short', async () => {
    api.estimateAuditList
      .mockResolvedValueOnce(
        estimate({
          cost: {
            count: 3,
            fromMonthly: 1,
            fromPackCredits: 0,
            notCovered: 2,
            monthlyRemaining: 1,
            packCredits: 0,
          },
        })
      )
      .mockResolvedValueOnce(
        estimate({
          urls: ['https://a.com/'],
          cost: {
            count: 1,
            fromMonthly: 1,
            fromPackCredits: 0,
            notCovered: 0,
            monthlyRemaining: 1,
            packCredits: 0,
          },
        })
      );
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Page addresses/), {
      target: { value: 'a.com\nb.com\nc.com' },
    });
    fireEvent.click(screen.getByText('Check cost'));
    await screen.findByText('You have audits for 1 of these 3 pages.');
    expect(screen.queryByText(/and start$/)).toBeNull();
    fireEvent.click(screen.getByText('Audit the first 1 only'));
    await waitFor(() => expect(api.estimateAuditList).toHaveBeenLastCalledWith('https://a.com/'));
    await screen.findByText('Use 1 audit and start');
  });

  it('can fill the list from the crawl that just ran', async () => {
    renderPanel({ crawledUrls: ['https://x.com/', 'https://x.com/a'] });
    fireEvent.click(await screen.findByText('Use the 2 pages from this crawl'));
    expect((screen.getByLabelText(/Page addresses/) as HTMLTextAreaElement).value).toBe(
      'https://x.com/\nhttps://x.com/a'
    );
  });

  it('opens a running list and shows each page with its audit link', async () => {
    api.listAuditLists.mockResolvedValue({
      success: true,
      data: [
        {
          id: 'L9',
          name: 'Clients',
          status: 'running',
          total: 2,
          created_at: new Date().toISOString(),
        },
      ],
    });
    api.getAuditList.mockResolvedValue({
      success: true,
      data: {
        id: 'L9',
        name: 'Clients',
        status: 'running',
        total: 2,
        stop_reason: null,
        created_at: '',
        finished_at: null,
        counts: { completed: 1, auditing: 1 },
        items: [
          {
            id: 'i1',
            position: 1,
            url: 'https://a.com/',
            status: 'completed',
            audit_id: 'job-1',
            score: 64,
            error: null,
            charged_via: 'monthly',
          },
          {
            id: 'i2',
            position: 2,
            url: 'https://b.com/',
            status: 'auditing',
            audit_id: 'job-2',
            score: null,
            error: null,
            charged_via: 'monthly',
          },
        ],
      },
    });
    api.cancelAuditList.mockResolvedValue({ success: true });
    renderPanel();
    const link = await screen.findByText('Score 64');
    expect(link.closest('a')?.getAttribute('href')).toBe('/app/audits/job-1');
    expect(screen.getByText('Auditing now')).toBeTruthy();
    fireEvent.click(screen.getByText('Stop after this page'));
    await waitFor(() => expect(api.cancelAuditList).toHaveBeenCalledWith('L9'));
  });
});
