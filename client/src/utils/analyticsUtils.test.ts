import { describe, expect, it } from 'vitest';
import { mapAnalyticsApiResponse } from './analyticsUtils.js';

describe('mapAnalyticsApiResponse', () => {
  it('maps the /api/analytics envelope', () => {
    const out = mapAnalyticsApiResponse({
      success: true,
      data: {
        summary: { total_audits: 3, total_scans: 4, avg_score: 61.5, latest_score: 70, best_score: 70, worst_score: 50, urls_audited: 2 },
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

  it('maps an empty account to zeros instead of throwing', () => {
    const out = mapAnalyticsApiResponse({ success: true, data: { summary: {} } });
    expect(out.totalAnalyses).toBe(0);
    expect(out.recentTrend).toEqual([]);
  });

  it('rejects the visibility-intelligence dashboard shape (no envelope)', () => {
    expect(() =>
      mapAnalyticsApiResponse({ ownerType: 'USER', summary: { citationRate: 0 }, scoreHistory: [], urls: [] })
    ).toThrow('invalid payload');
  });
});
