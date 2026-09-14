// Forensic audit inspector — queries a real completed audit row and reports
// what intelligence payload actually exists in the stored JSONB result.
import { getPool } from '../src/services/postgresql.js';

async function main() {
  const pool = getPool();

  // 1. Find the most recent completed audit
  const { rows: latest } = await pool.query<{
    id: string;
    url: string;
    status: string;
    created_at: string;
    completed_at: string;
    result: Record<string, unknown>;
  }>(
    `SELECT id, url, status, created_at, completed_at, result
     FROM audits
     WHERE status = 'completed'
     ORDER BY completed_at DESC NULLS LAST
     LIMIT 1`,
  );

  if (!latest.length) {
    console.log('NO_COMPLETED_AUDITS');
    return;
  }

  const audit = latest[0];
  const r = audit.result || {};

  console.log('=== AUDIT METADATA ===');
  console.log(JSON.stringify({
    id: audit.id,
    url: audit.url,
    status: audit.status,
    created_at: audit.created_at,
    completed_at: audit.completed_at,
  }, null, 2));

  console.log('\n=== TOP-LEVEL KEYS IN result JSONB ===');
  const keys = Object.keys(r);
  console.log(`Total keys: ${keys.length}`);
  console.log(keys.sort().join('\n'));

  // 2. Check each intelligence field
  const checks: Array<{ field: string; exists: boolean; type: string; length?: number; sample?: unknown }> = [];

  const fieldsToCheck = [
    'entity_profile',
    'extracted_entities',
    'entity_discovery',
    'summaries',
    'summary',
    'text_summary',
    'findings',
    'evidence_items',
    'evidence',
    'recommendations',
    'citations',
    'citation_results',
    'content_analysis',
    'content_forensics',
    'authority_analysis',
    'score_dimensions',
    'category_grades',
    'content_highlights',
    'audit_version',
    'scrape_info',
    'processing_time_ms',
    'triple_check',
    'triple_check_summary',
    'visibility_score',
    'brag_findings',
    'brag_validation',
    'truth_packet',
    'provenance',
    'score_snapshot',
    'artifact_summary',
    'multipage_audit',
    'evidence_health',
    'signal_provenance',
    'platform_detection',
    'platform_intelligence',
    'niche_classification',
    'ai_understanding_score',
    'entity_health_score',
    'ai_entity_confusion',
    'retrieval_state',
    'ai_platform_scores',
    'ai_platform_basis',
    'interpretation_drift',
    'learned_priors',
    'competitor_displacement',
    'monitoring_automation',
    'extraction_diversity',
    'report_narrative',
    'report_sections',
    'scrape',
    'javascript_detection',
    'evidence_count',
    'rule_count',
    'brag_findings_count',
    'scoring_status',
    'score_commit',
    'canonical_visibility_score',
    'visibility_score_preliminary',
    'visibility_score_is_preliminary',
    'degraded',
    'missingStages',
    'screenshot_url',
    'success',
    'audit_id',
    'analyzed_at',
    'url',
  ];

  for (const field of fieldsToCheck) {
    if (field in r) {
      const v = r[field];
      const type = Array.isArray(v) ? 'array' : typeof v;
      let length: number | undefined;
      let sample: unknown;
      if (Array.isArray(v)) {
        length = v.length;
        if (v.length > 0) sample = v[0];
      } else if (v && typeof v === 'object') {
        length = Object.keys(v).length;
      } else if (typeof v === 'string') {
        length = v.length;
        sample = v.slice(0, 120);
      }
      checks.push({ field, exists: true, type, length, sample });
    } else {
      checks.push({ field, exists: false, type: 'missing' });
    }
  }

  console.log('\n=== INTELLIGENCE FIELD CHECKS ===');
  for (const c of checks) {
    const status = c.exists ? '✓' : '✗';
    const lenStr = c.length !== undefined ? ` len=${c.length}` : '';
    const sampleStr = c.sample !== undefined ? ` sample=${JSON.stringify(c.sample).slice(0, 100)}` : '';
    console.log(`${status} ${c.field.padEnd(35)} ${c.type}${lenStr}${sampleStr}`);
  }

  // 3. Deep dive into entity_discovery
  if (r.entity_discovery && typeof r.entity_discovery === 'object') {
    console.log('\n=== ENTITY_DISCOVERY DEEP DIVE ===');
    const ed = r.entity_discovery as Record<string, unknown>;
    console.log('Keys:', Object.keys(ed).join(', '));
    if (ed.identityGraph && typeof ed.identityGraph === 'object') {
      const ig = ed.identityGraph as Record<string, unknown>;
      console.log('identityGraph keys:', Object.keys(ig).join(', '));
      console.log('identityGraph sample:', JSON.stringify(ig).slice(0, 500));
    }
    if (ed.aiUnderstandingScore !== undefined) {
      console.log('aiUnderstandingScore:', ed.aiUnderstandingScore);
    }
    if (ed.entityHealthScore !== undefined) {
      console.log('entityHealthScore:', ed.entityHealthScore);
    }
  }

  // 4. Deep dive into evidence
  if (r.evidence && typeof r.evidence === 'object') {
    console.log('\n=== EVIDENCE DEEP DIVE ===');
    const ev = r.evidence as Record<string, unknown>;
    console.log('Keys:', Object.keys(ev).join(', '));
    if (Array.isArray(ev.items)) {
      console.log(`items.length: ${ev.items.length}`);
      if (ev.items.length > 0) {
        console.log('First item:', JSON.stringify(ev.items[0]).slice(0, 400));
      }
    }
  }

  // 5. Deep dive into brag_validation
  if (r.brag_validation && typeof r.brag_validation === 'object') {
    console.log('\n=== BRAG_VALIDATION DEEP DIVE ===');
    console.log(JSON.stringify(r.brag_validation, null, 2).slice(0, 1500));
  }

  // 6. Deep dive into truth_packet
  if (r.truth_packet && typeof r.truth_packet === 'object') {
    console.log('\n=== TRUTH_PACKET DEEP DIVE ===');
    console.log(JSON.stringify(r.truth_packet, null, 2).slice(0, 1500));
  }

  // 7. Check scrape data
  if (r.scrape && typeof r.scrape === 'object') {
    console.log('\n=== SCRAPE DATA ===');
    const s = r.scrape as Record<string, unknown>;
    console.log('Keys:', Object.keys(s).join(', '));
    console.log('title:', s.title);
    console.log('wordCount:', s.wordCount);
    console.log('html length:', typeof s.html === 'string' ? s.html.length : 'n/a');
    console.log('body length:', typeof s.body === 'string' ? s.body.length : 'n/a');
  }

  await pool.end();
}

main().catch((e) => {
  console.error('FATAL:', e);
  process.exit(1);
});