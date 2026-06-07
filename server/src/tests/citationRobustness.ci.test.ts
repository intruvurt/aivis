/**
 * Citation Robustness CI Test
 *
 * Runs on every deploy to measure citation validation strength.
 * Fails the build if detection rate drops below 90%.
 *
 * WIRING:
 *   npm run test:robustness (runs only this test)
 *   npm run test (includes this test as part of full suite)
 *
 * CI INTEGRATION:
 *   Add to github-actions or railway.json:
 *   - run: npm run test:robustness
 *     before: deploy to production
 */

import { describe, it } from 'vitest';
import { assertCitationRobustness } from './adversarialEvaluation.integration.js';

describe('CI: Citation Robustness Audit', () => {
  it('measures citation validation strength (blocks deploy if below 90%)', async () => {
    // This test runs the full adversarial evaluation and fails the build
    // if detection rate drops below MINIMUM_DETECTION_RATE (90%).
    // This is intentional: citation robustness is a blocker for production.

    await assertCitationRobustness();
  });
});
