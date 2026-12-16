import { describe, expect, it } from 'vitest';
import { mapAnalyticsApiResponse } from './analyticsUtils.js';

describe('mapAnalyticsApiResponse', () => {
  it('maps the /api/analytics envelope', () => {
    const out = mapAnalyticsApiResponse({
      success: true,
      data: {
        summary: {
          total_audits: 3,
          total_scans: 4,
          avg_score: 61.5,
          latest_score: 70,
          best_score: 70,
          worst_score: 50,
          urls_audited: 2,
        },
        score_history: [
          { date: '2026-12-14', score: 50 },
          { date: '2026-12-15', score: 70 },
        ],
        platform_averages: { chatgpt: 60, gemini_ai: 55 },
        schema_insights: { coverage_pct: 40 },
      },
    });
    expect(out.totalAnalyses).toBe(4);
    expect(out.latestScore).toBe(70);
    expect(out.recentTrend).toHaveLength(2);
    expect(out.platformAverages.google_ai).toBe(55);
  });

  it('uses the lifetime audit count, not the 90-day metered scan count', () => {
    const out = mapAnalyticsApiResponse({
      success: true,
      data: { summary: { total_audits: 1042, total_scans: 33 } },
    });
    expect(out.totalAnalyses).toBe(1042);
  });

  it('leaves out platforms with no reported score instead of showing 0', () => {
    const out = mapAnalyticsApiResponse({
      success: true,
      data: {
        summary: {},
        platform_averages: { chatgpt: 62, perplexity: null, google_ai: null, claude: 48 },
      },
    });
    expect(out.platformAverages).toEqual({ chatgpt: 62, claude: 48 });
  });

  it('groups the trend by year-qualified day', () => {
    const out = mapAnalyticsApiResponse({
      success: true,
      data: {
        summary: {},
        score_history: [
          { date: 'Dec 16', iso_date: '2025-12-16', score: 40 },
          { date: 'Dec 16', iso_date: '2026-12-16', score: 80 },
        ],
      },
    });
    expect(out.recentTrend.map((p) => [p.date, p.avgScore])).toEqual([
      ['2025-12-16', 40],
      ['2026-12-16', 80],
    ]);
  });

  it('maps measured progress and keeps missing evidence as null', () => {
    const out = mapAnalyticsApiResponse({
      success: true,
      data: {
        summary: {
          latest_url: 'https://www.example.com/',
          pages_with_history: 5,
          pages_improved: 3,
          pages_declined: 1,
          avg_score_change: 4.2,
          week_score_change: null,
          repeat_audits: 17,
          fixes_applied: 2,
        },
        citation_and_evidence_insights: {
          mention_rate_pct: 25,
          queries_tested_total: 8,
          mentions_found_total: 2,
        },
      },
    });
    expect(out.progress).toMatchObject({
      latestUrl: 'https://www.example.com/',
      pagesWithHistory: 5,
      pagesImproved: 3,
      avgScoreChange: 4.2,
      weekScoreChange: null,
      repeatAudits: 17,
      fixesApplied: 2,
    });
    expect(out.citationAndEvidence.queriesTestedTotal).toBe(8);

    const empty = mapAnalyticsApiResponse({ success: true, data: { summary: {} } });
    expect(empty.progress.avgScoreChange).toBeNull();
    expect(empty.progress.fixesApplied).toBeNull();
    expect(empty.citationAndEvidence.queriesTestedTotal).toBe(0);
  });

  it('maps an empty account to zeros instead of throwing', () => {
    const out = mapAnalyticsApiResponse({ success: true, data: { summary: {} } });
    expect(out.totalAnalyses).toBe(0);
    expect(out.recentTrend).toEqual([]);
  });

  it('rejects the visibility-intelligence dashboard shape (no envelope)', () => {
    expect(() =>
      mapAnalyticsApiResponse({
        ownerType: 'USER',
        summary: { citationRate: 0 },
        scoreHistory: [],
        urls: [],
      })
    ).toThrow('invalid payload');
  });
});
