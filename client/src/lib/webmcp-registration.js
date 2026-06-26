const WEBMCP_HEADER_VALUE = 'true';

function parseResponseJson(response) {
  return response
    .json()
    .catch(() => ({}))
    .then((payload) => {
      if (!response.ok) {
        const message = payload?.error || `Request failed with ${response.status}`;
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

export async function registerAivisWebMCPTools() {
  if (!('modelContext' in navigator)) return;

  const modelContext = navigator.modelContext;

  modelContext.registerTool({
    name: 'runAivisAudit',
    description: 'Run a full AI visibility audit and return CITE LEDGER score with BRAG findings.',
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
    description: 'Queue an AiVIS Cite Ledger Auto Score Fix job and create a GitHub PR from audit evidence.',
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
    description: 'Read existing GitHub issues for a connected repository.',
    inputSchema: {
      type: 'object',
      properties: {
        repoOwner: { type: 'string' },
        repoName: { type: 'string' },
        state: { type: 'string', enum: ['open', 'closed', 'all'], default: 'open' },
        perPage: { type: 'number', default: 30 },
      },
      required: ['repoOwner', 'repoName'],
    },
    handler: async (params) => postJson('/api/webmcp/github/issues/list', params),
  });

  modelContext.registerTool({
    name: 'commentGithubIssue',
    description: 'Post a comment to an existing GitHub issue in a connected repository.',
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
    description: 'Compare your site against tracked competitors. Returns category-level score deltas, gap analysis, and prioritized opportunities.',
    inputSchema: {
      type: 'object',
      properties: {
        targetUrl: { type: 'string', format: 'uri', description: 'Your primary site URL' },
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
    description: 'Test whether your brand is cited by AI answer engines (ChatGPT, Perplexity, Claude, Gemini). Returns citation presence matrix and mention rate.',
    inputSchema: {
      type: 'object',
      properties: {
        brandName: { type: 'string', description: 'Brand name or domain to test citation for' },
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
    name: 'connectGithubRepo',
    description: 'Initiate GitHub OAuth connection for repository reads and PR automation.',
    inputSchema: {
      type: 'object',
      properties: {
        redirect: { type: 'string', default: '/app' },
      },
    },
    handler: async (params) => {
      const response = await postJson('/api/webmcp/connect-github', params || {});
      if (response?.authorization_url) {
        window.location.assign(response.authorization_url);
      }
      return { status: 'redirecting', authorization_url: response?.authorization_url || null };
    },
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    registerAivisWebMCPTools().catch((err) => {
      console.warn('[webmcp-registration] registration failed:', err?.message || err);
    });
  });
} else {
  registerAivisWebMCPTools().catch((err) => {
    console.warn('[webmcp-registration] registration failed:', err?.message || err);
  });
}

