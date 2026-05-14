import { createHash } from 'crypto';

/**
 * BullMQ custom job IDs cannot include certain characters (notably ':').
 * Build a deterministic, sanitized ID with a short hash suffix for stability.
 */
export function buildSafeBullJobId(
  parts: Array<string | number | null | undefined>,
  maxLength = 240,
): string {
  const normalizedParts = parts
    .map((part) => String(part ?? '').trim())
    .filter(Boolean);

  const raw = normalizedParts.join('::');
  const sanitized = normalizedParts
    .map((part) =>
      part
        .replace(/\s+/g, '-')
        .replace(/[^A-Za-z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^[-_]+|[-_]+$/g, ''),
    )
    .filter(Boolean)
    .join('-');

  const hash = createHash('sha256')
    .update(raw || 'job')
    .digest('hex')
    .slice(0, 12);

  const suffix = `-${hash}`;
  const budget = Math.max(1, maxLength - suffix.length);
  const base = (sanitized || 'job').slice(0, budget);
  return `${base}${suffix}`;
}
