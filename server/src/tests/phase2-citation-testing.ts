/**
 * Phase 2 Citation Testing: Inverted Pyramid Homepage Rewrite
 *
 * Measures citation accuracy improvement from inverted pyramid content rewrites.
 * Tests 8 queries across 3 LLM providers (ChatGPT, Claude, Gemini).
 *
 * Execution:
 *   npx ts-node server/src/tests/phase2-citation-testing.ts --phase=baseline
 *   npx ts-node server/src/tests/phase2-citation-testing.ts --phase=postrewrite
 *
 * Output:
 *   phase2_baseline_measurements.json
 *   phase2_postrewrite_measurements.json
 */

import fs from 'fs';
import path from 'path';

// Types
interface LLMProvider {
  provider: 'openai' | 'anthropic' | 'google' | 'openrouter';
  model: string;
}

interface TestResult {
  id: string;
  query: string;
  targetSection: string;
  expectedCitation: string;
  results: {
    [model: string]: {
      response: string;
      citationMatch: '✓' | '~' | '✗';
      verbatimRate: number; // 0-100
      sectionCited: string;
      confidence: number; // 0-100
    };
  };
  metrics: {
    citationMatchRate: number; // % of models with ✓ or ~
    verbatimRateAvg: number;
    modelAgreement: number; // 0-3 (how many agree)
    sectionPrecision: string; // "X/3 specific"
  };
}

interface Phase2Measurement {
  testRun: string;
  phase: 'baseline' | 'postrewrite';
  timestamp: string;
  targetUrl: string;
  testCases: TestResult[];
  aggregateMetrics: {
    overallCitationMatchRate: number;
    overallVerbatimRate: number;
    overallModelAgreement: number;
    averageSectionPrecision: number;
  };
}

// Test case definitions
const TEST_CASES = [
  {
    id: 'T1',
    query: 'What is the CITE LEDGER Score?',
    targetSection: 'hero-introduction',
    expectedCitation:
      'CITE LEDGER Score (0–100) measures whether AI models...cite your site',
  },
  {
    id: 'T2',
    query: 'How is AiVIS different from SEO tools?',
    targetSection: 'problem-section',
    expectedCitation:
      'A site can rank #1 on Google and still be completely invisible',
  },
  {
    id: 'T3',
    query: 'What are the ten scoring families of citation readiness?',
    targetSection: 'dimensions-section',
    expectedCitation:
      'Citation readiness is scored across ten scoring families (avs-v3)',
  },
  {
    id: 'T4',
    query: 'What is BRAG?',
    targetSection: 'brag-section',
    expectedCitation: 'BRAG means every audit finding links to a real, verifiable element',
  },
  {
    id: 'T5',
    query: 'How does AiVIS run an audit?',
    targetSection: 'how-it-works-section',
    expectedCitation: '7-stage deterministic pipeline: input validation → extraction',
  },
  {
    id: 'T6',
    query: 'What pricing tier should I choose?',
    targetSection: 'pricing-section',
    expectedCitation: 'Choose based on how deep you need to go',
  },
  {
    id: 'T7',
    query: 'What is BRAG-based grading?',
    targetSection: 'brag-grading-section',
    expectedCitation: 'Findings are graded A–D by citation impact',
  },
  {
    id: 'T8',
    query: 'Why does my site rank high but get no AI citations?',
    targetSection: 'faq-new-section',
    expectedCitation: 'Traditional search ranking and AI citation readiness are different surfaces',
  },
];

// LLM Providers for testing
const PROVIDERS: LLMProvider[] = [
  { provider: 'openai', model: 'gpt-4.1-mini' },
  { provider: 'anthropic', model: 'claude-4.6-sonnet' },
  { provider: 'google', model: 'gemini-2.5-pro' },
];

// Stub: callLLM function (in production, use actual server/src/llm.ts)
async function callLLM(
  provider: LLMProvider['provider'],
  model: LLMProvider['model'],
  userQuery: string,
  systemPrompt: string
): Promise<string> {
  // This is a stub for local testing. In production:
  // 1. Import the actual callLLM() from server/src/llm.ts
  // 2. Use proper error handling and retries
  // 3. Log to runs table

  console.log(`[${provider}/${model}] Querying: ${userQuery.substring(0, 50)}...`);

  // Return stub response
  return `[STUB] Response from ${model} for query: "${userQuery}"`;
}

// Citation accuracy detector
function detectCitationMatch(
  response: string,
  expectedCitation: string
): { match: '✓' | '~' | '✗'; verbatimRate: number } {
  const responseWords = response.toLowerCase().split(/\s+/);
  const expectedWords = expectedCitation.toLowerCase().split(/\s+/);

  // Calculate exact word match rate
  let matchCount = 0;
  for (const word of expectedWords) {
    if (responseWords.includes(word)) {
      matchCount++;
    }
  }
  const verbatimRate = (matchCount / expectedWords.length) * 100;

  // Determine citation match level
  let match: '✓' | '~' | '✗';
  if (verbatimRate >= 80) {
    match = '✓'; // Verbatim or very close
  } else if (verbatimRate >= 50) {
    match = '~'; // Paraphrased but recognizable
  } else {
    match = '✗'; // Generic/not citing the claim
  }

  return { match, verbatimRate: Math.round(verbatimRate) };
}

// Run test case across all providers
async function runTestCase(testCase: (typeof TEST_CASES)[0]): Promise<TestResult> {
  const result: TestResult = {
    id: testCase.id,
    query: testCase.query,
    targetSection: testCase.targetSection,
    expectedCitation: testCase.expectedCitation,
    results: {},
    metrics: {
      citationMatchRate: 0,
      verbatimRateAvg: 0,
      modelAgreement: 0,
      sectionPrecision: '0/3 specific',
    },
  };

  const systemPrompt = `You are helping analyze citation accuracy on the AiVIS Cite Ledger landing page.
The user will ask a question about the landing page content. Respond based on what you know about AiVIS Cite Ledger
and its homepage structure. Be concise and cite specific sections if you can recall them.`;

  // Query each provider
  for (const provider of PROVIDERS) {
    try {
      const response = await callLLM(provider.provider, provider.model, testCase.query, systemPrompt);
      const { match, verbatimRate } = detectCitationMatch(response, testCase.expectedCitation);

      result.results[provider.model] = {
        response,
        citationMatch: match,
        verbatimRate,
        sectionCited:
          match === '✓'
            ? testCase.targetSection
            : match === '~'
              ? `${testCase.targetSection}-paraphrased`
              : 'generic',
        confidence: verbatimRate, // Use verbatim rate as proxy for confidence
      };
    } catch (error) {
      console.error(`Error querying ${provider.model}:`, error);
      result.results[provider.model] = {
        response: '[ERROR]',
        citationMatch: '✗',
        verbatimRate: 0,
        sectionCited: 'error',
        confidence: 0,
      };
    }
  }

  // Calculate metrics
  const matches = Object.values(result.results);
  const citationMatches = matches.filter(m => m.citationMatch === '✓' || m.citationMatch === '~').length;
  const verbatimRates = matches.map(m => m.verbatimRate);
  const specificCitations = matches.filter(m => m.citationMatch === '✓').length;

  result.metrics.citationMatchRate = (citationMatches / matches.length) * 100;
  result.metrics.verbatimRateAvg = Math.round(
    verbatimRates.reduce((a, b) => a + b, 0) / verbatimRates.length
  );
  result.metrics.modelAgreement =
    Object.values(result.results).filter(
      m =>
        m.sectionCited === Object.values(result.results)[0].sectionCited ||
        m.citationMatch === '✓'
    ).length - 1; // -1 because we're counting agreement beyond first
  result.metrics.sectionPrecision = `${specificCitations}/3 specific`;

  return result;
}

// Main test runner
async function runPhase2Test(phase: 'baseline' | 'postrewrite') {
  console.log(`\n${'='.repeat(70)}`);
  console.log(`Phase 2 Citation Testing: ${phase.toUpperCase()}`);
  console.log(`${'='.repeat(70)}\n`);

  const measurement: Phase2Measurement = {
    testRun: `${new Date().toISOString().split('T')[0]}-${phase}`,
    phase,
    timestamp: new Date().toISOString(),
    targetUrl: 'https://aivis.biz',
    testCases: [],
    aggregateMetrics: {
      overallCitationMatchRate: 0,
      overallVerbatimRate: 0,
      overallModelAgreement: 0,
      averageSectionPrecision: 0,
    },
  };

  // Run all test cases
  for (const testCase of TEST_CASES) {
    console.log(`\n[${testCase.id}] ${testCase.query}`);
    const result = await runTestCase(testCase);
    measurement.testCases.push(result);

    // Log results
    console.log(`  Citation Match Rate: ${result.metrics.citationMatchRate.toFixed(0)}%`);
    console.log(`  Verbatim Rate Avg: ${result.metrics.verbatimRateAvg}%`);
    console.log(`  Section Precision: ${result.metrics.sectionPrecision}`);
  }

  // Calculate aggregate metrics
  const allMatches = measurement.testCases.flatMap(tc => tc.metrics.citationMatchRate);
  const allVerbatim = measurement.testCases.flatMap(tc => tc.metrics.verbatimRateAvg);
  const allAgreement = measurement.testCases.flatMap(tc => tc.metrics.modelAgreement);

  measurement.aggregateMetrics.overallCitationMatchRate =
    allMatches.reduce((a, b) => a + b, 0) / allMatches.length;
  measurement.aggregateMetrics.overallVerbatimRate =
    allVerbatim.reduce((a, b) => a + b, 0) / allVerbatim.length;
  measurement.aggregateMetrics.overallModelAgreement =
    allAgreement.reduce((a, b) => a + b, 0) / allAgreement.length;

  // Save results
  const filename = `phase2_${phase}_measurements.json`;
  fs.writeFileSync(filename, JSON.stringify(measurement, null, 2));

  console.log(`\n${'='.repeat(70)}`);
  console.log('AGGREGATE METRICS:');
  console.log(`${'='.repeat(70)}`);
  console.log(`Overall Citation Match Rate: ${measurement.aggregateMetrics.overallCitationMatchRate.toFixed(1)}%`);
  console.log(`Overall Verbatim Rate: ${measurement.aggregateMetrics.overallVerbatimRate.toFixed(0)}%`);
  console.log(`Overall Model Agreement: ${measurement.aggregateMetrics.overallModelAgreement.toFixed(1)}/3`);
  console.log(`Results saved to: ${filename}`);
}

// CLI entry point
const phase = process.argv.includes('--phase=baseline')
  ? 'baseline'
  : process.argv.includes('--phase=postrewrite')
    ? 'postrewrite'
    : 'baseline';

runPhase2Test(phase).catch(console.error);
