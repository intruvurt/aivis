// Re-export canonical analytics types from shared
export type {
    AnalyticsEvent,
    AnalyticsMetrics,
    AnalyticsSummary,
    PageViewEvent,
} from '@aivis/shared-types/analytics';

/**
 * Server-local PostHog analytics + feature-flag client types.
 * These describe the response shapes and client contracts consumed by
 * `server/src/services/postHogClient.ts`.
 */

export enum AnalyticsErrorCode {
    QUERY_FAILED = 'QUERY_FAILED',
    NOT_FOUND = 'NOT_FOUND',
    SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
}

export interface AnalyticsError extends Error {
    code: AnalyticsErrorCode;
    statusCode: number;
    details?: Record<string, any>;
}

/** Arbitrary person/property bag stored in PostHog; `plan` drives tier features. */
export interface PersonPropertyValue {
    plan?: string;
    [key: string]: unknown;
}

export interface FeatureFlagEvaluateResponse {
    success: boolean;
    enabled: boolean;
}

export interface FeatureFlagBatchResponse {
    success: boolean;
    flags: Array<{ key: string; enabled: boolean }>;
}

export interface PersonPropertiesResponse {
    success: boolean;
    properties?: PersonPropertyValue;
}

export interface ProductMetricsResponse {
    success: boolean;
    metrics: {
        scansCompleted: number;
        citationsViewed: number;
        uniqueUsers: number;
    };
}

export interface EngagementResponse {
    success: boolean;
    engagement: Array<{ event: string; count: number }>;
}

export interface VisitorResponse {
    success: boolean;
    uniqueVisitors: number;
}

export interface RetentionResponse {
    success: boolean;
    retention: Array<{ interval: number; cohort_size: number; return_rate: number }>;
}

export interface FeatureFlagClient {
    evaluate(userId: string, flagKey: string): Promise<boolean>;
    evaluateBatch(userId: string, flagKeys: string[]): Promise<Record<string, boolean>>;
    isEnabled(userId: string, flagKey: string): Promise<boolean>;
    getPersonProperties(userId: string): Promise<PersonPropertyValue>;
    updatePersonProperties(userId: string, properties: Partial<PersonPropertyValue>): Promise<void>;
    getTierFeatures(userId: string): Promise<string[]>;
    clearCache(): void;
}

export interface AnalyticsClient {
    countEvent(event: string, days?: number): Promise<number>;
    getVisitorMetrics(days?: number): Promise<number>;
    getEngagementMetrics(days?: number): Promise<Record<string, number>>;
    getProductMetrics(days?: number): Promise<{
        scansCompleted: number;
        citationsViewed: number;
        uniqueUsers: number;
    }>;
    getRetention(days?: number): Promise<Array<{ interval: number; cohortSize: number; returnRate: number }>>;
    executeQuery(query: string): Promise<Array<Record<string, any>>>;
    clearCache(): void;
}
