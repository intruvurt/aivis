export type AuditStatus = 'pending' | 'processing' | 'completed' | 'failed';
export interface Audit {
    id: string;
    user_id: string;
    url: string;
    status: AuditStatus;
    overall_score?: number;
    category_scores?: Record<string, number>;
    visibility_status?: string;
    evidence?: any[];
    error_message?: string;
    processing_time_ms?: number;
    created_at: Date;
    updated_at: Date;
}
export interface CreateAuditInput {
    userId: string;
    url: string;
}
export declare class AuditService {
    /**
     * Create a new audit record
     */
    static create(input: CreateAuditInput): Promise<Audit>;
    /**
     * Get audit by ID
     */
    static findById(id: string): Promise<Audit | null>;
    /**
     * Get audits for a user
     */
    static findByUserId(userId: string, limit?: number): Promise<Audit[]>;
    /**
     * Update audit status
     */
    static updateStatus(id: string, status: AuditStatus): Promise<Audit | null>;
    /**
     * Complete an audit with results
     */
    static complete(id: string, results: {
        overallScore: number;
        categoryScores?: Record<string, number>;
        visibilityStatus?: string;
        evidence?: any[];
        processingTimeMs?: number;
    }): Promise<Audit | null>;
    /**
     * Mark audit as failed
     */
    static fail(id: string, errorMessage: string): Promise<Audit | null>;
    /**
     * Get user's audit count for the current month
     */
    static getMonthlyCount(userId: string): Promise<number>;
    /**
     * Check if user can create more audits this month
     */
    static canCreateAudit(userId: string): Promise<{
        allowed: boolean;
        remaining: number;
        limit: number;
    }>;
}
export default AuditService;
//# sourceMappingURL=auditService.d.ts.map