export function normalizePublicUrlInput(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('upload://')) return trimmed;

  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === 'http:') parsed.protocol = 'https:';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;
  } catch {
    return normalized.toLowerCase();
  }
}

export function buildTargetKey(input: string): string {
  const normalized = normalizePublicUrlInput(input);
  return normalized.startsWith('upload://') ? normalized.toLowerCase() : normalized;
}

export function isLikelyPublicUrl(input: string): boolean {
  try {
    const normalized = normalizePublicUrlInput(input);
    const urlObj = new URL(normalized);
    const host = urlObj.hostname.toLowerCase();

    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }

    return host.includes('.') && host.replace(/\.+$/, '').length > 0;
  } catch {
    return false;
  }
}
