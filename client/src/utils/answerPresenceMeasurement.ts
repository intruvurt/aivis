import type { AnalysisResponse } from '@aivis/shared-types';

type AnswerPresence = NonNullable<AnalysisResponse['answer_presence']>;

/**
 * Returns the answer-presence block only when its probes actually measured
 * something. When every AI probe failed (provider outage, blocked host), the
 * server marks the block `not_measured` and its scores are 0 by construction;
 * showing them would present an outage as a negative finding.
 */
export function measuredAnswerPresence(
  result: Pick<AnalysisResponse, 'answer_presence'>
): AnswerPresence | undefined {
  const ap = result.answer_presence;
  if (!ap) return undefined;
  if (ap.measurement_status === 'not_measured') return undefined;
  return ap;
}

export function answerPresenceNotMeasured(
  result: Pick<AnalysisResponse, 'answer_presence'>
): boolean {
  return result.answer_presence?.measurement_status === 'not_measured';
}
