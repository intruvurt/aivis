import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Zap,
  GitPullRequest,
  MessageSquare,
  ListChecks,
  TrendingUp,
  FlaskConical,
  BarChart2,
  ShieldOff,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { Card, CardContent } from '../components/ui/Card.js';
import OptimizedImage from '../components/OptimizedImage.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  AgentConsentModal,
  hasSessionConsent,
  revokeAllSessionConsents,
  type ConsentRequest,
} from '../components/AgentConsentModal.js';

// ── Tool definitions ────────────────────────────────────────────────────────

interface ToolDef {
  name: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  phase: 1 | 2 | 3;
  endpoint: string;
  sampleParams?: Record<string, unknown>;
}

const TOOLS: ToolDef[] = [
  {
    name: 'runAivisAudit',
    label: 'Run Audit',
    description:
      'Full AI visibility audit on any public URL. Returns visibility score and evidence-backed findings.',
    icon: <Zap size={18} />,
    phase: 1,
    endpoint: '/api/webmcp/audit',
    sampleParams: { url: 'https://yoursite.com' },
  },
  {
    name: 'runCompetitorAnalysis',
    label: 'Competitor Analysis',
    description:
      'Category-level score comparison against tracked competitors. Identifies gap opportunities.',
    icon: <BarChart2 size={18} />,
    phase: 2,
    endpoint: '/api/webmcp/competitor-analysis',
    sampleParams: { targetUrl: 'https://yoursite.com' },
  },
  {
    name: 'testCitationPresence',
    label: 'Citation Test',
    description: 'Test brand citation presence across ChatGPT, Perplexity, Claude, and Gemini.',
    icon: <FlaskConical size={18} />,
    phase: 2,
    endpoint: '/api/webmcp/citation-test',
    sampleParams: { brandName: 'yourbrand.com' },
  },
  {
    name: 'createGithubFixPR',
    label: 'Auto Fix PR',
    description: 'Queue an Auto Score Fix job and open a GitHub PR from audit evidence.',
    icon: <GitPullRequest size={18} />,
    phase: 3,
    endpoint: '/api/webmcp/create-pr',
    sampleParams: { auditId: '<audit-id>', repoOwner: 'you', repoName: 'site' },
  },
  {
    name: 'listGithubIssues',
    label: 'List Issues',
    description: 'Read open GitHub issues for a connected repository.',
    icon: <ListChecks size={18} />,
    phase: 2,
    endpoint: '/api/webmcp/github/issues/list',
    sampleParams: { repoOwner: 'you', repoName: 'site' },
  },
  {
    name: 'commentGithubIssue',
    label: 'Comment Issue',
    description: 'Post a comment to a GitHub issue on behalf of the agent.',
    icon: <MessageSquare size={18} />,
    phase: 3,
    endpoint: '/api/webmcp/github/issues/comment',
    sampleParams: { repoOwner: 'you', repoName: 'site', issueNumber: 1, comment: 'Agent note' },
  },
];

const PHASE_LABEL: Record<number, string> = { 1: 'Core', 2: 'Analysis', 3: 'Automation' };
const PHASE_COLOR: Record<number, string> = {
  1: 'var(--signal, #22ff6e)',
  2: '#f4b860',
  3: '#a78bfa',
};

// ── Quota display ────────────────────────────────────────────────────────────

interface QuotaUsage {
  daily: { used: number; limit: number };
  monthly: { used: number; limit: number };
}

// ── Component ────────────────────────────────────────────────────────────────

export default function AgentToolsDashboard() {
  usePageMeta({
    title: 'Agent Tools · AiVIS.biz Cite Ledger',
    description: 'Manage browser AI agent access to your AiVIS.biz Cite Ledger workspace.',
  });

  const [consentRequest, setConsentRequest] = useState<ConsentRequest | null>(null);
  const [pendingCall, setPendingCall] = useState<{
    tool: ToolDef;
    resolve: (v: boolean) => void;
  } | null>(null);
  const [results, setResults] = useState<
    Record<string, { ok: boolean; data: unknown; ts: number }>
  >({});
  const [loading, setLoading] = useState<string | null>(null);
  const [revokedAt, setRevokedAt] = useState<number | null>(null);

  // Request user consent before invoking a tool
  const requestConsent = useCallback((tool: ToolDef): Promise<boolean> => {
    if (hasSessionConsent(tool.name)) return Promise.resolve(true);
    return new Promise((resolve) => {
      setConsentRequest({
        toolName: tool.label,
        description: tool.description,
        params: tool.sampleParams,
      });
      setPendingCall({ tool, resolve });
    });
  }, []);

  const handleAllow = useCallback(
    (_remember: boolean) => {
      setConsentRequest(null);
      if (pendingCall) {
        pendingCall.resolve(true);
        setPendingCall(null);
      }
    },
    [pendingCall]
  );

  const handleDeny = useCallback(() => {
    setConsentRequest(null);
    if (pendingCall) {
      pendingCall.resolve(false);
      setPendingCall(null);
    }
  }, [pendingCall]);

  const invokeTool = useCallback(
    async (tool: ToolDef) => {
      const allowed = await requestConsent(tool);
      if (!allowed) return;

      setLoading(tool.name);
      try {
        const res = await fetch(tool.endpoint, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'x-webmcp': 'true',
            'x-aivis-agent': 'true',
          },
          body: JSON.stringify(tool.sampleParams || {}),
        });
        const data = await res.json().catch(() => ({}));
        setResults((prev) => ({
          ...prev,
          [tool.name]: { ok: res.ok, data, ts: Date.now() },
        }));
      } catch (err: any) {
        setResults((prev) => ({
          ...prev,
          [tool.name]: {
            ok: false,
            data: { error: err?.message || 'Network error' },
            ts: Date.now(),
          },
        }));
      } finally {
        setLoading(null);
      }
    },
    [requestConsent]
  );

  const handleRevokeAll = useCallback(() => {
    revokeAllSessionConsents();
    setRevokedAt(Date.now());
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl shrink-0"
            style={{ background: 'rgba(34,255,110,0.08)' }}
          >
            <Bot size={20} style={{ color: 'var(--signal, #22ff6e)' }} />
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ color: 'var(--fg, #f0f0f0)' }}>
              Agent Tools
            </h1>
            <p className="text-sm" style={{ color: 'var(--muted, #888)' }}>
              Browser AI agents can invoke these tools on your behalf via WebMCP
            </p>
          </div>
        </div>
        <button
          onClick={handleRevokeAll}
          className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-opacity hover:opacity-70"
          style={{
            background: 'rgba(248,113,113,0.08)',
            color: '#f87171',
            border: '1px solid rgba(248,113,113,0.2)',
          }}
        >
          <ShieldOff size={13} />
          Revoke All Session Consents
        </button>
      </div>

      {revokedAt && (
        <div
          className="flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm"
          style={{
            background: 'rgba(248,113,113,0.08)',
            color: '#f87171',
            border: '1px solid rgba(248,113,113,0.2)',
          }}
        >
          <ShieldOff size={14} />
          All session consents revoked. Agents will re-prompt before their next action.
        </div>
      )}

      <section className="grid gap-3 md:grid-cols-2">
        <figure
          className="rounded-xl border p-2.5"
          style={{ borderColor: 'var(--border, #222)', background: 'var(--surface, #111)' }}
        >
          <OptimizedImage
            src="/images/platform/aivis-cite-ledger-mcp-server-tools.webp"
            srcSet="/images/platform/aivis-cite-ledger-mcp-server-tools-960.webp 960w, /images/platform/aivis-cite-ledger-mcp-server-tools.webp 1200w"
            sizes="(max-width: 768px) 94vw, 48vw"
            width={1024}
            height={1024}
            alt="MCP server tools panel used by browser agents."
            className="w-full h-auto rounded-lg"
          />
          <figcaption className="pt-2 text-[11px]" style={{ color: 'var(--muted, #888)' }}>
            MCP tool surface
          </figcaption>
        </figure>

        <figure
          className="rounded-xl border p-2.5"
          style={{ borderColor: 'var(--border, #222)', background: 'var(--surface, #111)' }}
        >
          <OptimizedImage
            src="/images/platform/scorefix-remediation.webp"
            srcSet="/images/platform/scorefix-remediation-960.webp 960w, /images/platform/scorefix-remediation.webp 1200w"
            sizes="(max-width: 768px) 94vw, 48vw"
            width={1024}
            height={1024}
            alt="ScoreFix remediation flow from issue detection to automated PR suggestions."
            className="w-full h-auto rounded-lg"
          />
          <figcaption className="pt-2 text-[11px]" style={{ color: 'var(--muted, #888)' }}>
            Automated remediation path
          </figcaption>
        </figure>
      </section>

      {/* Connected Tools */}
      <section className="space-y-3">
        <h2
          className="text-sm font-semibold uppercase tracking-widest"
          style={{ color: 'var(--muted, #888)' }}
        >
          Connected Tools ({TOOLS.length})
        </h2>
        <div className="grid gap-3">
          {TOOLS.map((tool) => {
            const result = results[tool.name];
            const isLoading = loading === tool.name;
            return (
              <Card
                key={tool.name}
                className="border"
                style={{ borderColor: 'var(--border, #222)' }}
              >
                <CardContent className="p-4">
                  <div className="flex items-start gap-3">
                    {/* Icon + phase badge */}
                    <div className="relative shrink-0">
                      <div
                        className="flex h-9 w-9 items-center justify-center rounded-lg"
                        style={{ background: `${PHASE_COLOR[tool.phase]}15` }}
                      >
                        <span style={{ color: PHASE_COLOR[tool.phase] }}>{tool.icon}</span>
                      </div>
                      <span
                        className="absolute -bottom-1.5 -right-1.5 rounded px-1 text-[9px] font-bold leading-tight"
                        style={{ background: PHASE_COLOR[tool.phase], color: '#000' }}
                      >
                        {PHASE_LABEL[tool.phase]}
                      </span>
                    </div>

                    {/* Details */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span
                          className="text-sm font-semibold"
                          style={{ color: 'var(--fg, #f0f0f0)' }}
                        >
                          {tool.label}
                        </span>
                        <code
                          className="text-[10px] px-1.5 py-0.5 rounded"
                          style={{
                            background: 'var(--surface-raised, #1a1a1a)',
                            color: 'var(--muted, #888)',
                          }}
                        >
                          {tool.name}
                        </code>
                      </div>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: 'var(--muted, #888)' }}
                      >
                        {tool.description}
                      </p>

                      {/* Last result */}
                      {result && (
                        <div
                          className="mt-2 flex items-center gap-1.5 text-xs"
                          style={{ color: result.ok ? 'var(--signal, #22ff6e)' : '#f87171' }}
                        >
                          {result.ok ? <CheckCircle2 size={11} /> : <ShieldOff size={11} />}
                          <span>{result.ok ? 'Last call succeeded' : 'Last call failed'}</span>
                          <span style={{ color: 'var(--muted, #888)' }}>
                            · {new Date(result.ts).toLocaleTimeString()}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Try it button */}
                    <button
                      onClick={() => invokeTool(tool)}
                      disabled={isLoading}
                      className="shrink-0 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-opacity hover:opacity-80 disabled:opacity-40"
                      style={{
                        background: 'var(--surface-raised, #1a1a1a)',
                        color: 'var(--fg-muted, #ccc)',
                        border: '1px solid var(--border, #222)',
                      }}
                    >
                      {isLoading ? (
                        <>
                          <Clock size={11} className="animate-spin" />
                          Running…
                        </>
                      ) : (
                        <>
                          <TrendingUp size={11} />
                          Try
                        </>
                      )}
                    </button>
                  </div>

                  {/* Response preview */}
                  {result && (
                    <pre
                      className="mt-3 rounded-lg p-3 text-[10px] font-mono overflow-auto max-h-40"
                      style={{
                        background: 'var(--surface-raised, #1a1a1a)',
                        color: result.ok ? 'var(--fg-muted, #ccc)' : '#f87171',
                        border: '1px solid var(--border, #222)',
                      }}
                    >
                      {JSON.stringify(result.data, null, 2)}
                    </pre>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* Discovery info */}
      <section>
        <Card className="border" style={{ borderColor: 'var(--border, #222)' }}>
          <CardContent className="p-4 space-y-3">
            <h3 className="text-sm font-semibold" style={{ color: 'var(--fg, #f0f0f0)' }}>
              WebMCP Discovery
            </h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--muted, #888)' }}>
              Compliant browser AI agents (Claude, Cursor, and others supporting the Web MCP spec)
              discover these tools automatically via{' '}
              <code
                className="px-1 rounded"
                style={{
                  background: 'var(--surface-raised, #1a1a1a)',
                  color: 'var(--fg-muted, #ccc)',
                }}
              >
                /.well-known/webmcp.json
              </code>
              . No manual configuration required — tools become available when the agent visits
              AiVIS.biz while you are signed in.
            </p>
            <div className="flex flex-wrap gap-2">
              {[
                { label: 'Well-Known', value: '/.well-known/webmcp.json' },
                { label: 'Tool List', value: '/api/webmcp/tools' },
                { label: 'Invoke', value: 'POST /api/webmcp/tools/:name' },
              ].map(({ label, value }) => (
                <div
                  key={label}
                  className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5"
                  style={{
                    background: 'var(--surface-raised, #1a1a1a)',
                    border: '1px solid var(--border, #222)',
                  }}
                >
                  <span className="text-[10px] font-medium" style={{ color: 'var(--muted, #888)' }}>
                    {label}
                  </span>
                  <code className="text-[10px]" style={{ color: 'var(--fg-muted, #ccc)' }}>
                    {value}
                  </code>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Consent Modal */}
      <AgentConsentModal request={consentRequest} onAllow={handleAllow} onDeny={handleDeny} />
    </div>
  );
}
