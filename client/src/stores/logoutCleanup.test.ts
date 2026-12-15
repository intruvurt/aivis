// @vitest-environment happy-dom
/**
 * REMEDIATION_PLAN PR-P2-08: logout left the previous account's report, audit
 * history and workspace in memory and in localStorage, so the next account in
 * the same browser saw them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/core.js', () => ({ apiFetch: vi.fn() }));

const { useAuthStore, PER_ACCOUNT_STORAGE_KEYS } = await import('./authStore.js');
const { useAnalysisStore } = await import('./analysisStore.js');
const { useWorkspaceStore } = await import('./workspaceStore.js');

describe('logout clears per-account client state', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 204 }))
    );
  });

  it('resets the report, history and workspace stores and their storage', () => {
    useAnalysisStore.setState({
      result: { url: 'https://previous-account.example' } as any,
      history: [{ url: 'https://previous-account.example' } as any],
    });
    useWorkspaceStore.setState({
      workspaces: [{ workspaceId: 'ws_prev' } as any],
      activeWorkspaceId: 'ws_prev',
    });
    localStorage.setItem('aivis-analysis', '{"state":{"history":[1]}}');
    localStorage.setItem('aivis-workspace', '{"state":{"activeWorkspaceId":"ws_prev"}}');

    useAuthStore.getState().logout();

    expect(useAnalysisStore.getState().result).toBeNull();
    expect(useAnalysisStore.getState().history).toEqual([]);
    expect(useWorkspaceStore.getState().workspaces).toEqual([]);
    expect(useWorkspaceStore.getState().activeWorkspaceId).toBeNull();
    for (const key of PER_ACCOUNT_STORAGE_KEYS) {
      expect(localStorage.getItem(key)).toBeNull();
    }
  });
});
