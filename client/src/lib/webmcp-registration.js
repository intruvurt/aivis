const WEBMCP_HEADER_VALUE = 'true';

function parseResponseJson(response) {
  return response
    .json()
    .catch(() => ({}))
    .then((payload) => {
      if (!response.ok) {
        const message = payload?.error || `Request failed with status ${response.status}`;
        throw new Error(message);
      }

      return payload;
    });
}

async function postJson(url, body) {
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

// WebMCP spec: document.modelContext (navigator.modelContext supported as a
// forward-compat fallback for older preview builds).
function getModelContext() {
  const docCtx = typeof document !== 'undefined' && document.modelContext;
  const navCtx = typeof navigator !== 'undefined' && navigator.modelContext;
  const ctx = docCtx || navCtx;
  return ctx && typeof ctx.registerTool === 'function' ? ctx : null;
}

let registeredTools = false;

/**
 * Registers the AiVIS WebMCP tool set.
 *
 * Pass an AbortController signal to tie tool lifetime to the caller: when the
 * signal aborts, the browser unregisters every tool automatically (WebMCP spec
 * §4.2.2 ModelContextRegisterToolOptions.signal).
 *
 * Without a signal the tools stay registered for the page lifetime.
 */
export async function registerAivisWebMCPTools(options) {
  const modelContext = getModelContext();
  if (!modelContext) return;
  if (registeredTools) return;

  const registerOptions = options && options.signal ? { signal: options.signal } : {};

  const register = (tool) => {
    const result = modelContext.registerTool(tool, registerOptions);
    if (result && typeof result.catch === 'function') {
      result.catch((err) => {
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
    description: 'Add a comment to an existing GitHub issue within a connected repository.',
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

      if (response?.authorization_url) {
        window.location.assign(response.authorization_url);
      }

      return {
        status: 'redirecting',
        authorization_url: response?.authorization_url || null,
      };
    },
  });

  registeredTools = true;
}

function initializeWebMCPRegistration() {
  registerAivisWebMCPTools().catch((err) => {
    console.warn('[webmcp-registration] Tool registration failed:', err?.message || err);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeWebMCPRegistration);
} else {
  initializeWebMCPRegistration();
}
