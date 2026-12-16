/**
 * Model fallback for attribution when deterministic matching cannot decide.
 *
 * The model answers one question: which brand does this response describe?
 * Its output is accepted only when it is valid JSON, names a known brand, and
 * quotes evidence spans that appear verbatim in the captured response.
 * Confidence alone never establishes verified attribution.
 */
import { createHash } from 'crypto';

export const ATTRIBUTION_PROMPT_VERSION = 'attribution_prompt_v1';

export type ModelAttributionState = 'verified' | 'misattributed' | 'unresolved';

export interface ModelAttributionOutput {
  attribution: ModelAttributionState;
  brand_id: string | null;
  evidence_spans: string[];
  reason: string;
  confidence: number;
}

export interface ModelAttributionResult {
  state: ModelAttributionState;
  brandId: string | null;
  evidenceSpans: string[];
  reason: string;
  confidence: number;
  modelId: string;
  promptVersion: string;
  inputHash: string;
  outputHash: string;
}

export type ModelCaller = (args: { model: string; system: string; prompt: string }) => Promise<string>;

export function buildAttributionPrompt(response: string, knownBrandIds: string[]): { system: string; prompt: string } {
  const system =
    'You identify which brand a captured AI response describes. Answer only with JSON. ' +
    'Use "misattributed" only with affirmative evidence naming another entity. Otherwise use "unresolved".';
  const prompt = JSON.stringify({
    task: 'Which brand or entity does this captured response actually describe?',
    known_brand_ids: knownBrandIds,
    response,
    output_schema: {
      attribution: 'verified | misattributed | unresolved',
      brand_id: 'one of known_brand_ids or null',
      evidence_spans: 'exact substrings copied from response',
      reason: 'short string',
      confidence: 'number 0..1',
    },
  });
  return { system, prompt };
}

function sha(v: string): string {
  return createHash('sha256').update(v, 'utf8').digest('hex');
}

function normalizeForNameCheck(v: string): string {
  return v.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[^a-z0-9]/g, '');
}

/** True when a quoted span is only the brand's id, its domain, or its name with no other text. */
export function isNameOnlySpan(span: string, brandId: string): boolean {
  return normalizeForNameCheck(span) === normalizeForNameCheck(brandId) || normalizeForNameCheck(span).length === 0;
}

/** Strictly validates model output. Anything invalid becomes unresolved. */
export function validateModelOutput(
  raw: string,
  response: string,
  knownBrandIds: string[],
  intendedBrandId: string,
): { valid: boolean; output: ModelAttributionOutput | null; reason: string } {
  let parsed: any;
  try {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return { valid: false, output: null, reason: 'model_output_not_json' };
  }
  const state = parsed?.attribution;
  if (state !== 'verified' && state !== 'misattributed' && state !== 'unresolved') {
    return { valid: false, output: null, reason: 'model_output_bad_state' };
  }
  const spans: string[] = Array.isArray(parsed?.evidence_spans) ? parsed.evidence_spans.map(String) : [];
  const brand: string | null = parsed?.brand_id ?? null;
  const confidence = typeof parsed?.confidence === 'number' ? parsed.confidence : 0;
  const output: ModelAttributionOutput = {
    attribution: state,
    brand_id: brand,
    evidence_spans: spans,
    reason: String(parsed?.reason ?? '').slice(0, 300),
    confidence,
  };

  if (state === 'unresolved') return { valid: true, output, reason: 'model_unresolved' };
  if (!brand || !knownBrandIds.includes(brand)) return { valid: false, output: null, reason: 'model_brand_unknown' };
  if (spans.length === 0 || !spans.every((s) => s.length > 0 && response.includes(s))) {
    return { valid: false, output: null, reason: 'model_evidence_not_verbatim' };
  }
  // A name or id on its own is a mention, never verified attribution. A verified
  // answer must quote at least one span that says more than the brand's id.
  if (state === 'verified' && !spans.some((s) => !isNameOnlySpan(s, brand))) {
    return { valid: false, output: null, reason: 'model_verified_name_only' };
  }
  if (state === 'verified' && brand !== intendedBrandId) {
    return { valid: false, output: null, reason: 'model_verified_other_brand' };
  }
  if (state === 'misattributed' && brand === intendedBrandId) {
    return { valid: false, output: null, reason: 'model_misattributed_intended_brand' };
  }
  return { valid: true, output, reason: 'model_validated' };
}

export async function runModelAttributionCheck(args: {
  response: string;
  intendedBrandId: string;
  knownBrandIds: string[];
  model: string;
  call: ModelCaller;
}): Promise<ModelAttributionResult> {
  const { system, prompt } = buildAttributionPrompt(args.response, args.knownBrandIds);
  const inputHash = sha(system + '\n' + prompt);
  let raw = '';
  try {
    raw = await args.call({ model: args.model, system, prompt });
  } catch {
    return {
      state: 'unresolved', brandId: null, evidenceSpans: [], reason: 'model_error', confidence: 0,
      modelId: args.model, promptVersion: ATTRIBUTION_PROMPT_VERSION, inputHash, outputHash: sha(''),
    };
  }
  const v = validateModelOutput(raw, args.response, args.knownBrandIds, args.intendedBrandId);
  const outputHash = sha(raw);
  if (!v.valid || !v.output) {
    return {
      state: 'unresolved', brandId: null, evidenceSpans: [], reason: v.reason, confidence: 0,
      modelId: args.model, promptVersion: ATTRIBUTION_PROMPT_VERSION, inputHash, outputHash,
    };
  }
  return {
    state: v.output.attribution,
    brandId: v.output.brand_id,
    evidenceSpans: v.output.evidence_spans,
    reason: v.reason,
    confidence: v.output.confidence,
    modelId: args.model,
    promptVersion: ATTRIBUTION_PROMPT_VERSION,
    inputHash,
    outputHash,
  };
}
