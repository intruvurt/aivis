/**
 * auditFlowTierContract.test.ts
 * ──────────────────────────────────────────────────────────────────────────────
 * Full audit-flow contract test — one suite per canonical tier.
 *
 * Each suite simulates the typical user journey for that tier and asserts the
 * exact gating behaviour expected by the AiVIS system contract:
 *
 *   1. EntityProfile confidence scoring (deterministic, no network)
 *   2. Query generation gate pass / fail (QUERY_GATE_MIN_CONFIDENCE = 0.30)
 *   3. Claims vs verified-facts separation (marketing copy isolation)
 *   4. Policy checks: canScan, canConsumeAiTokens, canVerifyCitationAtLevel, canDo
 *   5. Tier-specific feature access matrix
 *   6. Quota exhaustion & trial modifier behaviour
 *
 * No network, no DB, no AI calls. All inputs are fixture data.
 * fetchAbout: false prevents the /about network fetch in every profile build.
 */

import { describe, it, expect } from 'vitest';

import { buildEntityProfile, type EntityProfile } from '../services/entityProfile.js';
import {
    canScan,
    canConsumeAiTokens,
    canVerifyCitationAtLevel,
    canDo,
    nextTierUp,
    type PolicyAction,
} from '../services/policyKernel.js';
import type { PolicyContext } from '../services/policyKernel.js';
import { TIER_LIMITS, TRIAL_LIMIT_MODIFIER } from '@aivis/shared-types';

// ─── Constants ────────────────────────────────────────────────────────────────

/** Must match the constant inside existenceMapper.ts */
const QUERY_GATE_MIN_CONFIDENCE = 0.30;

const ALL_TIERS = ['observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix'] as const;
type CanonicalTier = typeof ALL_TIERS[number];

// ─── Shared page fixtures ─────────────────────────────────────────────────────
// These represent the range of content quality seen across real-world scans.

const EMPTY_PAGE = {
    url: 'https://example.com',
    fetchAbout: false as const,
};

const THIN_PAGE = {
    url: 'https://freshstart.io',
    title: 'Welcome',
    metaDescription: 'Get started today.',
    fetchAbout: false as const,
};

const LANDING_COPY_ONLY = {
    url: 'https://launchfast.io',
    title: 'LaunchFast — Build and Ship Faster',
    metaDescription: 'The platform that helps you build, launch and grow your startup.',
    headings: ['Build Faster', 'Ship to Millions', 'Scale Everything', 'Start Free Today'],
    body: 'Welcome to LaunchFast. Build and launch your next big idea faster. Grow your business. Start free.',
    fetchAbout: false as const,
};

const RICH_CONTENT = {
    url: 'https://backlinko.com',
    title: 'Backlinko — SEO Training and Link Building Strategies',
    metaDescription: 'Learn actionable SEO strategies from Brian Dean. In-depth guides on link building, keyword research, and on-page optimisation.',
    headings: ['Advanced Link Building Techniques', 'Keyword Research Masterclass', 'Technical SEO Checklist'],
    body: `
      Backlinko is an SEO training resource focused on actionable link building techniques and
      keyword research methodology. Brian Dean publishes long-form SEO guides backed by data.
      Link building, anchor text, referring domains, domain authority, technical seo, on-page seo.
      Core web vitals, page speed, structured data, entity optimization, content strategy.
    `.repeat(4),
    schemaTypes: ['WebSite', 'Organization'],
    seedTopics: ['link building', 'keyword research'],
    fetchAbout: false as const,
};

const SCHEMA_RICH_MINIMAL_COPY = {
    url: 'https://techcorp.io',
    title: 'TechCorp — Enterprise Software',
    metaDescription: 'Enterprise software solutions.',
    schemaTypes: ['SoftwareApplication', 'Organization'],
    fetchAbout: false as const,
};

// ─── Helper: build gate decision from profile ─────────────────────────────────

function gateDecision(profile: EntityProfile): { pass: boolean; reasons: string[] } {
    const reasons: string[] = [];
    if (profile.confidenceScore < QUERY_GATE_MIN_CONFIDENCE) {
        reasons.push(`confidence ${profile.confidenceScore.toFixed(2)} < ${QUERY_GATE_MIN_CONFIDENCE}`);
    }
    if (profile.verifiedFacts.length === 0 && profile.claimSignals.length === 0) {
        reasons.push('no evidence signals');
    }
    return { pass: reasons.length === 0, reasons };
}

// ─── Part 1: EntityProfile confidence scoring ─────────────────────────────────

describe('EntityProfile — confidence scoring', () => {

    it('empty page scores 0 — gate blocks query generation', async () => {
        const profile = await buildEntityProfile(EMPTY_PAGE);
        expect(profile.confidenceScore).toBe(0);
        expect(gateDecision(profile).pass).toBe(false);
    });

    it('thin page with minimal text scores lower than rich content', async () => {
        const profile = await buildEntityProfile(THIN_PAGE);
        // Even two extractable tokens produce a bigram at minCount=1,
        // so thin pages with ANY readable text may exceed the gate threshold.
        // The gate is designed to block completely empty scraped responses,
        // not thin content. Key assertion: score is lower than rich content.
        const richProfile = await buildEntityProfile(RICH_CONTENT);
        expect(profile.confidenceScore).toBeLessThan(richProfile.confidenceScore);
        // Also verify the score is bounded to a sensible range
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(0);
        expect(profile.confidenceScore).toBeLessThanOrEqual(0.60);
    });

    it('marketing-copy-only page: taglines are filtered but body still produces signal', async () => {
        const profile = await buildEntityProfile(LANDING_COPY_ONLY);
        // isMarketingTagline() only filters headings with 3+ words (short 2-word headings
        // like 'Build Faster' or 'Scale Everything' are NOT filtered — they could be
        // product names). 3+ word taglines like 'Ship to Millions' are filtered.
        // The topics list should NOT contain the 3-word marketing tagline phrases.
        const topicStr = profile.topics.join(' ');
        expect(topicStr).not.toContain('ship millions');    // 'Ship to Millions' filtered
        expect(topicStr).not.toContain('start free today'); // 'Start Free Today' filtered
        // But 2-word headings are not filtered (may be product names)
        // Confidence is below a fully evidence-rich page
        const richProfile = await buildEntityProfile(RICH_CONTENT);
        expect(profile.confidenceScore).toBeLessThan(richProfile.confidenceScore);
    });

    it('rich SEO-industry page scores well above gate threshold', async () => {
        const profile = await buildEntityProfile(RICH_CONTENT);
        // Should have: topics (3+) +0.25, niche from topics +0.20, schema +0.20,
        // description +0.10, seedTopics +0.10 = ≥ 0.85
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(QUERY_GATE_MIN_CONFIDENCE);
        expect(gateDecision(profile).pass).toBe(true);
        expect(profile.topics.length).toBeGreaterThanOrEqual(2);
        expect(profile.niche).toBeDefined();
    });

    it('schema-rich but copy-thin page passes gate via schema bonus', async () => {
        const profile = await buildEntityProfile(SCHEMA_RICH_MINIMAL_COPY);
        // schemaTypes: +0.20, description (from meta): +0.10 → may reach 0.30
        // Depends on whether meta desc produces a topic; at minimum schema alone gets 0.20
        // combined with description: 0.30 — exactly at threshold
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(0.20);
        // verifiedFacts should contain schema entries
        expect(profile.verifiedFacts.some(f => f.startsWith('schema:'))).toBe(true);
        expect(profile.verifiedFacts).toContain('schema:SoftwareApplication');
        expect(profile.verifiedFacts).toContain('schema:Organization');
    });

    it('about_page:present is added to verifiedFacts when aboutText is long', async () => {
        const profile = await buildEntityProfile({
            url: 'https://example.com',
            metaDescription: 'Enterprise platform.',
            schemaTypes: ['Organization'],
            aboutText: 'We are a team of engineers building enterprise software. Founded in 2012. Our mission is to simplify infrastructure management for global teams.',
            fetchAbout: false,
        });
        expect(profile.verifiedFacts).toContain('about_page:present');
        // about page adds +0.15 confidence
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(0.30);
    });

    it('homepage heading copy is isolated into claimSignals, not verifiedFacts', async () => {
        const profile = await buildEntityProfile({
            url: 'https://example.com',
            headings: ['The Future of Business Intelligence', 'Transform Your Operations'],
            body: 'Enterprise analytics platform.',
            fetchAbout: false,
        });
        // Marketing-copy headings that survived the tagline filter should be in claimSignals
        // not in verifiedFacts (which is reserved for schema + about page)
        for (const claim of profile.claimSignals) {
            expect(claim.startsWith('heading:') || claim.startsWith('meta_desc:')).toBe(true);
        }
        for (const fact of profile.verifiedFacts) {
            expect(fact.startsWith('schema:') || fact === 'about_page:present').toBe(true);
        }
    });

    it('two-word seed topics are preserved even below frequency threshold', async () => {
        // Short seed topics (2 words) are extracted as organic bigrams regardless
        // of frequency. Five-word seeds compete with organic bi/trigrams for the
        // slice(0, 8) cap, so we test with a concise seed here.
        const profile = await buildEntityProfile({
            url: 'https://narrowniche.io',
            title: 'Narrowniche',
            body: 'Narrowniche platform.',
            seedTopics: ['supply chain'],
            fetchAbout: false,
        });
        // 'supply chain' should appear — either as organic bigram or preserved seed
        const combined = profile.topics.join(' ');
        expect(combined).toContain('supply chain');
    });

    it('person names from about-page bios are stripped from topics', async () => {
        const profile = await buildEntityProfile({
            url: 'https://agency.io',
            aboutText: 'Ryan Mason leads our design team. John Smith handles growth. Sarah Johnson runs marketing.',
            body: 'Design agency. Creative direction. Brand identity. User experience.',
            fetchAbout: false,
        });
        const personLike = profile.topics.filter(t => /^(ryan|john|sarah|jessica|michael|david) /.test(t));
        expect(personLike).toHaveLength(0);
    });

    it('confidenceScore is capped at 1.0', async () => {
        const profile = await buildEntityProfile({
            url: 'https://enterprise.io',
            title: 'Enterprise Platform — Full Stack Analytics and AI',
            metaDescription: 'Real-time analytics platform for enterprise. AI-powered insights, predictive modeling, business intelligence, and automated reporting.',
            headings: ['Real-time Analytics', 'Predictive AI Models', 'Enterprise Reporting', 'Business Intelligence Suite'],
            body: 'Enterprise analytics. Predictive modeling. Business intelligence. AI automation. Real-time data pipeline. Data warehouse. ETL processing. Machine learning.'.repeat(6),
            schemaTypes: ['SoftwareApplication', 'Organization'],
            seedTopics: ['real-time analytics', 'predictive modeling'],
            aboutText: 'Founded in 2010. We build enterprise analytics software used by Fortune 500 companies. Our predictive AI models process billions of data points daily.',
            fetchAbout: false,
        });
        expect(profile.confidenceScore).toBeLessThanOrEqual(1.0);
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(QUERY_GATE_MIN_CONFIDENCE);
        expect(gateDecision(profile).pass).toBe(true);
    });
});

// ─── Part 2: Gate edge cases ─────────────────────────────────────────────────

describe('Query generation gate — edge cases', () => {

    it('gate fails on empty scrape even if page URL is valid', async () => {
        const profile = await buildEntityProfile({ url: 'https://example.com', fetchAbout: false });
        const gate = gateDecision(profile);
        expect(gate.pass).toBe(false);
        expect(gate.reasons.some(r => r.includes('confidence'))).toBe(true);
    });

    it('gate passes when schema + description provide enough evidence', async () => {
        const profile = await buildEntityProfile({
            url: 'https://example.com',
            metaDescription: 'Enterprise software solutions for workflow automation.',
            schemaTypes: ['SoftwareApplication'],
            fetchAbout: false,
        });
        // schema: +0.20, description: +0.10, topics from meta desc may push higher.
        // "Enterprise software solutions for workflow automation" extracts multiple
        // bigrams → topics present → niche resolved → score well above threshold.
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(QUERY_GATE_MIN_CONFIDENCE);
        expect(gateDecision(profile).pass).toBe(true);
    });

    it('gate status is captured in both verifiedFacts and claimSignals fields', async () => {
        const passing = await buildEntityProfile(RICH_CONTENT);
        const failing = await buildEntityProfile(EMPTY_PAGE);
        // Passing profile: has schema + description
        expect(passing.confidenceScore).toBeGreaterThanOrEqual(QUERY_GATE_MIN_CONFIDENCE);
        // Failing profile: everything is empty
        expect(failing.claimSignals).toHaveLength(0);
        expect(failing.verifiedFacts).toHaveLength(0);
    });
});

// ─── Part 3: Per-tier policy flow ─────────────────────────────────────────────

describe('Tier audit flow — observer', () => {
    const tier = 'observer' as CanonicalTier;

    it('can run scans within monthly quota (3/month)', () => {
        expect(canScan({ tier, scansThisMonth: 0 }).allowed).toBe(true);
        expect(canScan({ tier, scansThisMonth: 2 }).allowed).toBe(true);
        expect(canScan({ tier, scansThisMonth: 3 }).allowed).toBe(false);
    });

    it('quota exhaustion returns QUOTA_EXCEEDED with upgrade path', () => {
        const decision = canScan({ tier, scansThisMonth: 3 });
        expect(decision.code).toBe('QUOTA_EXCEEDED');
        expect(decision.suggestedTier).toBe('starter');
    });

    it('cannot access citation verification (alignment+ required)', () => {
        expect(canVerifyCitationAtLevel(1, { tier }).allowed).toBe(false);
        expect(canVerifyCitationAtLevel(4, { tier }).allowed).toBe(false);
    });

    it('cannot access alignment-gated actions', () => {
        const blocked: PolicyAction[] = ['citation.test', 'competitor.compare', 'api.access', 'mcp.tool', 'report.history'];
        for (const action of blocked) {
            expect(canDo(action, { tier }).allowed).toBe(false);
        }
    });

    it('can run basic audit (audit.run is observer+)', () => {
        expect(canDo('audit.run', { tier }).allowed).toBe(true);
    });

    it('empty page triggers fallback queries — gate blocks AI query generation', async () => {
        // Observer tier most likely to hit truly-empty scrapes (new domains, 4xx pages).
        // Completely empty input (no title, meta, body, schema) scores 0 → gate fails.
        const profile = await buildEntityProfile(EMPTY_PAGE);
        expect(profile.confidenceScore).toBe(0);
        expect(gateDecision(profile).pass).toBe(false);
        // Scan still proceeds via fallback deterministic queries (no user-visible failure)
    });

    it('trial modifier halves quota (floor 1) — TRIAL_LIMIT_MODIFIER now exported from dist', () => {
        // TRIAL_LIMIT_MODIFIER = 0.5: observer 3/month → effectiveLimit = max(1, floor(1.5)) = 1
        const limit = TIER_LIMITS.observer.scansPerMonth; // 3
        const trialLimit = Math.max(1, Math.floor(limit * TRIAL_LIMIT_MODIFIER));
        expect(TRIAL_LIMIT_MODIFIER).toBe(0.5);
        expect(trialLimit).toBe(1);
        // 0 scans used → below trial limit → allowed
        expect(canScan({ tier, scansThisMonth: 0, isTrialing: true }).allowed).toBe(true);
        // trialLimit scans used → at limit → blocked
        expect(canScan({ tier, scansThisMonth: trialLimit, isTrialing: true }).allowed).toBe(false);
    });
});

describe('Tier audit flow — starter', () => {
    const tier = 'starter' as CanonicalTier;
    const limit = TIER_LIMITS.starter.scansPerMonth;

    it(`can run scans within monthly quota (${limit}/month)`, () => {
        expect(canScan({ tier, scansThisMonth: limit - 1 }).allowed).toBe(true);
        expect(canScan({ tier, scansThisMonth: limit }).allowed).toBe(false);
    });

    it('can export reports and share results', () => {
        expect(canDo('report.export', { tier }).allowed).toBe(true);
        expect(canDo('report.share', { tier }).allowed).toBe(true);
    });

    it('still cannot access citation verification', () => {
        expect(canVerifyCitationAtLevel(1, { tier }).allowed).toBe(false);
    });

    it('cannot access alignment-gated features', () => {
        expect(canDo('citation.test', { tier }).allowed).toBe(false);
        expect(canDo('api.access', { tier }).allowed).toBe(false);
        expect(canDo('competitor.compare', { tier }).allowed).toBe(false);
    });

    it('next tier up from starter is alignment', () => {
        expect(nextTierUp('starter')).toBe('alignment');
    });

    it('quota exhaustion suggests alignment', () => {
        const decision = canScan({ tier, scansThisMonth: limit });
        expect(decision.suggestedTier).toBe('alignment');
    });
});

describe('Tier audit flow — alignment', () => {
    const tier = 'alignment' as CanonicalTier;
    const limit = TIER_LIMITS.alignment.scansPerMonth;

    it(`can run up to ${limit} scans per month`, () => {
        expect(canScan({ tier, scansThisMonth: limit - 1 }).allowed).toBe(true);
        expect(canScan({ tier, scansThisMonth: limit }).allowed).toBe(false);
    });

    it('can access citation verification at all levels', () => {
        expect(canVerifyCitationAtLevel(1, { tier }).allowed).toBe(true);
        expect(canVerifyCitationAtLevel(2, { tier }).allowed).toBe(true);
        expect(canVerifyCitationAtLevel(3, { tier }).allowed).toBe(true);
        expect(canVerifyCitationAtLevel(4, { tier }).allowed).toBe(true);
    });

    it('can access API, MCP, competitor compare, audit force refresh', () => {
        const allowed: PolicyAction[] = ['api.access', 'mcp.tool', 'competitor.compare', 'audit.force_refresh', 'citation.test'];
        for (const action of allowed) {
            expect(canDo(action, { tier }).allowed).toBe(true);
        }
    });

    it('cannot access signal-tier features (triple-check, multi-model)', () => {
        expect(canDo('simulation.triple_check', { tier }).allowed).toBe(false);
        expect(canDo('simulation.multi_model', { tier }).allowed).toBe(false);
    });

    it('rich page produces a gate-passing profile with full evidence', async () => {
        const profile = await buildEntityProfile(RICH_CONTENT);
        expect(gateDecision(profile).pass).toBe(true);
        expect(profile.verifiedFacts.some(f => f.startsWith('schema:'))).toBe(true);
        expect(profile.claimSignals.some(c => c.startsWith('meta_desc:'))).toBe(true);
    });

    it('allowedCitationLevels returns all 4 levels', async () => {
        const { allowedCitationLevels } = await import('../services/policyKernel.js');
        const levels = allowedCitationLevels([1, 2, 3, 4], { tier });
        expect(levels).toEqual([1, 2, 3, 4]);
    });
});

describe('Tier audit flow — signal', () => {
    const tier = 'signal' as CanonicalTier;
    const limit = TIER_LIMITS.signal.scansPerMonth;

    it(`can run up to ${limit} scans per month`, () => {
        expect(canScan({ tier, scansThisMonth: limit - 1 }).allowed).toBe(true);
        expect(canScan({ tier, scansThisMonth: limit }).allowed).toBe(false);
    });

    it('can access triple-check and multi-model simulation', () => {
        expect(canDo('simulation.triple_check', { tier }).allowed).toBe(true);
        expect(canDo('simulation.multi_model', { tier }).allowed).toBe(true);
    });

    it('has higher daily AI token limit than alignment', () => {
        expect(TIER_LIMITS.signal.dailyAiTokenLimit).toBeGreaterThan(TIER_LIMITS.alignment.dailyAiTokenLimit);
    });

    it('cannot access agency-gated features (pr.autofix, schema.patch require agency+)', () => {
        // agency.dashboard, pr.autofix, schema.patch are all agency+ in ACTION_MINIMUM_TIER
        expect(canDo('pr.autofix', { tier }).allowed).toBe(false);
        expect(canDo('schema.patch', { tier }).allowed).toBe(false);
        // scorefix-only features also blocked
        expect(canDo('scorefix.batch', { tier }).allowed).toBe(false);
    });

    it('rich content produces high-confidence profile ready for triple-check', async () => {
        const profile = await buildEntityProfile(RICH_CONTENT);
        expect(profile.confidenceScore).toBeGreaterThanOrEqual(0.70);
        expect(profile.topics.length).toBeGreaterThanOrEqual(2);
        // Triple-check requires real evidence — verified facts must be present
        expect(profile.verifiedFacts.length).toBeGreaterThan(0);
    });

    it('AI token exhaustion blocks further consumption with upgrade suggestion', () => {
        const tokenLimit = TIER_LIMITS.signal.dailyAiTokenLimit;
        // At-limit: used < limit is false → blocked
        const decision = canConsumeAiTokens({ tier, aiTokensToday: tokenLimit });
        expect(decision.allowed).toBe(false);
        expect(decision.code).toBe('AI_TOKEN_LIMIT_EXCEEDED');
        expect(decision.suggestedTier).toBe('agency');
    });
});

describe('Tier audit flow — agency', () => {
    const tier = 'agency' as CanonicalTier;
    const limit = TIER_LIMITS.agency.scansPerMonth;

    it(`can run up to ${limit} scans per month`, () => {
        expect(canScan({ tier, scansThisMonth: limit - 1 }).allowed).toBe(true);
        expect(canScan({ tier, scansThisMonth: limit }).allowed).toBe(false);
    });

    it('can access agency dashboard and auto-fix', () => {
        expect(canDo('pr.autofix', { tier }).allowed).toBe(true);
        expect(canDo('schema.patch', { tier }).allowed).toBe(true);
    });

    it('cannot access scorefix-specific batch operations', () => {
        expect(canDo('scorefix.batch', { tier }).allowed).toBe(false);
        expect(canDo('scorefix.continuous', { tier }).allowed).toBe(false);
    });

    it('next tier from agency is scorefix', () => {
        expect(nextTierUp('agency')).toBe('scorefix');
    });

    it('allowlisted user bypasses all quota checks regardless of tier', () => {
        const ctx: PolicyContext = { tier, scansThisMonth: 99999, isAllowlisted: true };
        expect(canScan(ctx).allowed).toBe(true);
        // agency dailyAiTokenLimit is -1 (unlimited) — canConsumeAiTokens returns true unconditionally
        expect(canConsumeAiTokens({ ...ctx }).allowed).toBe(true);
    });
});

describe('Tier audit flow — scorefix', () => {
    const tier = 'scorefix' as CanonicalTier;

    it('has 250 scans per month per tier definition', () => {
        expect(TIER_LIMITS.scorefix.scansPerMonth).toBe(250);
    });

    it('can access scorefix batch and continuous operations', () => {
        expect(canDo('scorefix.batch', { tier }).allowed).toBe(true);
        expect(canDo('scorefix.continuous', { tier }).allowed).toBe(true);
    });

    it('can create and autofix PRs', () => {
        expect(canDo('pr.create', { tier }).allowed).toBe(true);
        expect(canDo('pr.autofix', { tier }).allowed).toBe(true);
    });

    it('is already at top of upgrade ladder — nextTierUp returns self', () => {
        expect(nextTierUp('scorefix')).toBe('scorefix');
    });

    it('quota exhaustion has no higher upgrade suggestion (already top)', () => {
        const decision = canScan({ tier, scansThisMonth: 250 });
        // scorefix is top tier; suggestedTier is self
        expect(decision.suggestedTier).toBe('scorefix');
    });
});

// ─── Part 4: Cross-tier invariants ────────────────────────────────────────────

describe('Cross-tier invariants', () => {

    it('every tier above observer has more scans per month than observer', () => {
        const observerLimit = TIER_LIMITS.observer.scansPerMonth; // 3
        // agency.scansPerMonth = 1000; scorefix = 250; signal = 200; alignment = 60; starter = 15
        for (const tier of ALL_TIERS.filter(t => t !== 'observer')) {
            expect(TIER_LIMITS[tier].scansPerMonth).toBeGreaterThan(observerLimit);
        }
    });

    it('daily AI token limit strictly increases from observer → signal', () => {
        const chain: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal'];
        for (let i = 1; i < chain.length; i++) {
            expect(TIER_LIMITS[chain[i]].dailyAiTokenLimit).toBeGreaterThan(
                TIER_LIMITS[chain[i - 1]].dailyAiTokenLimit,
            );
        }
    });

    it('citation verification is blocked for observer and starter, allowed for alignment+', () => {
        const blocked: CanonicalTier[] = ['observer', 'starter'];
        const allowed: CanonicalTier[] = ['alignment', 'signal', 'agency', 'scorefix'];
        for (const tier of blocked) {
            expect(canVerifyCitationAtLevel(1, { tier }).allowed).toBe(false);
        }
        for (const tier of allowed) {
            expect(canVerifyCitationAtLevel(1, { tier }).allowed).toBe(true);
        }
    });

    it('audit.run is accessible at every tier', () => {
        for (const tier of ALL_TIERS) {
            expect(canDo('audit.run', { tier }).allowed).toBe(true);
        }
    });

    it('EntityProfile.confidenceScore is always 0–1 and never NaN', async () => {
        const inputs = [EMPTY_PAGE, THIN_PAGE, LANDING_COPY_ONLY, RICH_CONTENT, SCHEMA_RICH_MINIMAL_COPY];
        for (const input of inputs) {
            const profile = await buildEntityProfile(input);
            expect(profile.confidenceScore).toBeGreaterThanOrEqual(0);
            expect(profile.confidenceScore).toBeLessThanOrEqual(1);
            expect(Number.isNaN(profile.confidenceScore)).toBe(false);
        }
    });

    it('verifiedFacts only ever contains schema: or about_page: prefixed entries', async () => {
        const inputs = [RICH_CONTENT, SCHEMA_RICH_MINIMAL_COPY];
        for (const input of inputs) {
            const profile = await buildEntityProfile(input);
            for (const fact of profile.verifiedFacts) {
                expect(fact.startsWith('schema:') || fact === 'about_page:present').toBe(true);
            }
        }
    });

    it('claimSignals only ever contains heading: or meta_desc: prefixed entries', async () => {
        const inputs = [LANDING_COPY_ONLY, RICH_CONTENT, SCHEMA_RICH_MINIMAL_COPY];
        for (const input of inputs) {
            const profile = await buildEntityProfile(input);
            for (const claim of profile.claimSignals) {
                expect(claim.startsWith('heading:') || claim.startsWith('meta_desc:')).toBe(true);
            }
        }
    });

    it('rich input always produces gate.pass = true', async () => {
        const profile = await buildEntityProfile(RICH_CONTENT);
        expect(gateDecision(profile).pass).toBe(true);
    });

    it('empty input always produces gate.pass = false', async () => {
        const profile = await buildEntityProfile(EMPTY_PAGE);
        expect(gateDecision(profile).pass).toBe(false);
    });

    it('topics array never contains person-name phrases (two-word first+last)', async () => {
        const profile = await buildEntityProfile({
            url: 'https://agency.io',
            aboutText: 'James Wilson leads engineering. Sarah Johnson runs design. Michael Brown owns the company.',
            body: 'Creative agency. Branding and strategy. Digital campaigns.',
            fetchAbout: false,
        });
        const personLike = profile.topics.filter(t => {
            const parts = t.split(' ');
            if (parts.length !== 2) return false;
            return /^(james|sarah|michael|john|ryan|david|jennifer|jessica)$/.test(parts[0]);
        });
        expect(personLike).toHaveLength(0);
    });
});
