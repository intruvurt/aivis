import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  ArrowLeft,
  Copy,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Loader2,
  Terminal,
  Wrench,
  Shield,
  Zap,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  BookOpen,
  Key,
  Globe,
  BarChart3,
  FileSearch,
  Users,
  Activity,
  Server,
  Lock,
  Cpu,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useAuthStore } from '../stores/authStore.js';
import { meetsMinimumTier, type CanonicalTier } from '@aivis/shared-types';
import UpgradeWall from '../components/UpgradeWall.js';
import FeatureInstruction from '../components/FeatureInstruction.js';
import apiFetch from '../utils/api.js';
import Spinner from '../components/Spinner.js';
import { API_URL } from '../config.js';

/* ── Types ─────────────────────────────────────────────────────── */

interface MCPTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  requiredScope?: string;
}

interface MCPServerInfo {
  name: string;
  version: string;
  protocol: string;
  tools_count: number;
  auth_methods: string[];
}

interface ToolDetail {
  label: string;
  summary: string;
  bestFor: string;
  evidenceReturned: string;
  nextStep: string;
  inputHelp?: Record<string, string>;
  examplePrompt?: string;
  callout?: string;
}

interface ToolCategory {
  label: string;
  summary: string;
  icon: React.ReactNode;
  tools: string[];
}

type ConnectionStatus = 'idle' | 'testing' | 'connected' | 'failed';

/* ── Tool icon map ─────────────────────────────────────────────── */

const TOOL_ICONS: Record<string, React.ReactNode> = {
  run_audit: <Zap className="h-4 w-4 text-cyan-400" />,
  get_audit: <FileSearch className="h-4 w-4 text-blue-400" />,
  list_audits: <BarChart3 className="h-4 w-4 text-emerald-400" />,
  get_analytics: <Activity className="h-4 w-4 text-violet-400" />,
  get_evidence: <BookOpen className="h-4 w-4 text-amber-400" />,
  run_page_validation: <Shield className="h-4 w-4 text-orange-400" />,
  list_competitors: <Users className="h-4 w-4 text-pink-400" />,
  get_usage: <Globe className="h-4 w-4 text-teal-400" />,
  run_citation_test: <Terminal className="h-4 w-4 text-indigo-400" />,
};

const TOOL_TIERS: Record<string, string> = {
  run_audit: 'Starter+',
  get_audit: 'Alignment+',
  list_audits: 'Alignment+',
  get_analytics: 'Alignment+',
  get_evidence: 'Alignment+',
  run_page_validation: 'Scorefix',
  list_competitors: 'Signal+',
  get_usage: 'Alignment+',
  run_citation_test: 'Signal+',
  validate_queries_evidence: 'Signal+',
};

const TOOL_DETAILS: Record<string, ToolDetail> = {
  run_audit: {
    label: 'Run a citation scan',
    summary: 'Checks one page and records whether AI answers can cite it with evidence.',
    bestFor: 'Starting a new visibility check from an agent or workflow.',
    evidenceReturned:
      'Scan status, scan ID, cited or uncited findings, and follow-up links when available.',
    nextStep:
      'Use the scan ID with “Open a completed scan” to review the evidence after processing finishes.',
    inputHelp: {
      url: 'The public page to scan. Use the full website address, such as https://example.com.',
      entity: 'Optional brand, product, or topic name that should be checked in the answers.',
    },
    examplePrompt: 'Run an AiVIS citation scan for https://example.com and show the evidence gaps.',
    callout: 'Writes a new scan record.',
  },
  get_audit: {
    label: 'Open a completed scan',
    summary: 'Retrieves the stored result for one scan so the agent can read the evidence.',
    bestFor: 'Reviewing a scan that has already finished.',
    evidenceReturned:
      'Visibility score, cited sources, missing citation gaps, and trace details tied to the scan.',
    nextStep: 'Use the findings to prepare a fix plan or export the evidence for review.',
    inputHelp: {
      audit_id: 'The scan ID returned by a previous scan.',
      scan_id: 'The scan ID returned by a previous scan.',
    },
    examplePrompt: 'Open scan 123 and summarize only the citation gaps.',
    callout: 'Read only.',
  },
  list_audits: {
    label: 'Review recent scans',
    summary:
      'Lists recent scans for the workspace so the agent can find the right evidence record.',
    bestFor: 'Finding the latest scan before opening the full result.',
    evidenceReturned: 'Scan IDs, target pages, dates, status, and summary scores when available.',
    nextStep: 'Choose a scan ID, then open the completed scan for full evidence.',
    inputHelp: {
      limit: 'How many recent scans to return.',
      url: 'Optional page address to narrow the list.',
    },
    examplePrompt: 'List the five most recent scans and identify which one needs review.',
    callout: 'Read only.',
  },
  get_analytics: {
    label: 'Review score movement',
    summary: 'Shows how visibility evidence has changed across recent scans.',
    bestFor: 'Checking whether fixes are improving citation readiness over time.',
    evidenceReturned: 'Score history, trend direction, and recent evidence movement.',
    nextStep: 'Investigate any drop by opening the scans behind the trend.',
    inputHelp: {
      days: 'Number of days to review.',
    },
    examplePrompt: 'Show the last 30 days of score movement and flag any decline.',
    callout: 'Read only.',
  },
  get_evidence: {
    label: 'Read citation evidence',
    summary: 'Returns the proof behind a scan finding instead of only a summary score.',
    bestFor: 'Checking why a page was cited, missed, or marked as uncited.',
    evidenceReturned: 'Queries tested, source matches, citation state, and trace metadata.',
    nextStep: 'Use the evidence to decide what page structure or entity language needs correction.',
    inputHelp: {
      audit_id: 'The scan ID to inspect.',
      scan_id: 'The scan ID to inspect.',
      query: 'Optional question or topic to filter the evidence.',
    },
    examplePrompt: 'Pull the citation evidence for scan 123 and group the uncited answers.',
    callout: 'Read only.',
  },
  run_page_validation: {
    label: 'Check page readiness',
    summary: 'Tests whether a page has the technical signals needed for reliable AI reading.',
    bestFor: 'Checking a page before or after remediation work.',
    evidenceReturned: 'Readability, structured data, crawler access, and page response checks.',
    nextStep: 'Fix blockers, then run a new citation scan to verify the result.',
    inputHelp: {
      url: 'The public page to validate.',
    },
    examplePrompt: 'Check whether https://example.com is ready for AI citation and list fixes.',
    callout: 'Writes a validation record when available.',
  },
  list_competitors: {
    label: 'Review compared entities',
    summary: 'Lists competitor entities already tracked for the workspace.',
    bestFor: 'Understanding which alternatives are included in comparison scans.',
    evidenceReturned: 'Tracked names, domains, and comparison context when available.',
    nextStep: 'Use competitor context when reviewing displacement or missed citation findings.',
    examplePrompt:
      'List tracked competitors and show which ones appear in recent citation evidence.',
    callout: 'Read only.',
  },
  get_usage: {
    label: 'Check monthly scan use',
    summary: 'Shows current scan usage against the workspace tier limit.',
    bestFor: 'Knowing how many scans remain before scheduling more work.',
    evidenceReturned: 'Current tier, scans used, and remaining monthly allowance when available.',
    nextStep: 'Plan scan volume or adjust the tier before a larger review.',
    examplePrompt: 'Check scan usage before running more audits.',
    callout: 'Read only.',
  },
  run_citation_test: {
    label: 'Test one citation question',
    summary: 'Checks whether a specific question leads AI answers to mention and cite the entity.',
    bestFor: 'Testing a focused buyer question or comparison question.',
    evidenceReturned: 'Answer presence, citation state, source matches, and uncited gaps.',
    nextStep: 'Use failed questions to improve page copy, schema, and source authority.',
    inputHelp: {
      query: 'The exact question to test.',
      url: 'The page that should be cited.',
      entity: 'The brand, product, or topic that should appear in the answer.',
    },
    examplePrompt: 'Test whether “best tools for AI citation tracking” cites our page.',
    callout: 'Runs a live evidence check.',
  },
  validate_queries_evidence: {
    label: 'Check query evidence quality',
    summary: 'Reviews whether tested questions have enough supporting source evidence.',
    bestFor: 'Finding weak questions before relying on them in a scan report.',
    evidenceReturned: 'Evidence coverage by question and gaps that need stronger source support.',
    nextStep: 'Rewrite weak questions or add stronger source material before rescanning.',
    inputHelp: {
      queries: 'The questions to review.',
      url: 'Optional page address used as the evidence target.',
    },
    examplePrompt: 'Check these questions for evidence quality before the next scan.',
    callout: 'Runs a live evidence review.',
  },
};

function getToolDetail(tool: MCPTool): ToolDetail {
  return (
    TOOL_DETAILS[tool.name] || {
      label: tool.name.replace(/_/g, ' '),
      summary: tool.description || 'Runs an AiVIS Cite Ledger action through the connected agent.',
      bestFor: 'Use when this action matches the evidence task being performed.',
      evidenceReturned: 'Returns the result supplied by the AiVIS Cite Ledger server.',
      nextStep: 'Review the returned evidence before taking action.',
      callout: 'Workspace tool.',
    }
  );
}

/* ── Setup configs ─────────────────────────────────────────────── */

function buildClaudeConfig(apiKey: string) {
  return JSON.stringify(
    {
      mcpServers: {
        aivis: {
          transport: 'http',
          url: 'https://api.aivis.biz/api/mcp',
          headers: {
            Authorization: `Bearer ${apiKey || 'avis_YOUR_API_KEY'}`,
          },
        },
      },
    },
    null,
    2
  );
}

function buildCursorConfig(apiKey: string) {
  return JSON.stringify(
    {
      mcpServers: {
        aivis: {
          url: 'https://api.aivis.biz/api/mcp',
          transport: 'http',
          headers: {
            Authorization: `Bearer ${apiKey || 'avis_YOUR_API_KEY'}`,
          },
        },
      },
    },
    null,
    2
  );
}

function buildCurlExample() {
  return `# List available tools
curl -H "Authorization: Bearer avis_YOUR_API_KEY" \\
  https://api.aivis.biz/api/mcp/tools

# Run an audit
curl -X POST \\
  -H "Authorization: Bearer avis_YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"run_audit","arguments":{"url":"https://example.com"}}' \\
  https://api.aivis.biz/api/mcp/call`;
}

/* ── Component ─────────────────────────────────────────────────── */

export default function McpConsolePage() {
  usePageMeta({
    title: 'Assistant Connection Console | AiVIS Cite Ledger',
    description:
      'Connect an AI work assistant to AiVIS Cite Ledger. Browse actions, test the connection, and set up Claude, Cursor, or another approved client.',
    path: '/mcp',
  });

  const user = useAuthStore((s) => s.user);
  const tier = (user?.tier || 'observer') as CanonicalTier;
  const hasAccess = meetsMinimumTier(tier, 'starter');

  /* ── State ─────────────────────────────────────── */
  const [serverInfo, setServerInfo] = useState<MCPServerInfo | null>(null);
  const [tools, setTools] = useState<MCPTool[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [connectionNote, setConnectionNote] = useState('');
  const [expandedTool, setExpandedTool] = useState<string | null>(null);
  const [setupTab, setSetupTab] = useState<'claude' | 'cursor' | 'curl'>('claude');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showSetup, setShowSetup] = useState(false);
  const [toolCallResult, setToolCallResult] = useState<Record<string, unknown> | null>(null);
  const [toolCallLoading, setToolCallLoading] = useState(false);
  const [activeToolCall, setActiveToolCall] = useState<string | null>(null);
  const [quickAuditUrl, setQuickAuditUrl] = useState('');
  const [creditBalance, setCreditBalance] = useState<number | null>(null);
  const [creditLoading, setCreditLoading] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);

  /* ── Fetch server info + tools on mount ─────────── */
  const fetchServerData = useCallback(async () => {
    if (!hasAccess) return;
    setConnectionStatus('testing');
    setConnectionNote('');

    try {
      const [infoRes, toolsRes] = await Promise.all([
        apiFetch(`${API_URL}/api/mcp`),
        apiFetch(`${API_URL}/api/mcp/tools`),
      ]);

      if (infoRes.ok) {
        const data = await infoRes.json();
        setServerInfo(data.server || data);
      }

      if (toolsRes.ok) {
        const data = await toolsRes.json();
        setTools(Array.isArray(data) ? data : data.tools || []);
        setConnectionStatus('connected');
        setConnectionNote(
          `Server reachable · ${(Array.isArray(data) ? data : data.tools || []).length} tools available`
        );
      } else if (toolsRes.status === 401 || toolsRes.status === 403) {
        setConnectionStatus('failed');
        setConnectionNote('Authentication required. Add an API key to connect.');
      } else {
        setConnectionStatus('failed');
        setConnectionNote(`Server returned ${toolsRes.status}`);
      }
    } catch {
      setConnectionStatus('failed');
      setConnectionNote('Cannot reach the connection server. Check the network or API URL.');
    }
  }, [hasAccess]);

  useEffect(() => {
    fetchServerData();
  }, [fetchServerData]);

  /* ── Credit balance ──────────────────────────────── */
  const fetchCreditBalance = useCallback(async () => {
    if (!hasAccess) return;
    setCreditLoading(true);
    try {
      const res = await apiFetch(`${API_URL}/api/agent/credits/balance`);
      if (res.ok) {
        const data = await res.json();
        setCreditBalance(Number(data.balance ?? 0));
      }
    } catch {
      // non-blocking
    } finally {
      setCreditLoading(false);
    }
  }, [hasAccess]);

  useEffect(() => {
    fetchCreditBalance();
  }, [fetchCreditBalance]);

  const handlePurchaseCredits = useCallback(
    async (plan: 'starter' | 'builder' | 'pro' = 'starter') => {
      setCheckoutLoading(true);
      try {
        const res = await apiFetch(`${API_URL}/api/agent/credits/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan }),
        });
        const data = await res.json();
        if (res.ok && data.checkout_url) {
          window.location.href = data.checkout_url;
        } else {
          toast.error(data.error || 'Failed to start checkout');
        }
      } catch {
        toast.error('Could not connect to checkout');
      } finally {
        setCheckoutLoading(false);
      }
    },
    []
  );

  /* ── Try a tool ─────────────────────────────────── */
  const pollRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup poll timer on unmount
  useEffect(
    () => () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    },
    []
  );

  const handleToolCall = useCallback(async (toolName: string, args: Record<string, unknown>) => {
    if (pollRef.current) {
      clearTimeout(pollRef.current);
      pollRef.current = null;
    }
    setToolCallLoading(true);
    setToolCallResult(null);
    setActiveToolCall(toolName);

    try {
      const res = await apiFetch(`${API_URL}/api/mcp/call`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: toolName, arguments: args }),
      });
      const data = await res.json();
      setToolCallResult(data);

      // Auto-poll for run_audit queued responses
      if (toolName === 'run_audit' && data?.content?.[0]?.text) {
        try {
          const inner = JSON.parse(data.content[0].text);
          if (inner.status === 'queued' && inner.status_endpoint) {
            const pollStatus = async (endpoint: string, attempts: number) => {
              if (attempts <= 0) {
                setToolCallResult({
                  content: [
                    {
                      type: 'text',
                      text: JSON.stringify(
                        {
                          ...inner,
                          status: 'timeout',
                          message: 'Audit timed out. Check audit history for results.',
                        },
                        null,
                        2
                      ),
                    },
                  ],
                });
                setToolCallLoading(false);
                return;
              }
              try {
                const sRes = await apiFetch(`${API_URL}${endpoint}`);
                const sData = await sRes.json();
                const status = sData?.data?.status || sData?.status;
                setToolCallResult({
                  content: [{ type: 'text', text: JSON.stringify(sData?.data || sData, null, 2) }],
                });
                if (status === 'complete' || status === 'error') {
                  setToolCallLoading(false);
                  // If complete, fetch the full audit result
                  if (status === 'complete' && inner.audit_id) {
                    try {
                      const aRes = await apiFetch(`${API_URL}/api/mcp/call`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          name: 'get_audit',
                          arguments: { audit_id: inner.audit_id },
                        }),
                      });
                      const aData = await aRes.json();
                      setToolCallResult(aData);
                    } catch {
                      /* keep status result */
                    }
                  }
                } else {
                  pollRef.current = setTimeout(() => pollStatus(endpoint, attempts - 1), 5000);
                }
              } catch {
                pollRef.current = setTimeout(() => pollStatus(endpoint, attempts - 1), 5000);
              }
            };
            // Start polling after 5s, up to 24 attempts (2 min total)
            pollRef.current = setTimeout(() => pollStatus(inner.status_endpoint, 24), 5000);
            return; // keep loading state active while polling
          }
        } catch {
          /* not a queued response, just show as-is */
        }
      }
    } catch {
      setToolCallResult({ error: 'Network error. The connection server could not be reached.' });
    } finally {
      setToolCallLoading(false);
    }
  }, []);

  /* ── Copy helper ────────────────────────────────── */
  const copyText = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
    toast.success('Copied to clipboard');
  }, []);

  /* ── Group tools by category ────────────────────── */
  const TOOL_CATEGORIES: Record<string, ToolCategory> = useMemo(
    () => ({
      scan: {
        label: '1. Start and review scans',
        summary: 'Create a scan, find recent scans, and open the stored evidence.',
        icon: <Zap className="h-4 w-4 text-cyan-400" />,
        tools: ['run_audit', 'list_audits', 'get_audit'],
      },
      evidence: {
        label: '2. Understand the proof',
        summary: 'Read citation evidence, score movement, and monthly scan use.',
        icon: <BookOpen className="h-4 w-4 text-emerald-400" />,
        tools: ['get_evidence', 'get_analytics', 'get_usage'],
      },
      fixes: {
        label: '3. Check fixes and comparisons',
        summary: 'Validate page readiness and compare the entity against tracked alternatives.',
        icon: <Shield className="h-4 w-4 text-amber-400" />,
        tools: [
          'run_page_validation',
          'run_citation_test',
          'validate_queries_evidence',
          'list_competitors',
        ],
      },
    }),
    []
  );

  const groupedTools = useMemo(() => {
    const groups: Array<{
      key: string;
      label: string;
      summary: string;
      icon: React.ReactNode;
      items: MCPTool[];
    }> = [];
    const toolsByName = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const [key, cat] of Object.entries(TOOL_CATEGORIES)) {
      const items = cat.tools.map((n) => toolsByName[n]).filter(Boolean);
      if (items.length > 0)
        groups.push({ key, label: cat.label, summary: cat.summary, icon: cat.icon, items });
    }
    // catch any tools not in a known category
    const known = new Set(Object.values(TOOL_CATEGORIES).flatMap((c) => c.tools));
    const uncategorized = tools.filter((t) => !known.has(t.name));
    if (uncategorized.length > 0)
      groups.push({
        key: 'other',
        label: 'Additional workspace actions',
        summary: 'Other actions returned by the connected AiVIS Cite Ledger server.',
        icon: <Wrench className="h-4 w-4 text-white/40" />,
        items: uncategorized,
      });
    return groups;
  }, [tools, TOOL_CATEGORIES]);

  /* ── Tier gate ──────────────────────────────────── */
  if (!hasAccess) {
    return (
      <div className="text-white">
        <div className="px-4 py-16">
          <UpgradeWall
            feature="Assistant Connection Console"
            description="Connect Claude, Cursor, or another AI work assistant to AiVIS Cite Ledger. Start scans, read evidence, and review score movement from the assistant workspace."
            requiredTier="starter"
            icon={<Bot className="h-6 w-6" />}
          />
        </div>
      </div>
    );
  }

  const statusColor =
    connectionStatus === 'connected'
      ? 'emerald'
      : connectionStatus === 'failed'
        ? 'red'
        : connectionStatus === 'testing'
          ? 'amber'
          : 'white';

  return (
    <div className="text-white">
      <div className="max-w-6xl">
        {/* ── Header ────────────────────────────────────────────────── */}
        <div className="mb-8 flex items-start justify-between gap-4">
          <div>
            <Link
              to="/"
              className="mb-3 inline-flex items-center gap-1.5 text-xs text-white/50 hover:text-white/70 transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Dashboard
            </Link>
            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl flex items-center gap-3">
              <Bot className="h-7 w-7 text-violet-400" />
              Assistant Connection Console
            </h1>
            <p className="mt-1.5 text-sm text-white/50 max-w-2xl">
              Connect an AI work assistant to AiVIS Cite Ledger. The assistant can start scans, read
              stored evidence, and check usage from the same work area.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => copyText(buildClaudeConfig(apiKeyInput))}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-violet-500/20 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/20 transition"
            >
              <Copy className="h-3 w-3" /> Copy Config
            </button>
            <span className="rounded-full border border-violet-500/20 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-400">
              Starter+
            </span>
          </div>
        </div>
        <FeatureInstruction
          headline="How to use the assistant connection"
          steps={[
            'Copy the connection settings and add them to the AI work assistant',
            'Enter an API key so the assistant can only use approved AiVIS actions',
            'Test a safe read-only action from this page before running scans',
            'Ask the assistant to start scans, open evidence, or check score movement',
          ]}
          benefit="This connection lets an AI work assistant use approved AiVIS actions without leaving the workspace where remediation work happens."
          accentClass="text-violet-400 border-violet-500/30 bg-violet-500/[0.06]"
          defaultCollapsed
        />
        {/* ── What this connection does explainer ─────────────────────────────────── */}
        <div className="mb-6 rounded-2xl border border-violet-500/15 bg-gradient-to-br from-violet-500/8 to-cyan-500/5 p-5 sm:p-6">
          <h2 className="text-base font-semibold text-white mb-2 flex items-center gap-2">
            <Bot className="h-5 w-5 text-violet-400" /> What this connection does
          </h2>
          <p className="text-sm text-white/55 mb-4 max-w-3xl leading-relaxed">
            An assistant connection lets approved tools like Claude Desktop, Cursor, and Windsurf
            use AiVIS Cite Ledger actions. Workspace members can ask the assistant to start a scan,
            open stored evidence, or review score movement without switching screens.
          </p>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-white/8 bg-charcoal-light/30 p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <Terminal className="h-4 w-4 text-cyan-400" />
                <span className="text-xs font-semibold text-white/90">In the work editor</span>
              </div>
              <p className="text-[11px] text-white/45 leading-relaxed">
                Example request:{' '}
                <em className="text-cyan-300/80">"Run an AiVIS Cite Ledger scan on example.com"</em>{' '}
                - it handles the rest.
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-charcoal-light/30 p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <Activity className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-semibold text-white/90">Scheduled checks</span>
              </div>
              <p className="text-[11px] text-white/45 leading-relaxed">
                Schedule checks that watch score movement, compare tracked entities, and record
                citation presence over time.
              </p>
            </div>
            <div className="rounded-xl border border-white/8 bg-charcoal-light/30 p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <Shield className="h-4 w-4 text-amber-400" />
                <span className="text-xs font-semibold text-white/90">Permission controlled</span>
              </div>
              <p className="text-[11px] text-white/45 leading-relaxed">
                Each call uses an API key. The key determines which AiVIS actions the assistant can
                use.
              </p>
            </div>
          </div>
        </div>

        {/* ── Connection Status Bar ─────────────────────────────────── */}
        <div className="mb-6 rounded-2xl border border-white/10 bg-[#111827]/90 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`h-10 w-10 rounded-xl flex items-center justify-center border ${
                  connectionStatus === 'connected'
                    ? 'bg-emerald-500/10 border-emerald-500/20'
                    : connectionStatus === 'failed'
                      ? 'bg-red-500/10 border-red-500/20'
                      : 'bg-white/5 border-white/10'
                }`}
              >
                {connectionStatus === 'testing' ? (
                  <Spinner className="h-5 w-5" />
                ) : connectionStatus === 'connected' ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                ) : connectionStatus === 'failed' ? (
                  <XCircle className="h-5 w-5 text-red-400" />
                ) : (
                  <Server className="h-5 w-5 text-white/40" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-white">
                    {connectionStatus === 'connected'
                      ? 'Connected'
                      : connectionStatus === 'testing'
                        ? 'Testing Connection…'
                        : connectionStatus === 'failed'
                          ? 'Connection Failed'
                          : 'Not Connected'}
                  </span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      connectionStatus === 'connected'
                        ? 'bg-emerald-400 animate-pulse'
                        : connectionStatus === 'failed'
                          ? 'bg-red-400'
                          : 'bg-white/20'
                    }`}
                  />
                </div>
                {connectionNote && <p className="text-xs text-white/40 mt-0.5">{connectionNote}</p>}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={fetchServerData}
                disabled={connectionStatus === 'testing'}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/70 hover:text-white hover:bg-white/10 transition disabled:opacity-40"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${connectionStatus === 'testing' ? 'animate-spin' : ''}`}
                />
                Test Connection
              </button>
              {serverInfo && (
                <span className="text-[11px] text-white/30 hidden sm:inline">
                  v{serverInfo.version} · {serverInfo.protocol}
                </span>
              )}
            </div>
          </div>

          {/* Quick stats */}
          {connectionStatus === 'connected' && (
            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3 text-center">
                <div className="text-lg font-bold text-white tabular-nums">{tools.length}</div>
                <div className="text-[11px] text-white/40">Actions Ready</div>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3 text-center">
                <div className="text-lg font-bold text-violet-300">Connected</div>
                <div className="text-[11px] text-white/40">Status</div>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3 text-center">
                <div className="text-lg font-bold text-emerald-300">HTTP</div>
                <div className="text-[11px] text-white/40">Transport</div>
              </div>
              <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3 text-center">
                <div className="text-lg font-bold text-cyan-300 capitalize">{tier}</div>
                <div className="text-[11px] text-white/40">Your Tier</div>
              </div>
            </div>
          )}
        </div>

        {/* ── Agent Credit Balance ──────────────────────────────────── */}
        <div className="mb-6 rounded-2xl border border-white/10 bg-[#111827]/90 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl flex items-center justify-center border bg-cyan-500/10 border-cyan-500/20">
                <Zap className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <div className="text-sm font-semibold text-white">Agent Credits</div>
                <div className="text-xs text-white/40 mt-0.5">
                  Persistent balance · $0.01 per credit · used by MCP tool calls
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                {creditLoading ? (
                  <div className="text-lg font-bold text-white/30">—</div>
                ) : creditBalance !== null ? (
                  <div className="text-2xl font-bold text-cyan-300 tabular-nums">
                    {creditBalance.toLocaleString()}
                  </div>
                ) : (
                  <div className="text-lg font-bold text-white/30">—</div>
                )}
                <div className="text-[11px] text-white/40">credits remaining</div>
              </div>
              <button
                onClick={() => handlePurchaseCredits('starter')}
                disabled={checkoutLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 px-3 py-2 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 transition disabled:opacity-40"
              >
                {checkoutLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Zap className="h-3.5 w-3.5" />
                )}
                Top Up
              </button>
              <button
                onClick={fetchCreditBalance}
                disabled={creditLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/50 hover:text-white hover:bg-white/10 transition disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${creditLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>
          {/* Credit plan quick-select */}
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { plan: 'starter' as const, label: 'Starter', credits: '500 cr', usd: '$29/mo' },
              { plan: 'builder' as const, label: 'Builder', credits: '2,000 cr', usd: '$79/mo' },
              { plan: 'pro' as const, label: 'Pro', credits: '8,000 cr', usd: '$199/mo' },
            ].map(({ plan, label, credits, usd }) => (
              <button
                key={plan}
                onClick={() => handlePurchaseCredits(plan)}
                disabled={checkoutLoading}
                className="rounded-xl border border-white/10 bg-white/[0.02] hover:bg-white/[0.05] p-3 text-left transition disabled:opacity-40"
              >
                <div className="text-xs font-semibold text-white">{label}</div>
                <div className="text-[11px] text-cyan-300 mt-0.5">{credits}</div>
                <div className="text-[10px] text-white/30 mt-0.5">{usd}</div>
              </button>
            ))}
          </div>
        </div>

        {/* ── Setup Guide ───────────────────────────────────────────── */}
        <div className="mb-6 rounded-2xl border border-white/10 bg-[#111827]/90 overflow-hidden">
          <button
            onClick={() => setShowSetup(!showSetup)}
            className="w-full flex items-center justify-between p-5 sm:p-6 hover:bg-white/[0.02] transition"
          >
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-center">
                <Wrench className="h-4.5 w-4.5 text-violet-400" />
              </div>
              <div className="text-left">
                <h2 className="text-base font-semibold text-white">Quick Setup</h2>
                <p className="text-xs text-white/40">
                  Add AiVIS Cite Ledger actions to Claude Desktop, Cursor, or another supported
                  assistant
                </p>
              </div>
            </div>
            {showSetup ? (
              <ChevronUp className="h-5 w-5 text-white/30" />
            ) : (
              <ChevronDown className="h-5 w-5 text-white/30" />
            )}
          </button>

          {showSetup && (
            <div className="border-t border-white/5 p-5 sm:p-6">
              {/* API key input */}
              <div className="mb-5">
                <label className="block text-xs font-medium text-white/60 mb-1.5">
                  API key <span className="text-white/30">(paste to fill the settings below)</span>
                </label>
                <div className="relative max-w-lg">
                  <Key className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
                  <input
                    type="text"
                    value={apiKeyInput}
                    onChange={(e) => setApiKeyInput(e.target.value)}
                    placeholder="avis_xxxxxxxxxxxx"
                    className="w-full rounded-xl border border-white/10 bg-white/5 py-2.5 pl-10 pr-3 text-sm text-white font-mono placeholder:text-white/25 focus:border-violet-500/30 focus:outline-none focus:ring-1 focus:ring-violet-500/15"
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-white/30">
                  Generate API keys in{' '}
                  <Link
                    to="/app/settings?section=api-keys"
                    className="text-violet-400 hover:text-violet-300 underline"
                  >
                    Settings → API Keys
                  </Link>
                </p>
              </div>

              {/* Tab selector */}
              <div className="flex gap-1 mb-4 p-1 rounded-xl bg-white/5 w-fit">
                {(['claude', 'cursor', 'curl'] as const).map((tab) => (
                  <button
                    key={tab}
                    onClick={() => setSetupTab(tab)}
                    className={`px-4 py-1.5 rounded-lg text-xs font-medium transition ${
                      setupTab === tab
                        ? 'bg-violet-500/20 text-violet-300 border border-violet-500/20'
                        : 'text-white/50 hover:text-white/70 border border-transparent'
                    }`}
                  >
                    {tab === 'claude' ? 'Claude Desktop' : tab === 'cursor' ? 'Cursor' : 'cURL'}
                  </button>
                ))}
              </div>

              {/* Config display */}
              <div className="relative rounded-xl border border-white/10 bg-[#0a0e1a] overflow-hidden">
                <div className="flex items-center justify-between px-4 py-2 border-b border-white/5 bg-white/[0.02]">
                  <span className="text-[11px] text-white/40 font-mono">
                    {setupTab === 'claude'
                      ? 'claude_desktop_config.json'
                      : setupTab === 'cursor'
                        ? '.cursor/mcp.json'
                        : 'terminal'}
                  </span>
                  <button
                    onClick={() =>
                      copyText(
                        setupTab === 'claude'
                          ? buildClaudeConfig(apiKeyInput)
                          : setupTab === 'cursor'
                            ? buildCursorConfig(apiKeyInput)
                            : buildCurlExample()
                      )
                    }
                    className="inline-flex items-center gap-1.5 text-[11px] text-white/40 hover:text-white/70 transition"
                  >
                    <Copy className="h-3 w-3" /> Copy
                  </button>
                </div>
                <pre className="p-4 text-xs text-violet-200/80 overflow-x-auto font-mono leading-relaxed whitespace-pre">
                  {setupTab === 'claude'
                    ? buildClaudeConfig(apiKeyInput)
                    : setupTab === 'cursor'
                      ? buildCursorConfig(apiKeyInput)
                      : buildCurlExample()}
                </pre>
              </div>

              {/* Instructions */}
              <div className="mt-4 grid sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="h-5 w-5 rounded-full bg-violet-500/15 text-violet-300 flex items-center justify-center text-[10px] font-bold">
                      1
                    </span>
                    <span className="text-xs font-semibold text-white">Create API key</span>
                  </div>
                  <p className="text-[11px] text-white/40 leading-relaxed">
                    Go to Settings → API Keys and create a key that allows{' '}
                    <code className="text-violet-300 bg-violet-500/10 px-1 rounded">
                      read:audits
                    </code>{' '}
                    and{' '}
                    <code className="text-violet-300 bg-violet-500/10 px-1 rounded">
                      write:audits
                    </code>{' '}
                    permissions.
                  </p>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="h-5 w-5 rounded-full bg-violet-500/15 text-violet-300 flex items-center justify-center text-[10px] font-bold">
                      2
                    </span>
                    <span className="text-xs font-semibold text-white">Add settings</span>
                  </div>
                  <p className="text-[11px] text-white/40 leading-relaxed">
                    Copy the settings above, paste them into the assistant settings file, then
                    restart the assistant.
                  </p>
                </div>
                <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="h-5 w-5 rounded-full bg-violet-500/15 text-violet-300 flex items-center justify-center text-[10px] font-bold">
                      3
                    </span>
                    <span className="text-xs font-semibold text-white">Start using actions</span>
                  </div>
                  <p className="text-[11px] text-white/40 leading-relaxed">
                    Ask the assistant to “run an AiVIS Cite Ledger scan on example.com” and it will
                    choose the matching action.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Quick Run scan ─────────────────────────────────────── */}
        {connectionStatus === 'connected' && (
          <div className="mb-6 rounded-2xl border border-cyan-500/15 bg-gradient-to-r from-cyan-500/5 to-transparent p-5 sm:p-6">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="h-4 w-4 text-cyan-400" />
              <h2 className="text-sm font-semibold text-white">Quick scan from this connection</h2>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (quickAuditUrl.trim()) {
                  let u = quickAuditUrl.trim();
                  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
                  handleToolCall('run_audit', { url: u });
                }
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={quickAuditUrl}
                onChange={(e) => setQuickAuditUrl(e.target.value)}
                placeholder="example.com"
                enterKeyHint="go"
                className="flex-1 rounded-xl border border-white/10 bg-white/5 py-2.5 px-4 text-sm text-white placeholder:text-white/25 focus:border-cyan-500/30 focus:outline-none focus:ring-1 focus:ring-cyan-500/15"
              />
              <button
                type="submit"
                disabled={toolCallLoading || !quickAuditUrl.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-500/15 border border-cyan-500/20 px-4 py-2.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 transition disabled:opacity-40"
              >
                {toolCallLoading && activeToolCall === 'run_audit' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
                Run scan
              </button>
            </form>
            {toolCallResult && activeToolCall === 'run_audit' && (
              <div className="mt-3 rounded-xl border border-white/10 bg-[#0a0e1a] overflow-hidden">
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/5 bg-white/[0.02]">
                  <span className="text-[10px] text-white/40 font-mono flex items-center gap-1.5">
                    {toolCallLoading && <Loader2 className="h-3 w-3 animate-spin text-cyan-400" />}
                    {toolCallLoading ? 'Processing audit…' : 'Audit Response'}
                  </span>
                  <button
                    onClick={() => copyText(JSON.stringify(toolCallResult, null, 2))}
                    aria-label="Copy audit response JSON"
                    title="Copy audit response JSON"
                    className="text-[10px] text-white/30 hover:text-white/60 transition"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
                <pre className="p-3 text-[11px] text-emerald-200/70 overflow-x-auto font-mono max-h-48 overflow-y-auto">
                  {JSON.stringify(toolCallResult, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* ── Tools Browser ─────────────────────────────────────────── */}
        <div className="mb-6 rounded-2xl border border-white/10 bg-[#111827]/90 p-5 sm:p-6">
          <div className="mb-5 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
                <Cpu className="h-5 w-5 text-cyan-400" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/70">
                  Tool library
                </p>
                <h2 className="mt-1 text-lg font-semibold text-white">
                  Choose an action by outcome
                </h2>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-white/50">
                  Each action below explains what it does, when to use it, what evidence it returns,
                  and the next step after the result appears.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/8 bg-white/[0.02] p-2 text-center lg:min-w-80">
              <div className="rounded-xl bg-white/[0.03] px-3 py-2">
                <div className="text-base font-bold text-white tabular-nums">{tools.length}</div>
                <div className="text-[10px] uppercase tracking-wide text-white/35">Actions</div>
              </div>
              <div className="rounded-xl bg-white/[0.03] px-3 py-2">
                <div className="text-base font-bold text-emerald-300 tabular-nums">
                  {tools.filter((tool) => getToolDetail(tool).callout === 'Read only.').length}
                </div>
                <div className="text-[10px] uppercase tracking-wide text-white/35">Read only</div>
              </div>
              <div className="rounded-xl bg-white/[0.03] px-3 py-2">
                <div className="text-base font-bold text-cyan-300 capitalize">{tier}</div>
                <div className="text-[10px] uppercase tracking-wide text-white/35">Tier</div>
              </div>
            </div>
          </div>

          <div className="mb-5 grid gap-3 md:grid-cols-3">
            {groupedTools.map((group) => (
              <div
                key={group.key}
                className="rounded-2xl border border-white/8 bg-white/[0.025] p-4"
              >
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/8 bg-white/5">
                    {group.icon}
                  </span>
                  <h3 className="text-sm font-semibold text-white">{group.label}</h3>
                </div>
                <p className="text-xs leading-relaxed text-white/45">{group.summary}</p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {group.items.map((tool) => (
                    <button
                      key={tool.name}
                      onClick={() => setExpandedTool(tool.name)}
                      className="rounded-full border border-white/8 bg-white/[0.03] px-2.5 py-1 text-[10px] text-white/55 transition hover:border-cyan-500/30 hover:text-cyan-200"
                    >
                      {getToolDetail(tool).label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {tools.length === 0 && connectionStatus !== 'testing' && (
            <div className="rounded-xl border border-white/5 bg-white/[0.02] p-8 text-center">
              <Bot className="h-8 w-8 text-white/20 mx-auto mb-3" />
              <p className="text-sm text-white/40">
                No actions loaded yet. Test the connection above to discover available actions.
              </p>
            </div>
          )}

          {tools.length === 0 && connectionStatus === 'testing' && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-white/40">
              <Spinner className="h-4 w-4" />
              Loading actions…
            </div>
          )}

          {groupedTools.map((group) => (
            <div key={group.key} className="mb-6 last:mb-0">
              <div className="mb-3 flex items-center justify-between gap-3 border-b border-white/5 pb-3">
                <div className="flex items-center gap-2">
                  {group.icon}
                  <div>
                    <span className="text-sm font-semibold text-white">{group.label}</span>
                    <p className="text-xs text-white/40">{group.summary}</p>
                  </div>
                </div>
                <span className="rounded-full border border-white/8 bg-white/5 px-2.5 py-1 text-[10px] text-white/35">
                  {group.items.length} actions
                </span>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                {group.items.map((tool) => {
                  const isExpanded = expandedTool === tool.name;
                  const tierLabel = TOOL_TIERS[tool.name] || 'Signal+';
                  const detail = getToolDetail(tool);
                  const icon = TOOL_ICONS[tool.name] || (
                    <Wrench className="h-4 w-4 text-white/40" />
                  );
                  const schema = tool.inputSchema as {
                    properties?: Record<string, { type?: string; description?: string }>;
                    required?: string[];
                  };
                  const inputEntries = Object.entries(schema?.properties || {});

                  return (
                    <div
                      key={tool.name}
                      className={`rounded-2xl border bg-white/[0.025] transition ${
                        isExpanded
                          ? 'border-cyan-500/25 shadow-[0_0_0_1px_rgba(34,211,238,0.06)]'
                          : 'border-white/8'
                      }`}
                    >
                      <button
                        onClick={() => setExpandedTool(isExpanded ? null : tool.name)}
                        className="w-full p-4 text-left transition hover:bg-white/[0.02]"
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/8 bg-white/5">
                            {icon}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-semibold text-white">{detail.label}</h3>
                              <span className="rounded-full border border-white/8 bg-white/5 px-2 py-0.5 text-[10px] text-white/45">
                                {tierLabel}
                              </span>
                              {detail.callout && (
                                <span className="rounded-full border border-cyan-500/15 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200/80">
                                  {detail.callout}
                                </span>
                              )}
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-white/50">
                              {detail.summary}
                            </p>
                            <p className="mt-2 text-[10px] text-white/25">
                              Server action: {tool.name}
                            </p>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-white/30" />
                          ) : (
                            <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-white/30" />
                          )}
                        </div>
                      </button>

                      {isExpanded && (
                        <div className="space-y-4 border-t border-white/5 p-4">
                          <div className="grid gap-3 md:grid-cols-3">
                            <div className="rounded-xl border border-white/6 bg-white/[0.02] p-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wide text-white/35">
                                Best used for
                              </div>
                              <p className="mt-1.5 text-xs leading-relaxed text-white/60">
                                {detail.bestFor}
                              </p>
                            </div>
                            <div className="rounded-xl border border-white/6 bg-white/[0.02] p-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wide text-white/35">
                                Evidence returned
                              </div>
                              <p className="mt-1.5 text-xs leading-relaxed text-white/60">
                                {detail.evidenceReturned}
                              </p>
                            </div>
                            <div className="rounded-xl border border-white/6 bg-white/[0.02] p-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wide text-white/35">
                                Next step
                              </div>
                              <p className="mt-1.5 text-xs leading-relaxed text-white/60">
                                {detail.nextStep}
                              </p>
                            </div>
                          </div>

                          {detail.examplePrompt && (
                            <div className="rounded-xl border border-violet-500/15 bg-violet-500/[0.05] p-3">
                              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-violet-200/60">
                                Plain request to give the assistant
                              </div>
                              <p className="text-xs italic leading-relaxed text-violet-100/80">
                                “{detail.examplePrompt}”
                              </p>
                            </div>
                          )}

                          {inputEntries.length > 0 && (
                            <div className="rounded-xl border border-white/8 bg-white/[0.02] p-3">
                              <h4 className="mb-2 text-xs font-semibold text-white/70">
                                Information needed
                              </h4>
                              <div className="grid gap-2 sm:grid-cols-2">
                                {inputEntries.map(([key, val]) => (
                                  <div
                                    key={key}
                                    className="rounded-lg border border-white/6 bg-[#0a0e1a]/70 p-2.5"
                                  >
                                    <div className="mb-1 flex flex-wrap items-center gap-1.5">
                                      <code className="rounded bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300">
                                        {key}
                                      </code>
                                      {schema.required?.includes(key) && (
                                        <span className="text-[10px] text-amber-300">Required</span>
                                      )}
                                    </div>
                                    <p className="text-[11px] leading-relaxed text-white/45">
                                      {detail.inputHelp?.[key] ||
                                        val.description ||
                                        'Value for this action.'}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {tool.requiredScope && (
                            <p className="text-[11px] text-white/30">
                              API key permission needed:{' '}
                              <span className="font-mono text-white/45">{tool.requiredScope}</span>
                            </p>
                          )}

                          {/* Quick invoke for get_usage (safe read-only tool) */}
                          {tool.name === 'get_usage' && (
                            <div className="flex flex-wrap items-center gap-3">
                              <button
                                onClick={() => handleToolCall('get_usage', {})}
                                disabled={toolCallLoading}
                                className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 border border-violet-500/20 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/25 transition disabled:opacity-40"
                              >
                                {toolCallLoading && activeToolCall === 'get_usage' ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                                Try read-only action
                              </button>
                              <span className="text-[11px] text-white/30">
                                Shows current scan usage.
                              </span>
                            </div>
                          )}

                          {tool.name === 'list_audits' && (
                            <div className="flex flex-wrap items-center gap-3">
                              <button
                                onClick={() => handleToolCall('list_audits', { limit: 5 })}
                                disabled={toolCallLoading}
                                className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 border border-violet-500/20 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/25 transition disabled:opacity-40"
                              >
                                {toolCallLoading && activeToolCall === 'list_audits' ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                                List five recent scans
                              </button>
                            </div>
                          )}

                          {tool.name === 'get_analytics' && (
                            <div className="flex flex-wrap items-center gap-3">
                              <button
                                onClick={() => handleToolCall('get_analytics', { days: 30 })}
                                disabled={toolCallLoading}
                                className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 border border-violet-500/20 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/25 transition disabled:opacity-40"
                              >
                                {toolCallLoading && activeToolCall === 'get_analytics' ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                                Show last 30 days
                              </button>
                              <span className="text-[11px] text-white/30">
                                Read-only score movement.
                              </span>
                            </div>
                          )}

                          {tool.name === 'list_competitors' && (
                            <div className="flex flex-wrap items-center gap-3">
                              <button
                                onClick={() => handleToolCall('list_competitors', {})}
                                disabled={toolCallLoading}
                                className="inline-flex items-center gap-2 rounded-lg bg-violet-500/15 border border-violet-500/20 px-3 py-1.5 text-xs text-violet-300 hover:bg-violet-500/25 transition disabled:opacity-40"
                              >
                                {toolCallLoading && activeToolCall === 'list_competitors' ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <Play className="h-3 w-3" />
                                )}
                                List compared entities
                              </button>
                            </div>
                          )}

                          {/* Tool call result */}
                          {toolCallResult && activeToolCall === tool.name && (
                            <div className="rounded-xl border border-white/10 bg-[#0a0e1a] overflow-hidden">
                              <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/5 bg-white/[0.02]">
                                <span className="text-[10px] text-white/40 font-mono">
                                  Response
                                </span>
                                <button
                                  onClick={() => copyText(JSON.stringify(toolCallResult, null, 2))}
                                  aria-label={`Copy ${tool.name} response JSON`}
                                  title={`Copy ${tool.name} response JSON`}
                                  className="text-[10px] text-white/30 hover:text-white/60 transition"
                                >
                                  <Copy className="h-3 w-3" />
                                </button>
                              </div>
                              <pre className="p-3 text-[11px] text-emerald-200/70 overflow-x-auto font-mono max-h-64 overflow-y-auto">
                                {JSON.stringify(toolCallResult, null, 2)}
                              </pre>
                            </div>
                          )}

                          {/* cURL example */}
                          <div className="rounded-xl border border-white/5 bg-[#0a0e1a] overflow-hidden">
                            <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/5 bg-white/[0.02]">
                              <span className="text-[10px] text-white/40 font-mono">cURL</span>
                              <button
                                onClick={() => {
                                  const requiredParams = (schema?.required || []).reduce(
                                    (acc: Record<string, string>, key: string) => {
                                      acc[key] = `<${key}>`;
                                      return acc;
                                    },
                                    {}
                                  );
                                  const curl = `curl -X POST \\\n  -H "Authorization: Bearer ${apiKeyInput || 'avis_YOUR_KEY'}" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({ name: tool.name, arguments: requiredParams })}' \\\n  https://api.aivis.biz/api/mcp/call`;
                                  copyText(curl);
                                }}
                                className="text-[10px] text-white/30 hover:text-white/60 transition flex items-center gap-1"
                              >
                                <Copy className="h-3 w-3" /> Copy
                              </button>
                            </div>
                            <pre className="p-3 text-[11px] text-white/50 overflow-x-auto font-mono">
                              {`curl -X POST \\
  -H "Authorization: Bearer ${apiKeyInput || 'avis_YOUR_KEY'}" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"${tool.name}","arguments":{${(schema?.required || []).map((k: string) => `"${k}":"<${k}>"`).join(',')}}}' \\
  https://api.aivis.biz/api/mcp/call`}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* ── Tier Access Matrix ────────────────────────────────────── */}
        <div className="mb-6 rounded-2xl border border-white/10 bg-[#111827]/90 p-5 sm:p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="h-9 w-9 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
              <Lock className="h-4.5 w-4.5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Action access by plan</h2>
              <p className="text-xs text-white/40">
                Action availability depends on the workspace tier
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/8 text-white/40">
                  <th className="pb-3 font-medium pr-4">Feature</th>
                  <th className="pb-3 font-medium text-center px-3">Observer</th>
                  <th className="pb-3 font-medium text-center px-3">Starter</th>
                  <th className="pb-3 font-medium text-center px-3">Alignment</th>
                  <th className="pb-3 font-medium text-center px-3">Signal</th>
                  <th className="pb-3 font-medium text-center px-3">Score Fix</th>
                </tr>
              </thead>
              <tbody className="text-white/60">
                <tr className="border-b border-white/5">
                  <td className="py-3 pr-4">Assistant connection access</td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                </tr>
                <tr className="border-b border-white/5">
                  <td className="py-3 pr-4">run_audit</td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                </tr>
                <tr className="border-b border-white/5">
                  <td className="py-3 pr-4">
                    list_audits / get_audit / get_analytics / get_evidence / get_usage
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                </tr>
                <tr className="border-b border-white/5">
                  <td className="py-3 pr-4">run_citation_test / list_competitors</td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4">run_page_validation</td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <XCircle className="h-3.5 w-3.5 text-red-400/50 mx-auto" />
                  </td>
                  <td className="py-3 text-center">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 mx-auto" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Resources & Links ─────────────────────────────────────── */}
        <div className="grid sm:grid-cols-4 gap-4">
          <Link
            to="/app/gsc"
            className="rounded-2xl border border-white/10 bg-[#111827]/90 p-5 hover:border-emerald-500/20 hover:bg-white/[0.04] transition group"
          >
            <BarChart3 className="h-5 w-5 text-emerald-400 mb-3" />
            <h3 className="text-sm font-semibold text-white group-hover:text-emerald-300 transition">
              Google Search Console
            </h3>
            <p className="mt-1 text-xs text-white/40">
              Connect Google Search Console for performance signals and evidence-backed
              recommendations.
            </p>
          </Link>

          <Link
            to="/api-docs"
            className="rounded-2xl border border-white/10 bg-[#111827]/90 p-5 hover:border-white/20 hover:bg-white/[0.04] transition group"
          >
            <BookOpen className="h-5 w-5 text-cyan-400 mb-3" />
            <h3 className="text-sm font-semibold text-white group-hover:text-cyan-300 transition">
              API docs
            </h3>
            <p className="mt-1 text-xs text-white/40">
              Full API reference with sign-in rules, available routes, and response examples.
            </p>
          </Link>

          <Link
            to="/app/settings?section=api-keys"
            className="rounded-2xl border border-white/10 bg-[#111827]/90 p-5 hover:border-white/20 hover:bg-white/[0.04] transition group"
          >
            <Key className="h-5 w-5 text-amber-400 mb-3" />
            <h3 className="text-sm font-semibold text-white group-hover:text-amber-300 transition">
              Manage API keys
            </h3>
            <p className="mt-1 text-xs text-white/40">
              Create, rotate, and revoke API keys with clear action permissions.
            </p>
          </Link>

          <Link
            to="/integrations"
            className="rounded-2xl border border-white/10 bg-[#111827]/90 p-5 hover:border-white/20 hover:bg-white/[0.04] transition group"
          >
            <Zap className="h-5 w-5 text-violet-400 mb-3" />
            <h3 className="text-sm font-semibold text-white group-hover:text-violet-300 transition">
              Connections hub
            </h3>
            <p className="mt-1 text-xs text-white/40">
              Webhook alerts, sign-in connections, scheduled rescans, and automation routes in one
              place.
            </p>
          </Link>
        </div>
      </div>
    </div>
  );
}
