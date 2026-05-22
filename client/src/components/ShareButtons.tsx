import React, { useMemo, useState } from 'react';
import { Share2, Link2, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { PUBLIC_APP_ORIGIN } from '../config';
import apiFetch from '../utils/api';
import { trackShareEvent } from '../utils/shareEventTracker';
import { useAuthStore } from '../stores/authStore';

interface AuditShareButtonsProps {
  url: string;
  score: number;
  title?: string;
  analyzedAt?: string;
  scanCount?: number;
  auditId?: string;
}

function formatScanLabel(scanCount?: number): string {
  return `Audit #${Math.max(1, Number(scanCount || 1))}`;
}

function getDisplayDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`).hostname;
  } catch {
    return rawUrl;
  }
}

function buildAuditScoreShareMessage(score: number, displayDomain: string): string {
  if (score >= 80) {
    return `Audit complete for ${displayDomain}: ${score}/100. High citation readiness across ChatGPT, Perplexity, Claude, and Google AI.`;
  }
  if (score >= 55) {
    return `Audit complete for ${displayDomain}: ${score}/100. Mixed citation coverage with clear structural fixes to raise trust.`;
  }
  return `Audit complete for ${displayDomain}: ${score}/100. AI engines are missing this domain due to unresolved citation trust gaps.`;
}

function buildComposedSharePayload(
  shareLabel: string,
  scoreMessage: string,
  shareUrl: string
): string {
  return `${shareLabel}: ${scoreMessage}\n${shareUrl}`;
}

function getCurrentQuarterSlug(date = new Date()): string {
  const quarter = Math.floor(date.getMonth() / 3) + 1;
  return `q${quarter}-${date.getFullYear()}`;
}

function extractShareSlug(pathOrUrl?: string): string {
  const raw = String(pathOrUrl || '').trim();
  if (!raw) return '';
  const path = /^https?:\/\//i.test(raw) ? new URL(raw).pathname : raw;
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'audits') return parts[1] || '';
  return '';
}

function buildCanonicalShareUrl(baseOrigin: string, slug: string): string {
  const safeOrigin = baseOrigin.replace(/\/$/, '');
  return `${safeOrigin}/audits/${encodeURIComponent(slug)}/visibility-audit/${encodeURIComponent(getCurrentQuarterSlug())}`;
}

/**
 * Branded social share strip - Twitter / LinkedIn / Facebook / Copy Link.
 * Generates a share URL that opens the app with the audited URL pre-filled.
 */

/**
 * 3-layer clipboard write.
 * Layer 1: Async Clipboard API (modern, secure context required)
 * Layer 2: execCommand fallback (deprecated but broadly supported)
 * Layer 3: Returns false - caller shows window.prompt fallback
 */
async function writeToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) return true;
  } catch {
    // fall through
  }
  return false;
}

export default function AuditShareButtons({
  url,
  score,
  title,
  analyzedAt,
  scanCount,
  auditId,
}: AuditShareButtonsProps) {
  const [copied, setCopied] = useState(false);
  const [resolvedShareUrl, setResolvedShareUrl] = useState<string | null>(null);
  const [resolvedExpiresAt, setResolvedExpiresAt] = useState<string | undefined>(undefined);
  const [resolvedScanLabel, setResolvedScanLabel] = useState<string | null>(null);
  const hasAuthenticatedSession = useAuthStore((s) => Boolean(s.isAuthenticated || s.token));
  const shareBtnBase =
    'social-share-btn inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition-all text-outline-white-strong';

  const displayDomain = getDisplayDomain(url);

  const shareLabel = resolvedScanLabel || formatScanLabel(scanCount);

  const scoreMessage = buildAuditScoreShareMessage(score, displayDomain);

  function formatShareExpiryLabel(expiresAt?: string): string {
    if (!expiresAt) return 'Expiration follows your current share-link policy.';
    const dt = new Date(expiresAt);
    if (Number.isNaN(dt.getTime())) return 'Expiration follows your current share-link policy.';
    const diffMs = dt.getTime() - new Date().getTime();
    if (diffMs > 60 * 60 * 24 * 365 * 5 * 1000)
      return 'Link set to never expire (long-lived public snapshot).';
    if (diffMs <= 0) return `Link already expired at ${dt.toLocaleString()}.`;
    return `Link expires ${dt.toLocaleString()}.`;
  }

  const canRequestPublicShare = useMemo(
    () =>
      Boolean(
        analyzedAt && url && !url.startsWith('upload://') && auditId && String(auditId).trim()
      ),
    [analyzedAt, url, auditId]
  );

  async function resolveShareUrl(): Promise<{ url: string; expiresAt?: string }> {
    if (resolvedShareUrl) return { url: resolvedShareUrl, expiresAt: resolvedExpiresAt };
    if (!canRequestPublicShare) {
      throw new Error('Public share link unavailable for this result.');
    }

    const requestShareLink = async (endpointPath: string) => {
      const response = await apiFetch(endpointPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          analyzedAt,
          auditId,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        let errMsg = `Could not create a public share link (${response.status}).`;
        try {
          const errPayload = JSON.parse(errBody);
          if (errPayload?.error) errMsg = errPayload.error;
        } catch {
          /* body not JSON */
        }
        throw Object.assign(new Error(errMsg), { status: response.status });
      }

      // Guard against non-JSON responses (e.g. SPA fallback returning HTML)
      const ct = String(response.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        console.error('[ShareButtons] Non-JSON content-type:', ct);
        throw new Error('Share endpoint returned a non-JSON response. Please try again.');
      }

      const rawText = await response.text();
      let payload: {
        token?: string;
        slug?: string;
        share_path?: string;
        expires_at?: string;
        scan_label?: string;
        scan_ordinal?: number;
      } | null = null;
      try {
        payload = JSON.parse(rawText);
      } catch {
        console.error('[ShareButtons] JSON parse failed. Body preview:', rawText.slice(0, 300));
        throw new Error('Share endpoint returned an unparseable response. Please try again.');
      }
      if (!payload?.token && !payload?.share_path) {
        console.error(
          '[ShareButtons] Missing token/share_path:',
          JSON.stringify(payload).slice(0, 300)
        );
        throw new Error('Share endpoint returned an incomplete response. Please retry.');
      }

      return payload;
    };

    try {
      let payload;

      if (hasAuthenticatedSession) {
        try {
          payload = await requestShareLink('/api/audits/share-link');
        } catch (privateErr: any) {
          const status = Number(privateErr?.status || 0);
          const canFallbackToPublic =
            status === 400 || status === 401 || status === 403 || status >= 500 || !status;
          if (!canFallbackToPublic) throw privateErr;
          payload = await requestShareLink('/api/public/audits/share-link');
        }
      } else {
        try {
          payload = await requestShareLink('/api/public/audits/share-link');
        } catch (publicErr: any) {
          const status = Number(publicErr?.status || 0);
          const canFallbackToPrivate = status === 401 || status === 403 || status >= 500 || !status;
          if (canFallbackToPrivate) {
            try {
              payload = await requestShareLink('/api/audits/share-link');
            } catch {
              // Ignore nested failure and degrade below.
            }
          }

          if (!payload && auditId) {
            const directAuditUrl = `${PUBLIC_APP_ORIGIN}/audits/${encodeURIComponent(String(auditId))}`;
            setResolvedShareUrl(directAuditUrl);
            setResolvedExpiresAt(undefined);
            setResolvedScanLabel(formatScanLabel(scanCount));
            return { url: directAuditUrl, expiresAt: undefined };
          }

          throw publicErr;
        }
      }

      if (!payload) {
        throw new Error('Could not create a public share link.');
      }

      const publicPath = payload.share_path || `/reports/public/${payload.slug || payload.token}`;
      const derivedUrl = `${PUBLIC_APP_ORIGIN}${publicPath}`;
      const slug = String(payload.slug || '').trim() || extractShareSlug(payload.share_path);
      const publicUrl = slug ? buildCanonicalShareUrl(PUBLIC_APP_ORIGIN, slug) : derivedUrl;
      setResolvedShareUrl(publicUrl);
      setResolvedExpiresAt(payload.expires_at);
      setResolvedScanLabel(
        payload.scan_label || formatScanLabel(payload.scan_ordinal || scanCount)
      );
      return { url: publicUrl, expiresAt: payload.expires_at };
    } catch (error) {
      if (error instanceof Error) throw error;
      throw new Error('Could not create a public share link.');
    }
  }

  async function openSocial(platform: 'twitter' | 'linkedin' | 'facebook' | 'reddit') {
    try {
      const resolved = await resolveShareUrl();
      const shareUrl = resolved.url;
      const socialUrl =
        platform === 'twitter'
          ? `https://twitter.com/intent/tweet?text=${encodeURIComponent(scoreMessage)}&url=${encodeURIComponent(shareUrl)}`
          : platform === 'linkedin'
            ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl)}`
            : platform === 'facebook'
              ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}&quote=${encodeURIComponent(scoreMessage)}`
              : `https://www.reddit.com/submit?url=${encodeURIComponent(shareUrl)}&title=${encodeURIComponent(scoreMessage)}`;

      void trackShareEvent({
        context: 'audit',
        eventType: 'share_clicked',
        platform,
        auditId,
        canonicalUrl: `https://aivis.biz/app/audits/${auditId || ''}`,
        shareUrl,
        hookText: scoreMessage,
        badgeLabel: shareLabel,
        metadata: { source: 'audit_share_buttons' },
      });

      window.open(socialUrl, '_blank', 'noopener,noreferrer');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not create public share link');
    }
  }

  async function handleCopy() {
    let shareUrl: string;
    let expiresAt: string | undefined;
    try {
      const resolved = await resolveShareUrl();
      shareUrl = resolved.url;
      expiresAt = resolved.expiresAt;
    } catch {
      // No auditId available (e.g. anonymous landing scan) — fall back to current page URL
      shareUrl = typeof window !== 'undefined' ? window.location.href : url;
    }

    const copyPayload = buildComposedSharePayload(shareLabel, scoreMessage, shareUrl);
    const copied = await writeToClipboard(copyPayload);
    if (copied) {
      setCopied(true);
      toast.success(`Link copied! ${formatShareExpiryLabel(expiresAt)}`);
      void trackShareEvent({
        context: 'audit',
        eventType: 'share_copied',
        platform: 'clipboard',
        auditId,
        canonicalUrl: `https://aivis.biz/app/audits/${auditId || ''}`,
        shareUrl,
        hookText: scoreMessage,
        badgeLabel: shareLabel,
        metadata: { source: 'audit_share_buttons' },
      });
      setTimeout(() => setCopied(false), 2500);
    } else {
      // Last-resort: prompt so user can copy manually
      try {
        window.prompt('Copy this message and link (Ctrl+C / Cmd+C):', copyPayload);
      } catch {
        // Ignore prompt failures in restricted environments.
      }
    }
  }

  async function handleNativeShare() {
    let shareUrl = '';
    let sharePayload = '';
    try {
      const resolved = await resolveShareUrl();
      shareUrl = resolved.url;
    } catch {
      // No auditId available — fall back to current page URL
      shareUrl = typeof window !== 'undefined' ? window.location.href : url;
    }

    sharePayload = buildComposedSharePayload(shareLabel, scoreMessage, shareUrl);

    if (navigator.share) {
      navigator
        .share({
          title: title || `Citation Probability: ${score}/100`,
          text: sharePayload,
        })
        .then(() => {
          void trackShareEvent({
            context: 'audit',
            eventType: 'share_native',
            platform: 'native',
            auditId,
            canonicalUrl: `https://aivis.biz/app/audits/${auditId || ''}`,
            shareUrl,
            hookText: scoreMessage,
            badgeLabel: shareLabel,
            metadata: { source: 'audit_share_buttons' },
          });
        })
        .catch(() => {});
      return;
    }

    void handleCopy();
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <span className="text-xs text-white/70 mr-1 flex items-center gap-1 font-medium">
        <Share2 className="w-3 h-3" /> Share:
      </span>

      {/* Twitter / X */}
      <button
        type="button"
        onClick={() => void openSocial('twitter')}
        className={`${shareBtnBase} brand-border-cyan`}
        title="Share on X / Twitter"
      >
        X
      </button>

      {/* LinkedIn */}
      <button
        type="button"
        onClick={() => void openSocial('linkedin')}
        className={`${shareBtnBase} brand-border-violet`}
        title="Share on LinkedIn"
      >
        LinkedIn
      </button>

      {/* Facebook */}
      <button
        type="button"
        onClick={() => void openSocial('facebook')}
        className={`${shareBtnBase} brand-border-amber`}
        title="Share on Facebook"
      >
        Facebook
      </button>

      <button
        type="button"
        onClick={() => void openSocial('reddit')}
        className={`${shareBtnBase} brand-border-violet`}
        title="Share on Reddit"
      >
        Reddit
      </button>

      {/* Copy link */}
      <button
        onClick={() => void handleCopy()}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-all ${
          copied ? 'bg-charcoal border-white/10 text-white/80' : `${shareBtnBase} brand-border-cyan`
        }`}
        title="Copy share link"
      >
        {copied ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
        {copied ? 'Copied!' : 'Copy Message + Link'}
      </button>

      {/* Share action (mobile native share, desktop copy fallback) */}
      <button
        onClick={() => void handleNativeShare()}
        className={`${shareBtnBase} brand-border-amber`}
        title="Share message and link"
      >
        <Share2 className="w-3.5 h-3.5 text-amber-300" /> Share Public Audit
      </button>
    </div>
  );
}
