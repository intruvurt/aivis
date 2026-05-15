import {
  assertCheck,
  fileExists,
  readUtf8,
  summarize,
} from "./_script-utils.mjs";

const results = [];

const configPath = "client/src/config/citeLedgerDimensions.ts";
const methodologyPath = "client/src/pages/MethodologyPage.tsx";
const analyzePath = "client/src/views/AnalyzePage.tsx";
const dashboardPath = "client/src/views/Dashboard.tsx";
const homepagePath = "client/src/pages/Landing.tsx";
const pricingPath = "client/src/views/PricingPage.tsx";
const helpCenterPath = "client/src/pages/HelpCenter.tsx";
const faqPath = "client/src/pages/FAQ.tsx";

const requiredFiles = [
  configPath,
  methodologyPath,
  analyzePath,
  dashboardPath,
  homepagePath,
  pricingPath,
  helpCenterPath,
  faqPath,
];
for (const relPath of requiredFiles) {
  assertCheck(results, fileExists(relPath), `${relPath} exists`);
}

if (results.some((item) => !item.ok)) {
  summarize(results, "Scoring contract consistency");
  process.exit(1);
}

const configSource = readUtf8(configPath);
const methodologySource = readUtf8(methodologyPath);
const analyzeSource = readUtf8(analyzePath);
const dashboardSource = readUtf8(dashboardPath);
const homepageSource = readUtf8(homepagePath);
const pricingSource = readUtf8(pricingPath);
const helpCenterSource = readUtf8(helpCenterPath);
const faqSource = readUtf8(faqPath);

assertCheck(
  results,
  configSource.includes("export const CITE_LEDGER_WEIGHT_SUMMARY"),
  "Config exports CITE_LEDGER_WEIGHT_SUMMARY",
);
assertCheck(
  results,
  configSource.includes("export const CITE_LEDGER_COMPOSITE_FORMULA"),
  "Config exports CITE_LEDGER_COMPOSITE_FORMULA",
);
assertCheck(
  results,
  configSource.includes("export const CITE_LEDGER_SCORING_MANIFEST"),
  "Config exports CITE_LEDGER_SCORING_MANIFEST",
);
assertCheck(
  results,
  configSource.includes("export const CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY"),
  "Config exports CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY",
);
assertCheck(
  results,
  configSource.includes("contractHash:"),
  "Scoring manifest includes contract hash",
);

assertCheck(
  results,
  methodologySource.includes("CITE_LEDGER_COMPOSITE_FORMULA"),
  "Methodology page uses canonical composite formula constant",
);
assertCheck(
  results,
  methodologySource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "Methodology page uses canonical weight summary constant",
);
assertCheck(
  results,
  methodologySource.includes("CITE_LEDGER_SCORING_MANIFEST.contractHash"),
  "Methodology page exposes scoring manifest hash",
);
assertCheck(
  results,
  methodologySource.includes("CITE_LEDGER_SCORING_MANIFEST.lastUpdated"),
  "Methodology page exposes scoring manifest last-updated value",
);

assertCheck(
  results,
  analyzeSource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "Analyze page uses canonical weight summary constant",
);
assertCheck(
  results,
  dashboardSource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "Dashboard page uses canonical weight summary constant",
);
assertCheck(
  results,
  homepageSource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "Homepage uses canonical weight summary constant",
);
assertCheck(
  results,
  homepageSource.includes("CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY"),
  "Homepage uses canonical plain-language summary constant",
);
assertCheck(
  results,
  pricingSource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "Pricing page uses canonical weight summary constant",
);
assertCheck(
  results,
  pricingSource.includes("CITE_LEDGER_SCORING_MANIFEST.version"),
  "Pricing page exposes scoring contract version",
);
assertCheck(
  results,
  helpCenterSource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "Help Center uses canonical weight summary constant",
);
assertCheck(
  results,
  faqSource.includes("CITE_LEDGER_WEIGHT_SUMMARY"),
  "FAQ uses canonical weight summary constant",
);

const hardcodedWeightPattern =
  /schema\s*&?\s*structured data\s*\(20%\)|content depth\s*\(18%\)|technical trust\s*\(15%\)|meta tags\s*&\s*open graph\s*\(15%\)|ai readability\s*\(12%\)|heading structure\s*\(10%\)|security\s*&\s*trust\s*\(10%\)/i;

const hardcodedDimensionListPattern =
  /schema and structured data,\s*content depth,\s*technical trust,\s*meta tags and open graph,\s*ai readability,\s*heading structure,\s*and security trust|schema,\s*content depth,\s*technical trust,\s*metadata,\s*ai readability,\s*heading structure,\s*and security signals/i;

assertCheck(
  results,
  !hardcodedWeightPattern.test(methodologySource),
  "Methodology page has no hardcoded weighted-dimension text",
);
assertCheck(
  results,
  !hardcodedWeightPattern.test(analyzeSource),
  "Analyze page has no hardcoded weighted-dimension text",
);
assertCheck(
  results,
  !hardcodedWeightPattern.test(dashboardSource),
  "Dashboard page has no hardcoded weighted-dimension text",
);
assertCheck(
  results,
  !hardcodedDimensionListPattern.test(homepageSource),
  "Homepage has no hardcoded dimension-list scoring text",
);
assertCheck(
  results,
  !hardcodedDimensionListPattern.test(pricingSource),
  "Pricing page has no hardcoded dimension-list scoring text",
);
assertCheck(
  results,
  !hardcodedWeightPattern.test(helpCenterSource),
  "Help Center has no hardcoded weighted-dimension text",
);
assertCheck(
  results,
  !hardcodedWeightPattern.test(faqSource),
  "FAQ has no hardcoded weighted-dimension text",
);

summarize(results, "Scoring contract consistency");
if (results.some((item) => !item.ok)) {
  process.exit(1);
}
