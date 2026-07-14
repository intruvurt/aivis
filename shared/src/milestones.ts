// Milestone definitions for the AiVIS Cite Ledger gamification layer.
// This file is the canonical runtime source — compiled to shared/dist/milestones.js
// with a milestones.d.ts declaration file so server + client can import it safely.

export const MILESTONES = Object.freeze([
  {
    key: "first_audit",
    label: "First Audit",
    description: "Run your first AI visibility audit",
    icon: "🔍",
    creditReward: 1,
  },
  {
    key: "power_scanner_25",
    label: "Power Scanner",
    description: "Complete 25 audits",
    icon: "⚡",
    creditReward: 3,
  },
  {
    key: "century_club_100",
    label: "Century Club",
    description: "Complete 100 audits",
    icon: "🏆",
    creditReward: 5,
  },
  {
    key: "score_improver_10",
    label: "Score Improver",
    description: "Improve a site score by 10+ points",
    icon: "📈",
    creditReward: 2,
  },
  {
    key: "citation_hunter_10",
    label: "Citation Hunter",
    description: "Run 10 citation tests",
    icon: "📝",
    creditReward: 2,
  },
  {
    key: "competitor_watcher_3",
    label: "Competitor Watcher",
    description: "Track 3 competitors",
    icon: "🥊",
    creditReward: 2,
  },
  {
    key: "streak_7_days",
    label: "7-Day Streak",
    description: "Use the platform 7 consecutive days",
    icon: "🔥",
    creditReward: 3,
  },
  {
    key: "referral_star_3",
    label: "Referral Star",
    description: "Successfully refer 3 users",
    icon: "⭐",
    creditReward: 5,
  },
] as const);

export type Milestone = (typeof MILESTONES)[number];

export default MILESTONES;
