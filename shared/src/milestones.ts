// Milestone definitions for the AiVIS Cite Ledger visibility engine.
// TypeScript companion to milestones.js — provides type declarations for the
// `export * from './milestones.js'` import in index.ts.
//
// Keep milestones.js in sync with the runtime values here.

export const MILESTONES = [
    {
        id: "first_audit",
        title: "First Audit",
        description: "Complete your first AiVIS visibility audit.",
    },
    {
        id: "first_citation",
        title: "First Citation",
        description: "Record your first AI citation event.",
    },
    {
        id: "power_scanner_25",
        title: "Power Scanner",
        description: "Complete 25 AI visibility audits.",
    },
    {
        id: "century_club_100",
        title: "Century Club",
        description: "Complete 100 AI visibility audits.",
    },
    {
        id: "score_improver_10",
        title: "Score Improver",
        description: "Improve a site visibility score by 10 or more points.",
    },
    {
        id: "citation_hunter_10",
        title: "Citation Hunter",
        description: "Run 10 citation verification tests.",
    },
    {
        id: "competitor_watcher_3",
        title: "Competitor Watcher",
        description: "Track 3 competitor domains.",
    },
    {
        id: "streak_7_days",
        title: "7-Day Streak",
        description: "Use AiVIS on 7 consecutive days.",
    },
    {
        id: "referral_star_3",
        title: "Referral Star",
        description: "Successfully refer 3 users to AiVIS.",
    },
] as const;

export type Milestone = (typeof MILESTONES)[number];
export type MilestoneId = Milestone["id"];

export default MILESTONES;
