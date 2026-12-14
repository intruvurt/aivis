/**
 * TeamWatchPanel — team workflow surfaces backed by /api/team/:workspaceId/*:
 *   1. Citation Watch assignments (assign a query/competitor/url to a teammate)
 *   2. Read-only client share links (token shown once, revocable)
 *   3. Weekly team digest toggle + send-now
 */
import { useCallback, useEffect, useState } from 'react';
import { Eye, Link2, Mail, Plus, Trash2, CheckCircle2, XCircle, Copy } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { API_URL } from '../config.js';

interface Member {
  user_id: string;
  email: string;
  role: string;
}

interface Assignment {
  id: string;
  assignee_user_id: string;
  assignee_email?: string;
  target_type: 'query' | 'competitor' | 'url';
  target_value: string;
  note: string | null;
  status: 'open' | 'done' | 'dismissed';
  due_at: string | null;
  created_at: string;
}

interface ShareLink {
  id: string;
  domain: string;
  label: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  view_count: number;
  created_at: string;
}

export default function TeamWatchPanel({
  workspaceId,
  members,
  canManage,
  currentUserId,
}: {
  workspaceId: string;
  members: Member[];
  canManage: boolean;
  currentUserId: string;
}) {
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [shareLinks, setShareLinks] = useState<ShareLink[]>([]);
  const [digestEnabled, setDigestEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // New assignment form
  const [showAssign, setShowAssign] = useState(false);
  const [assignee, setAssignee] = useState('');
  const [targetType, setTargetType] = useState<'query' | 'competitor' | 'url'>('query');
  const [targetValue, setTargetValue] = useState('');
  const [note, setNote] = useState('');

  // New share link form
  const [showShare, setShowShare] = useState(false);
  const [shareDomain, setShareDomain] = useState('');
  const [shareLabel, setShareLabel] = useState('');
  const [freshToken, setFreshToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const [aRes, dRes] = await Promise.all([
        apiFetch(`${API_URL}/api/team/${workspaceId}/assignments`, { method: 'GET' }),
        apiFetch(`${API_URL}/api/team/${workspaceId}/digest`, { method: 'GET' }),
      ]);
      const aJson = await aRes.json().catch(() => ({}));
      const dJson = await dRes.json().catch(() => ({}));
      if (aJson?.success) setAssignments(aJson.data || []);
      if (dJson?.success) setDigestEnabled(Boolean(dJson.data?.enabled));
      if (canManage) {
        const sRes = await apiFetch(`${API_URL}/api/team/${workspaceId}/share-links`, {
          method: 'GET',
        });
        const sJson = await sRes.json().catch(() => ({}));
        if (sJson?.success) setShareLinks(sJson.data || []);
      }
    } catch {
      /* surfaces as empty panels; deliberate non-blocking load */
    }
  }, [workspaceId, canManage]);

  useEffect(() => {
    void load();
  }, [load]);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 4000);
  };

  const createAssignment = async () => {
    if (!assignee || targetValue.trim().length < 2) return;
    setBusy(true);
    try {
      const res = await apiFetch(`${API_URL}/api/team/${workspaceId}/assignments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assigneeUserId: assignee,
          targetType,
          targetValue: targetValue.trim(),
          note: note.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.success) {
        setShowAssign(false);
        setTargetValue('');
        setNote('');
        flash('Watch item assigned.');
        void load();
      } else {
        flash(json?.error || 'Could not create assignment.');
      }
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (id: string, status: Assignment['status']) => {
    const res = await apiFetch(`${API_URL}/api/team/${workspaceId}/assignments/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    const json = await res.json().catch(() => ({}));
    if (json?.success) void load();
    else flash(json?.error || 'Could not update.');
  };

  const createLink = async () => {
    if (shareDomain.trim().length < 4) return;
    setBusy(true);
    try {
      const res = await apiFetch(`${API_URL}/api/team/${workspaceId}/share-links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domain: shareDomain.trim(), label: shareLabel.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (json?.success) {
        setFreshToken(String(json.data?.token || ''));
        setShareDomain('');
        setShareLabel('');
        void load();
      } else {
        flash(json?.error || 'Could not create share link.');
      }
    } finally {
      setBusy(false);
    }
  };

  const revokeLink = async (id: string) => {
    const res = await apiFetch(`${API_URL}/api/team/${workspaceId}/share-links/${id}`, {
      method: 'DELETE',
    });
    const json = await res.json().catch(() => ({}));
    if (json?.success) {
      flash('Share link revoked.');
      void load();
    }
  };

  const toggleDigest = async () => {
    const res = await apiFetch(`${API_URL}/api/team/${workspaceId}/digest`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !digestEnabled }),
    });
    const json = await res.json().catch(() => ({}));
    if (json?.success) setDigestEnabled(Boolean(json.data?.enabled));
  };

  const sendDigestNow = async () => {
    setBusy(true);
    try {
      const res = await apiFetch(`${API_URL}/api/team/${workspaceId}/digest/send`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      flash(
        json?.success
          ? `Digest sent to ${json.data?.sent ?? 0} member(s).`
          : json?.error || 'Send failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const open = assignments.filter((a) => a.status === 'open');
  const closed = assignments.filter((a) => a.status !== 'open');

  return (
    <div className="mt-8 space-y-6">
      {notice && (
        <div className="rounded-lg border border-[#22ff6e]/25 bg-[#22ff6e]/10 px-4 py-2 text-sm text-[#7dffaf]">
          {notice}
        </div>
      )}

      {/* ── Citation Watch ── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-white/80">
            <Eye className="h-4 w-4 text-[#7dffaf]" /> Citation Watch
          </h3>
          <button
            onClick={() => setShowAssign((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
          >
            <Plus className="h-3.5 w-3.5" /> Assign watch item
          </button>
        </div>
        <p className="mt-1 text-xs text-white/45">
          Assign a query, competitor, or URL to a teammate. Open items appear in the weekly digest
          until resolved.
        </p>

        {showAssign && (
          <div className="mt-4 grid gap-2 sm:grid-cols-4">
            <select
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white"
            >
              <option value="">Assignee…</option>
              {members.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  {m.email} ({m.role})
                </option>
              ))}
            </select>
            <select
              value={targetType}
              onChange={(e) => setTargetType(e.target.value as any)}
              className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white"
            >
              <option value="query">Query</option>
              <option value="competitor">Competitor</option>
              <option value="url">URL</option>
            </select>
            <input
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              placeholder={
                targetType === 'query'
                  ? 'best ai visibility tool'
                  : targetType === 'competitor'
                    ? 'competitor.com'
                    : 'https://yoursite.com/page'
              }
              className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder-white/30"
            />
            <button
              onClick={() => void createAssignment()}
              disabled={busy || !assignee || targetValue.trim().length < 2}
              className="rounded-lg bg-[#22ff6e] px-3 py-2 text-xs font-bold text-black disabled:opacity-40"
            >
              Assign
            </button>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note (why this matters / what to check)"
              className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder-white/30 sm:col-span-4"
            />
          </div>
        )}

        <div className="mt-4 space-y-2">
          {open.length === 0 && <p className="text-xs text-white/35">No open watch items.</p>}
          {open.map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center gap-2 rounded-lg border border-white/8 bg-black/20 px-3 py-2"
            >
              <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-bold uppercase text-white/60">
                {a.target_type}
              </span>
              <span className="text-sm text-white/90">{a.target_value}</span>
              <span className="text-xs text-white/40">
                → {a.assignee_email || a.assignee_user_id.slice(0, 8)}
              </span>
              {a.note && <span className="w-full text-xs text-white/40 sm:w-auto">“{a.note}”</span>}
              <span className="ml-auto flex items-center gap-1">
                {(a.assignee_user_id === currentUserId || canManage) && (
                  <>
                    <button
                      title="Mark done"
                      onClick={() => void setStatus(a.id, 'done')}
                      className="rounded p-1 text-[#7dffaf] hover:bg-white/10"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                    <button
                      title="Dismiss"
                      onClick={() => void setStatus(a.id, 'dismissed')}
                      className="rounded p-1 text-white/40 hover:bg-white/10"
                    >
                      <XCircle className="h-4 w-4" />
                    </button>
                  </>
                )}
              </span>
            </div>
          ))}
          {closed.length > 0 && (
            <p className="text-[11px] text-white/30">
              {closed.length} resolved/dismissed item(s) retained for the activity log.
            </p>
          )}
        </div>
      </section>

      {/* ── Share links (team managers only) ── */}
      {canManage && (
        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-white/80">
              <Link2 className="h-4 w-4 text-[#7dffaf]" /> Client share links
            </h3>
            <button
              onClick={() => setShowShare((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15"
            >
              <Plus className="h-3.5 w-3.5" /> New link
            </button>
          </div>
          <p className="mt-1 text-xs text-white/45">
            Read-only, revocable links scoped to one domain — hand a client a live view of their
            latest audit without an account.
          </p>

          {showShare && (
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
              <input
                value={shareDomain}
                onChange={(e) => setShareDomain(e.target.value)}
                placeholder="client-site.com"
                className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder-white/30"
              />
              <input
                value={shareLabel}
                onChange={(e) => setShareLabel(e.target.value)}
                placeholder="Label (e.g. Acme monthly report)"
                className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder-white/30"
              />
              <button
                onClick={() => void createLink()}
                disabled={busy || shareDomain.trim().length < 4}
                className="rounded-lg bg-[#22ff6e] px-3 py-2 text-xs font-bold text-black disabled:opacity-40"
              >
                Create
              </button>
            </div>
          )}

          {freshToken && (
            <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-xs text-amber-200">
              <p className="font-semibold">Copy this link now — the token is shown only once:</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="break-all rounded bg-black/40 px-2 py-1 font-mono text-[11px]">
                  {`${API_URL}/api/public/share/${freshToken}`}
                </code>
                <button
                  onClick={() => {
                    void navigator.clipboard.writeText(`${API_URL}/api/public/share/${freshToken}`);
                    flash('Share URL copied.');
                  }}
                  className="rounded p-1 hover:bg-white/10"
                  title="Copy API share URL"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
                <button onClick={() => setFreshToken(null)} className="text-[10px] underline">
                  dismiss
                </button>
              </div>
            </div>
          )}

          <div className="mt-4 space-y-2">
            {shareLinks.length === 0 && (
              <p className="text-xs text-white/35">No share links yet.</p>
            )}
            {shareLinks.map((l) => (
              <div
                key={l.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-white/8 bg-black/20 px-3 py-2 text-xs"
              >
                <span className="font-semibold text-white/90">{l.domain}</span>
                {l.label && <span className="text-white/40">{l.label}</span>}
                <span className="text-white/35">{l.view_count} view(s)</span>
                {l.revoked_at ? (
                  <span className="rounded bg-red-400/15 px-2 py-0.5 text-[10px] font-bold text-red-300">
                    REVOKED
                  </span>
                ) : (
                  <button
                    onClick={() => void revokeLink(l.id)}
                    className="ml-auto inline-flex items-center gap-1 rounded p-1 text-red-300 hover:bg-white/10"
                    title="Revoke"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Weekly digest ── */}
      <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-white/80">
            <Mail className="h-4 w-4 text-[#7dffaf]" /> Weekly team digest
          </h3>
          <div className="flex items-center gap-2">
            {canManage && (
              <>
                <button
                  onClick={() => void toggleDigest()}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    digestEnabled
                      ? 'bg-[#22ff6e] text-black'
                      : 'bg-white/10 text-white hover:bg-white/15'
                  }`}
                >
                  {digestEnabled ? 'Enabled' : 'Enable'}
                </button>
                <button
                  onClick={() => void sendDigestNow()}
                  disabled={busy}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-40"
                >
                  Send now
                </button>
              </>
            )}
          </div>
        </div>
        <p className="mt-1 text-xs text-white/45">
          Audits run, score movement per domain, and open watch items — emailed to every member once
          a week.
        </p>
      </section>
    </div>
  );
}
