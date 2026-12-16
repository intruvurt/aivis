// @vitest-environment happy-dom
import React from 'react';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../hooks/usePageMeta.js', () => ({ usePageMeta: () => undefined }));

const api = vi.hoisted(() => ({ listScanPrompts: vi.fn(), bindPrompt: vi.fn() }));
vi.mock('../services/promptBindingApi.js', () => api);

import PromptBindingPage from './PromptBindingPage.js';

const base = { scan_id: 's1', scan_domain: 'acme.example' };

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/app/prompt-binding/s1']}>
      <Routes>
        <Route path="/app/prompt-binding/:scanId" element={<PromptBindingPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PromptBindingPage', () => {
  beforeEach(() => {
    api.listScanPrompts.mockReset();
    api.bindPrompt.mockReset();
  });

  it('shows unbound prompts with a bind button for the audited domain', async () => {
    api.listScanPrompts.mockResolvedValue({
      ok: true,
      error: null,
      prompts: [{ ...base, scan_query_id: 'q1', query: 'best crm tools', brand_id: null }],
    });
    renderPage();
    expect(await screen.findByText('best crm tools')).toBeTruthy();
    expect(screen.getByText(/Not bound yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Bind to acme.example/ })).toBeTruthy();
  });

  it('shows bound prompts without a bind button', async () => {
    api.listScanPrompts.mockResolvedValue({
      ok: true,
      error: null,
      prompts: [{ ...base, scan_query_id: 'q1', query: 'best crm tools', brand_id: 'acme.example' }],
    });
    renderPage();
    expect(await screen.findByText(/Bound to acme.example/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Bind to/ })).toBeNull();
  });

  it('binds only after the owner clicks, then reloads the list', async () => {
    api.listScanPrompts
      .mockResolvedValueOnce({
        ok: true,
        error: null,
        prompts: [{ ...base, scan_query_id: 'q1', query: 'best crm tools', brand_id: null }],
      })
      .mockResolvedValueOnce({
        ok: true,
        error: null,
        prompts: [{ ...base, scan_query_id: 'q1', query: 'best crm tools', brand_id: 'acme.example' }],
      });
    api.bindPrompt.mockResolvedValue({ ok: true, error: null });
    renderPage();
    expect(api.bindPrompt).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: /Bind to acme.example/ }));
    await waitFor(() => expect(api.bindPrompt).toHaveBeenCalledWith('q1', 'acme.example'));
    expect(await screen.findByText(/Bound to acme.example/)).toBeTruthy();
  });

  it('shows the server error for a row when binding is refused', async () => {
    api.listScanPrompts.mockResolvedValue({
      ok: true,
      error: null,
      prompts: [{ ...base, scan_query_id: 'q1', query: 'best crm tools', brand_id: null }],
    });
    api.bindPrompt.mockResolvedValue({ ok: false, error: 'Brand must be the audited domain of this scan.' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: /Bind to acme.example/ }));
    expect(await screen.findByText('Brand must be the audited domain of this scan.')).toBeTruthy();
  });
});
