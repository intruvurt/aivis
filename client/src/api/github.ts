/**
 * api/github.ts — GitHub App (Auto Score Fix PR) API
 */
import { apiFetch } from './core.js';

export interface GitHubAppStatus {
    configured: boolean;
    installed: boolean;
    workspace_id?: string;
    app?: { name?: string; slug?: string; installUrl?: string } | null;
    installation: {
        workspace_id: string | null;
        installation_id: number;
        account_login: string;
        account_type: string;
        repo_selection: 'all' | 'selected' | string;
        created_at?: string;
    } | null;
}

export interface GitHubAppRepo {
    full_name: string;
    name: string;
    owner: string;
    default_branch: string;
    private: boolean;
}

export interface GitHubAppBranch {
    name: string;
    protected: boolean;
}

export interface GitHubAppPRFile {
    path: string;
    content: string;
    operation: 'create' | 'update';
    justification: string;
}

export interface CreateGitHubAppPRPayload {
    owner: string;
    repo: string;
    baseBranch: string;
    title: string;
    body: string;
    files: GitHubAppPRFile[];
}

export function getGitHubAppStatus() {
    return apiFetch<GitHubAppStatus>('/api/github-app/status', { method: 'GET' });
}

export function listGitHubAppRepos(page = 1) {
    return apiFetch<{ repos: GitHubAppRepo[]; total: number }>(
        `/api/github-app/repos?page=${encodeURIComponent(String(page))}`,
        { method: 'GET' },
    );
}

export function listGitHubAppBranches(owner: string, repo: string) {
    return apiFetch<{ branches: GitHubAppBranch[] }>(
        `/api/github-app/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`,
        { method: 'GET' },
    );
}

export function createGitHubAppPR(payload: CreateGitHubAppPRPayload) {
    return apiFetch<{ pr_number: number; pr_url: string; branch: string }>(
        '/api/github-app/create-pr',
        { method: 'POST', body: JSON.stringify(payload) },
    );
}
