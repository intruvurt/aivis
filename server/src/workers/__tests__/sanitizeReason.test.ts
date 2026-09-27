import { describe, expect, it } from 'vitest';
import { sanitizeReason } from '../sanitizeReason';

describe('sanitizeReason', () => {
  const cases: Array<[string, string, string]> = [
    ['bearer token', 'request failed: Bearer abc123.def-456_ghi', 'abc123.def-456_ghi'],
    ['sk- style key', 'invalid key sk-proj-AbCdEf1234567890', 'AbCdEf1234567890'],
    ['token query param', 'GET https://x.io/v1?token=SUPERSECRET&page=2', 'SUPERSECRET'],
    ['api_key query param', 'GET https://x.io/v1?page=2&api_key=SUPERSECRET', 'SUPERSECRET'],
    ['authorization header', 'headers authorization: Basic dXNlcjpwYXNz', 'dXNlcjpwYXNz'],
    ['x-api-key header', 'x-api-key=SUPERSECRET rejected', 'SUPERSECRET'],
    ['url basic auth', 'connect rediss://default:SUPERSECRET@host.example:6380 failed', 'SUPERSECRET'],
    ['email address', 'no mailbox for jane.doe+leads@example.co.uk', 'jane.doe+leads@example.co.uk'],
  ];

  it.each(cases)('redacts %s', (_label, input, secret) => {
    const output = sanitizeReason(input);
    expect(output).not.toContain(secret);
    expect(output).toContain('redacted');
  });

  it('accepts Error objects and non-errors', () => {
    expect(sanitizeReason(new Error('boom'))).toBe('boom');
    expect(sanitizeReason('plain')).toBe('plain');
    expect(sanitizeReason(42)).toBe('42');
    expect(sanitizeReason(undefined)).toBe('undefined');
  });

  it('truncates long reasons and marks them', () => {
    const output = sanitizeReason('x'.repeat(1_000));
    expect(output.length).toBeLessThan(400);
    expect(output.endsWith('...[truncated]')).toBe(true);
  });

  it('leaves benign text untouched', () => {
    expect(sanitizeReason('Job timed out after 30000ms')).toBe('Job timed out after 30000ms');
  });
});
