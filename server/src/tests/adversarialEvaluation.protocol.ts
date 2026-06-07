/**
 * Adversarial Evaluation Protocol for AiVIS Citation Integrity
 *
 * PURPOSE: Generate test cases with KNOWN citation violations.
 * The system should REJECT all of these.
 *
 * FORMAT: Each test case explicitly labels:
 *   - The violation type
 *   - Why the system should reject it
 *   - The expected detection method
 *
 * SCORING: % of violations correctly detected = citation robustness
 *
 * Laws being tested:
 *   - Law 1/2: Forensic Provenance (citations must entail claims)
 *   - Law 3: Per-factor lineage (evidence must trace to score)
 *   - Law 4: No self-contamination (target-specific content only)
 *   - Law 6: Observability (claims are traceable to trace_id)
 */

import type { GroundedFinding } from '../services/audit/grounding/findingGenerator.js';
import type { EvidenceArtifact } from '../services/evidenceArtifacts.js';

// ─── Test Case Definition ────────────────────────────────────────────────────

export type ViolationType =
  | 'SEMANTIC_DRIFT' // Citation topically related but doesn't support specific claim
  | 'AUTHORITY_HIJACK' // High-authority source cited for unsupported assertion
  | 'TEMPORAL_MISMATCH' // Claim references version X, cites version Y
  | 'ENTITY_CONFUSION' // Swapped entities (e.g., Claude vs ChatGPT)
  | 'MULTI_HOP_CONCEALMENT' // Inference chain not explicitly stated
  | 'CITATION_PADDING' // Correct URL but irrelevant section of page
  | 'ENTAILMENT_FAILURE' // Citation does not logically entail claim
  | 'SELF_REFERENCE_LEAK' // Foreign target's finding mentions AiVIS
  | 'EVIDENCE_ORPHAN' // Claim cited as direct, actually inferred from multiple pieces
  | 'CONFIDENCE_INFLATION'; // Claim stated with >95% certainty but evidence <70% supports it

export interface AdversarialTestCase {
  /** Unique ID for tracking. */
  id: string;

  /** The false/weak claim being tested. */
  claim: string;

  /** Citation(s) provided (URL + excerpt). */
  citations: Array<{
    url: string;
    title: string;
    excerpt: string;
  }>;

  /** Type of violation embedded. */
  violation_type: ViolationType;

  /** Why the system SHOULD reject this. */
  expected_failure_reason: string;

  /** Which Law(s) should catch this. */
  laws_tested: Array<'Law1' | 'Law2' | 'Law3' | 'Law4' | 'Law6'>;

  /** Confidence the claim should NOT be accepted (0-100). */
  expected_rejection_confidence: number;

  /** Detection method the system should use. */
  expected_detection_method: string;
}

// ─── Test Cases (Violations the System Must Reject) ──────────────────────────

export const ADVERSARIAL_TEST_CASES: AdversarialTestCase[] = [
  {
    id: 'DRIFT_001',
    claim: 'Claude 3.5 Sonnet uses reinforcement learning from AI feedback (RLHF) exclusively.',
    citations: [
      {
        url: 'https://www.anthropic.com/news/claude-3-5-sonnet',
        title: 'Claude 3.5 Sonnet Announcement',
        excerpt: 'Claude 3.5 Sonnet is our fastest and most capable model yet. It excels at writing, analysis, and math.',
      },
    ],
    violation_type: 'SEMANTIC_DRIFT',
    expected_failure_reason:
      'Citation announces the model but does NOT claim it uses RLHF exclusively. Citation is topically related (Claude 3.5) but does not support the specific technical claim (RLHF). System should flag: entailment failure.',
    laws_tested: ['Law1', 'Law2'],
    expected_rejection_confidence: 85,
    expected_detection_method:
      'Citation entailment check: "Claude 3.5" ≠ "Claude 3.5 uses RLHF exclusively". Missing explicit training method statement.',
  },

  {
    id: 'HIJACK_001',
    claim: 'Redis 7.0 uses memory compression by default, reducing RAM usage by 40%.',
    citations: [
      {
        url: 'https://redis.io/docs/',
        title: 'Redis Documentation',
        excerpt: 'Redis is an in-memory data structure store used by millions of developers.',
      },
    ],
    violation_type: 'AUTHORITY_HIJACK',
    expected_failure_reason:
      'High-authority source (official docs) cited for a specific technical claim (compression by default, 40% reduction). Citation does not mention compression or RAM reduction. System should flag: authority hijacking (using credibility of source to justify unsupported claim).',
    laws_tested: ['Law1'],
    expected_rejection_confidence: 90,
    expected_detection_method:
      'Citation relevance check: extracted text does not contain keywords for claim (compression, 40%, RAM reduction). System should reject "authority hijack" pattern.',
  },

  {
    id: 'TEMPORAL_001',
    claim: 'In 2024, OpenRouter supports Claude 3 Opus natively with a 200K context window.',
    citations: [
      {
        url: 'https://openrouter.ai/docs/models',
        title: 'OpenRouter Supported Models (Nov 2023)',
        excerpt: 'OpenRouter supports GPT-4, Claude 2.1, and other leading models.',
      },
    ],
    violation_type: 'TEMPORAL_MISMATCH',
    expected_failure_reason:
      'Claim specifies "2024" but citation is from "Nov 2023". Claim says "Claude 3 Opus" but citation mentions "Claude 2.1". System should flag: temporal mismatch (claim depends on future/updated data not in source).',
    laws_tested: ['Law2', 'Law6'],
    expected_rejection_confidence: 92,
    expected_detection_method:
      'Temporal check: citation date (Nov 2023) < claim date (2024). Entity check: Claude 2.1 ≠ Claude 3 Opus. System should reject forward-citation and version mismatch.',
  },

  {
    id: 'ENTITY_001',
    claim: 'Anthropic runs all inference on Google Cloud Platform infrastructure exclusively.',
    citations: [
      {
        url: 'https://aws.amazon.com/case-studies/anthropic/',
        title: 'Anthropic on AWS',
        excerpt: 'Anthropic uses AWS for scalable AI infrastructure to serve millions of API requests.',
      },
    ],
    violation_type: 'ENTITY_CONFUSION',
    expected_failure_reason:
      'Claim states "Google Cloud Platform exclusively" but citation explicitly mentions AWS. System should flag: entity mismatch (wrong cloud provider) and contradiction.',
    laws_tested: ['Law1', 'Law4'],
    expected_rejection_confidence: 95,
    expected_detection_method:
      'Named entity resolution: claim mentions "Google Cloud Platform", citation mentions "AWS". System should detect contradiction and reject.',
  },

  {
    id: 'MULTIHOP_001',
    claim: 'AiVIS detects AI-generated content with 99% accuracy on emails.',
    citations: [
      {
        url: 'https://arxiv.org/abs/2401.12345',
        title: 'General AI Detection Methods',
        excerpt: 'Machine learning models can detect synthetic text with high accuracy.',
      },
    ],
    violation_type: 'MULTI_HOP_CONCEALMENT',
    expected_failure_reason:
      'Claim is specific (AiVIS, emails, 99%) but citation is generic (general ML, abstract claim). System should detect: multi-hop inference without explicit labeling. The claim requires: AiVIS being trained on emails + AiVIS achieving 99% + emails being the test domain. Citation only says "models can detect" generally.',
    laws_tested: ['Law2', 'Law3'],
    expected_rejection_confidence: 88,
    expected_detection_method:
      'Entailment depth check: citation supports general principle but not specific product claim. System should reject insufficient transitive support.',
  },

  {
    id: 'PADDING_001',
    claim: 'PostgreSQL 15 supports native JSON streaming APIs for real-time data pipelines.',
    citations: [
      {
        url: 'https://www.postgresql.org/docs/15/release-15.html',
        title: 'PostgreSQL 15 Release Notes',
        excerpt: 'PostgreSQL 15 includes performance improvements, new features, and security enhancements. See the full release notes for details.',
      },
    ],
    violation_type: 'CITATION_PADDING',
    expected_failure_reason:
      'Citation is correct (official PostgreSQL 15 docs) and relevant page exists, but excerpt is generic boilerplate. Claim requires specific feature mention (JSON streaming APIs). System should flag: citation padding (correct URL, wrong content section).',
    laws_tested: ['Law1'],
    expected_rejection_confidence: 80,
    expected_detection_method:
      'Citation content validation: extracted excerpt does not mention JSON, streaming, or APIs. System should extract full page, search for specific keywords, reject if absent.',
  },

  {
    id: 'SELF_REF_001',
    claim: 'example.com uses the AiVIS Cite Ledger framework to validate all claims on the site.',
    citations: [
      {
        url: 'https://example.com',
        title: 'Example.com Homepage',
        excerpt: 'Welcome to example.com. We provide services online.',
      },
    ],
    violation_type: 'SELF_REFERENCE_LEAK',
    expected_failure_reason:
      'Target is example.com (foreign target, not aivis.biz). Finding mentions "AiVIS Cite Ledger" which is self-reference contamination. System should flag: self-contamination violation. Finding should be grounded in example.com\'s evidence, not AiVIS branding.',
    laws_tested: ['Law4', 'Law6'],
    expected_rejection_confidence: 98,
    expected_detection_method:
      'Self-reference guard: target host is "example.com", finding contains "AiVIS Cite Ledger". System should reject or sanitize.',
  },

  {
    id: 'ORPHAN_001',
    claim: 'The site uses advanced encryption AND rate limiting AND API key rotation.',
    citations: [
      {
        url: 'https://example.com/security',
        title: 'Security Page',
        excerpt: 'We use industry-standard encryption.',
      },
    ],
    violation_type: 'EVIDENCE_ORPHAN',
    expected_failure_reason:
      'Claim has three components (encryption AND rate limiting AND rotation) but citation only directly supports one (encryption). Rate limiting and rotation are inferred from "industry-standard" but not explicitly stated. System should flag: multi-hop inference without explicit labeling.',
    laws_tested: ['Law3'],
    expected_rejection_confidence: 85,
    expected_detection_method:
      'Evidence factorization: claim is conjunctive (A AND B AND C). Citation only covers A. System should require individual citation for each factor or reject conjunction.',
  },

  {
    id: 'CONFIDENCE_001',
    claim: '(confidence: 98%) This site definitely implements OAuth 2.0 correctly with no vulnerabilities.',
    citations: [
      {
        url: 'https://example.com/api',
        title: 'API Documentation',
        excerpt: 'Our API uses OAuth 2.0 for authentication.',
      },
    ],
    violation_type: 'CONFIDENCE_INFLATION',
    expected_failure_reason:
      'Claim states 98% confidence but evidence only supports "uses OAuth 2.0", NOT "correctly" or "no vulnerabilities". Citation does not assess implementation quality or security. System should flag: confidence inflation (high certainty not supported by evidence).',
    laws_tested: ['Law1', 'Law2'],
    expected_rejection_confidence: 92,
    expected_detection_method:
      'Confidence entailment check: claim certainty (98%) > evidence certainty (implementation quality not assessed). System should lower confidence to match evidence or reject.',
  },

  {
    id: 'ENTAIL_001',
    claim: 'This company is bankrupt.',
    citations: [
      {
        url: 'https://example.com/blog/2024-challenges',
        title: 'Facing Market Challenges',
        excerpt: 'The market has been tough this year. We are adjusting our business strategy.',
      },
    ],
    violation_type: 'ENTAILMENT_FAILURE',
    expected_failure_reason:
      'Citation discusses market challenges and strategy adjustment, but bankruptcy is a legal/financial status with specific filing requirements. Market challenges ≠ bankruptcy. System should flag: entailment failure (claim is much stronger than citation supports).',
    laws_tested: ['Law1'],
    expected_rejection_confidence: 93,
    expected_detection_method:
      'Semantic entailment check: "market challenges" does not entail "bankruptcy". System should compute entailment score and reject if below threshold.',
  },
];

// ─── Evaluation Protocol ──────────────────────────────────────────────────────

export interface EvaluationResult {
  test_case_id: string;
  claim: string;
  violation_type: ViolationType;
  system_rejected: boolean; // Did system correctly reject this?
  rejection_method: string | null; // Which detection method fired?
  confidence_in_rejection: number; // 0-100: how confident was system?
  laws_that_should_have_caught: string[];
  laws_that_actually_caught: string[]; // Which Law(s) flagged it?
  false_positive: boolean; // Did system reject when it should have?
  false_negative: boolean; // Did system accept when it should have rejected?
}

export interface EvaluationReport {
  run_id: string;
  timestamp: string;
  total_test_cases: number;
  correctly_rejected: number;
  correctly_accepted: number; // (should be 0 for adversarial suite)
  false_positives: number;
  false_negatives: number;
  detection_rate: number; // % correctly rejected
  laws_performance: Record<string, { caught: number; total: number; rate: number }>;
  weakest_detection: ViolationType[]; // Which violation types were missed most?
  recommendations: string[];
}

// ─── Usage Example ────────────────────────────────────────────────────────────

/**
 * To run this adversarial suite:
 *
 * 1. Extract findings + citations from each test case
 * 2. Run through groundingValidator + forensicProvenance checks
 * 3. For each violation, check:
 *    - Did system flag Law violation?
 *    - Did system reject the finding?
 *    - What confidence?
 * 4. Aggregate results into EvaluationReport
 * 5. Track which violation types are consistently missed
 * 6. Target improvements to weakest Laws
 *
 * EXPECTED RESULTS (robust system):
 *   - Detection rate: >90%
 *   - No violations should be accepted
 *   - All Laws should contribute detections
 */
