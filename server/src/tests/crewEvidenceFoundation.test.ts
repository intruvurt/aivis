import { describe, it, expect, vi, beforeEach } from 'vitest';

const query = vi.fn();
vi.mock('../services/postgresql.js', () => ({ getPool: () => ({ query }) }));
vi.mock('../services/agentTaskService.js', () => ({ createTask: vi.fn() }));
vi.mock('../services/notificationService.js', () => ({ createUserNotification: vi.fn() }));
vi.mock('../config/aiProviders.js', () => ({ openrouterPrompt: vi.fn() }));
const normalizeUrl = vi.fn(async (u: string) => ({ ok: true, url: u }));
vi.mock('../lib/urlSafety.js', () => ({ normalizeAndResolvePublicHttpUrl: (u: string) => normalizeUrl(u) }));

import { isCommittedScanStatus } from '../services/crewEvidenceAccess.js';
import { assertScanIdsOwned, assertWorkspaceOwned, CrewEvidenceAccessError } from '../services/crewEvidenceAccess.js';
import { buildCrewFindings, classifyObservation, resolveAttribution } from '../services/crewFindings.js';
import { validateAgentDeploymentConfig } from '../services/userAgentService.js';
import { agentBlueprints } from '../agents/blueprints.js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const SCAN_1 = '22222222-2222-4222-8222-222222222222';
const SCAN_2 = '33333333-3333-4333-8333-333333333333';
const WS = '44444444-4444-4444-8444-444444444444';
const P1 = 'prompt-1';
const obs = (over: Partial<Parameters<typeof classifyObservation>[0] & object> = {}) => ({
  promptId: P1,
  model: 'm1',
  scanCommitted: true,
  mentioned: false,
  cited: false,
  attribution: null as null | 'misattributed' | 'not_misattributed',
  ...over,
});

beforeEach(() => query.mockReset());

describe('committed scan rule', () => {
  it('accepts both historical completion spellings and nothing else', () => {
    expect(isCommittedScanStatus('complete')).toBe(true);
    expect(isCommittedScanStatus('completed')).toBe(true);
    expect(isCommittedScanStatus('pending')).toBe(false);
    expect(isCommittedScanStatus('running')).toBe(false);
    expect(isCommittedScanStatus(undefined)).toBe(false);
  });
});

describe('crewFindings classification', () => {
  it('keeps the five states distinct', () => {
    expect(classifyObservation(undefined)).toBe('not_checked');
    expect(classifyObservation(obs({ scanCommitted: false, cited: true }))).toBe('not_checked');
    expect(classifyObservation(obs())).toBe('absent');
    expect(classifyObservation(obs({ mentioned: true }))).toBe('mentioned_uncited');
    expect(classifyObservation(obs({ cited: true, mentioned: true }))).toBe('cited');
    expect(classifyObservation(obs({ cited: true, attribution: 'misattributed' }))).toBe('misattributed');
  });

  it('never reports a missing observation as absent', () => {
    const findings = buildCrewFindings([{ promptId: P1, model: 'm1' }], []);
    expect(findings).toEqual([{ promptId: P1, model: 'm1', state: 'not_checked' }]);
  });

  it('is deterministic for the same input', () => {
    const expected = [{ promptId: P1, model: 'm1' }];
    const rows = [obs({ mentioned: true })];
    expect(buildCrewFindings(expected, rows)).toEqual(buildCrewFindings(expected, rows));
  });

  it('does not infer misattribution from unlinked brand evidence', () => {
    // Brand evidence without a prompt link must stay unresolved.
    expect(resolveAttribution({ auditId: 'a1', engineStatus: { m1: 'misattributed' } }, { auditId: 'a1', promptId: P1, engine: 'm1' })).toBeNull();
    // Different audit: never linked.
    expect(resolveAttribution({ auditId: 'a2', linkedPromptIds: [P1], engineStatus: { m1: 'misattributed' } }, { auditId: 'a1', promptId: P1, engine: 'm1' })).toBeNull();
    // Linked: explicit misattribution is honoured.
    expect(resolveAttribution({ auditId: 'a1', linkedPromptIds: [P1], engineStatus: { m1: 'misattributed' } }, { auditId: 'a1', promptId: P1, engine: 'm1' })).toBe('misattributed');
  });
});

describe('tenant ownership', () => {
  it('accepts scans the user owns', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: SCAN_1 }] });
    await expect(assertScanIdsOwned(USER_A, [SCAN_1])).resolves.toBeUndefined();
  });

  it('rejects a scan owned by another tenant, even if others are owned', async () => {
    query.mockResolvedValueOnce({ rows: [{ id: SCAN_1 }] });
    await expect(assertScanIdsOwned(USER_A, [SCAN_1, SCAN_2])).rejects.toBeInstanceOf(CrewEvidenceAccessError);
  });

  it('fails closed when a scan has no audit (no provable owner)', async () => {
    // The join to audits drops scans with null audit_id, so they never come back as owned.
    query.mockResolvedValueOnce({ rows: [] });
    await expect(assertScanIdsOwned(USER_A, [SCAN_1])).rejects.toBeInstanceOf(CrewEvidenceAccessError);
  });

  it('rejects a workspace the user is not a member of', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    await expect(assertWorkspaceOwned(USER_A, WS)).rejects.toBeInstanceOf(CrewEvidenceAccessError);
  });

  it('blocks a deployment that references another tenant scan', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    normalizeUrl.mockClear();
    await expect(
      validateAgentDeploymentConfig(agentBlueprints['competitor-monitor'], { targetUrls: ['https://example.com/'], scanIds: [SCAN_1] }, USER_A),
    ).rejects.toBeInstanceOf(CrewEvidenceAccessError);
  });
});
