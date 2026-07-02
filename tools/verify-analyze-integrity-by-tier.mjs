import { assertCheck, readUtf8, summarize } from "./_script-utils.mjs";

const source = readUtf8("@shared/types");
const results = [];

for (const tier of [
  "observer",
  "starter",
  "alignment",
  "signal",
  "agency",
  "scorefix",
]) {
  assertCheck(
    results,
    new RegExp(`['\"]${tier}['\"]`).test(source),
    `canonical tier present: ${tier}`,
  );
}

assertCheck(
  results,
  /export const TIER_LIMITS/.test(source),
  "TIER_LIMITS exported from @shared/types",
);
assertCheck(
  results,
  /uiTierFromCanonical/.test(source),
  "uiTierFromCanonical contract is present",
);

summarize(results, "Analyze tier integrity smoke");
