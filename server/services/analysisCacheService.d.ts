import type { AnalysisResponse } from '../src/types.ts';
type CacheStats = {
    total_entries: number;
    oldest_entry: Date | null;
    newest_entry: Date | null;
};
export declare class AnalysisCacheService {
    /**
     * Returns cached analysis regardless of age (fast path).
     * Use this when you want ANY cached result, even if stale.
     */
    static get(url: string): Promise<AnalysisResponse | null>;
    /**
     * Returns cached analysis only if within maxAgeDays.
     * This is the primary method for API routes - ensures fresh data.
     *
     * @param url - The URL to look up
     * @param maxAgeDays - Maximum age in days (default: 7)
     */
    static getFresh(url: string, maxAgeDays?: number): Promise<AnalysisResponse | null>;
    /**
     * Upsert cache entry with validation.
     * Note: result should be the analysis payload *without* analyzed_at
     * (we stamp it in DB and return it separately).
     *
     * @param url - The URL to cache
     * @param result - Analysis result without analyzed_at field
     */
    static set(url: string, result: Omit<AnalysisResponse, 'analyzed_at'>): Promise<void>;
    /**
     * Delete a specific cache entry by URL
     */
    static delete(url: string): Promise<boolean>;
    /**
     * Delete stale cache entries older than specified days
     */
    static deleteStale(olderThanDays?: number): Promise<number>;
    /**
     * Get cache statistics for monitoring
     */
    static getStats(): Promise<CacheStats>;
    /**
     * Check if cache entry exists (without retrieving full data)
     */
    static exists(url: string): Promise<boolean>;
    /**
     * Admin-only: Clear all cache entries.
     * USE WITH EXTREME CAUTION IN PRODUCTION.
     *
     * @param confirmToken - Must pass 'CONFIRM_CLEAR_ALL' to execute
     */
    static clearAll(confirmToken?: string): Promise<number>;
}
export default AnalysisCacheService;
//# sourceMappingURL=analysisCacheService.d.ts.map