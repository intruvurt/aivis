import dns from 'node:dns/promises';
import net from 'node:net';

export type NormalizePublicUrlResult =
  | { ok: true; url: string; hostname: string; error?: undefined }
  | { ok: false; error: string; url?: undefined; hostname?: undefined };

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return true;
  if (['127.0.0.1', '0.0.0.0', '::1'].includes(host)) return true;

  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;

  // IPv4-mapped IPv6 e.g. ::ffff:169.254.169.254
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice(7);
    if (net.isIP(mapped)) return isPrivateOrLocalHost(mapped);
  }

  if (/^[0-9a-f:]+$/i.test(host)) {
    if (host.startsWith('fe80:')) return true;
    if (host.startsWith('fc') || host.startsWith('fd')) return true;
  }

  return false;
}

function isPrivateOrLocalIpAddress(address: string): boolean {
  const addr = String(address || '').trim().toLowerCase();
  if (!addr) return true;
  const ipVersion = net.isIP(addr);
  if (!ipVersion) return true;

  if (ipVersion === 4) {
    if (addr === '0.0.0.0' || addr === '127.0.0.1') return true;
    if (/^10\./.test(addr)) return true;
    if (/^192\.168\./.test(addr)) return true;
    if (/^169\.254\./.test(addr)) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr)) return true;
    return false;
  }

  if (addr === '::1') return true;
  if (addr.startsWith('fe80:')) return true;
  if (addr.startsWith('fc') || addr.startsWith('fd')) return true;
  if (addr.startsWith('::ffff:')) {
    const mapped = addr.replace('::ffff:', '');
    return isPrivateOrLocalIpAddress(mapped);
  }
  return false;
}

export function normalizePublicHttpUrl(rawUrl: string, opts?: { allowPrivate?: boolean }): NormalizePublicUrlResult {
  let input = String(rawUrl || '')
     // eslint-disable-next-line no-control-regex
     .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
  if (input.startsWith('<') && input.endsWith('>')) {
    input = input.slice(1, -1).trim();
  }
  if (!input) return { ok: false, error: 'URL is required' };

  const normalizedInput = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) ? input : `https://${input}`;

  let parsed: URL;
  try {
    parsed = new URL(normalizedInput);
  } catch {
    try {
      parsed = new URL(encodeURI(normalizedInput));
    } catch {
      return { ok: false, error: 'Invalid URL format' };
    }
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: 'Only http/https URLs are supported' };
  }

  const normalizedHostname = parsed.hostname.replace(/\.+$/, '').toLowerCase();
  if (!normalizedHostname) {
    return { ok: false, error: 'Invalid URL format' };
  }
  parsed.hostname = normalizedHostname;

  // ALLOW_PRIVATE_ANALYZE_TARGETS is a development-only escape hatch.
  // It is explicitly blocked in production to prevent SSRF via misconfigured env.
  const isProduction = process.env.NODE_ENV === 'production' || process.env.IS_PRODUCTION === 'true';
  const envBypass = !isProduction && process.env.ALLOW_PRIVATE_ANALYZE_TARGETS === 'true';
  const allowPrivate = Boolean(opts?.allowPrivate) || envBypass;
  if (!allowPrivate && isPrivateOrLocalHost(normalizedHostname)) {
    return { ok: false, error: 'Private/internal URLs are not allowed' };
  }

  if (parsed.protocol === 'http:') parsed.protocol = 'https:';
  const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  const canonicalUrl = `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${parsed.search}`;

  return { ok: true, url: canonicalUrl, hostname: normalizedHostname };
}

export async function normalizeAndResolvePublicHttpUrl(
  rawUrl: string,
  opts?: { allowPrivate?: boolean },
): Promise<NormalizePublicUrlResult> {
  const normalized = normalizePublicHttpUrl(rawUrl, opts);
  if (!normalized.ok) return normalized;

  // ALLOW_PRIVATE_ANALYZE_TARGETS path remains a strict dev-only escape hatch.
  const isProduction = process.env.NODE_ENV === 'production' || process.env.IS_PRODUCTION === 'true';
  const envBypass = !isProduction && process.env.ALLOW_PRIVATE_ANALYZE_TARGETS === 'true';
  const allowPrivate = Boolean(opts?.allowPrivate) || envBypass;
  if (allowPrivate) return normalized;

  if (net.isIP(normalized.hostname)) {
    return isPrivateOrLocalIpAddress(normalized.hostname)
      ? { ok: false, error: 'Private/internal URLs are not allowed' }
      : normalized;
  }

  try {
    const records = await dns.lookup(normalized.hostname, { all: true, verbatim: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { ok: false, error: 'Target host could not be resolved' };
    }
    const resolvedPrivate = records.some((record) => isPrivateOrLocalIpAddress(record.address));
    if (resolvedPrivate) {
      return { ok: false, error: 'Private/internal URLs are not allowed' };
    }
    return normalized;
  } catch {
    return { ok: false, error: 'Target host could not be resolved' };
  }
}

export { isPrivateOrLocalHost };
