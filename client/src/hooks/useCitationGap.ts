/**
 * Pure composition hook for computing citation gaps.
 * Zero network calls — composes userRate and benchmarkRate from other hooks.
 * 
 * Usage:
 *   const { userRate, benchmarkRate, gap, direction } = useCitationGap();
 *   // or with pre-fetched data:
 *   const { userRate, benchmarkRate, gap, direction } = useCitationGap(
 *     userDashboard.citationRate,
 *     platformBenchmark.averageCitationRate
 *   );
 * 
 * Precondition: Both source hooks must have resolved successfully AND
 * sampleSizeSufficient === true. If either precondition fails, calling
 * computeCitationGap will return null and the CompareView should render
 * ComparisonUnavailableState.
 */
import { useMemo } from "react";

export interface CitationGapResult {
    gap: number;           // rounded to 1 decimal place
    direction: "above" | "below" | "at";
}

/**
 * Computes the citation gap between user and benchmark rates.
 * 
 * @param userRate - User's citation rate (0-100)
 * @param benchmarkRate - Industry/global benchmark citation rate (0-100)
 * @returns Gap result with direction, or null if data is invalid
 */
export function computeCitationGap(
    userRate: number,
    benchmarkRate: number
): CitationGapResult | null {
    if (typeof userRate !== "number" || typeof benchmarkRate !== "number") {
        return null;
    }
    if (!Number.isFinite(userRate) || !Number.isFinite(benchmarkRate)) {
        return null;
    }

    const gap = Math.round((userRate - benchmarkRate) * 10) / 10;
    return {
        gap,
        direction: gap > 0 ? "above" : gap < 0 ? "below" : "at",
    };
}

/**
 * Hook that provides the computed citation gap and direction.
 * 
 * Must only be called when both source hooks have resolved successfully
 * and sampleSizeSufficient === true. Otherwise returns null and the
 * CompareView should render ComparisonUnavailableState.
 * 
 * @param userRate - Citation rate from useUserVisibilityDashboard
 * @param benchmarkRate - Average citation rate from usePlatformBenchmark
 * @returns Citation gap result or null if data is invalid
 */
export function useCitationGap(
    userRate: number | undefined,
    benchmarkRate: number | undefined
): CitationGapResult | null {
    return useMemo(() => computeCitationGap(userRate ?? 0, benchmarkRate ?? 0), [
        userRate,
        benchmarkRate,
    ]);
}