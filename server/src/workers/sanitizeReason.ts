export const MAX_REASON_LENGTH = 300;
// Order matters: Bearer tokens are handled before the generic header pattern.
const REDACTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, '[redacted-key]'],
  [/([?&](?:api[_-]?key|key|token|access_token|secret|password|auth)=)[^&\s"']+/gi, '$1[redacted]'],
  [/\b(authorization)\s*[:=]\s*(?:(?:Basic|Bearer|Digest|Token|ApiKey)\s+)?\S+/gi, '$1=[redacted]'],
  [/\b(x-api-key|api-key)\s*[:=]\s*\S+/gi, '$1=[redacted]'],
  [/(\/\/[^/\s:@]+:)[^@\s/]+@/g, '$1[redacted]@'],
  [/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '[redacted-email]'],
];

/** Redacts common credential and contact-detail patterns, then truncates. */
export function sanitizeReason(input: unknown, maxLength = MAX_REASON_LENGTH): string {
  const raw = input instanceof Error ? input.message : String(input);
  let text = raw;
  for (const [pattern, replacement] of REDACTIONS) {
    text = text.replace(pattern, replacement);
  }
  return text.length > maxLength ? `${text.slice(0, maxLength)}...[truncated]` : text;
}
