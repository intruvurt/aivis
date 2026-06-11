import { getPool } from './postgresql.js';
import type { CompetitorDisplacementAnalysis, CompetitorDisplacementFinding } from '../../../shared/types.js';

interface DetectCompetitorDisplacementInput {
  userId: string;
  url: string;
  lookbackDays?: number;
}

/**
 * Detect competitor displacement in the past N days.
 * Returns top competitors ranked by citation slot count.
 */
export async function detectCompetitorDisplacement(
  input: DetectCompetitorDisplacementInput,
): Promise<CompetitorDisplacementAnalysis | null> {
  const { userId, lookbackDays = 7 } = input;

  const pool = getPool();

  try {
    // Query competitor_tracking table for this user
    const { rows } = await pool.query(
      `SELECT
        ct.competitor_domain,
        COUNT(*) as slot_count
       FROM competitor_tracking ct
       WHERE ct.user_id = $1
         AND ct.detected_at > NOW() - INTERVAL '${lookbackDays} days'
       GROUP BY ct.competitor_domain
       ORDER BY slot_count DESC
       LIMIT 5`,
      [userId],
    );

    if (rows.length === 0) {
      return null;
    }

    // Map rows to findings
    const totalSlots = rows.reduce((sum: number, r: any) => sum + (r.slot_count || 0), 0);
    const findings: CompetitorDisplacementFinding[] = rows.map((r: any) => ({
      competitor_domain: r.competitor_domain,
      slot_count: r.slot_count || 0,
      citation_percentage: totalSlots > 0 ? Math.round((r.slot_count / totalSlots) * 100) : 0,
      trend: 'stable', // Could be enhanced with trend analysis
    }));

    // Determine threat level based on top competitor percentage
    let threatLevel: 'low' | 'medium' | 'high' = 'low';
    if (findings.length > 0) {
      const topPercentage = findings[0].citation_percentage || 0;
      if (topPercentage > 50) {
        threatLevel = 'high';
      } else if (topPercentage > 25) {
        threatLevel = 'medium';
      }
    }

    return {
      detected: findings.length > 0,
      finding_count: findings.length,
      top_competitors: findings,
      measurement_period_days: lookbackDays,
      threat_level: threatLevel,
    };
  } catch (err: any) {
    console.warn(`[CompetitorDisplacement] Detection failed for user ${userId}:`, err?.message);
    return null;
  }
}
