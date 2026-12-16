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
import type { PromptAttributionLink } from '@aivis/shared-types/types/brandAuthorityEvidence';

const USER_A = '11111111-1111-4111-8111-111111111111';
const SCAN_1 = '22222222-2222-4222-8222-222222222222';
const SCAN_2 = '33333333-3333-4333-8333-333333333333';
const WS = '44444444-4444-4444-8444-444444444444';
const P1 = 'prompt-1';
const TARGET = { scanQueryId: 'q-1', auditId: 'a-1', brandId: 'b-1', tenantId: USER_A };
const link = (over: Partial<PromptAttributionLink> = {}): PromptAttributionLink => ({
  scanQueryId: 'q-1', auditId: 'a-1', brandId: 'b-1', tenantId: USER_A,
  attributionStatus: 'verified', evidenceHash: 'h1', ...over,
});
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

  it('does not infer misattribution from brand evidence with no prompt link (historical)', () => {
    expect(resolveAttribution({ engineStatus: { m1: 'misattributed' } } as any, TARGET)).toBeNull();
    expect(resolveAttribution({ promptAttributions: undefined }, TARGET)).toBeNull();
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

describe('prompt-linked attribution acceptance', () => {
  it('correct brand attribution -> not_misattributed', () => {
    expect(resolveAttribution({ promptAttributions: [link()] }, TARGET)).toBe('not_misattributed');
  });

  it('incorrect brand attribution -> misattributed', () => {
    expect(resolveAttribution({ promptAttributions: [link({ attributionStatus: 'misattributed' })] }, TARGET)).toBe('misattributed');
  });

  it('unresolved link stays unresolved, never misattributed', () => {
    expect(resolveAttribution({ promptAttributions: [link({ attributionStatus: 'unresolved' })] }, TARGET)).toBeNull();
  });

  it('multiple brands in one response: each brand only sees its own link', () => {
    const record = {
      promptAttributions: [
        link({ brandId: 'b-1', attributionStatus: 'verified' }),
        link({ brandId: 'b-2', attributionStatus: 'misattributed' }),
      ],
    };
    expect(resolveAttribution(record, TARGET)).toBe('not_misattributed');
    expect(resolveAttribution(record, { ...TARGET, brandId: 'b-2' })).toBe('misattributed');
    expect(resolveAttribution(record, { ...TARGET, brandId: 'b-3' })).toBeNull();
  });

  it('same prompt across different scans: a link applies only to its own scan query', () => {
    const record = { promptAttributions: [link({ scanQueryId: 'q-scan1', attributionStatus: 'misattributed' })] };
    expect(resolveAttribution(record, { ...TARGET, scanQueryId: 'q-scan1' })).toBe('misattributed');
    expect(resolveAttribution(record, { ...TARGET, scanQueryId: 'q-scan2' })).toBeNull();
  });

  it('missing prompt relationship -> unresolved', () => {
    expect(resolveAttribution({ promptAttributions: [link({ scanQueryId: 'other' })] }, TARGET)).toBeNull();
  });

  it('cross-tenant evidence reference never applies', () => {
    expect(resolveAttribution({ promptAttributions: [link({ tenantId: 'other-tenant', attributionStatus: 'misattributed' })] }, TARGET)).toBeNull();
  });

  it('ambiguous duplicate links are unresolved', () => {
    const record = { promptAttributions: [link({ attributionStatus: 'verified' }), link({ attributionStatus: 'misattributed', evidenceHash: 'h2' })] };
    expect(resolveAttribution(record, TARGET)).toBeNull();
  });
});
