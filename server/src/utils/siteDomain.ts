/**
 * Normalise user input to a bare lowercase hostname, or null if invalid.
 * Pure function with no imports so it can be unit-tested without the app graph.
 */
export function normalizeSiteDomain(input: unknown): string | null {
  let raw = String(input ?? '').trim().toLowerCase();
  if (!raw) return null;
  raw = raw.replace(/^https?:\/\//, '').replace(/^www\./, '');
  raw = raw.split(/[/?#]/)[0] ?? '';
  if (raw.length > 253) return null;
  if (!/^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,63}$/.test(raw)) return null;
  return raw;
}
