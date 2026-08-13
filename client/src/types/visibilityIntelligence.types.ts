/**
 * Frontend data contracts for Visibility Intelligence feature.
 * These map 1:1 to Section 8 API routes and are the only shapes components
 * are allowed to consume — no component reaches into a raw fetch response
 * without passing through these types.
 * 
 * Type-level enforcement: ownerType is a discriminated union tag on every response.
 * Components for MyDataView accept only types where ownerType extends "USER".
 * Components for PlatformBenchmarkView accept only ownerType extends "PLATFORM".
 * This makes it a compile error — not a code-review catch — to pass platform data
 * into a user-scoped component or vice versa.
 */

// ── GET /api/visibility-intelligence/user/visibility/dashboard ──────────────────────────────
export interface UserDashboardUrl {
    url: string;
    citationRate: number;
    lastSeenAt: string;
}

export interface UserDashboardScoreHistoryEntry {
    auditId: string;
    citationRate: number;
    recordedAt: string;
}

export interface UserDashboardSummary {
    citationRate: number;          // 0–100
    totalQueriesTracked: number;
    totalAuditsRun: number;
    lastAuditAt: string | null;    // ISO 8601; null if no audits yet
}

export interface UserVisibilityDashboardResponse {
    ownerType: "USER";
    workspaceId: string;
    userId: string;
    summary: UserDashboardSummary;
    scoreHistory: UserDashboardScoreHistoryEntry[];
    urls: UserDashboardUrl[];
}

// ── GET /api/visibility-intelligence/user/query-benchmarks ──────────────────────────────────
export interface UserQueryBenchmark {
    id: string;
    queryText: string;
    sourceType: "AI_GENERATED" | "USER_PROVIDED";
    citationRate: number;
    modelsCited: string[];
    lastRunAt: string;
}

export interface UserQueryBenchmarksPagination {
    page: number;
    pageSize: number;
    total: number;
}

export interface UserQueryBenchmarksResponse {
    ownerType: "USER";
    queries: UserQueryBenchmark[];
    pagination: UserQueryBenchmarksPagination;
}

// ── GET /api/visibility-intelligence/platform/benchmarks ────────────────────────────────────
export interface PlatformBenchmarkPercentileBands {
    p10: number;
    median: number;
    p90: number;
}

export interface PlatformBenchmarkResponse {
    ownerType: "PLATFORM";
    aggregationLevel: "industry" | "global";
    industry: string | null;         // null only for "global" level
    queriesAnalyzed: number;
    modelsTested: string[];
    averageCitationRate: number;
    percentileBands: PlatformBenchmarkPercentileBands;
    sampleSizeSufficient: boolean;   // false → UI must show "insufficient data" state
    updatedAt: string;
}

// ── GET /api/visibility-intelligence/platform/industry-insights ─────────────────────────────
export interface PlatformModelTrend {
    model: string;
    contentType: string;
    preferenceRate: number;
}

export interface PlatformIndustryInsightsResponse {
    ownerType: "PLATFORM";
    aggregationLevel: "industry";
    modelTrends: PlatformModelTrend[];
    citationSourcePatterns: string[];
    commonQueries: string[];
    updatedAt: string;
}