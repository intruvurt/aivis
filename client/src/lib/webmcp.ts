const WEBMCP_HEADER_VALUE = 'true';

/**
 * WebMCP tool definition (WebMCP spec, ModelContextTool dictionary).
 *
 * `execute` is the required callback that is invoked when an agent calls the
 * tool. It receives the validated input object and may return a promise.
 */
export interface WebMcpToolDefinition {
    name: string;
    title?: string;
    description: string;
    inputSchema?: Record<string, unknown>;
    execute: (input: Record<string, unknown>) => Promise<unknown>;
    annotations?: {
        readOnlyHint?: boolean;
        untrustedContentHint?: boolean;
    };
}

/**
 * WebMCP registerTool options (ModelContextRegisterToolOptions dictionary).
 *
 * `signal`: an AbortSignal that unregisters the tool when aborted.
 * `exposedTo`: optional list of origins this tool is exposed to.
 */
export interface WebMcpRegisterToolOptions {
    signal?: AbortSignal;
    exposedTo?: string[];
}

export interface WebMcpRegistrationState {
    supported: boolean;
    registered: boolean;
    error?: Error;
}

function parseResponseJson(response: Response): Promise<unknown> {
    return response
        .json()
        .catch(() => ({}))
        .then((payload) => {
            if (!response.ok) {
                const message =
                    (payload && typeof payload === 'object' && 'error' in payload ? (payload as any).error : null) ||
                    `Request failed with status ${response.status}`;
                throw new Error(String(message));
            }

            return payload;
        });
}

async function postJson(url: string, body?: unknown): Promise<unknown> {
    const response = await fetch(url, {
        method: 'POST',
        credentials: 'include',
        headers: {
            'Content-Type': 'application/json',
            'x-webmcp': WEBMCP_HEADER_VALUE,
            'x-aivis-agent': WEBMCP_HEADER_VALUE,
        },
        body: JSON.stringify(body || {}),
    });

    return parseResponseJson(response);
}

/**
 * ModelContext surface per the WebMCP spec.
 *
 * The spec exposes `document.modelContext`; some preview builds also expose
 * `navigator.modelContext`. We probe both to remain forward-compatible.
 */
interface ModelContextLike {
    registerTool(
        tool: WebMcpToolDefinition,
        options?: WebMcpRegisterToolOptions,
    ): Promise<void> | void;
}

type ModelContextHost = {
    modelContext?: ModelContextLike;
};

const documentHost = typeof document !== 'undefined' ? (document as unknown as ModelContextHost) : undefined;
const navigatorHost = typeof navigator !== 'undefined' ? (navigator as unknown as ModelContextHost) : undefined;

function getModelContext(): ModelContextLike | undefined {
    const ctx = documentHost?.modelContext ?? navigatorHost?.modelContext;
    return ctx && typeof ctx.registerTool === 'function' ? ctx : undefined;
}

export function isWebMcpSupported(): boolean {
    return getModelContext() !== undefined;
}

let registeredTools = false;

export interface RegisterToolsOptions {
    signal?: AbortSignal;
}

/**
 * Registers the AiVIS WebMCP tool set with the browser's ModelContext.
 *
 * Pass an AbortController signal to tie tool lifetime to the caller:
 * when the signal aborts, the browser unregisters every tool automatically.
 *
 * If no signal is provided, tools stay registered for the page lifetime
 * (equivalent to the page-level boot in webmcp-registration).
 */
export async function registerAivisWebMCPTools(options?: RegisterToolsOptions): Promise<void> {
    const modelContext = getModelContext();
    if (!modelContext) return;
    if (registeredTools) return;

    const registerOptions: WebMcpRegisterToolOptions = options?.signal
        ? { signal: options.signal }
        : {};

    const register = (tool: WebMcpToolDefinition): void => {
        const result = modelContext.registerTool(tool, registerOptions);
        if (result && typeof result.catch === 'function') {
            result.catch((err: unknown) => {
                console.warn(`[webmcp] registerTool(${tool.name}) rejected:`, err);
            });
        }
    };

    register({
        name: 'runAivisAudit',
        title: 'Run AiVIS audit',
        description:
            'Execute a complete AI visibility audit and return the CITE LEDGER score with BRAG-based findings and recommendations.',
        inputSchema: {
            type: 'object',
            properties: {
                url: { type: 'string', format: 'uri' },
                forceRefresh: { type: 'boolean', default: false },
            },
            required: ['url'],
        },
        execute: async (params) => postJson('/api/webmcp/audit', params),
    });

    register({
        name: 'createGithubFixPR',
        title: 'Create GitHub fix PR',
        description:
            'Generate an AiVIS Cite Ledger Auto Score remediation task and create a GitHub pull request using audit evidence.',
        inputSchema: {
            type: 'object',
            properties: {
                auditId: { type: 'string' },
                repoOwner: { type: 'string' },
                repoName: { type: 'string' },
                branch: { type: 'string', default: 'main' },
            },
            required: ['auditId', 'repoOwner', 'repoName'],
        },
        execute: async (params) => postJson('/api/webmcp/create-pr', params),
    });

    register({
        name: 'listGithubIssues',
        title: 'List GitHub issues',
        description:
            'Retrieve existing GitHub issues from a connected repository for analysis and workflow management.',
        inputSchema: {
            type: 'object',
            properties: {
                repoOwner: { type: 'string' },
                repoName: { type: 'string' },
                state: {
                    type: 'string',
                    enum: ['open', 'closed', 'all'],
                    default: 'open',
                },
                perPage: { type: 'number', default: 30 },
            },
            required: ['repoOwner', 'repoName'],
        },
        execute: async (params) => postJson('/api/webmcp/github/issues/list', params),
    });

    register({
        name: 'commentGithubIssue',
        title: 'Comment on GitHub issue',
        description:
            'Add a comment to an existing GitHub issue within a connected repository.',
        inputSchema: {
            type: 'object',
            properties: {
                repoOwner: { type: 'string' },
                repoName: { type: 'string' },
                issueNumber: { type: 'number' },
                comment: { type: 'string' },
            },
            required: ['repoOwner', 'repoName', 'issueNumber', 'comment'],
        },
        execute: async (params) => postJson('/api/webmcp/github/issues/comment', params),
    });

    register({
        name: 'runCompetitorAnalysis',
        title: 'Run competitor analysis',
        description:
            'Compare your site against tracked competitors and return category-level score deltas, gap analysis, and prioritized citation opportunities.',
        inputSchema: {
            type: 'object',
            properties: {
                targetUrl: {
                    type: 'string',
                    format: 'uri',
                    description: 'Your primary site URL',
                },
                competitors: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Specific competitor URLs to include (optional — defaults to all tracked)',
                },
            },
            required: ['targetUrl'],
        },
        execute: async (params) => postJson('/api/webmcp/competitor-analysis', params),
    });

    register({
        name: 'testCitationPresence',
        title: 'Test citation presence',
        description:
            'Test whether your brand is cited by AI answer engines across ChatGPT, Perplexity, Claude, and Gemini. Returns a citation presence matrix, mention rate, and query-level evidence.',
        inputSchema: {
            type: 'object',
            properties: {
                brandName: {
                    type: 'string',
                    description: 'Brand name or domain to test citation presence for',
                },
                queries: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Test queries to run. If omitted, queries are generated automatically.',
                },
            },
            required: ['brandName'],
        },
        execute: async (params) => postJson('/api/webmcp/citation-test', params),
    });

    register({
        name: 'getBillingStatus',
        title: 'Get billing status',
        description:
            "Read the current user's subscription tier, monthly audit usage, remaining quota, and per-action agent usage breakdown. Use this before attempting quota-limited operations to avoid unnecessary 429 errors.",
        inputSchema: {
            type: 'object',
            properties: {},
        },
        execute: async () => {
            const response = await fetch('/api/webmcp/billing-status', {
                method: 'GET',
                credentials: 'include',
                headers: { 'x-webmcp': WEBMCP_HEADER_VALUE, 'x-aivis-agent': WEBMCP_HEADER_VALUE },
            });
            return parseResponseJson(response);
        },
    });

    register({
        name: 'requestCheckout',
        title: 'Request checkout',
        description:
            'Generate a Stripe checkout URL for the user to upgrade their plan. Returns a checkout_url that MUST be surfaced to the user — agents cannot complete payment autonomously. Always confirm with the user before calling this tool.',
        inputSchema: {
            type: 'object',
            properties: {
                plan: {
                    type: 'string',
                    enum: ['starter', 'alignment', 'signal', 'agency'],
                    description: 'Target subscription plan to upgrade to',
                },
            },
            required: ['plan'],
        },
        execute: async (params) => postJson('/api/webmcp/request-checkout', params),
    });

    register({
        name: 'connectGithubRepo',
        title: 'Connect GitHub repo',
        description:
            'Start GitHub OAuth authentication to enable repository access, issue management, and automated pull request creation.',
        inputSchema: {
            type: 'object',
            properties: {
                redirect: {
                    type: 'string',
                    default: '/app',
                },
            },
        },
        execute: async (params) => {
            const response = await postJson('/api/webmcp/connect-github', params || {});

            if (response && typeof response === 'object' && 'authorization_url' in response) {
                const authorizationUrl = String((response as any).authorization_url);
                if (authorizationUrl) {
                    window.location.assign(authorizationUrl);
                }
            }

            return {
                status: 'redirecting',
                authorization_url: response && typeof response === 'object' ? (response as any).authorization_url || null : null,
            };
        },
    });

    registeredTools = true;
}
