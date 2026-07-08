import React, { useEffect, useState } from 'react';
import {
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Trash2,
  ToggleLeft,
  ToggleRight,
  User,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';
import { apiFetch } from '../utils/api.js';
import { getTierLimitsForUser } from '@aivis/shared-types';
import type { CanonicalTier } from '@aivis/shared-types';

interface ApiKey {
  id: string;
  key_prefix: string;
  name: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  enabled: boolean;
  created_at: string;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button
      onClick={copy}
      title={`Copy ${label}`}
      className={`flex items-center gap-1 px-2 py-1 rounded-md border text-xs transition shrink-0 ${
        copied
          ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300'
          : 'border-white/12 text-white/40 hover:text-white hover:border-white/25'
      }`}
    >
      <Copy className="h-3 w-3" />
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

export default function ApiKeyPanel() {
  const { user } = useAuthStore();

  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newPlaintext, setNewPlaintext] = useState<string | null>(null);
  const [plaintextVisible, setPlaintextVisible] = useState(false);
  const [plaintextCopied, setPlaintextCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const limits = getTierLimitsForUser((user?.tier ?? 'observer') as CanonicalTier);
  const canUseApi = limits.hasApiAccess;

  useEffect(() => {
    if (!canUseApi || !user?.id) {
      setKeys([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    apiFetch('/api/features/api-keys')
      .then((r) => r.json())
      .then((d) => {
        if (!cancelled) setKeys(Array.isArray(d?.data) ? d.data : []);
      })
      .catch(() => {
        if (!cancelled) setKeys([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canUseApi, user?.id]);

  const handleCreate = async () => {
    if (!newKeyName.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiFetch('/api/features/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newKeyName.trim(),
          scopes: ['read:audits', 'read:analytics'],
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d?.error || d?.message || 'Failed to create key');
        return;
      }
      const created: ApiKey & { plaintext_key?: string } = d.data;
      setKeys((prev) => [created, ...prev]);
      setNewPlaintext(created.plaintext_key ?? null);
      setPlaintextVisible(true);
      setPlaintextCopied(false);
      setNewKeyName('');
      setShowCreateForm(false);
    } catch {
      setError('Network error — check your connection and try again');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!window.confirm('Revoke this key? Any integrations using it will stop working.')) return;
    const res = await apiFetch(`/api/features/api-keys/${id}`, { method: 'DELETE' }).catch(
      () => null
    );
    if (!res?.ok) return;
    setKeys((prev) => prev.filter((k) => k.id !== id));
    if (newPlaintext) setNewPlaintext(null);
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    const res = await apiFetch(`/api/features/api-keys/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    }).catch(() => null);
    if (!res?.ok) return;
    setKeys((prev) => prev.map((k) => (k.id === id ? { ...k, enabled } : k)));
  };

  const copyPlaintext = async () => {
    if (!newPlaintext) return;
    await navigator.clipboard.writeText(newPlaintext).catch(() => {});
    setPlaintextCopied(true);
    setTimeout(() => setPlaintextCopied(false), 3000);
  };

  return (
    <div className="rounded-2xl border border-white/12 bg-charcoal-deep/50 p-5 space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-cyan-400" /> API Access
        </h2>
        {canUseApi && !showCreateForm && (
          <button
            onClick={() => setShowCreateForm(true)}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full border border-white/12 hover:bg-charcoal-light text-white text-xs transition"
          >
            <Plus className="h-3 w-3" /> New Key
          </button>
        )}
      </div>

      {/* User ID */}
      {user?.id && (
        <div className="rounded-xl border border-white/10 bg-charcoal-light/30 px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <User className="h-3.5 w-3.5 text-white/40 shrink-0" />
            <span className="text-[10px] uppercase tracking-wide text-white/40 shrink-0">
              User ID
            </span>
            <code className="font-mono text-xs text-white/50 truncate">{user.id}</code>
          </div>
          <CopyButton value={user.id} label="user ID" />
        </div>
      )}

      {/* Tier gate */}
      {!canUseApi && (
        <div className="rounded-xl border border-amber-300/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-200/80">
          API key access requires Alignment plan or higher.{' '}
          <a href="/pricing" className="underline text-amber-200 hover:text-white">
            Upgrade →
          </a>
        </div>
      )}

      {/* New key plaintext — shown once after creation */}
      {newPlaintext && (
        <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4 space-y-2">
          <p className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5" /> Copy your key now — it won't be shown again
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 rounded-lg border border-white/12 bg-[#101726] px-3 py-2 text-xs font-mono text-emerald-200 break-all">
              {plaintextVisible ? newPlaintext : '•'.repeat(Math.min(newPlaintext.length, 48))}
            </code>
            <button
              onClick={() => setPlaintextVisible((v) => !v)}
              className="p-2 rounded-lg border border-white/12 hover:bg-charcoal-light text-white/50 hover:text-white transition"
              title={plaintextVisible ? 'Hide' : 'Show'}
            >
              {plaintextVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button
              onClick={copyPlaintext}
              className={`p-2 rounded-lg border transition ${
                plaintextCopied
                  ? 'border-emerald-400/40 bg-emerald-500/20 text-emerald-300'
                  : 'border-white/12 hover:bg-charcoal-light text-white/50 hover:text-white'
              }`}
              title="Copy key"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
          {plaintextCopied && <p className="text-[11px] text-emerald-400">Copied to clipboard</p>}
          <button
            onClick={() => setNewPlaintext(null)}
            className="text-[11px] text-white/40 hover:text-white/60 transition"
          >
            I've saved it, dismiss
          </button>
        </div>
      )}

      {/* Create form */}
      {showCreateForm && canUseApi && (
        <div className="rounded-xl border border-white/12 bg-charcoal-light/30 p-4 space-y-3">
          <p className="text-xs text-white/60">
            Name this key so you can identify it later (e.g. "Zapier", "Internal dashboard").
          </p>
          <input
            type="text"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            placeholder="Key name"
            maxLength={80}
            autoFocus
            className="w-full rounded-lg border border-white/12 bg-[#101726] px-3 py-2 text-sm text-white placeholder-white/30 focus:outline-none focus:border-cyan-400/40"
          />
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button
              onClick={handleCreate}
              disabled={creating || !newKeyName.trim()}
              className="flex-1 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-100 text-sm px-4 py-2 hover:bg-cyan-500/30 transition disabled:opacity-40"
            >
              {creating ? 'Creating…' : 'Create Key'}
            </button>
            <button
              onClick={() => {
                setShowCreateForm(false);
                setError(null);
              }}
              className="px-4 py-2 rounded-lg border border-white/12 text-white/50 text-sm hover:text-white transition"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Keys list */}
      {canUseApi && (
        <div className="space-y-2">
          {loading ? (
            <p className="text-xs text-white/40 py-2">Loading keys…</p>
          ) : keys.length === 0 ? (
            <p className="text-xs text-white/40 py-2">
              No API keys yet. Create one to get started.
            </p>
          ) : (
            keys.map((key) => (
              <div
                key={key.id}
                className={`rounded-xl border px-4 py-3 flex items-center gap-3 transition ${
                  key.enabled
                    ? 'border-white/10 bg-charcoal-light/20'
                    : 'border-white/6 bg-charcoal-deep/30 opacity-60'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-white">{key.name}</span>
                    <code className="text-[10px] font-mono text-white/40">{key.key_prefix}…</code>
                    {!key.enabled && (
                      <span className="text-[10px] text-red-400/70 border border-red-400/20 rounded px-1">
                        disabled
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-white/35">
                    <span>Created {new Date(key.created_at).toLocaleDateString()}</span>
                    {key.last_used_at && (
                      <span>Last used {new Date(key.last_used_at).toLocaleDateString()}</span>
                    )}
                    <span>{(key.scopes ?? []).join(', ')}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleToggle(key.id, !key.enabled)}
                    title={key.enabled ? 'Disable key' : 'Enable key'}
                    className="p-1.5 rounded-lg hover:bg-charcoal-light text-white/40 hover:text-white transition"
                  >
                    {key.enabled ? (
                      <ToggleRight className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <ToggleLeft className="h-4 w-4" />
                    )}
                  </button>
                  <button
                    onClick={() => handleRevoke(key.id)}
                    title="Revoke key"
                    className="p-1.5 rounded-lg hover:bg-red-500/15 text-white/30 hover:text-red-400 transition"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
