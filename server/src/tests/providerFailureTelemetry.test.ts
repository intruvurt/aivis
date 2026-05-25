import { beforeEach, describe, expect, it } from 'vitest';
import {
  classifyProviderFailureReason,
  getProviderFailureSnapshot,
  recordProviderFailure,
  resetProviderFailureTelemetry,
} from '../services/providerFailureTelemetry.js';

describe('providerFailureTelemetry', () => {
  beforeEach(() => {
    resetProviderFailureTelemetry();
  });

  it('increments grouped counters by stage/provider/model/reason', () => {
    recordProviderFailure({
      stage: 'ai1',
      provider: 'openrouter',
      model: 'gpt-5-mini',
      reason: 'timeout',
      requestId: 'req_1',
    });
    recordProviderFailure({
      stage: 'ai1',
      provider: 'openrouter',
      model: 'gpt-5-mini',
      reason: 'timeout',
      requestId: 'req_2',
    });

    const snapshot = getProviderFailureSnapshot(50);
    expect(snapshot.total_events).toBe(2);
    expect(snapshot.unique_failure_keys).toBe(1);
    expect(snapshot.counters[0]?.count).toBe(2);
    expect(snapshot.counters[0]?.stage).toBe('ai1');
    expect(snapshot.counters[0]?.provider).toBe('openrouter');
    expect(snapshot.counters[0]?.model).toBe('gpt-5-mini');
  });

  it('classifies common provider failure reasons', () => {
    expect(classifyProviderFailureReason('request timeout')).toBe('timeout');
    expect(classifyProviderFailureReason('request canceled')).toBe('timeout');
    expect(classifyProviderFailureReason('429 rate limit reached')).toBe('rate_limit');
    expect(classifyProviderFailureReason('JSON parse failed')).toBe('json_parse');
    expect(classifyProviderFailureReason('payload incomplete')).toBe('invalid_payload');
  });
});
