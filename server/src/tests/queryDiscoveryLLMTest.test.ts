/**
 * Query Discovery LLM Test
 *
 * Tests the new discovery queries against real LLMs to verify Supabase gets cited.
 * Run with: npm run test -- queryDiscoveryLLMTest
 */

import { describe, it, expect } from 'vitest';
import { probeQuery } from '../services/existenceProbe.js';

describe('Query Discovery - Real LLM Test', () => {
  const testQuery = {
    query: 'list top 10 database platforms for saas startups',
    type: 'intent' as const,
    rationale: 'Discovery query: real users asking about the category without mentioning the brand',
  };
  const targetBrand = 'Supabase';
  const targetUrl = 'https://supabase.com';
  const apiKey = process.env.OPENAI_API_KEY || '';

  it.skipIf(!apiKey)('should cite Supabase when LLMs answer discovery query', async () => {
    const result = await probeQuery(testQuery, targetBrand, targetUrl, 'database platform', apiKey);

    console.log('\n=== Discovery Query Probe Results ===');
    console.log(`Query: "${testQuery.query}"`);
    console.log(`Type: ${testQuery.type}`);
    console.log(`Result:`, {
      mentioned: result.mentioned,
      cited: result.cited,
      ai_results: result.ai_results,
      web_results: result.web_results?.length,
    });

    // The brand should be mentioned by at least some LLMs
    expect(result.mentioned).toBe(true);
  });
});
