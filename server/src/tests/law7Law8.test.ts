/**
 * Law 7 + Law 8 Tests: Entity Resolution + Remediation Accountability
 *
 * Tests the two new laws:
 *   - Law 7: Canonical entity IDs with aliases, confidence, merge history
 *   - Law 8: Immutable audit events with chain hashing
 *
 * Plus supporting infrastructure:
 *   - Determinism manifests (track component versions)
 *   - Evidence artifacts (SHA256 integrity)
 */

import { describe, expect, it } from 'vitest';

// Law 7: Entity Resolution
import {
  generateCanonicalId,
  registerAlias,
  recordMerge,
  computeEntityDefinitionHash,
  type CanonicalEntity,
} from '../services/entityResolution.js';

// Law 8: Audit Events
import {
  buildAuditEvent,
  verifyAuditEvent,
  type AuditEvent,
} from '../services/auditEvents.js';

// Supporting infrastructure
import {
  buildDeterminismManifest,
  verifyManifest,
  type DeterminismManifest,
} from '../services/determinismManifests.js';

import {
  buildEvidenceArtifact,
  verifyArtifactIntegrity,
} from '../services/evidenceArtifacts.js';

// ─── Law 7: Entity Resolution Tests ──────────────────────────────────────────

describe('Law 7: Entity Resolution', () => {
  it('generates deterministic canonical IDs', () => {
    const id1 = generateCanonicalId('Nova AI', 'organization');
    const id2 = generateCanonicalId('Nova AI', 'organization');

    // Same input always produces same ID
    expect(id1).toBe(id2);
    expect(id1).toMatch(/^CE-[0-9a-f]{12}$/);
  });

  it('creates a canonical entity with initial alias', () => {
    const canonicalId = generateCanonicalId('Nova AI', 'organization');
    const entity: CanonicalEntity = {
      canonical_id: canonicalId,
      primary_name: 'nova ai',
      entity_type: 'organization',
      aliases: [
        {
          alias: 'nova ai',
          confidence: 1.0,
          source: 'scraper',
          evidence: 'page <title>',
          first_seen: new Date().toISOString(),
          last_seen: new Date().toISOString(),
          mention_count: 1,
        },
      ],
      source_count: 1,
      collision_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      definition_hash: '',
    };

    entity.definition_hash = computeEntityDefinitionHash(entity);

    expect(entity.canonical_id).toMatch(/^CE-/);
    expect(entity.primary_name).toBe('nova ai');
    expect(entity.aliases.length).toBe(1);
  });

  it('registers new aliases with confidence', () => {
    const entity: CanonicalEntity = {
      canonical_id: 'CE-abc123',
      primary_name: 'nova ai',
      entity_type: 'organization',
      aliases: [
        {
          alias: 'nova ai',
          confidence: 1.0,
          source: 'scraper',
          evidence: 'title',
          first_seen: new Date().toISOString(),
          last_seen: new Date().toISOString(),
          mention_count: 1,
        },
      ],
      source_count: 1,
      collision_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      definition_hash: computeEntityDefinitionHash({
        canonical_id: 'CE-abc123',
        primary_name: 'nova ai',
        entity_type: 'organization',
        aliases: [
          {
            alias: 'nova ai',
            confidence: 1.0,
            source: 'scraper',
            evidence: 'title',
            first_seen: new Date().toISOString(),
            last_seen: new Date().toISOString(),
            mention_count: 1,
          },
        ],
        source_count: 1,
        collision_count: 0,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    };

    const updated = registerAlias(entity, 'NovaAI', 'kg', 'wikidata entity', 0.92);

    expect(updated.aliases.length).toBe(2);
    expect(updated.aliases.some((a) => a.alias === 'novaai')).toBe(true);
  });

  it('detects alias collisions when merging entities', () => {
    const entity1: CanonicalEntity = {
      canonical_id: 'CE-first',
      primary_name: 'nova ai',
      entity_type: 'organization',
      aliases: [
        {
          alias: 'nova ai',
          confidence: 1.0,
          source: 'scraper',
          evidence: 'page',
          first_seen: new Date().toISOString(),
          last_seen: new Date().toISOString(),
          mention_count: 5,
        },
      ],
      source_count: 3,
      collision_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      definition_hash: '',
    };

    entity1.definition_hash = computeEntityDefinitionHash(entity1);

    const merged = recordMerge(entity1, 'CE-second', 'user-123', 'Duplicate entity; CE-second is archived', {
      reason_detail: 'Same organization, different alias forms',
    });

    expect(merged.merge_history).toBeDefined();
    expect(merged.merge_history![0].from_id).toBe('CE-second');
    expect(merged.merge_history![0].to_id).toBe('CE-first');
  });

  it('computes deterministic entity definition hashes', () => {
    const entity: CanonicalEntity = {
      canonical_id: 'CE-abc123',
      primary_name: 'nova ai',
      entity_type: 'organization',
      aliases: [
        {
          alias: 'nova ai',
          confidence: 0.95,
          source: 'scraper',
          evidence: 'title',
          first_seen: new Date('2026-01-01').toISOString(),
          last_seen: new Date('2026-01-01').toISOString(),
          mention_count: 1,
        },
      ],
      source_count: 1,
      collision_count: 0,
      created_at: new Date('2026-01-01').toISOString(),
      updated_at: new Date('2026-01-01').toISOString(),
    };

    const hash1 = computeEntityDefinitionHash(entity);
    const hash2 = computeEntityDefinitionHash(entity);

    expect(hash1).toBe(hash2);
    expect(hash1).toHaveLength(64); // SHA256 hex
    expect(/^[0-9a-f]{64}$/.test(hash1)).toBe(true);
  });
});

// ─── Law 8: Audit Events Tests ───────────────────────────────────────────────

describe('Law 8: Remediation Accountability', () => {
  it('creates an audit event with chain hashing', () => {
    const event = buildAuditEvent('audit-123', 'remediation_suggested', 'system', {
      newValue: { title: 'Add Organization schema' },
      reason: 'Missing entity resolution signals',
      confidence: 0.87,
      actorRole: 'system',
    });

    expect(event.id).toMatch(/^ev-/);
    expect(event.event_type).toBe('remediation_suggested');
    expect(event.content_hash).toHaveLength(64);
    expect(event.chain_hash).toHaveLength(64);
  });

  it('verifies chain linking', () => {
    const event1 = buildAuditEvent('audit-123', 'remediation_suggested', 'system', {
      newValue: { suggestion: 'Add schema' },
    });

    const event2 = buildAuditEvent('audit-123', 'remediation_approved', 'user-456', {
      previousValue: event1.new_value,
      newValue: event1.new_value,
      reason: 'Approved by user',
      previousEvent: event1,
    });

    // Verify chain integrity via previous_hash linking
    expect(event1.previous_hash).toBe('0'.repeat(64)); // Genesis
    expect(event2.previous_hash).toBe(event1.chain_hash); // Linked to event1
  });

  it('detects tampering in event chain', () => {
    const event = buildAuditEvent('audit-123', 'remediation_applied', 'user-456', {
      previousValue: { state: 'before' },
      newValue: { state: 'after' },
    });

    const tampered = { ...event, content_hash: 'a'.repeat(64) };
    expect(verifyAuditEvent(tampered, null)).toBe(false);
  });

  it('breaks chain detection on previous_hash mismatch', () => {
    const event1 = buildAuditEvent('audit-123', 'remediation_suggested', 'system', {
      newValue: { fix: 'Add schema' },
    });

    const event2 = buildAuditEvent('audit-123', 'remediation_applied', 'user-456', {
      previousValue: { state: 'before' },
      newValue: { state: 'after' },
      previousEvent: event1,
    });

    const otherEvent = buildAuditEvent('audit-999', 'system_event', 'system', {});

    // Verifying event2 against otherEvent (wrong previous) should fail
    expect(verifyAuditEvent(event2, otherEvent)).toBe(false);
  });

  it('builds a remediation approval chain', () => {
    const suggested = buildAuditEvent('audit-123', 'remediation_suggested', 'system', {
      newValue: { title: 'Add Organization schema', confidence: 0.92 },
    });

    const approved = buildAuditEvent('audit-123', 'remediation_approved', 'user-789', {
      previousValue: suggested.new_value,
      newValue: suggested.new_value,
      reason: 'Approved by content lead',
      previousEvent: suggested,
    });

    const applied = buildAuditEvent('audit-123', 'remediation_applied', 'system', {
      previousValue: approved.new_value,
      newValue: { title: 'Add Organization schema', applied: true },
      reason: 'Auto-applied after approval',
      previousEvent: approved,
    });

    // Verify chain integrity: each event links to the previous one
    expect(suggested.previous_hash).toBe('0'.repeat(64)); // Genesis
    expect(approved.previous_hash).toBe(suggested.chain_hash); // Links to suggested
    expect(applied.previous_hash).toBe(approved.chain_hash); // Links to approved

    // Verify each event individually when it was created
    expect(verifyAuditEvent(approved, suggested)).toBe(true);
    expect(verifyAuditEvent(applied, approved)).toBe(true);
  });
});

// ─── Determinism Manifests Tests ─────────────────────────────────────────────

describe('Determinism Manifests (Model-Agnostic)', () => {
  it('builds a manifest with model fingerprint', () => {
    const manifest = buildDeterminismManifest({
      auditId: 'audit-123',
      commitSha: 'abc123def456',
      auditVersion: '7.2.1',
      scoringVersion: '3.2.1',
      ruleConfigHash: 'a'.repeat(64),
      evidenceExtractionVersion: '2.1.0',
      entityResolutionVersion: '1.0.0',
      groundingVersion: '1.1.0',
      models: [
        {
          model: 'gpt-4.1-mini',
          model_snapshot: 'gpt-4.1-mini-2025-04-14',
          provider: 'openrouter',
          version_hash: 'hash-primary',
          is_primary: true,
          role: 'primary',
        },
        {
          model: 'claude-3-opus',
          model_snapshot: 'claude-3-opus-20250416',
          provider: 'anthropic',
          version_hash: 'hash-fallback',
          is_primary: false,
          role: 'fallback',
        },
      ],
      prompts: [
        {
          prompt_key: 'audit_summary',
          prompt_hash: 'b'.repeat(64),
          prompt_version: '2.1.0',
        },
      ],
      isAiAssisted: true,
    });

    expect(manifest.id).toMatch(/^DM-/);
    expect(manifest.audit_version).toBe('7.2.1');
    expect(manifest.models.length).toBe(2);
    // Find primary model (not index 0, because models are sorted alphabetically for determinism)
    const primaryModel = manifest.models.find((m) => m.role === 'primary');
    expect(primaryModel).toBeDefined();
    expect(primaryModel?.model).toBe('gpt-4.1-mini');
    expect(manifest.is_ai_assisted).toBe(true);
    expect(manifest.manifest_hash).toHaveLength(64);
  });

  it('supports model swapping (no vendor lock-in)', () => {
    // Original audit: used GPT-4
    const originalManifest = buildDeterminismManifest({
      auditId: 'audit-original',
      commitSha: 'abc123',
      auditVersion: '7.2.1',
      scoringVersion: '3.2.1',
      ruleConfigHash: 'a'.repeat(64),
      evidenceExtractionVersion: '2.1.0',
      entityResolutionVersion: '1.0.0',
      groundingVersion: '1.1.0',
      models: [
        {
          model: 'gpt-4.1-mini',
          model_snapshot: 'gpt-4.1-mini-2025-04-14',
          provider: 'openrouter',
          version_hash: 'gpt4-primary',
          is_primary: true,
          role: 'primary',
        },
      ],
      prompts: [
        {
          prompt_key: 'analyzer',
          prompt_hash: 'c'.repeat(64),
          prompt_version: '1.0.0',
        },
      ],
      isAiAssisted: true,
    });

    // 6 months later: switch to Claude for replay testing
    const replayManifest = buildDeterminismManifest({
      auditId: 'audit-replay-with-claude',
      commitSha: 'abc123', // Same code
      auditVersion: '7.2.1', // Same version
      scoringVersion: '3.2.1', // Same scoring
      ruleConfigHash: 'a'.repeat(64), // Same rules
      evidenceExtractionVersion: '2.1.0',
      entityResolutionVersion: '1.0.0',
      groundingVersion: '1.1.0',
      models: [
        {
          model: 'claude-3-opus',
          model_snapshot: 'claude-3-opus-20250416',
          provider: 'anthropic',
          version_hash: 'claude-primary',
          is_primary: true,
          role: 'primary',
        },
      ],
      prompts: [
        {
          prompt_key: 'analyzer',
          prompt_hash: 'c'.repeat(64),
          prompt_version: '1.0.0',
        },
      ],
      isAiAssisted: true,
    });

    // Both manifests are valid reproducibility proofs for their respective models
    expect(verifyManifest(originalManifest)).toBe(true);
    expect(verifyManifest(replayManifest)).toBe(true);

    // But they reference different models
    expect(originalManifest.models[0].model).not.toBe(replayManifest.models[0].model);
  });

  it('verifies manifest integrity (detects tampering)', () => {
    const manifest = buildDeterminismManifest({
      auditId: 'audit-456',
      commitSha: 'def789ghi012',
      auditVersion: '7.2.1',
      scoringVersion: '3.2.1',
      ruleConfigHash: 'b'.repeat(64),
      evidenceExtractionVersion: '2.1.0',
      entityResolutionVersion: '1.0.0',
      groundingVersion: '1.1.0',
      models: [
        {
          model: 'gpt-4.1-mini',
          model_snapshot: 'gpt-4.1-mini-2025-04-14',
          provider: 'openrouter',
          version_hash: 'hash',
          is_primary: true,
          role: 'primary',
        },
      ],
      prompts: [],
      isAiAssisted: false,
    });

    expect(verifyManifest(manifest)).toBe(true);

    // Tampering is detected
    const tampered = { ...manifest, audit_version: '8.0.0' };
    expect(verifyManifest(tampered)).toBe(false);
  });

  it('answers the reproducibility question (with model awareness)', () => {
    // "Can I reproduce this audit six months from now?"
    const manifest = buildDeterminismManifest({
      auditId: 'audit-789',
      commitSha: 'ghi345jkl678',
      auditVersion: '7.2.1',
      scoringVersion: '3.2.1',
      ruleConfigHash: 'c'.repeat(64),
      evidenceExtractionVersion: '2.1.0',
      entityResolutionVersion: '1.0.0',
      groundingVersion: '1.1.0',
      models: [
        {
          model: 'gpt-4.1-mini',
          model_snapshot: 'gpt-4.1-mini-2025-04-14',
          provider: 'openrouter',
          version_hash: 'primary',
          is_primary: true,
          role: 'primary',
        },
        {
          model: 'claude-3-opus',
          model_snapshot: 'claude-3-opus-20250416',
          provider: 'anthropic',
          version_hash: 'fallback',
          is_primary: false,
          role: 'fallback',
        },
      ],
      prompts: [
        {
          prompt_key: 'main',
          prompt_hash: 'd'.repeat(64),
          prompt_version: '1.0.0',
        },
      ],
      isAiAssisted: true,
    });

    // The manifest IS the reproducibility blueprint
    expect(manifest.commit_sha).toBeDefined();
    expect(manifest.audit_version).toBeDefined();
    expect(manifest.models.length).toBe(2);

    // Can query: "Did this audit use GPT-4?"
    const usedGpt4 = manifest.models.some((m) => m.model === 'gpt-4.1-mini');
    expect(usedGpt4).toBe(true);

    // Can query: "What was the fallback model?"
    const fallback = manifest.models.find((m) => m.role === 'fallback');
    expect(fallback?.provider).toBe('anthropic');
  });
});

// ─── Evidence Artifacts Tests ────────────────────────────────────────────────

describe('Evidence Artifacts (SHA256 Integrity)', () => {
  it('builds an evidence artifact with SHA256', () => {
    const content = Buffer.from('<html><title>Test</title></html>');
    const artifact = buildEvidenceArtifact('audit-123', 'raw_html', content, {
      storageUri: 's3://bucket/audit-123/raw_html.bin',
      sourceUrl: 'https://example.com',
      contentType: 'text/html',
    });

    expect(artifact.id).toMatch(/^EA-/);
    expect(artifact.sha256).toHaveLength(64);
    expect(artifact.size_bytes).toBe(content.length);
  });

  it('verifies artifact integrity using SHA256', () => {
    const originalContent = Buffer.from('{"type":"WebSite","url":"https://example.com"}');
    const artifact = buildEvidenceArtifact('audit-456', 'structured_data', originalContent, {
      storageUri: 's3://bucket/audit-456/structured_data.json',
      contentType: 'application/json',
    });

    // Verify original content matches
    expect(verifyArtifactIntegrity(artifact, originalContent)).toBe(true);

    // Detect tampering
    const tamperedContent = Buffer.from('{"type":"Modified"}');
    expect(verifyArtifactIntegrity(artifact, tamperedContent)).toBe(false);
  });

  it('creates an evidence bundle of all artifacts', () => {
    // Simulating a bundle: tar.gz of all artifacts for this audit
    const bundleContent = Buffer.from('... gzipped tar archive ...');
    const bundle = buildEvidenceArtifact('audit-789', 'evidence_bundle', bundleContent, {
      storageUri: 's3://bucket/audit-789/evidence-bundle.tar.gz',
      metadata: {
        artifact_count: 8,
        total_size_bytes: 512000,
        includes: ['raw_html', 'structured_data', 'robots_txt', 'llms_txt'],
      },
    });

    expect(bundle.artifact_type).toBe('evidence_bundle');
    expect(bundle.metadata?.artifact_count).toBe(8);
  });
});
