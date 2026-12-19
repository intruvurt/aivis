/**
 * Score Fix code-generation model picker.
 *
 * Alignment and above may pick the model that writes their fixes; each tier
 * sees every choice at or below its own tier. Observer and Starter cannot
 * pick: they always get the default chain (SCOREFIX_CODE_GEN_CHAIN).
 *
 * A picked model runs first. If it fails, the default chain still runs, so a
 * job never fails only because the picked model was unavailable. The model
 * that actually produced the plan is recorded in model_trace.codegen_model.
 *
 * Ids are OpenRouter model ids, checked against openrouter.ai/api/v1/models
 * on 19 Dec 2026.
 */
import { meetsMinimumTier, uiTierFromCanonical } from '@aivis/shared-types/server';
import type { CanonicalTier } from '@aivis/shared-types';

export interface ScoreFixModelChoice {
  /** Stable id the client sends back. Not the vendor model id. */
  id: string;
  label: string;
  /** OpenRouter model id. */
  model: string;
  minTier: CanonicalTier;
}

export const SCOREFIX_MODEL_CHOICES: readonly ScoreFixModelChoice[] = Object.freeze([
  { id: 'claude-haiku-5.5', label: 'Claude Haiku 5.5', model: 'anthropic/claude-haiku-5.5', minTier: 'alignment' },
  { id: 'gemini-3.1-pro', label: 'Gemini 3.1 Pro', model: 'google/gemini-3.1-pro-preview', minTier: 'signal' },
  { id: 'claude-opus-5.5', label: 'Claude Opus 5.5', model: 'anthropic/claude-opus-5.5', minTier: 'agency' },
]);

/** The value meaning "use the default chain". */
export const SCOREFIX_AUTO_MODEL = 'auto';

/** Lowest tier that may pick a model. */
export const SCOREFIX_MODEL_PICKER_MIN_TIER: CanonicalTier = 'alignment';

function canonical(tier: string | null | undefined): CanonicalTier {
  return uiTierFromCanonical((tier || 'observer') as any) as CanonicalTier;
}

export function canPickScoreFixModel(tier: string | null | undefined): boolean {
  return meetsMinimumTier(canonical(tier), SCOREFIX_MODEL_PICKER_MIN_TIER);
}

/** Choices a tier may pick, cheapest tier first. Empty below Alignment. */
export function scoreFixModelChoicesForTier(tier: string | null | undefined): ScoreFixModelChoice[] {
  if (!canPickScoreFixModel(tier)) return [];
  const t = canonical(tier);
  return SCOREFIX_MODEL_CHOICES.filter((c) => meetsMinimumTier(t, c.minTier));
}

export type ScoreFixModelResolution =
  | { ok: true; choice: ScoreFixModelChoice | null }
  | { ok: false; status: 403 | 400; code: string; error: string };

/**
 * Validate a requested choice for a tier. Empty or "auto" means the default
 * chain. A choice above the caller's tier is refused rather than silently
 * downgraded, so the user knows which model ran.
 */
export function resolveScoreFixModelChoice(
  tier: string | null | undefined,
  requested: unknown,
): ScoreFixModelResolution {
  if (requested !== undefined && requested !== null && typeof requested !== 'string') {
    return { ok: false, status: 400, code: 'UNKNOWN_MODEL_CHOICE', error: 'That model is not offered for Score Fix.' };
  }
  const raw = typeof requested === 'string' ? requested.trim() : '';
  if (!raw || raw === SCOREFIX_AUTO_MODEL) return { ok: true, choice: null };

  const choice = SCOREFIX_MODEL_CHOICES.find((c) => c.id === raw);
  if (!choice) {
    return { ok: false, status: 400, code: 'UNKNOWN_MODEL_CHOICE', error: 'That model is not offered for Score Fix.' };
  }
  if (!canPickScoreFixModel(tier)) {
    return {
      ok: false,
      status: 403,
      code: 'MODEL_CHOICE_TIER',
      error: 'Choosing the Score Fix model starts on the Alignment plan.',
    };
  }
  if (!meetsMinimumTier(canonical(tier), choice.minTier)) {
    const name = choice.minTier.charAt(0).toUpperCase() + choice.minTier.slice(1);
    return {
      ok: false,
      status: 403,
      code: 'MODEL_CHOICE_TIER',
      error: `${choice.label} is available on the ${name} plan and above.`,
    };
  }
  return { ok: true, choice };
}

/** Look up a stored choice id when a queued job runs. Unknown ids fall back to the default chain. */
export function scoreFixModelChoiceById(id: string | null | undefined): ScoreFixModelChoice | null {
  if (!id) return null;
  return SCOREFIX_MODEL_CHOICES.find((c) => c.id === id) ?? null;
}
