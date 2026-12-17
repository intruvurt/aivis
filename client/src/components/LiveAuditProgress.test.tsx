import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import LiveAuditProgress from './LiveAuditProgress';
import { describeWorkerStage, normalizeAuditStage } from '../utils/auditStageMap';

// Stage names the audit worker writes via safeUpdateAuditJobProgress
// (server/src/workers/auditWorker.ts), in pipeline order, with the overlay
// phase each one must light up.
const WORKER_STAGES: Array<[string, string]> = [
  ['crawl', 'Connect'],
  ['entity_discovery', 'Understand'],
  ['evidence', 'Understand'],
  ['score', 'Verify'],
  ['validate', 'Verify'],
  ['ledger', 'Verify'],
  ['entity_profile', 'Test'],
  ['answer_presence', 'Test'],
  ['gap_diagnostic', 'Test'],
  ['persist', 'Report'],
];

function activePhaseLabel(): string | null {
  const nowPill = screen.queryByText('Now');
  const row = nowPill?.closest('li');
  return row ? (within(row).getAllByText(/./)[0]?.textContent ?? null) : null;
}

describe('normalizeAuditStage', () => {
  it('maps every worker stage onto a client pipeline key', () => {
    for (const [stage] of WORKER_STAGES) {
      expect(normalizeAuditStage(stage)).not.toBe('');
    }
    expect(normalizeAuditStage('answer_presence')).toBe('ai2');
    expect(normalizeAuditStage('completed')).toBe('complete');
  });

  it('passes client keys through and tolerates empty input', () => {
    expect(normalizeAuditStage('extract')).toBe('extract');
    expect(normalizeAuditStage('  CRAWL ')).toBe('crawl');
    expect(normalizeAuditStage(undefined)).toBe('');
    expect(normalizeAuditStage(null)).toBe('');
  });

  it('describes worker stages in plain language and returns null for unknown ones', () => {
    expect(describeWorkerStage('answer_presence')).toMatch(/AI engines/);
    expect(describeWorkerStage('not_a_stage')).toBeNull();
    expect(describeWorkerStage(undefined)).toBeNull();
  });
});

describe('LiveAuditProgress phase highlighting', () => {
  it.each(WORKER_STAGES)('worker stage %s highlights the %s phase', (stage, phase) => {
    render(<LiveAuditProgress step={normalizeAuditStage(stage)} percent={50} />);
    expect(activePhaseLabel()).toBe(phase);
  });

  it('does not jump to Report before the worker reports a stage', () => {
    render(<LiveAuditProgress step="processing" percent={2} />);
    expect(activePhaseLabel()).toBe('Connect');
  });

  it('shows the live worker stage description on the active phase', () => {
    render(
      <LiveAuditProgress
        step="ai2"
        stageDetail={describeWorkerStage('answer_presence')}
        percent={84}
      />
    );
    expect(screen.getByText(/Asking live AI engines/)).toBeTruthy();
  });

  it('marks every phase done at 100%', () => {
    render(<LiveAuditProgress step="complete" percent={100} />);
    expect(screen.queryByText('Now')).toBeNull();
  });
});

describe('LiveAuditProgress upload mode', () => {
  it('never shows the website scan copy during an upload', () => {
    render(<LiveAuditProgress mode="upload" step="extract" percent={20} sourceLabel="page.html" />);
    expect(screen.queryByText(/Checking your website/)).toBeNull();
    expect(screen.queryByText(/Testing citation visibility/)).toBeNull();
    expect(screen.getByText('Analyzing page.html')).toBeTruthy();
    expect(screen.getByText('Upload Analysis')).toBeTruthy();
  });

  it('uses upload phase names and highlights the analyze step at 55%', () => {
    render(<LiveAuditProgress mode="upload" step="ai1" percent={55} sourceLabel="2 files" />);
    expect(activePhaseLabel()).toBe('Analyze');
    expect(screen.queryByText('Connect')).toBeNull();
  });

  it('falls back to a generic label when no file name is given', () => {
    render(<LiveAuditProgress mode="upload" step="initializing" percent={0} />);
    expect(screen.getByText('Analyzing your upload')).toBeTruthy();
  });

  it('keeps URL mode unchanged when mode is omitted', () => {
    render(<LiveAuditProgress step="crawl" percent={5} activeUrl="https://example.com" />);
    expect(screen.getByText('Checking example.com')).toBeTruthy();
  });
});
