/**
 * Query Trust Engine (QTE) — shared types.
 *
 * Every audit query receives three independent scores that gate whether a
 * visibility conclusion is surfaced to the user:
 *
 *   QQS – Query Quality Score    (was the query good enough to produce signal?)
 *   CCS – Coverage Confidence    (was the query SET large and diverse enough?)
 *   SIS – Signal Integrity Score (is each mention genuine, not a false positive?)
 *
 * Final audit confidence:
 *   (QQS_avg × 0.35) + (CCS × 0.35) + (SIS_avg × 0.30)
 *
 * No-drift law: all scoring is pure deterministic math — no LLM calls.
 */
export {};
//# sourceMappingURL=queryTrustTypes.js.map