/**
 * StageDeepView, Contextual evidence panel for the active scan stage.
 *
 * Switches its content based on the selected stage, showing
 * the most relevant data from AnalysisResponse for that step.
 * Lives in the fl-deepview slot below the graph on desktop.
 *
 * Each sub-panel reads directly from AnalysisResponse, no derived
 * state, no AI interpretation. Evidence-bound output only.
 */

import React from 'react';
import type { AnalysisResponse, RagPipelineSourceCandidate, ScanEvent } from '@aivis/shared-types';
import type { ScanStage } from './ScanStageTimeline.js';

type TimelineEvent = {
  id: string;
  seq: number;
  timestamp: number;
  event: ScanEvent;
};

// ── Shared row primitive ──────────────────────────────────────────────────────

function Row({
  k,
  v,
  status,
}: {
  k: string;
  v: React.ReactNode;
  status?: 'pass' | 'warn' | 'fail';
}) {
  const valClass = status ? `fl-deepview__val fl-deepview__val--${status}` : 'fl-deepview__val';
  return (
    <div className="fl-deepview__row">
      <span className="fl-deepview__key">{k}</span>
      <span className={valClass}>{v ?? '–'}</span>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="fl-deepview__section-label">{children}</div>;
}

function decisionBadgeClass(decision: string): string {
  if (decision === 'accept') return 'fl-deepview__badge fl-deepview__badge--accept';
  if (decision === 'partial') return 'fl-deepview__badge fl-deepview__badge--partial';
  return 'fl-deepview__badge fl-deepview__badge--reject';
}

function summarizeRejectionReasons(
  candidates: RagPipelineSourceCandidate[]
): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    if (candidate.final_decision !== 'reject') continue;
    for (const flag of candidate.reason_flags ?? []) {
      counts.set(flag, (counts.get(flag) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
}

function formatPayloadPreview(payload?: Record<string, unknown>): string {
  if (!payload) return '';
  const interestingKeys = [
    'bytes',
    'estimated_nodes',
    'chunks',
    'candidate_chunks',
    'accepted_chunks',
    'rejected_chunks',
    'resolved_entities',
    'overall_score',
    'score',
    'cites',
    'entities',
  ] as const;
  const parts: string[] = [];
  for (const key of interestingKeys) {
    const value = payload[key];
    if (value == null) continue;
    if (typeof value === 'number' || typeof value === 'string') {
      parts.push(`${key.replace(/_/g, ' ')} ${value}`);
    }
  }
  return parts.slice(0, 3).join(' · ');
}

function formatTimelineLabel(entry: TimelineEvent): string {
  if (entry.event.type === 'PIPELINE_STAGE') {
    const progress =
      typeof entry.event.progress === 'number'
        ? ` · ${Math.round(entry.event.progress * 100)}%`
        : '';
    const payload = formatPayloadPreview(entry.event.payload);
    return `${entry.event.stage.replace(/_/g, ' ')}${progress}${payload ? ` · ${payload}` : ''}`;
  }
  if (entry.event.type === 'HTML_FETCHED') {
    return `html fetched · ${Math.max(1, Math.round(entry.event.bytes / 1024))}kb`;
  }
  if (entry.event.type === 'DOM_PARSED') {
    return `dom parsed · ${entry.event.nodes} nodes`;
  }
  if (entry.event.type === 'CITE_FOUND') {
    const key = entry.event.cite.evidence_key || 'evidence';
    return `cite found · ${key}`;
  }
  if (entry.event.type === 'ENTITY_EXTRACTED') {
    return `entity extracted · ${entry.event.entity.name} (${entry.event.entity.type})`;
  }
  if (entry.event.type === 'INTERPRETATION') {
    return `interpretation · ${entry.event.message.slice(0, 72)}`;
  }
  if (entry.event.type === 'ERROR') {
    return `${entry.event.stage}: ${entry.event.message}`;
  }
  if (entry.event.type === 'SCAN_COMPLETED') {
    return `complete · score ${entry.event.summary.score}`;
  }
  return entry.event.type.toLowerCase().replace(/_/g, ' ');
}

function collectEvidenceSnippets(result: AnalysisResponse): string[] {
  const snippets = new Set<string>();

  for (const highlight of result.content_highlights ?? []) {
    const found = String(highlight.found || '').trim();
    if (found.length >= 12) snippets.add(found);
  }

  for (const item of result.answer_presence?.evidence ?? []) {
    const snippet = String(item.snippet || '').trim();
    if (snippet.length >= 12) snippets.add(snippet);
  }

  const clarityExcerpt = String(result.domain_intelligence?.entity_clarity_excerpt || '').trim();
  if (clarityExcerpt.length >= 12) snippets.add(clarityExcerpt);

  return [...snippets].slice(0, 4);
}

function collectCompetitorSignals(result: AnalysisResponse): string[] {
  const sources = new Set<string>();

  for (const domain of result.domain_intelligence?.citation_domains ?? []) {
    const normalized = String(domain || '').trim();
    if (normalized) sources.add(normalized);
  }

  for (const gap of result.answer_presence?.gaps ?? []) {
    for (const source of gap.dominant_sources ?? []) {
      const normalized = String(source || '').trim();
      if (normalized) sources.add(normalized);
    }
  }

  for (const reason of result.competitor_hint?.match_reasons ?? []) {
    const normalized = String(reason || '').trim();
    if (normalized) sources.add(normalized);
  }

  return [...sources].slice(0, 8);
}

// ── Per-stage sub-panels ──────────────────────────────────────────────────────

function ResolvePanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="resolving domain…" />;
  const di = result.domain_intelligence;
  const ts = result.technical_signals;
  return (
    <>
      <SectionLabel>domain resolution</SectionLabel>
      <Row k="url" v={result.url} />
      <Row
        k="https"
        v={ts?.https_enabled ? 'enabled' : 'missing'}
        status={ts?.https_enabled ? 'pass' : 'fail'}
      />
      <Row
        k="status"
        v={ts?.status_code ?? '–'}
        status={ts?.status_code === 200 ? 'pass' : ts?.status_code ? 'warn' : undefined}
      />
      {di?.language && <Row k="lang" v={di.language} />}
      {di?.entity_clarity_score != null && (
        <Row
          k="entity clarity"
          v={`${di.entity_clarity_score}/100`}
          status={
            di.entity_clarity_score >= 60 ? 'pass' : di.entity_clarity_score >= 35 ? 'warn' : 'fail'
          }
        />
      )}
    </>
  );
}

function FetchPanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="fetching page…" />;
  const ts = result.technical_signals;
  const si = result.scrape_info;
  return (
    <>
      <SectionLabel>page fetch</SectionLabel>
      {ts?.response_time_ms != null && (
        <Row
          k="response time"
          v={`${ts.response_time_ms}ms`}
          status={
            ts.response_time_ms < 2000 ? 'pass' : ts.response_time_ms < 5000 ? 'warn' : 'fail'
          }
        />
      )}
      {ts?.content_length != null && (
        <Row k="content size" v={`${Math.round(ts.content_length / 1024)}kb`} />
      )}
      {si?.method && <Row k="scrape method" v={si.method} />}
      {result.thin_content_warning && <Row k="warning" v="thin content detected" status="warn" />}
      {result.scrape_warning && (
        <Row k="scrape" v={result.scrape_warning.slice(0, 60)} status="warn" />
      )}
    </>
  );
}

function ExtractPanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="extracting signals…" />;
  const entities = result.brand_entities ?? [];
  const keywords = (result.topical_keywords ?? []).slice(0, 5);
  const ca = result.content_analysis as unknown as Record<string, unknown> | undefined;
  const wordCount = (ca?.word_count ?? ca?.wordCount) as number | undefined;
  const snippets = collectEvidenceSnippets(result);
  const competitors = collectCompetitorSignals(result);
  return (
    <>
      <SectionLabel>extraction</SectionLabel>
      <Row
        k="brand entities"
        v={entities.length > 0 ? entities.slice(0, 4).join(', ') : 'none detected'}
        status={entities.length > 0 ? 'pass' : 'warn'}
      />
      <Row k="keywords" v={keywords.length > 0 ? keywords.join(', ') : 'none'} />
      {wordCount != null && (
        <Row k="word count" v={wordCount} status={wordCount >= 300 ? 'pass' : 'warn'} />
      )}
      <Row
        k="competitor signals"
        v={competitors.length > 0 ? competitors.slice(0, 4).join(', ') : 'none surfaced yet'}
        status={competitors.length > 0 ? 'warn' : undefined}
      />
      {snippets.length > 0 && (
        <>
          <SectionLabel>evidence snippets</SectionLabel>
          <div className="fl-deepview__timeline-list">
            {snippets.map((snippet, index) => (
              <div key={`snippet-${index}`} className="fl-deepview__timeline-row">
                <span className="fl-deepview__timeline-seq">#{index + 1}</span>
                <span className="fl-deepview__timeline-label">{snippet.slice(0, 180)}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function SchemaPanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="validating schema…" />;
  const sm = result.schema_markup;
  const rubricGates = result.strict_rubric?.gates ?? [];
  const schemaGates = rubricGates.filter((g) => /schema|json.?ld|org/i.test(g.id));
  return (
    <>
      <SectionLabel>schema & structured data</SectionLabel>
      {sm && (
        <>
          <Row
            k="json-ld blocks"
            v={sm.json_ld_count}
            status={sm.json_ld_count > 0 ? 'pass' : 'fail'}
          />
          <Row
            k="org schema"
            v={sm.has_organization_schema ? 'present' : 'missing'}
            status={sm.has_organization_schema ? 'pass' : 'fail'}
          />
          <Row
            k="faq schema"
            v={sm.has_faq_schema ? 'present' : 'missing'}
            status={sm.has_faq_schema ? 'pass' : undefined}
          />
          {sm.schema_types.length > 0 && (
            <Row k="types" v={sm.schema_types.slice(0, 4).join(', ')} />
          )}
          {(sm.validation_errors ?? []).length > 0 && (
            <Row k="errors" v={sm.validation_errors!.length} status="fail" />
          )}
        </>
      )}
      {schemaGates.map((g) => (
        <Row
          key={g.id}
          k={g.label}
          v={`${g.score_0_100}`}
          status={g.status === 'pass' ? 'pass' : g.status === 'warn' ? 'warn' : 'fail'}
        />
      ))}
    </>
  );
}

function TrustPanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="evaluating trust signals…" />;
  const ts = result.technical_signals;
  const di = result.domain_intelligence;
  const rubricGates = result.strict_rubric?.gates ?? [];
  const trustGates = rubricGates.filter((g) => /trust|author|https|security|crawl/i.test(g.id));
  const trustSources = result.rag_pipeline?.trust_sources;
  const sourceCandidates = result.rag_pipeline?.source_candidates ?? [];
  const rejectionReasons = summarizeRejectionReasons(sourceCandidates);
  const visibleCandidates = [...sourceCandidates]
    .sort((left, right) => left.rank - right.rank)
    .slice(0, 6);
  return (
    <>
      <SectionLabel>trust & access</SectionLabel>
      <Row
        k="https"
        v={ts?.https_enabled ? 'enabled' : 'missing'}
        status={ts?.https_enabled ? 'pass' : 'fail'}
      />
      <Row
        k="mobile"
        v={ts?.mobile_friendly ? 'ready' : 'not detected'}
        status={ts?.mobile_friendly ? 'pass' : 'warn'}
      />
      {di?.citation_domains && di.citation_domains.length > 0 && (
        <Row k="citation domains" v={di.citation_domains.length} status="pass" />
      )}
      {trustGates.slice(0, 3).map((g) => (
        <Row
          key={g.id}
          k={g.label}
          v={`${g.score_0_100}`}
          status={g.status === 'pass' ? 'pass' : g.status === 'warn' ? 'warn' : 'fail'}
        />
      ))}
      {trustSources && (
        <>
          <SectionLabel>source trust summary</SectionLabel>
          <div className="fl-deepview__stat-grid">
            <div className="fl-deepview__stat-card">
              <span className="fl-deepview__stat-label">accepted</span>
              <span className="fl-deepview__stat-value fl-deepview__stat-value--accept">
                {trustSources.summary.accepted}
              </span>
            </div>
            <div className="fl-deepview__stat-card">
              <span className="fl-deepview__stat-label">partial</span>
              <span className="fl-deepview__stat-value fl-deepview__stat-value--partial">
                {trustSources.summary.partial}
              </span>
            </div>
            <div className="fl-deepview__stat-card">
              <span className="fl-deepview__stat-label">rejected</span>
              <span className="fl-deepview__stat-value fl-deepview__stat-value--reject">
                {trustSources.summary.rejected}
              </span>
            </div>
          </div>
        </>
      )}
      {rejectionReasons.length > 0 && (
        <>
          <SectionLabel>top rejection reasons</SectionLabel>
          <div className="fl-deepview__tag-list">
            {rejectionReasons.map(([reason, count]) => (
              <span key={reason} className="fl-deepview__tag fl-deepview__tag--reject">
                {reason.replace(/_/g, ' ')} · {count}
              </span>
            ))}
          </div>
        </>
      )}
      {visibleCandidates.length > 0 && (
        <>
          <SectionLabel>candidate decisions</SectionLabel>
          <div className="fl-deepview__candidate-list">
            {visibleCandidates.map((candidate) => (
              <div key={candidate.url} className="fl-deepview__candidate-card">
                <div className="fl-deepview__candidate-head">
                  <span className={decisionBadgeClass(candidate.final_decision)}>
                    {candidate.final_decision}
                  </span>
                  <span className="fl-deepview__candidate-rank">#{candidate.rank}</span>
                </div>
                <div
                  className="fl-deepview__candidate-title"
                  title={candidate.title || candidate.url}
                >
                  {candidate.title || candidate.url}
                </div>
                <div className="fl-deepview__candidate-meta">
                  <span>{Math.round(candidate.trust_score)}/100</span>
                  {candidate.format_used ? <span>{candidate.format_used}</span> : null}
                </div>
                {candidate.reason_flags.length > 0 && (
                  <div className="fl-deepview__tag-list">
                    {candidate.reason_flags.slice(0, 4).map((flag) => (
                      <span key={`${candidate.url}-${flag}`} className="fl-deepview__tag">
                        {flag.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function TimelinePanel({
  timelineEvents,
  timelineScanId,
  scanning,
}: {
  timelineEvents: TimelineEvent[];
  timelineScanId?: string | null;
  scanning: boolean;
}) {
  if (!timelineScanId && timelineEvents.length === 0) return null;

  return (
    <>
      <SectionLabel>server timeline</SectionLabel>
      {timelineScanId ? <Row k="scan id" v={timelineScanId} /> : null}
      {timelineEvents.length === 0 ? (
        <Row k="status" v={scanning ? 'waiting for timeline events…' : 'no timeline events'} />
      ) : (
        <div className="fl-deepview__timeline-list">
          {timelineEvents
            .slice(-5)
            .reverse()
            .map((entry) => (
              <div key={entry.id} className="fl-deepview__timeline-row">
                <span className="fl-deepview__timeline-seq">#{entry.seq}</span>
                <span className="fl-deepview__timeline-label">{formatTimelineLabel(entry)}</span>
              </div>
            ))}
        </div>
      )}
    </>
  );
}

function ConflictPanel({
  result,
  graphConflicts,
}: {
  result: AnalysisResponse | null;
  graphConflicts: Array<{ id: string }>;
}) {
  const cr = result?.contradiction_report;
  const contradictions = (cr as unknown as Record<string, unknown> | undefined)?.contradictions as
    | Array<{ label?: string; description?: string }>
    | undefined;
  const total = (contradictions?.length ?? 0) + graphConflicts.length;

  if (total === 0) {
    return (
      <>
        <SectionLabel>conflicts</SectionLabel>
        <Row k="status" v="no conflicts detected" status="pass" />
      </>
    );
  }

  return (
    <>
      <SectionLabel>conflicts ({total})</SectionLabel>
      {(contradictions ?? []).slice(0, 4).map((c, i) => (
        <Row
          key={`contra-${i}`}
          k={`conflict ${i + 1}`}
          v={c.label ?? c.description ?? 'unknown'}
          status="fail"
        />
      ))}
      {graphConflicts.slice(0, 4).map((c, i) => (
        <Row key={`graph-${i}`} k={`graph conflict`} v={c.id} status="fail" />
      ))}
    </>
  );
}

function ScorePanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="computing score…" />;

  const score = result.visibility_score;
  const engineValues = Object.values(result.ai_platform_scores ?? {}).filter(
    (value): value is number => typeof value === 'number' && Number.isFinite(value)
  );
  const platformAverage =
    typeof result.strategic_breakdown?.citation_state?.average_engine_score === 'number'
      ? Math.round(result.strategic_breakdown.citation_state.average_engine_score)
      : engineValues.length > 0
        ? Math.round(engineValues.reduce((sum, value) => sum + value, 0) / engineValues.length)
        : null;
  const scoreColor =
    score >= 65 ? 'var(--fl-truth)' : score >= 40 ? 'var(--fl-warning)' : 'var(--fl-conflict)';
  const scoreStatus: 'pass' | 'warn' | 'fail' =
    score >= 65 ? 'pass' : score >= 40 ? 'warn' : 'fail';

  const rubric = result.strict_rubric;
  const cats = result.category_grades ?? [];

  return (
    <>
      <SectionLabel>score verdict</SectionLabel>
      <div className="fl-verdict-ring">
        <div
          className="fl-verdict-ring__circle"
          style={{ color: scoreColor }}
          aria-label={`Visibility score: ${score}`}
        >
          {score}
        </div>
        <div className="fl-verdict-ring__meta">
          <Row k="score" v={score} status={scoreStatus} />
          {platformAverage != null && (
            <Row
              k="platform avg"
              v={`${platformAverage}/100`}
              status={platformAverage >= 65 ? 'pass' : platformAverage >= 40 ? 'warn' : 'fail'}
            />
          )}
          {rubric?.reliability_index_0_100 != null && (
            <Row k="reliability" v={`${rubric.reliability_index_0_100}%`} />
          )}
          {result.analysis_integrity?.execution_class && (
            <Row k="mode" v={result.analysis_integrity.execution_class} />
          )}
        </div>
      </div>
      {cats.slice(0, 3).map((g) => (
        <Row
          key={g.label}
          k={g.label.toLowerCase()}
          v={`${g.score}, ${g.grade}`}
          status={g.grade === 'A' || g.grade === 'B' ? 'pass' : g.grade === 'C' ? 'warn' : 'fail'}
        />
      ))}
    </>
  );
}

function CompetitorPanel({ result }: { result: AnalysisResponse | null }) {
  if (!result) return <Row k="status" v="building competitor graph…" />;

  const competitorSignals = collectCompetitorSignals(result);
  const comparativeGaps = (result.answer_presence?.gaps ?? []).filter(
    (gap) => gap.type === 'citation'
  );
  const comparativeEvidence = (result.answer_presence?.evidence ?? []).filter(
    (item) => item.intent === 'comparative'
  );
  const surfacedQueries = comparativeEvidence.slice(0, 3).map((item) => item.query);

  return (
    <>
      <SectionLabel>competitor intelligence</SectionLabel>
      <Row
        k="sources"
        v={
          competitorSignals.length > 0
            ? competitorSignals.slice(0, 5).join(', ')
            : 'no competitor sources detected'
        }
        status={competitorSignals.length > 0 ? 'warn' : undefined}
      />
      <Row
        k="comparative queries"
        v={surfacedQueries.length > 0 ? surfacedQueries.join(' | ') : 'none tested yet'}
      />
      <Row
        k="citation gaps"
        v={comparativeGaps.length}
        status={comparativeGaps.length > 0 ? 'warn' : 'pass'}
      />
      {comparativeGaps.slice(0, 3).map((gap, index) => (
        <Row key={`comp-gap-${index}`} k={`gap ${index + 1}`} v={gap.description} status="warn" />
      ))}
    </>
  );
}

function StrategicReplayPanel({
  result,
  replayCursorSeq,
  replayMaxSeq,
}: {
  result: AnalysisResponse | null;
  replayCursorSeq: number;
  replayMaxSeq: number;
}) {
  const strategic = result?.strategic_breakdown;
  if (!strategic) return null;
  const masterSystem = strategic.master_system;

  const max = Math.max(1, replayMaxSeq || 1);
  const clampedSeq = Math.max(0, Math.min(replayCursorSeq, max));
  const progress = clampedSeq / max;
  const progressPct = Math.round(progress * 100);

  const stageThresholds: Record<string, number> = {
    detect: 0.12,
    resolve: 0.3,
    act: 0.52,
    verify: 0.74,
    monitor: 0.9,
  };

  const activeStage =
    strategic.operating_model.find((s) => progress < (stageThresholds[s.stage] ?? 1))?.stage ??
    'monitor';

  return (
    <>
      <SectionLabel>strategic replay model</SectionLabel>
      <Row
        k="citation state"
        v={strategic.citation_state.overall}
        status={
          strategic.citation_state.overall === 'citable'
            ? 'pass'
            : strategic.citation_state.overall === 'emerging'
              ? 'warn'
              : 'fail'
        }
      />
      <Row k="replay progress" v={`${progressPct}% · seq ${clampedSeq}/${max}`} />
      <Row k="active stage" v={activeStage} />

      {masterSystem && (
        <>
          <SectionLabel>master system</SectionLabel>
          <Row k="version" v={`v${masterSystem.version}`} />
          <Row
            k="source policy"
            v={`${masterSystem.source_policy.active_sources}/${masterSystem.source_policy.minimum_sources_required}`}
            status={masterSystem.source_policy.requirement_met ? 'pass' : 'fail'}
          />
          <Row
            k="policy state"
            v={masterSystem.source_policy.requirement_met ? 'met' : 'unmet'}
            status={masterSystem.source_policy.requirement_met ? 'pass' : 'fail'}
          />

          <SectionLabel>weighted modules</SectionLabel>
          {masterSystem.module_scores.map((module) => (
            <Row
              key={module.key}
              k={`${module.label} (${module.weight}%)`}
              v={`${module.score} · ${module.status}`}
              status={
                module.status === 'healthy' ? 'pass' : module.status === 'watch' ? 'warn' : 'fail'
              }
            />
          ))}
        </>
      )}

      <div className="fl-deepview__timeline-list">
        {strategic.operating_model.map((s) => {
          const threshold = stageThresholds[s.stage] ?? 1;
          const reached = progress >= threshold;
          const stageState: 'pass' | 'warn' | 'fail' = reached
            ? s.status === 'healthy'
              ? 'pass'
              : s.status === 'watch'
                ? 'warn'
                : 'fail'
            : s.stage === activeStage
              ? 'warn'
              : 'fail';

          const statusLabel = reached
            ? s.status
            : s.stage === activeStage
              ? 'in-progress'
              : 'pending';

          return (
            <div key={s.stage} className="fl-deepview__timeline-row">
              <span className="fl-deepview__timeline-seq">{s.stage}</span>
              <span className={`fl-deepview__val fl-deepview__val--${stageState}`}>
                {statusLabel} · {s.rationale}
              </span>
            </div>
          );
        })}
      </div>

      {strategic.corrective_action_paths.length > 0 && (
        <>
          <SectionLabel>top action paths</SectionLabel>
          {strategic.corrective_action_paths.slice(0, 3).map((path, idx) => (
            <Row
              key={`${path.title}-${idx}`}
              k={`${idx + 1}. ${path.priority}`}
              v={`${path.title} (+${path.expected_citation_lift})`}
              status={
                path.priority === 'high' ? 'fail' : path.priority === 'medium' ? 'warn' : 'pass'
              }
            />
          ))}
        </>
      )}
    </>
  );
}

// ── Public export ─────────────────────────────────────────────────────────────

export interface StageDeepViewProps {
  stage: ScanStage;
  result: AnalysisResponse | null;
  targetUrl?: string;
  /** Conflicts from graph engine (CognitionReplay projected state) */
  graphConflicts: Array<{ id: string }>;
  timelineScanId?: string | null;
  timelineEvents: TimelineEvent[];
  scanStep: string;
  scanning: boolean;
  replayCursorSeq: number;
  replayMaxSeq: number;
}

export default function StageDeepView({
  stage,
  result,
  targetUrl,
  graphConflicts,
  timelineScanId,
  timelineEvents,
  scanning,
  replayCursorSeq,
  replayMaxSeq,
}: StageDeepViewProps) {
  const scannedPage = result?.url || targetUrl || null;
  return (
    <div className="fl-deepview" aria-label={`Stage details: ${stage}`}>
      {scannedPage && (
        <>
          <SectionLabel>scan target</SectionLabel>
          <Row k="page" v={scannedPage} />
        </>
      )}
      {stage === 'resolve' && <ResolvePanel result={result} />}
      {stage === 'fetch' && <FetchPanel result={result} />}
      {stage === 'extract' && <ExtractPanel result={result} />}
      {stage === 'schema' && <SchemaPanel result={result} />}
      {(stage as string) === 'trust' && <TrustPanel result={result} />}
      {(stage as string) === 'competitor' && <CompetitorPanel result={result} />}
      {(stage as string) === 'conflict' && (
        <ConflictPanel result={result} graphConflicts={graphConflicts} />
      )}
      {stage === 'score' && <ScorePanel result={result} />}
      {(stage as string) !== 'competitor' && result && (
        <>
          <SectionLabel>competitor snapshot</SectionLabel>
          <Row
            k="active sources"
            v={collectCompetitorSignals(result).slice(0, 4).join(', ') || 'none'}
          />
        </>
      )}
      <TimelinePanel
        timelineEvents={timelineEvents}
        timelineScanId={timelineScanId}
        scanning={scanning}
      />
      <StrategicReplayPanel
        result={result}
        replayCursorSeq={replayCursorSeq}
        replayMaxSeq={replayMaxSeq}
      />
    </div>
  );
}
