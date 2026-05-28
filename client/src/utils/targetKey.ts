const HTTP_URL_RE = /https?:\/\/[^\s<>"']+/i;
const DOMAIN_LIKE_RE =
  /(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:\/[^\s<>"']*)?/i;

function cleanPublicUrlInput(input: string): string {
  let trimmed = String(input || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) trimmed = trimmed.slice(1, -1).trim();
  if (/^upload:\/\//i.test(trimmed)) return trimmed;

  const directToken = trimmed.match(/^\S+$/)?.[0] || '';
  const extracted = trimmed.match(HTTP_URL_RE)?.[0] || trimmed.match(DOMAIN_LIKE_RE)?.[0];
  trimmed = extracted || directToken || trimmed;
  return trimmed.replace(/[),.;\]]+$/g, '');
}

export function normalizePublicUrlInput(input: string): string {
  const trimmed = cleanPublicUrlInput(input);
  if (!trimmed) return '';
  if (trimmed.startsWith('upload://')) return trimmed;

  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === 'http:') parsed.protocol = 'https:';
    parsed.hostname = parsed.hostname.replace(/\.+$/, '').toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}${pathname}${parsed.search}`;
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

    if (!['http:', 'https:'].includes(urlObj.protocol)) return false;

    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }

    return host.includes('.') && host.replace(/\.+$/, '').length > 0;
  } catch {
    return false;
  }
}
