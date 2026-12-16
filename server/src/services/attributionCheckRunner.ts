/**
 * Deterministic-first attribution, with the model as fallback. Unresolved by default.
 *
 *   exact match on the intended brand with a source reference  -> verified (deterministic)
 *   exact match on exactly one other known brand               -> misattributed candidate
 *   no source reference, or ambiguous matches                  -> model fallback
 *   no reliable evidence                                       -> model fallback, else unresolved
 *   model failure or invalid output                            -> unresolved
 */
import { matchBrands, MATCHER_VERSION, type BrandProfile } from './brandEntityMatcher.js';
import {
  runModelAttributionCheck,
  type ModelCaller,
} from './attributionModelCheck.js';
import { hashResponse } from './promptAttributionVerdict.js';
import { recordAttributionCheck } from './promptAttributionProducer.js';

export interface AttributionCheckOutcome {
  state: 'verified' | 'misattributed' | 'unresolved';
  method: 'deterministic' | 'model';
  reason: string;
  brandId: string | null;
  evidenceSpans: string[];
  confidence: number | null;
  /** Stored as the check's model version: matcher, model and prompt versions together. */
  methodVersion: string;
  evidenceHash: string;
  rawResponse: string;
}

export async function checkPromptAttribution(args: {
  response: string;
  intendedBrandId: string;
  profiles: BrandProfile[];
  model: string;
  call: ModelCaller;
}): Promise<AttributionCheckOutcome> {
  const { response, intendedBrandId, profiles } = args;
  const knownBrandIds = profiles.map((p) => p.brandId);
  const evidenceHash = hashResponse(response);
  const hits = matchBrands(response, profiles);
  const intended = hits.find((h) => h.brandId === intendedBrandId);
  const others = hits.filter((h) => h.brandId !== intendedBrandId);

  if (intended && intended.sourceRef && others.length === 0) {
    return {
      state: 'verified', method: 'deterministic', reason: 'exact_intended_brand_with_source',
      brandId: intendedBrandId, evidenceSpans: intended.spans, confidence: null,
      methodVersion: `${MATCHER_VERSION}`, evidenceHash, rawResponse: response,
    };
  }
  if (!intended && others.length === 1 && others[0].sourceRef) {
    return {
      state: 'misattributed', method: 'deterministic', reason: 'exact_other_brand_with_source',
      brandId: others[0].brandId, evidenceSpans: others[0].spans, confidence: null,
      methodVersion: `${MATCHER_VERSION}`, evidenceHash, rawResponse: response,
    };
  }

  const model = await runModelAttributionCheck({
    response, intendedBrandId, knownBrandIds, model: args.model, call: args.call,
  });
  return {
    state: model.state,
    method: 'model',
    reason: model.reason,
    brandId: model.brandId,
    evidenceSpans: model.evidenceSpans,
    confidence: model.confidence,
    methodVersion: `${MATCHER_VERSION}|${model.modelId}|${model.promptVersion}`,
    evidenceHash,
    rawResponse: response,
  };
}

/**
 * Run the check for one captured response and record it against its scan query.
 * The producer refuses unbound prompts, uncommitted scans and other tenants' scans,
 * so nothing is recorded for them.
 */
export async function runAndRecordPromptAttribution(args: {
  userId: string;
  scanQueryId: string;
  brandId: string;
  response: string;
  profiles: BrandProfile[];
  model: string;
  call: ModelCaller;
}): Promise<{ checkId: number; outcome: AttributionCheckOutcome }> {
  const outcome = await checkPromptAttribution({
    response: args.response,
    intendedBrandId: args.brandId,
    profiles: args.profiles,
    model: args.model,
    call: args.call,
  });
  const checkId = await recordAttributionCheck(args.userId, {
    scanQueryId: args.scanQueryId,
    brandId: args.brandId,
    attributionStatus: outcome.state,
    evidenceHash: outcome.evidenceHash,
    method: outcome.method === 'deterministic' ? 'deterministic_v1' : 'entity_identification_v1',
    modelVersion: outcome.methodVersion,
    rawResponse: outcome.rawResponse,
    reason: outcome.reason,
  });
  return { checkId, outcome };
}
