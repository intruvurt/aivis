import { BRAG_ACRONYM, BRAG_EXPANSION } from '@aivis/shared-types';

export const CANONICAL_MODELS = {
  observerPrimary: 'Gemma 4 31B',
  observerFallback: 'Gemma 4 26B MoE',
  alignmentPrimary: 'GPT-5 Nano',
  signalPrimary: 'Claude Sonnet 4.5',
  signalSecondary: 'Gemini 2.5 Flash Lite',
  signalBackstop: 'Claude Haiku 4.5',
} as const;

export const MARKETING_CLAIMS = {
  methodology:
    `${BRAG_ACRONYM} (${BRAG_EXPANSION}): every score is grounded in scraped, evidence-linked source IDs -- not model opinion. Outputs are independently validated before publication.`,
  modelAllocation:
    `Observer uses free-model routing across a 6-model fallback chain (${CANONICAL_MODELS.observerPrimary} primary -> ${CANONICAL_MODELS.observerFallback} -> Nemotron 3 Super 120B -> MiniMax M2.5 -> Nemotron 3 Nano 30B -> GPT-OSS 120B). Alignment runs on ${CANONICAL_MODELS.alignmentPrimary}. Signal and Score Fix use triple-model weighted score consensus: ${CANONICAL_MODELS.signalPrimary} -> ${CANONICAL_MODELS.signalSecondary} -> ${CANONICAL_MODELS.signalBackstop}.`,
  modelTruthUrl: '/methodology',
  compareRole:
    `Compare is a positioning snapshot for category fit. It shows where a brand ranks relative to AI-cited competitors -- it is not an independent benchmark publication.`,
  homeRole:
    `Home leads with auditable outcomes: what was measured, what the evidence shows, and the clearest next action.`,
  methodologyRole:
    `Methodology is the canonical source of record for all model allocation, retrieval logic, and audit method claims. All other pages defer to it.`,
  observerPublicShare:
    `Observer public share links are view-only snapshots. Implementation details, prompt structures, and evidence IDs are redacted for security.`,
  bragPitch:
    `${BRAG_ACRONYM} means your score isn't a guess -- it's a chain of evidence. Retrieved sources, alignment checks, and a three-model weighted score consensus before any result ships.`,
  differentiator:
    `Most AI visibility tools tell you if your brand appeared. AiVIS Cite Ledger tells you why -- and what to fix, or explore the ScoreFix add-on tier for actionable automated pull requests.`,
} as const;
