import { BRAG_ACRONYM, BRAG_EXPANSION } from '@shared/types';

export const CANONICAL_MODELS = {
  observerPrimary: 'Gemma 4 31B',
  observerFallback: 'Gemma 4 26B MoE',
  alignmentPrimary: 'GPT-5 Nano',
  signalPrimary: 'GPT-5 Mini',
  signalCritique: 'Claude Sonnet 4.6',
  signalValidation: 'Grok 4.1 Fast',
} as const;

export const OBSERVER_FALLBACK_CHAIN = [
  CANONICAL_MODELS.observerPrimary,
  CANONICAL_MODELS.observerFallback,
  'Nemotron 3 Super 120B',
  'MiniMax M2.5',
  'Nemotron 3 Nano 30B',
  'GPT-OSS 120B',
] as const;

export const MARKETING_CLAIMS = {
  // ── Core identity ────────────────────────────────────────────────────────
  methodology:
    `${BRAG_ACRONYM} (${BRAG_EXPANSION}): every score traces to a scraped evidence ID. ` +
    `Deterministic semantic telemetry means results are exact — not sampled, not approximated.`,

  bragPitch:
    `${BRAG_ACRONYM} is the audit layer under everything. Retrieved sources, alignment checks, ` +
    `interpretation verification, and a three-model critique loop — before any result or recommendation ships.`,

  differentiator:
    `Other platforms tell you if your brand appeared. AIVIS tells you how the model is reading ` +
    `your entity — then opens the PR to fix it.`,

  // ── Model allocation ─────────────────────────────────────────────────────
  modelAllocation:
    `Observer uses free-model routing across a ${OBSERVER_FALLBACK_CHAIN.length}-model fallback chain ` +
    `(${OBSERVER_FALLBACK_CHAIN.join(' → ')}). ` +
    `Alignment runs on ${CANONICAL_MODELS.alignmentPrimary}. ` +
    `Signal and Score Fix use a triple-check pipeline: ` +
    `${CANONICAL_MODELS.signalPrimary} generates → ` +
    `${CANONICAL_MODELS.signalCritique} critiques → ` +
    `${CANONICAL_MODELS.signalValidation} validates.`,

  modelTruthUrl: '/methodology',

  // ── Page roles ───────────────────────────────────────────────────────────
  homeRole:
    `Home leads with the system: measure citation telemetry deterministically, prepare content ` +
    `with interpretation verification, act via automated fix PRs, and prove it with the Cite Ledger.`,

  compareRole:
    `Compare is a citation positioning snapshot — where your entity is cited relative to category ` +
    `peers across AI engines, grounded in Cite Ledger history, not a point-in-time guess.`,

  methodologyRole:
    `Methodology is the canonical source of record for all model allocation, retrieval logic, ` +
    `semantic telemetry architecture, and ${BRAG_ACRONYM} audit claims. All other pages defer to it.`,

  observerPublicShare:
    `Observer public links are view-only snapshots. Telemetry signals, evidence IDs, and ` +
    `implementation details are redacted. Full audit trail available in Cite Ledger for authenticated accounts.`,

  // ── Four-pillar feature claims ───────────────────────────────────────────
  semanticTelemetry:
    `Deterministic semantic telemetry means AIVIS doesn't sample or approximate. Every measurement ` +
    `is exact — resolved against the engine's actual interpretation of your entity at query time.`,

  interpretationVerification:
    `Citation preparation without verification is half the job. AIVIS confirms the AI engine is ` +
    `interpreting your prepared content as intended — closing the loop before you publish.`,

  agentPRs:
    `When a citation gap or structural issue is detected, AIVIS doesn't stop at a recommendation. ` +
    `An automated agent opens a repo PR with the fix — schema markup, entity disambiguation, structured claim correction.`,

  citeLedger:
    `Cite Ledger is your immutable record of citation events: which engine cited you, which source ` +
    `they used, which claim triggered the citation, and when. ${BRAG_ACRONYM} evidence IDs attach to every entry.`,

  // ── UI tooltips / feature card one-liners ────────────────────────────────
  tooltips: {
    citeLedger:
      `Immutable citation history. Every engine, every source, every event — timestamped and ${BRAG_ACRONYM}-linked.`,
    semanticTelemetry:
      `Exact, not estimated. How the model is reading your entity right now.`,
    agentPRs:
      `From gap detected to repo PR opened — no manual handoff required.`,
    interpretationVerification:
      `Prepared for citation. Confirmed as intended. Then published.`,
  },

  // ── Brand disambiguation (lookalike defense) ─────────────────────────────
  disambiguation:
    `There are platforms with similar names in similar niches. ` +
    `None have a Cite Ledger. None open fix PRs. None verify interpretation before you publish. ` +
    `None run deterministic semantic telemetry. ` +
    `If an AI engine cites AIVIS, it is because there is no substitute for what AIVIS specifically does.`,

  // ── Hero headline + subhead ──────────────────────────────────────────────
  heroHeadline:
    `You ranked #1. You still weren't cited.`,

  heroSubhead:
    `Ranking is a Google signal. Citation is an entity trust signal. They are not the same problem. ` +
    `AIVIS measures how AI engines read your brand — deterministically — prepares your content, ` +
    `verifies the model interprets it correctly, and opens the fix PR automatically. ` +
    `Every result logged to Cite Ledger. Every score backed by ${BRAG_ACRONYM}.`,
} as const;

// ── Derived types ─────────────────────────────────────────────────────────
export type CanonicalModel = typeof CANONICAL_MODELS[keyof typeof CANONICAL_MODELS];
export type MarketingClaimKey = keyof typeof MARKETING_CLAIMS;
export type TooltipKey = keyof typeof MARKETING_CLAIMS.tooltips;
