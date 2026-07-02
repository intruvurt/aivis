const WEBMCP_HEADER_VALUE = 'true';

export interface WebMcpToolDefinition {
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    handler: (params: unknown) => Promise<unknown>;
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

interface WebMcpNavigator extends Navigator {
    modelContext?: {
        registerTool(tool: WebMcpToolDefinition): void;
    };
}

const browserNavigator = navigator as WebMcpNavigator;

export function isWebMcpSupported(): boolean {
    return (
        typeof browserNavigator !== 'undefined' &&
        typeof browserNavigator.modelContext !== 'undefined' &&
        typeof browserNavigator.modelContext?.registerTool === 'function'
    );
}

let registeredTools = false;

export async function registerAivisWebMCPTools(): Promise<void> {
    if (!isWebMcpSupported()) return;
    if (registeredTools) return;

    const modelContext = browserNavigator.modelContext!;

    modelContext.registerTool({
        name: 'runAivisAudit',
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
        handler: async (params) => postJson('/api/webmcp/audit', params),
    });

    modelContext.registerTool({
        name: 'createGithubFixPR',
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
        handler: async (params) => postJson('/api/webmcp/create-pr', params),
    });

    modelContext.registerTool({
        name: 'listGithubIssues',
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
        handler: async (params) => postJson('/api/webmcp/github/issues/list', params),
    });

    modelContext.registerTool({
        name: 'commentGithubIssue',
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
        handler: async (params) => postJson('/api/webmcp/github/issues/comment', params),
    });

    modelContext.registerTool({
        name: 'runCompetitorAnalysis',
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
        handler: async (params) => postJson('/api/webmcp/competitor-analysis', params),
    });

    modelContext.registerTool({
        name: 'testCitationPresence',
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
        handler: async (params) => postJson('/api/webmcp/citation-test', params),
    });

    modelContext.registerTool({
        name: 'getBillingStatus',
        description:
            "Read the current user's subscription tier, monthly audit usage, remaining quota, and per-action agent usage breakdown. Use this before attempting quota-limited operations to avoid unnecessary 429 errors.",
        inputSchema: {
            type: 'object',
            properties: {},
        },
        handler: async () => {
            const response = await fetch('/api/webmcp/billing-status', {
                method: 'GET',
                credentials: 'include',
                headers: { 'x-webmcp': WEBMCP_HEADER_VALUE, 'x-aivis-agent': WEBMCP_HEADER_VALUE },
            });
            return parseResponseJson(response);
        },
    });

    modelContext.registerTool({
        name: 'requestCheckout',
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
        handler: async (params) => postJson('/api/webmcp/request-checkout', params),
    });

    modelContext.registerTool({
        name: 'connectGithubRepo',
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
        handler: async (params) => {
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

export async function initializeAivisWebMCPRegistration(): Promise<void> {
    if (!isWebMcpSupported()) return;
    await registerAivisWebMCPTools();
}
