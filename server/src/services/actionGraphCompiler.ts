/**
 * Action Graph Compiler
 *
 * Converts detected VisibilityGaps into a structured ActionGraph with
 * concrete remediation tasks, expected citation uplift, and execution order.
 *
 * INVARIANT: No insight without a path to citation gain.
 * Every gap fed into compileActionGraph() MUST produce at least one
 * ActionNode. Gaps without an action are rejected as non-compliant.
 *
 * The output satisfies:
 *   output.citations[] OR output.action_plan[], BOTH must be present
 *   for the output to be compliant.
 */

import type { GapDetectionResult, VisibilityGap, GapType } from './gapDetectionEngine.js';

// ── Action types ─────────────────────────────────────────────────────────────

export type ActionType =
    | 'content_generation'
    | 'schema_enhancement'
    | 'citation_seed'
    | 'authority_signal'
    | 'entity_consolidation'
    | 'query_cluster_expansion'
    | 'trust_signal_repair'
    | 'freshness_update';

export type ActionPriority = 'p0' | 'p1' | 'p2' | 'p3';

export interface ActionNode {
    action_id: string;
    action_type: ActionType;
    priority: ActionPriority;
    /** Gap(s) this action closes */
    resolves_gap_ids: string[];
    gap_type: GapType;
    title: string;
    description: string;
    /** Entities that must appear in the output for the fix to take effect */
    required_entities: string[];
    /** Expected score delta (0–100 scale) after this action is executed */
    expected_uplift: number;
    /** Implementation detail for automated patch tools */
    implementation_hint: string;
    /** Effort estimate: hours or story points */
    effort_estimate: 'trivial' | 'low' | 'medium' | 'high';
    /** Whether ScoreFix engine can automate this */
    is_automatable: boolean;
    /**
     * Where this action must be executed.
     * on_site  = change to the audited URL (code, markup, content)
     * off_site = external action (directory listing, PR outreach, third-party profile)
     */
    scope: 'on_site' | 'off_site';
}

export interface VisibilityActionGraph {
    entity: string;
    domain: string;
    actions: ActionNode[];
    total_action_count: number;
    automatable_count: number;
    /** Expected total score delta if ALL actions executed */
    projected_total_uplift: number;
    /** Projected score after executing top-3 priority actions */
    projected_score_after_top3: number;
    compiled_at: string;
}

// ── Action ID generator ───────────────────────────────────────────────────────

let actionCounter = 0;
function makeActionId(type: ActionType): string {
    return `act_${type}_${new Date().getTime()}_${(++actionCounter).toString().padStart(4, '0')}`;
}

// ── Gap → Action mapping ─────────────────────────────────────────────────────

function buildActionsForGap(gap: VisibilityGap): ActionNode[] {
    const nodes: ActionNode[] = [];

    switch (gap.gap_type) {
        case 'citation_absence': {
            const queriesList = gap.missing_query_patterns.length > 0
                ? gap.missing_query_patterns.map(q => `"${q}"`).join(', ')
                : 'no query patterns recorded';
            nodes.push({
                action_id: makeActionId('citation_seed'),
                action_type: 'citation_seed',
                priority: 'p0',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Add FAQ schema answering the queries that missed ${gap.entity}`,
                description: `${gap.entity} was not cited when AI models answered these queries: ${queriesList}. Adding FAQPage schema with direct answers to each query gives AI crawlers an explicit extraction target.`,
                required_entities: [gap.entity, 'FAQPage', 'schema.org'],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.7),
                implementation_hint: `Add <script type="application/ld+json"> FAQPage schema. Write one Q/A pair per missing query:\n${gap.missing_query_patterns.map(q => `  • Q: "${q}" → A: [your concise answer, 40–80 words, mention ${gap.entity} by name]`).join('\n')}\nValidate at: https://search.google.com/test/rich-results`,
                effort_estimate: 'low',
                is_automatable: true,
                scope: 'on_site',
            });
            nodes.push({
                action_id: makeActionId('content_generation'),
                action_type: 'content_generation',
                priority: 'p1',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Create a page or section targeting: ${gap.missing_query_patterns.slice(0, 2).join(' / ')}`,
                description: `${gap.entity} has no content entry point for these search intents. Each missing query is an opportunity a competitor is likely already capturing.`,
                required_entities: [gap.entity, ...gap.missing_query_patterns.slice(0, 2)],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.5),
                implementation_hint: `Write a dedicated page or section for each missing query cluster:\n${gap.missing_query_patterns.map(q => `  • "${q}" → H1 or H2 header + 150–300 word answer mentioning ${gap.entity}`).join('\n')}\nMinimum 600 words total. Include ${gap.entity} in title tag, H1, and meta description.`,
                effort_estimate: 'medium',
                is_automatable: false,
                scope: 'on_site',
            });
            break;
        }

        case 'entity_ambiguity': {
            nodes.push({
                action_id: makeActionId('entity_consolidation'),
                action_type: 'entity_consolidation',
                priority: 'p0',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Standardise the entity name "${gap.entity}" across all page markup`,
                description: 'Inconsistent name forms prevent AI models from resolving a single entity node. Every occurrence of the name in title, H1, meta, OG tags, and schema must use the same canonical form.',
                required_entities: [gap.entity],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.8),
                implementation_hint: `Canonical name to use everywhere: "${gap.entity}"\nCheck and fix these locations:\n  • <title> tag\n  • <h1> on every key page\n  • meta description\n  • og:title and og:site_name\n  • schema.org Organization "name" field\n  • schema.org WebSite "name" field\nThen add: schema.org/Organization with "name": "${gap.entity}" and "sameAs": [your Wikipedia URL, LinkedIn, Crunchbase]`,
                effort_estimate: 'low',
                is_automatable: true,
                scope: 'on_site',
            });
            nodes.push({
                action_id: makeActionId('schema_enhancement'),
                action_type: 'schema_enhancement',
                priority: 'p1',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Add Organization + DefinedTermSet schema to anchor ${gap.entity} as a known entity`,
                description: 'Structured data gives AI models an explicit, machine-readable definition of who this entity is and what category it belongs to.',
                required_entities: [gap.entity, 'Organization', 'DefinedTermSet'],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.4),
                implementation_hint: `Add to your page <head>:\n{\n  "@context": "https://schema.org",\n  "@type": ["Organization", "SoftwareApplication"],\n  "name": "${gap.entity}",\n  "description": "[your one-sentence description]",\n  "url": "[canonical URL]",\n  "sameAs": ["[Wikipedia]", "[Crunchbase]", "[LinkedIn]"]\n}`,
                effort_estimate: 'low',
                is_automatable: true,
                scope: 'on_site',
            });
            break;
        }

        case 'authority_gap': {
            nodes.push({
                action_id: makeActionId('trust_signal_repair'),
                action_type: 'trust_signal_repair',
                priority: gap.severity === 'critical' ? 'p0' : 'p1',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Fix on-site trust signals blocking AI citation for ${gap.entity}`,
                description: `${gap.authority_gap_description} AI citation models use trust signals as a pre-filter — a site that fails these checks is deprioritised before content quality is even evaluated.`,
                required_entities: [gap.entity],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.9),
                implementation_hint: `On-site trust checklist for ${gap.entity}:\n  • HTTPS enforced on all pages (no mixed content)\n  • /contact page with verifiable name, email, and address\n  • /privacy page (required by most AI crawlers)\n  • schema.org/ContactPoint in Organization schema\n  • TLS certificate valid and not expiring within 30 days\n  • No robots.txt rules blocking AI crawlers (GPTBot, ClaudeBot, PerplexityBot)`,
                effort_estimate: gap.severity === 'critical' ? 'medium' : 'trivial',
                is_automatable: gap.severity !== 'critical',
                scope: 'on_site',
            });
            nodes.push({
                action_id: makeActionId('authority_signal'),
                action_type: 'authority_signal',
                priority: 'p2',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Build external authority profile for ${gap.entity}`,
                description: 'AI models extract entity information from third-party sources. A ${gap.entity} with no external profile is treated as an unknown entity regardless of on-site quality.',
                required_entities: [gap.entity, 'Wikipedia', 'Crunchbase'],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.5),
                implementation_hint: `Off-site authority targets for ${gap.entity} (do in order):\n  1. Crunchbase company profile (free) — https://www.crunchbase.com/add-company\n  2. LinkedIn company page\n  3. Product Hunt listing\n  4. Wikipedia article (requires notability — start with a draft if needed)\n  5. Industry-specific directories relevant to your category\nEach profile must link back to the canonical URL and use the exact entity name "${gap.entity}".`,
                effort_estimate: 'high',
                is_automatable: false,
                scope: 'off_site',
            });
            break;
        }

        case 'query_coverage_gap': {
            const queryLines = gap.missing_query_patterns.map(q => `  • "${q}"`).join('\n');
            nodes.push({
                action_id: makeActionId('query_cluster_expansion'),
                action_type: 'query_cluster_expansion',
                priority: 'p1',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Create content entry points for ${gap.missing_query_patterns.length} uncovered queries`,
                description: `${gap.entity} has no content that matches these query intents. AI models return competitors for each one.`,
                required_entities: [gap.entity, ...gap.missing_query_patterns.slice(0, 3)],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.75),
                implementation_hint: `Uncovered queries that need a content entry point:\n${queryLines}\n\nFor each query: write an H2 section or standalone page with a conversational answer (150–300 words). Use the query as the heading. Mention "${gap.entity}" by name in the first sentence. Avoid JS-only rendering — content must be in the HTML source.`,
                effort_estimate: 'medium',
                is_automatable: false,
                scope: 'on_site',
            });
            break;
        }

        case 'schema_gap': {
            nodes.push({
                action_id: makeActionId('schema_enhancement'),
                action_type: 'schema_enhancement',
                priority: gap.severity === 'critical' ? 'p0' : 'p1',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Add missing schema markup to ${gap.entity}`,
                description: 'AI answer engines use structured data as their primary content extraction signal. Missing schema means the entity is invisible to the extraction layer even when content quality is high.',
                required_entities: [gap.entity, 'schema.org'],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.85),
                implementation_hint: `Schema types to add for ${gap.entity}:\n  • Organization (identity anchor — name, url, logo, sameAs)\n  • WebSite (name + url)\n  • BreadcrumbList (navigation hierarchy)\n  • FAQPage (if you have Q&A content)\n  • SoftwareApplication or Product (if applicable)\n\nAdd as JSON-LD in <head>. Validate each type at:\n  https://search.google.com/test/rich-results\n  https://validator.schema.org`,
                effort_estimate: 'low',
                is_automatable: true,
                scope: 'on_site',
            });
            break;
        }

        case 'content_density_gap': {
            nodes.push({
                action_id: makeActionId('content_generation'),
                action_type: 'content_generation',
                priority: 'p0',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Add quotable, structured content sections to ${gap.entity}`,
                description: 'AI models extract short, self-contained answers. Pages with only long prose or JS-rendered content are skipped at the extraction stage.',
                required_entities: [gap.entity],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.8),
                implementation_hint: `Content structure fix for ${gap.entity}:\n  • Add a "What is ${gap.entity}?" section near the top — 60–100 words, plain HTML, one clear sentence definition followed by 2–3 features\n  • Break long paragraphs into H2/H3 sections with a topic sentence that can stand alone\n  • Each section: 150–300 words, clear claim in the first sentence, 2–3 supporting facts\n  • Avoid rendering key content only via JavaScript — AI crawlers often skip client-rendered text`,
                effort_estimate: 'medium',
                is_automatable: false,
                scope: 'on_site',
            });
            nodes.push({
                action_id: makeActionId('citation_seed'),
                action_type: 'citation_seed',
                priority: 'p1',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Add a TL;DR answer block and definition list to ${gap.entity}`,
                description: 'Direct-answer blocks (40–60 word summaries, numbered steps, definition pairs) are the format AI models most reliably cite.',
                required_entities: [gap.entity],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.45),
                implementation_hint: `Add near the top of each key page:\n  1. A TL;DR block: <p><strong>TL;DR:</strong> [one sentence answer that names "${gap.entity}"]</p>\n  2. A definition: <dl><dt>${gap.entity}</dt><dd>[40–60 word plain-language definition]</dd></dl>\n  3. If the page is a how-to: add numbered steps in <ol> — each step 20–40 words\nAll in static HTML, not JavaScript.`,
                effort_estimate: 'low',
                is_automatable: true,
                scope: 'on_site',
            });
            break;
        }

        case 'link_authority_gap': {
            nodes.push({
                action_id: makeActionId('authority_signal'),
                action_type: 'authority_signal',
                priority: 'p2',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Earn inbound links from domains AI models already cite for ${gap.entity}'s category`,
                description: 'AI models inherit authority signals from the same sources that traditional search engines use. A ${gap.entity} with few inbound links from category-authoritative domains is treated as low-authority.',
                required_entities: [gap.entity],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.6),
                implementation_hint: `Link-building strategy for ${gap.entity}:\n  1. Find 5 articles that already cite your competitors for the category — these are your link targets\n  2. Write a guest post or data study that earns a mention from each\n  3. Add ${gap.entity} to relevant "best of" lists and comparison articles\n  4. Create a resource that authors in your category will link to (original data, free tool, or definitive guide)\nEach earned link from a domain that AI models already cite increases citation probability.`,
                effort_estimate: 'high',
                is_automatable: false,
                scope: 'off_site',
            });
            break;
        }

        case 'freshness_gap': {
            nodes.push({
                action_id: makeActionId('freshness_update'),
                action_type: 'freshness_update',
                priority: 'p2',
                resolves_gap_ids: [gap.gap_id],
                gap_type: gap.gap_type,
                title: `Update content freshness signals on ${gap.entity}`,
                description: 'AI models weight recency. Pages without visible update signals are downranked in citation probability even when content quality is high.',
                required_entities: [gap.entity],
                expected_uplift: Math.ceil(gap.estimated_uplift * 0.5),
                implementation_hint: `Freshness fixes for ${gap.entity}:\n  • Add "dateModified" to schema.org markup: "dateModified": "${new Date().toISOString().slice(0, 10)}"\n  • Add a visible "Last updated: [month year]" line near the top of key pages\n  • Refresh at least 30% of on-page content with current-year data, statistics, or examples\n  • Update the meta description to include a current-year reference if relevant\nSchedule a quarterly content review to keep freshness signals current.`,
                effort_estimate: 'trivial',
                is_automatable: true,
                scope: 'on_site',
            });
            break;
        }
    }

    return nodes;
}

// ── Uplift simulation ────────────────────────────────────────────────────────

/**
 * Simulate expected visibility score after executing actions.
 *
 * Applies diminishing returns: each additional action has 85% of previous
 * action's marginal contribution to avoid overconfident projections.
 */
export function simulateVisibilityUplift(
    baseScore: number,
    actions: ActionNode[],
): { projected_score: number; uplift_breakdown: Array<{ action_id: string; uplift: number }> } {
    const sorted = [...actions].sort((a, b) => b.expected_uplift - a.expected_uplift);
    let score = baseScore;
    let decay = 1.0;
    const breakdown: Array<{ action_id: string; uplift: number }> = [];

    for (const action of sorted) {
        const uplift = Math.round(action.expected_uplift * decay);
        score = Math.min(100, score + uplift);
        breakdown.push({ action_id: action.action_id, uplift });
        decay *= 0.85;
    }

    return { projected_score: score, uplift_breakdown: breakdown };
}

// ── Main export ──────────────────────────────────────────────────────────────

/**
 * compileActionGraph(), convert VisibilityGaps into an ordered ActionGraph.
 *
 * INVARIANT: Every gap produces at least one action.
 * Gaps with zero actions are a compiler violation and will throw.
 */
export function compileActionGraph(
    gapResult: GapDetectionResult,
    baseScore = 0,
): VisibilityActionGraph {
    const allActions: ActionNode[] = [];

    for (const gap of gapResult.gaps) {
        const actions = buildActionsForGap(gap);
        if (actions.length === 0) {
            throw new Error(
                `ACTION_COMPILER_VIOLATION: Gap ${gap.gap_id} (type=${gap.gap_type}) produced zero actions. Every gap must have a remediation path.`,
            );
        }
        allActions.push(...actions);
    }

    // Deduplicate by action_type + gap_type to avoid flooding similar actions
    const seen = new Set<string>();
    const deduped = allActions.filter((a) => {
        const key = `${a.action_type}::${a.gap_type}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });

    // Sort: p0 first, then p1, p2, p3; within priority sort by highest uplift
    const priorityOrder: Record<ActionPriority, number> = { p0: 0, p1: 1, p2: 2, p3: 3 };
    const sorted = deduped.sort((a, b) => {
        const pd = priorityOrder[a.priority] - priorityOrder[b.priority];
        if (pd !== 0) return pd;
        return b.expected_uplift - a.expected_uplift;
    });

    const { projected_score: projectedTop3 } = simulateVisibilityUplift(
        baseScore,
        sorted.slice(0, 3),
    );
    const { projected_score: projectedAll } = simulateVisibilityUplift(baseScore, sorted);
    const automatableCount = sorted.filter((a) => a.is_automatable).length;

    return {
        entity: gapResult.entity,
        domain: gapResult.domain,
        actions: sorted,
        total_action_count: sorted.length,
        automatable_count: automatableCount,
        projected_total_uplift: Math.max(0, projectedAll - baseScore),
        projected_score_after_top3: projectedTop3,
        compiled_at: new Date().toISOString(),
    };
}
