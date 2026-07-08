import apiFetch from './api.js';

export type ShareEventContext = 'audit' | 'blog' | 'press' | 'page';
export type ShareEventType =
  | 'link_created'
  | 'share_clicked'
  | 'share_copied'
  | 'share_native'
  | 'share_viewed';

export interface ShareEventPayload {
  context: ShareEventContext;
  eventType: ShareEventType;
  platform?: string;
  auditId?: string;
  canonicalUrl?: string;
  shareUrl?: string;
  slug?: string;
  hookText?: string;
  badgeLabel?: string;
  metadata?: Record<string, unknown>;
}

export async function trackShareEvent(payload: ShareEventPayload): Promise<void> {
  try {
    await apiFetch('/api/audits/share-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Intentionally non-blocking. Share UX should not fail when analytics logging fails.
  }
}
