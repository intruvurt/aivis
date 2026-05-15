import { afterEach, describe, expect, it, vi } from 'vitest';
import { logInvalidToken, logMissingToken } from '../lib/securityEventLogger.js';

function makeRequest(overrides: Record<string, unknown> = {}) {
  return {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Microsoft Windows 10.0.19045; en-US) PowerShell/7.6.1',
      'x-request-id': 'req-123',
    },
    ip: '104.22.104.22',
    method: 'GET',
    originalUrl: '/api/dataset/visibility/heat?api_key=secret',
    path: '/visibility/heat',
    socket: { remoteAddress: '10.0.0.1' },
    ...overrides,
  } as any;
}

describe('security event logger', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emits missing-token denials as single-line stdout security events with original route context', () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    logMissingToken(makeRequest());

    expect(warnSpy).not.toHaveBeenCalled();
    expect(infoSpy).toHaveBeenCalledTimes(1);
    const [line] = infoSpy.mock.calls[0];
    expect(typeof line).toBe('string');
    expect(line).toContain('[AUTH.MISSING_TOKEN] Missing bearer token in Authorization header');
    expect(line).toContain('"level":"info"');
    expect(line).toContain('"path":"/api/dataset/visibility/heat"');
    expect(String(line)).not.toContain('api_key');
    expect(String(line)).not.toContain('secret');
    expect(String(line)).not.toContain('\n');
  });

  it('keeps invalid-token failures on stderr as single-line actionable warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    logInvalidToken(makeRequest({ originalUrl: '/api/compliance/export' }), 'user-123');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const [line] = warnSpy.mock.calls[0];
    expect(typeof line).toBe('string');
    expect(line).toContain('[AUTH.INVALID_TOKEN] Invalid or expired bearer token');
    expect(line).toContain('"level":"warn"');
    expect(line).toContain('"path":"/api/compliance/export"');
    expect(String(line)).not.toContain('\n');
  });
});
