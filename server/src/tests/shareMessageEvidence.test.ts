import { describe, expect, it } from 'vitest';
import { generateHeadline, generateReportSummary, generateShareMessage } from '../services/publicReportLinks.js';

const ENGINE_CLAIM = /(is not being cited|cited consistently|cited across|dominates AI citations|earns strong AI citations)/i;

describe('share text makes citation claims only from live checks', () => {
  it('never claims citation status from the readiness score alone', () => {
    for (const score of [20, 44, 60, 75, 95]) {
      const d = { entityName: 'nike.com', score, topGap: 'Exactly one H1 heading' };
      for (const text of [generateShareMessage(d, 'nike'), generateHeadline(d), generateReportSummary(d)]) {
        expect(text).not.toMatch(ENGINE_CLAIM);
      }
      expect(generateShareMessage(d, 'nike')).toContain('reflects readiness only');
    }
  });

  it('reports the measured mention count when live checks ran', () => {
    const msg = generateShareMessage({ entityName: 'nike.com', score: 44, liveChecks: { tested: 9, mentioned: 7 } }, 'nike');
    expect(msg).toContain('In live checks, AI engines mentioned nike.com in 7 of 9 answers.');
    expect(msg).toContain('Score: 44/100');
  });
});

describe('share text for pending checks and preliminary scores', () => {
  it('says checks were still running instead of "did not complete"', () => {
    const msg = generateShareMessage({ entityName: 'nike.com', score: 44, liveChecksPending: true }, 'nike');
    expect(msg).toContain('still running');
    expect(msg).not.toContain('did not complete');
  });

  it('labels a score the confidence gate did not commit as preliminary', () => {
    expect(generateShareMessage({ entityName: 'nike.com', score: 44, preliminary: true }, 'nike')).toContain('Score: 44/100 (preliminary');
    expect(generateShareMessage({ entityName: 'nike.com', score: 44 }, 'nike')).not.toContain('preliminary');
  });
});

describe('a scoring model that did not respond is not a page-capture failure', () => {
  // aivis.biz 15:49 UTC 15 Dec 2026: captures passed (confidence 88, commit
  // allowed) but grok-4.3 timed out in Triple-Check, and the share text said
  // "fewer page captures succeeded".
  it('names the missing scoring model instead of calling the score preliminary', () => {
    const msg = generateShareMessage(
      { entityName: 'aivis.biz', score: 91, scoringModelsMissing: { succeeded: 2, total: 3 } },
      'aivis',
    );
    expect(msg).toContain('Score: 91/100 (2 of 3 scoring models responded)');
    expect(msg).not.toContain('page captures');
    expect(msg).not.toContain('preliminary');
  });

  it('keeps the capture wording when the confidence gate blocked the score', () => {
    const msg = generateShareMessage(
      { entityName: 'aivis.biz', score: 91, preliminary: true, scoringModelsMissing: { succeeded: 2, total: 3 } },
      'aivis',
    );
    expect(msg).toContain('preliminary: fewer page captures succeeded');
  });
});
