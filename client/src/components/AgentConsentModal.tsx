import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Bot, ShieldCheck, AlertTriangle } from 'lucide-react';

// Session-level consent cache — survives re-renders, cleared on tab close.
const consentCache = new Map<string, boolean>();

export interface ConsentRequest {
  toolName: string;
  description: string;
  params?: Record<string, unknown>;
}

interface Props {
  request: ConsentRequest | null;
  onAllow: (remember: boolean) => void;
  onDeny: () => void;
}

export function AgentConsentModal({ request, onAllow, onDeny }: Props) {
  const [remember, setRemember] = useState(false);
  const allowRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (request) {
      setRemember(false);
      setTimeout(() => allowRef.current?.focus(), 50);
    }
  }, [request?.toolName]);

  const handleAllow = useCallback(() => {
    if (remember && request) consentCache.set(request.toolName, true);
    onAllow(remember);
  }, [remember, request, onAllow]);

  if (!request) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="consent-title"
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}
    >
      <div
        className="relative w-full max-w-md rounded-2xl border"
        style={{
          background: 'var(--surface, #111)',
          borderColor: 'var(--border, #222)',
          boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-start gap-3 p-5 border-b"
          style={{ borderColor: 'var(--border, #222)' }}
        >
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'rgba(34,255,110,0.08)' }}
          >
            <Bot size={20} style={{ color: 'var(--signal, #22ff6e)' }} />
          </div>
          <div className="flex-1 min-w-0">
            <p
              className="text-xs font-medium uppercase tracking-widest mb-0.5"
              style={{ color: 'var(--muted, #888)' }}
            >
              Agent permission request
            </p>
            <h2
              id="consent-title"
              className="text-base font-semibold truncate"
              style={{ color: 'var(--fg, #f0f0f0)' }}
            >
              {request.toolName}
            </h2>
          </div>
          <button
            onClick={onDeny}
            className="shrink-0 p-1 rounded-lg hover:opacity-70 transition-opacity"
            aria-label="Deny and close"
          >
            <X size={16} style={{ color: 'var(--muted, #888)' }} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <p className="text-sm leading-relaxed" style={{ color: 'var(--fg-muted, #ccc)' }}>
            {request.description}
          </p>

          {request.params && Object.keys(request.params).length > 0 && (
            <div
              className="rounded-lg p-3 text-xs font-mono space-y-1 overflow-auto max-h-32"
              style={{ background: 'var(--surface-raised, #1a1a1a)', color: 'var(--muted, #888)' }}
            >
              {Object.entries(request.params).map(([k, v]) => (
                <div key={k}>
                  <span style={{ color: 'var(--signal, #22ff6e)' }}>{k}</span>
                  {': '}
                  <span>{JSON.stringify(v)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-start gap-2 text-xs" style={{ color: 'var(--muted, #888)' }}>
            <AlertTriangle size={13} className="shrink-0 mt-0.5" />
            <span>This action runs on your behalf and counts toward your plan quota.</span>
          </div>

          {/* Remember checkbox */}
          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 rounded accent-[#22ff6e]"
            />
            <span className="text-sm" style={{ color: 'var(--fg-muted, #ccc)' }}>
              Remember for this session
            </span>
          </label>
        </div>

        {/* Actions */}
        <div className="flex gap-3 p-5 pt-0">
          <button
            onClick={onDeny}
            className="flex-1 rounded-xl py-2.5 text-sm font-medium transition-opacity hover:opacity-70"
            style={{
              background: 'var(--surface-raised, #1a1a1a)',
              color: 'var(--fg-muted, #ccc)',
              border: '1px solid var(--border, #222)',
            }}
          >
            Deny
          </button>
          <button
            ref={allowRef}
            onClick={handleAllow}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
            style={{ background: 'var(--signal, #22ff6e)', color: '#000' }}
          >
            <ShieldCheck size={14} />
            Allow{remember ? ' & Remember' : ' Once'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Check session consent cache before showing the modal */
export function hasSessionConsent(toolName: string): boolean {
  return consentCache.get(toolName) === true;
}

/** Revoke all session consents */
export function revokeAllSessionConsents(): void {
  consentCache.clear();
}
