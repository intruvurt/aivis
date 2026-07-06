/**
 * KPI schema and canonical KPI definitions for the AiVIS AI Visibility Dashboard.
 * - Exports TypeScript types for KPIs
 * - Exports a canonical `KPI_LIST` array (metadata used by UI and data pipelines)
 * - Exports a suggested `DASHBOARD_LAYOUT`
 * - Exports a minimal JSON Schema (`KPI_CONFIG_SCHEMA`) for validation of KPI configs
 */

export type KPISection =
    | 'overview'
    | 'citations'
    | 'competition'
    | 'quality'
    | 'volatility'
    | 'content'
    | 'executive';

export type DataType =
    | 'percentage'
    | 'count'
    | 'index'
    | 'float'
    | 'ratio'
    | 'currency'
    | 'timeseries'
    | 'boolean'
    | 'map';

export type Visualization =
    | 'line'
    | 'bar'
    | 'pie'
    | 'table'
    | 'heatmap'
    | 'gauge'
    | 'number'
    | 'stacked_bar';

export interface KPI {
    id: string;
    name: string;
    description: string;
    section: KPISection;
    dataType: DataType;
    unit?: string;
    visualization?: Visualization;
    refreshMinutes?: number;
    sources?: string[]; // data origins, e.g. ['citation_ledger','serp_api','analytics']
    interpretation?: string; // short guidance for viewers
}

export const KPI_LIST: KPI[] = [
    // Overview / executive
    {
        id: 'visibility_score',
        name: 'Visibility Score',
        description:
            'Normalized 0–100 score measuring how often your brand appears across tracked queries and platforms relative to competitors.',
        section: 'overview',
        dataType: 'index',
        unit: '0-100',
        visualization: 'gauge',
        refreshMinutes: 60,
        sources: ['citation_ledger', 'model_probes', 'serp_scrape'],
        interpretation: 'Higher is better; measures breadth and consistency of AI presence.',
    },

    {
        id: 'citation_share',
        name: 'Citation Share',
        description: 'Percentage share of total citations going to your brand across tracked queries.',
        section: 'overview',
        dataType: 'percentage',
        unit: '%',
        visualization: 'pie',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'ai_referral_traffic',
        name: 'AI Referral Traffic',
        description: 'Sessions attributed to AI assistants and answer engines.',
        section: 'overview',
        dataType: 'count',
        unit: 'sessions',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['analytics', 'referrer_parser'],
    },

    {
        id: 'coverage_rate',
        name: 'Coverage Rate',
        description: 'Percent of tracked queries where your brand appears at least once.',
        section: 'overview',
        dataType: 'percentage',
        unit: '%',
        visualization: 'number',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    // Citation-level KPIs
    {
        id: 'page_citations',
        name: 'Page Citations',
        description: 'Total citations received by each page (top N).',
        section: 'citations',
        dataType: 'map',
        visualization: 'table',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'citation_position',
        name: 'Citation Position',
        description: 'Average position where your brand/page appears in answer flow (lower = earlier).',
        section: 'citations',
        dataType: 'float',
        unit: 'rank',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'answer_inclusion_rate',
        name: 'Answer Inclusion Rate',
        description: 'Share of times your content is used in direct answers vs. mention-only.',
        section: 'citations',
        dataType: 'percentage',
        unit: '%',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['ai_providers', 'citation_ledger'],
    },

    {
        id: 'entity_coverage',
        name: 'Entity Coverage',
        description: 'Whether AI recognizes your brand, product, and topic entities correctly and consistently.',
        section: 'citations',
        dataType: 'percentage',
        unit: '%',
        visualization: 'heatmap',
        refreshMinutes: 60,
        sources: ['ner_runs', 'model_evals'],
    },

    {
        id: 'query_to_citation_match_rate',
        name: 'Query→Citation Match Rate',
        description: 'Share of queries where the grounding query maps cleanly to your target page.',
        section: 'citations',
        dataType: 'percentage',
        unit: '%',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['query_mapping'],
    },

    // Citation quality KPIs
    {
        id: 'citation_position_distribution',
        name: 'Citation Position Distribution',
        description: 'Distribution of positions where your pages are cited across answers.',
        section: 'quality',
        dataType: 'map',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'source_authority_score',
        name: 'Source Authority Score',
        description: 'How strong the cited page is in terms of trust and retrieval fit (0–100).',
        section: 'quality',
        dataType: 'index',
        unit: '0-100',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['serp_metrics', 'citation_ledger'],
    },

    {
        id: 'answer_inclusion_depth',
        name: 'Answer Inclusion Depth',
        description: 'How often your content is used as the main grounding vs secondary reference.',
        section: 'quality',
        dataType: 'percentage',
        unit: '%',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['citation_ledger', 'model_parses'],
    },

    {
        id: 'accuracy_recognition',
        name: 'Accuracy / Recognition',
        description: 'Percentage of answers that describe your brand correctly and consistently.',
        section: 'quality',
        dataType: 'percentage',
        unit: '%',
        visualization: 'heatmap',
        refreshMinutes: 60,
        sources: ['model_evals'],
    },

    // Competition
    {
        id: 'competitor_citation_share',
        name: 'Competitor Citation Share',
        description: 'Citation share distribution across tracked competitor domains.',
        section: 'competition',
        dataType: 'map',
        visualization: 'stacked_bar',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'share_of_authority',
        name: 'Share of Authority',
        description: 'Domain-level share of citations compared with tracked domains.',
        section: 'competition',
        dataType: 'percentage',
        unit: '%',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['citation_ledger', 'serp_metrics'],
    },

    {
        id: 'head_to_head_win_rate',
        name: 'Head-to-head Win Rate',
        description: 'Percent of tracked queries where you outrank or out-cite a competitor.',
        section: 'competition',
        dataType: 'percentage',
        unit: '%',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    // Volatility / change
    {
        id: 'visibility_volatility',
        name: 'Visibility Volatility',
        description: 'Week-to-week variability (stddev or CV) of your visibility score.',
        section: 'volatility',
        dataType: 'float',
        unit: 'stddev',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'citation_churn',
        name: 'Citation Churn',
        description: 'How often cited pages change for the same query set (percent).',
        section: 'volatility',
        dataType: 'percentage',
        unit: '%',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'query_drift',
        name: 'Query Drift',
        description: 'Fraction of grounding queries that shift over time for a topic.',
        section: 'volatility',
        dataType: 'percentage',
        unit: '%',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['query_tracking'],
    },

    {
        id: 'source_rotation_rate',
        name: 'Source Rotation Rate',
        description: 'How often AI swaps between your pages and competitor pages for the same queries.',
        section: 'volatility',
        dataType: 'percentage',
        unit: '%',
        visualization: 'line',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    // Content diagnostics
    {
        id: 'citations_per_page',
        name: 'Citations per Page',
        description: 'Which pages earn the most AI inclusion (top N).',
        section: 'content',
        dataType: 'map',
        visualization: 'table',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'cited_page_depth',
        name: 'Cited Page Depth',
        description: 'Whether AI cites homepage, category pages, or deeper support pages.',
        section: 'content',
        dataType: 'map',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'missing_page_rate',
        name: 'Missing Page Rate',
        description: 'Important pages that never appear in AI answers.',
        section: 'content',
        dataType: 'percentage',
        unit: '%',
        visualization: 'table',
        refreshMinutes: 60,
        sources: ['catalog', 'citation_ledger'],
    },

    {
        id: 'format_performance',
        name: 'Content Format Performance',
        description: 'Which content formats (FAQ, how-to, comparison) win most often.',
        section: 'content',
        dataType: 'map',
        visualization: 'bar',
        refreshMinutes: 60,
        sources: ['citation_ledger'],
    },

    {
        id: 'grounding_query_coverage',
        name: 'Grounding Query Coverage',
        description: 'Whether your content aligns with the retrieval phrases AI systems use.',
        section: 'content',
        dataType: 'percentage',
        unit: '%',
        visualization: 'heatmap',
        refreshMinutes: 60,
        sources: ['query_mapping'],
    },

    // Executive aliases (compact view)
    {
        id: 'exec_visibility_score',
        name: 'Exec Visibility Score',
        description: 'Executive visibility score (alias of Visibility Score).',
        section: 'executive',
        dataType: 'index',
        unit: '0-100',
        visualization: 'gauge',
        refreshMinutes: 60,
        sources: ['visibility_score'],
    },

    {
        id: 'exec_citation_share',
        name: 'Exec Citation Share',
        description: 'Executive citation share (alias).',
        section: 'executive',
        dataType: 'percentage',
        unit: '%',
        visualization: 'number',
        refreshMinutes: 60,
        sources: ['citation_share'],
    },
];

/**
 * Suggested dashboard layout: ordered KPI ids by section.
 */
export const DASHBOARD_LAYOUT = {
    overview: ['visibility_score', 'citation_share', 'ai_referral_traffic', 'coverage_rate'],
    citations: ['page_citations', 'citation_position', 'answer_inclusion_rate', 'entity_coverage', 'query_to_citation_match_rate'],
    competition: ['competitor_citation_share', 'share_of_authority', 'head_to_head_win_rate'],
    quality: ['source_authority_score', 'accuracy_recognition', 'answer_inclusion_depth'],
    volatility: ['visibility_volatility', 'citation_churn', 'query_drift', 'source_rotation_rate'],
    content: ['citations_per_page', 'cited_page_depth', 'missing_page_rate', 'format_performance', 'grounding_query_coverage'],
    executive: ['exec_visibility_score', 'exec_citation_share', 'exec_ai_referral_traffic', 'exec_share_of_authority'],
} as const;

/**
 * Minimal JSON Schema for validating KPI objects in configuration files.
 * This is intentionally small — extend as needed for stricter validation.
 */
export const KPI_CONFIG_SCHEMA = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'AiVIS KPI Config',
    type: 'object',
    properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        description: { type: 'string' },
        section: { type: 'string' },
        dataType: { type: 'string' },
        unit: { type: 'string' },
        visualization: { type: 'string' },
        refreshMinutes: { type: 'integer', minimum: 1 },
        sources: { type: 'array', items: { type: 'string' } },
        interpretation: { type: 'string' },
    },
    required: ['id', 'name', 'description', 'section', 'dataType'],
    additionalProperties: false,
} as const;

export default {
    KPI_LIST,
    DASHBOARD_LAYOUT,
    KPI_CONFIG_SCHEMA,
};
