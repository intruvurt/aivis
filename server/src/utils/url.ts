/**
 * Extract canonical domain from a URL string.
 * Returns lowercase hostname with www. stripped.
 * Falls back to the raw input if URL parsing fails.
 */
export function extractCanonicalDomain(url: string): string {
  try {
    const normalized = url.startsWith('http') ? url : `https://${url}`;
    return new URL(normalized).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]!.toLowerCase();
  }
}
