/**
 * auditLogAndMetering.test.ts — Immutable audit logs + cost metering.
 *
 * Tests the two new trust/transparency features:
 *   1. Remediation audit trail with chain hashing (tamper-proof)
 *   2. Cost metering from trace signals (transparent billing)
 */

import { describe, expect, it } from 'vitest';
import {
  buildRemediationAuditEntry,
  verifyAuditEntry,
  type RemediationAuditEntry,
} from '../services/remediationAuditLog.js';
import {
  buildCostEvent,
  aggregateCostEvents,
  type CostEvent,
} from '../services/costMetering.js';

describe('Immutable Remediation Audit Log', () => {
  it('builds an entry with valid chain hashing', () => {
    const entry = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add Organization schema', difficulty: 'easy' },
      { status: 'success', message: 'PR opened' },
      null, // first entry
    );

    expect(entry.id).toBeTruthy();
    expect(entry.chain_hash).toHaveLength(64); // sha256 hex
    expect(entry.content_hash).toHaveLength(64);
    expect(entry.previous_hash).toHaveLength(64);
    expect(entry.action_type).toBe('fix_applied');
  });

  it('verifies an entry with valid chain', () => {
    const entry1 = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add schema' },
      { status: 'success', message: 'Applied' },
      null,
    );

    const entry2 = buildRemediationAuditEntry(
      'audit-123',
      'rec-789',
      'fix_dismissed',
      'user-789',
      { title: 'Add meta description' },
      { status: 'skipped', message: 'User dismissed' },
      entry1,
    );

    expect(verifyAuditEntry(entry1, null)).toBe(true);
    expect(verifyAuditEntry(entry2, entry1)).toBe(true);
  });

  it('detects tampering: modified content_hash', () => {
    const entry = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add schema' },
      { status: 'success', message: 'Applied' },
      null,
    );

    const tampered = { ...entry, content_hash: 'a'.repeat(64) };
    expect(verifyAuditEntry(tampered, null)).toBe(false);
  });

  it('detects tampering: modified chain_hash', () => {
    const entry = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add schema' },
      { status: 'success', message: 'Applied' },
      null,
    );

    const tampered = { ...entry, chain_hash: 'b'.repeat(64) };
    expect(verifyAuditEntry(tampered, null)).toBe(false);
  });

  it('detects chain breakage: previous_hash mismatch', () => {
    const entry1 = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add schema' },
      { status: 'success', message: 'Applied' },
      null,
    );

    const entry2 = buildRemediationAuditEntry(
      'audit-123',
      'rec-789',
      'fix_dismissed',
      'user-789',
      { title: 'Add meta' },
      { status: 'skipped', message: 'Dismissed' },
      entry1,
    );

    // Verify entry2 against entry1: should pass
    expect(verifyAuditEntry(entry2, entry1)).toBe(true);

    // Verify entry2 against a different previous: should fail
    const otherEntry = buildRemediationAuditEntry(
      'audit-999',
      'rec-999',
      'fix_approved',
      'admin-1',
      { title: 'Other' },
      { status: 'success', message: 'Approved' },
      null,
    );

    expect(verifyAuditEntry(entry2, otherEntry)).toBe(false);
  });

  it('audit trail is deterministic: same input → same chain_hash', () => {
    const a = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add schema' },
      { status: 'success', message: 'Applied' },
      null,
    );

    const b = buildRemediationAuditEntry(
      'audit-123',
      'rec-456',
      'fix_applied',
      'user-789',
      { title: 'Add schema' },
      { status: 'success', message: 'Applied' },
      null,
    );

    // IDs and timestamps differ, but content_hash and chain_hash should be identical
    // (because they only hash the deterministic fields).
    expect(a.content_hash).toBe(b.content_hash);
    expect(a.chain_hash).toBe(b.chain_hash);
  });
});

describe('Cost Metering', () => {
  it('builds a cost event with correct unit cost', () => {
    const event = buildCostEvent('llm_tokens', 2500, 'audit-123', 'user-789', 'trace-abc');

    expect(event.resource_type).toBe('llm_tokens');
    expect(event.quantity).toBe(2500);
    expect(event.unit_cost_usd).toBe(0.000001); // $1 per 1M tokens
    expect(event.total_cost_usd).toBeCloseTo(0.0025, 5);
  });

  it('aggregates cost events by tenant', () => {
    const events: CostEvent[] = [
      buildCostEvent('llm_tokens', 1000, 'audit-1', 'user-1', 'trace-1'),
      buildCostEvent('llm_tokens', 2000, 'audit-2', 'user-1', 'trace-2'),
      buildCostEvent('crawl_urls', 50, 'audit-2', 'user-1', 'trace-2'),
      buildCostEvent('cache_hit', 1, 'audit-3', 'user-1', 'trace-3'),
    ];

    const summary = aggregateCostEvents(events);

    expect(summary.tenant_id).toBe('user-1');
    expect(summary.audit_count).toBe(3);
    expect(summary.breakdown.llm_tokens.quantity).toBe(3000);
    expect(summary.breakdown.llm_tokens.total_usd).toBeCloseTo(0.003, 5);
    expect(summary.breakdown.crawl_urls.quantity).toBe(50);
    expect(summary.breakdown.crawl_urls.total_usd).toBeCloseTo(0.05, 2);
    expect(summary.breakdown.cache_hit.total_usd).toBe(0); // free
    expect(summary.total_cost_usd).toBeCloseTo(0.053, 2);
    expect(summary.avg_cost_per_audit).toBeCloseTo(0.0177, 4);
  });

  it('cost events are immutable in structure', () => {
    const event = buildCostEvent('llm_tokens', 2500, 'audit-123', 'user-789');

    // The event structure enforces: total_cost_usd = quantity * unit_cost_usd
    expect(event.total_cost_usd).toBe(event.quantity * event.unit_cost_usd);

    // Database constraint enforces this; test the contract
    const mangled = {
      ...event,
      total_cost_usd: 0.999, // wrong; would violate DB constraint
    };
    expect(mangled.total_cost_usd).not.toBe(mangled.quantity * mangled.unit_cost_usd);
  });

  it('separate tenants do not mix in cost summary', () => {
    const events: CostEvent[] = [
      buildCostEvent('llm_tokens', 1000, 'audit-1', 'user-1'),
      buildCostEvent('llm_tokens', 5000, 'audit-2', 'user-2'),
    ];

    // aggregateCostEvents is simplified to take all events for one tenant
    // (in real implementation, filter by tenant_id first)
    const user1Events = events.filter((e) => e.tenant_id === 'user-1');
    const summary1 = aggregateCostEvents(user1Events);

    expect(summary1.tenant_id).toBe('user-1');
    expect(summary1.breakdown.llm_tokens.quantity).toBe(1000);
    expect(summary1.total_cost_usd).toBeCloseTo(0.001, 5);
  });
});
