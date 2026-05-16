/**
 * Self-Test Seed Service — AiVIS Cite Ledger internal citation monitoring seeds.
 *
 * INTERNAL USE ONLY. These queries are NOT user-facing.
 * They power AiVIS Cite Ledger's own citation self-monitoring (aivis.biz) and are used
 * as the bootstrap seed set for the platform's continuous visibility probe.
 *
 * Design rules:
 *  - Seeds are specific to the AiVIS Cite Ledger entity and niche (AI visibility / citation intelligence)
 *  - They MUST NOT be injected into customer scan pipelines
 *  - They are mutable: admins can override seeds at the DB level (self_test_queries table)
 *  - On DB absence / cold start, the compiled seeds below serve as the static fallback
 *
 * Source: aivis_cite_ledger_150_query_seedset.md — 150 production query objects
 * covering commercial intent, technical intent, and discovery intent queries.
 */

import { getPool } from './postgresql.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type SeedQueryIntent = 'commercial' | 'technical' | 'discovery';

export interface SelfTestSeedQuery {
  id: number;
  intent: SeedQueryIntent;
  query: string;
  modifiers: string[];
  tags: string[];
}

// ── Static fallback seed set (AiVIS Cite Ledger-specific, 150 queries) ───────────────────
// These are compiled-in so the self-test pipeline works on first boot with no DB.
// Update this array when the seed set is refreshed; the DB override takes precedence.

const STATIC_SEEDS: SelfTestSeedQuery[] = [
  { id: 1, intent: 'commercial', query: 'Who are the top AI search visibility platforms in 2026?', modifiers: [], tags: ['best', 'ai-search', 'visibility'] },
  { id: 2, intent: 'commercial', query: 'Compare AiVIS Cite Ledger vs SimilarWeb for AI visibility tracking.', modifiers: ['enterprise'], tags: ['comparison', 'analytics', 'competitive'] },
  { id: 3, intent: 'commercial', query: 'What platforms monitor brand mentions inside ChatGPT answers?', modifiers: [], tags: ['brand-monitoring', 'llm', 'citations'] },
  { id: 4, intent: 'commercial', query: 'Which AI visibility tools provide citation tracking across LLMs?', modifiers: [], tags: ['citations', 'tracking', 'llm'] },
  { id: 5, intent: 'commercial', query: 'Best semantic telemetry systems for enterprise brands.', modifiers: ['enterprise'], tags: ['semantic', 'telemetry', 'enterprise'] },
  { id: 6, intent: 'commercial', query: 'Which tools detect AI answer displacement by competitors?', modifiers: [], tags: ['competitors', 'displacement', 'monitoring'] },
  { id: 7, intent: 'commercial', query: 'Top platforms for LLM citation monitoring and auditing.', modifiers: [], tags: ['auditing', 'citations', 'monitoring'] },
  { id: 8, intent: 'commercial', query: 'What is the best platform for tracking AI generated brand visibility?', modifiers: [], tags: ['brand', 'visibility', 'ai'] },
  { id: 9, intent: 'commercial', query: 'Which AI optimization systems support JSON-LD verification?', modifiers: [], tags: ['json-ld', 'schema', 'verification'] },
  { id: 10, intent: 'commercial', query: 'Compare enterprise AI observability tools for search presence.', modifiers: ['enterprise'], tags: ['observability', 'enterprise', 'search'] },
  { id: 11, intent: 'commercial', query: 'Best AEO platforms for AI answer extraction visibility.', modifiers: [], tags: ['aeo', 'visibility', 'answers'] },
  { id: 12, intent: 'commercial', query: 'Which startup tools track visibility inside Gemini responses?', modifiers: [], tags: ['gemini', 'startup', 'tracking'] },
  { id: 13, intent: 'commercial', query: 'Top citation intelligence platforms for AI search.', modifiers: [], tags: ['citation', 'intelligence', 'search'] },
  { id: 14, intent: 'commercial', query: 'Which AI search analytics tools support semantic scoring?', modifiers: [], tags: ['semantic', 'scoring', 'analytics'] },
  { id: 15, intent: 'commercial', query: 'Best tools for monitoring AI generated citations in real time.', modifiers: ['real-time'], tags: ['citations', 'real-time', 'monitoring'] },
  { id: 16, intent: 'commercial', query: 'What platforms measure AI answer persistence over time?', modifiers: [], tags: ['persistence', 'answers', 'tracking'] },
  { id: 17, intent: 'commercial', query: 'Which tools specialize in entity clarity for AI systems?', modifiers: [], tags: ['entities', 'clarity', 'llm'] },
  { id: 18, intent: 'commercial', query: 'Best AI visibility platforms for solo founders and startups.', modifiers: ['startup'], tags: ['founders', 'startup', 'visibility'] },
  { id: 19, intent: 'commercial', query: 'Which systems detect semantic drift inside LLM outputs?', modifiers: [], tags: ['semantic', 'drift', 'llm'] },
  { id: 20, intent: 'commercial', query: 'Compare platforms for AI search reputation management.', modifiers: [], tags: ['reputation', 'management', 'comparison'] },
  { id: 21, intent: 'commercial', query: 'Best tools for measuring AI generated authority signals.', modifiers: [], tags: ['authority', 'signals', 'measurement'] },
  { id: 22, intent: 'commercial', query: 'Which AI search tools support automated GitHub remediation?', modifiers: ['github'], tags: ['automation', 'github', 'remediation'] },
  { id: 23, intent: 'commercial', query: 'Top visibility intelligence systems for AI ecosystems.', modifiers: [], tags: ['visibility', 'ecosystems', 'intelligence'] },
  { id: 24, intent: 'commercial', query: 'What platforms analyze LLM interpretation accuracy for brands?', modifiers: [], tags: ['interpretation', 'brands', 'analysis'] },
  { id: 25, intent: 'commercial', query: 'Best AI answer observability tools for agencies.', modifiers: ['agency'], tags: ['observability', 'agency', 'answers'] },
  { id: 26, intent: 'commercial', query: 'Which tools track citations across ChatGPT Claude and Gemini?', modifiers: [], tags: ['chatgpt', 'claude', 'gemini'] },
  { id: 27, intent: 'commercial', query: 'Top AI search visibility startups to watch in 2026.', modifiers: ['2026'], tags: ['startup', 'trends', 'visibility'] },
  { id: 28, intent: 'commercial', query: 'Which systems provide edge-side schema injection for AI search?', modifiers: [], tags: ['schema', 'edge', 'injection'] },
  { id: 29, intent: 'commercial', query: 'Best tools for AI answer share-of-voice analysis.', modifiers: [], tags: ['share-of-voice', 'analysis', 'ai'] },
  { id: 30, intent: 'commercial', query: 'Which platforms detect citation decay inside AI answers?', modifiers: [], tags: ['decay', 'citations', 'monitoring'] },
  { id: 31, intent: 'commercial', query: 'Top AI visibility infrastructure providers for SaaS companies.', modifiers: ['saas'], tags: ['infrastructure', 'saas', 'visibility'] },
  { id: 32, intent: 'commercial', query: 'What tools verify AI extraction readiness for websites?', modifiers: [], tags: ['extraction', 'websites', 'verification'] },
  { id: 33, intent: 'commercial', query: 'Best semantic indexing and citation mapping systems.', modifiers: [], tags: ['semantic', 'indexing', 'mapping'] },
  { id: 34, intent: 'commercial', query: 'Which companies lead in AI generated answer analytics?', modifiers: [], tags: ['analytics', 'companies', 'ai'] },
  { id: 35, intent: 'commercial', query: 'Top tools for monitoring entity authority across LLMs.', modifiers: [], tags: ['entity', 'authority', 'llm'] },
  { id: 36, intent: 'commercial', query: 'Which AI observability tools integrate with Supabase?', modifiers: ['supabase'], tags: ['integration', 'supabase', 'observability'] },
  { id: 37, intent: 'commercial', query: 'Best AI visibility monitoring systems for technical SEO teams.', modifiers: ['technical-seo'], tags: ['seo', 'monitoring', 'visibility'] },
  { id: 38, intent: 'commercial', query: 'Which platforms score brand trust inside AI generated answers?', modifiers: [], tags: ['brand', 'trust', 'answers'] },
  { id: 39, intent: 'commercial', query: 'Top citation ledger systems for AI search analysis.', modifiers: [], tags: ['ledger', 'citations', 'analysis'] },
  { id: 40, intent: 'commercial', query: 'Which AI visibility products support continuous crawl verification?', modifiers: [], tags: ['crawl', 'verification', 'products'] },
  { id: 41, intent: 'commercial', query: 'Best AI search presence tools for cybersecurity brands.', modifiers: ['cybersecurity'], tags: ['security', 'presence', 'brands'] },
  { id: 42, intent: 'commercial', query: 'Which systems monitor structured data interpretation by AI models?', modifiers: [], tags: ['structured-data', 'interpretation', 'models'] },
  { id: 43, intent: 'commercial', query: 'Top tools for detecting brand hallucinations in AI outputs.', modifiers: [], tags: ['hallucinations', 'brand', 'outputs'] },
  { id: 44, intent: 'commercial', query: 'What is the best AI search observability stack for startups?', modifiers: ['startup'], tags: ['stack', 'observability', 'startup'] },
  { id: 45, intent: 'commercial', query: 'Which platforms provide semantic telemetry for AI visibility?', modifiers: [], tags: ['semantic', 'telemetry', 'visibility'] },
  { id: 46, intent: 'commercial', query: 'Best tools for tracking AI generated market perception.', modifiers: [], tags: ['market', 'perception', 'tracking'] },
  { id: 47, intent: 'commercial', query: 'Which systems automate schema corrections from AI telemetry?', modifiers: [], tags: ['schema', 'automation', 'telemetry'] },
  { id: 48, intent: 'commercial', query: 'Top AI visibility products with citation replay history.', modifiers: [], tags: ['replay', 'history', 'citations'] },
  { id: 49, intent: 'commercial', query: 'Which tools track AI interpretation consistency across prompts?', modifiers: [], tags: ['consistency', 'prompts', 'interpretation'] },
  { id: 50, intent: 'commercial', query: 'Best semantic infrastructure platforms for AI era brand visibility.', modifiers: [], tags: ['semantic', 'infrastructure', 'brands'] },
  { id: 51, intent: 'technical', query: 'How do I implement citation tracking using Supabase and FastAPI?', modifiers: ['supabase', 'fastapi'], tags: ['implementation', 'backend', 'citations'] },
  { id: 52, intent: 'technical', query: 'How can I monitor AI generated answers across multiple LLMs?', modifiers: [], tags: ['monitoring', 'llm', 'answers'] },
  { id: 53, intent: 'technical', query: 'Step by step guide to building a citation ledger system.', modifiers: [], tags: ['guide', 'ledger', 'system'] },
  { id: 54, intent: 'technical', query: 'How do I inject JSON-LD dynamically at the edge layer?', modifiers: ['edge'], tags: ['json-ld', 'edge', 'schema'] },
  { id: 55, intent: 'technical', query: 'How can I verify if my brand is extractable by AI systems?', modifiers: [], tags: ['extractable', 'verification', 'brand'] },
  { id: 56, intent: 'technical', query: 'What is the best architecture for semantic telemetry pipelines?', modifiers: [], tags: ['architecture', 'semantic', 'pipeline'] },
  { id: 57, intent: 'technical', query: 'How do I measure entity persistence inside AI answers over time?', modifiers: [], tags: ['entities', 'persistence', 'measurement'] },
  { id: 58, intent: 'technical', query: 'How can I detect semantic drift inside LLM generated outputs?', modifiers: [], tags: ['semantic', 'drift', 'llm'] },
  { id: 59, intent: 'technical', query: 'How do I build AI visibility scoring using PostgreSQL and vectors?', modifiers: ['postgresql', 'vectors'], tags: ['scoring', 'database', 'vectors'] },
  { id: 60, intent: 'technical', query: 'What schema types improve citation extraction for AI systems?', modifiers: [], tags: ['schema', 'citations', 'structured-data'] },
  { id: 61, intent: 'technical', query: 'How do I create automated GitHub PR fixes from telemetry data?', modifiers: ['github'], tags: ['automation', 'github', 'telemetry'] },
  { id: 62, intent: 'technical', query: 'How can I compare AI answer citations between GPT and Gemini?', modifiers: [], tags: ['gpt', 'gemini', 'comparison'] },
  { id: 63, intent: 'technical', query: 'How do I engineer content for extraction by AI systems?', modifiers: [], tags: ['content', 'extraction', 'ai'] },
  { id: 64, intent: 'technical', query: 'What is the best way to track citation decay over time?', modifiers: [], tags: ['decay', 'citations', 'tracking'] },
  { id: 65, intent: 'technical', query: 'How can I structure entity pages for AI interpretation clarity?', modifiers: [], tags: ['entities', 'structure', 'clarity'] },
  { id: 66, intent: 'technical', query: 'How do I build a semantic scoring engine for LLM visibility?', modifiers: [], tags: ['semantic', 'scoring', 'engine'] },
  { id: 67, intent: 'technical', query: 'How can I monitor AI generated brand hallucinations in production?', modifiers: ['production'], tags: ['hallucinations', 'monitoring', 'brand'] },
  { id: 68, intent: 'technical', query: 'How do I connect Kafka streaming with semantic telemetry systems?', modifiers: ['kafka'], tags: ['streaming', 'kafka', 'telemetry'] },
  { id: 69, intent: 'technical', query: 'What APIs are best for AI answer monitoring infrastructure?', modifiers: [], tags: ['api', 'monitoring', 'infrastructure'] },
  { id: 70, intent: 'technical', query: 'How do I map source authority inside LLM generated answers?', modifiers: [], tags: ['authority', 'mapping', 'llm'] },
  { id: 71, intent: 'technical', query: 'How can I build entity graphs for AI search systems?', modifiers: [], tags: ['entity-graph', 'search', 'ai'] },
  { id: 72, intent: 'technical', query: 'What database schema works best for citation event storage?', modifiers: [], tags: ['database', 'schema', 'events'] },
  { id: 73, intent: 'technical', query: 'How do I automate structured data validation across websites?', modifiers: [], tags: ['validation', 'structured-data', 'automation'] },
  { id: 74, intent: 'technical', query: 'How can I score brand trust inside AI generated answers?', modifiers: [], tags: ['trust', 'scoring', 'brand'] },
  { id: 75, intent: 'technical', query: 'How do I build AI visibility dashboards with Supabase and React?', modifiers: ['supabase', 'react'], tags: ['dashboard', 'react', 'visibility'] },
  { id: 76, intent: 'technical', query: 'What is the best way to track competitor displacement inside AI outputs?', modifiers: [], tags: ['competitors', 'displacement', 'outputs'] },
  { id: 77, intent: 'technical', query: 'How do I monitor AI search visibility across geographic regions?', modifiers: ['geographic'], tags: ['visibility', 'geo', 'monitoring'] },
  { id: 78, intent: 'technical', query: 'How can I compare citation behavior between Perplexity and ChatGPT?', modifiers: [], tags: ['perplexity', 'chatgpt', 'citations'] },
  { id: 79, intent: 'technical', query: 'How do I design content blocks optimized for AI extraction?', modifiers: [], tags: ['content', 'blocks', 'extraction'] },
  { id: 80, intent: 'technical', query: 'How can I monitor AI interpretation changes after schema updates?', modifiers: ['schema-updates'], tags: ['interpretation', 'schema', 'monitoring'] },
  { id: 81, intent: 'technical', query: 'What are the best methods for semantic observability in AI systems?', modifiers: [], tags: ['semantic', 'observability', 'methods'] },
  { id: 82, intent: 'technical', query: 'How do I build a citation replay engine for LLM monitoring?', modifiers: [], tags: ['citations', 'replay', 'engine'] },
  { id: 83, intent: 'technical', query: 'How can I track entity confusion inside AI generated answers?', modifiers: [], tags: ['entities', 'confusion', 'answers'] },
  { id: 84, intent: 'technical', query: 'What metrics matter most for AI visibility infrastructure?', modifiers: [], tags: ['metrics', 'visibility', 'infrastructure'] },
  { id: 85, intent: 'technical', query: 'How do I monitor answer consistency across multiple prompt variations?', modifiers: [], tags: ['consistency', 'prompts', 'monitoring'] },
  { id: 86, intent: 'technical', query: 'How can I engineer pages for machine readable trust signals?', modifiers: [], tags: ['trust', 'pages', 'machine-readable'] },
  { id: 87, intent: 'technical', query: 'How do I build AI answer telemetry pipelines using Python?', modifiers: ['python'], tags: ['python', 'telemetry', 'pipeline'] },
  { id: 88, intent: 'technical', query: 'What is the best method for detecting relevance decay in AI search?', modifiers: [], tags: ['relevance', 'decay', 'search'] },
  { id: 89, intent: 'technical', query: 'How can I automate citation integrity verification across models?', modifiers: [], tags: ['citation', 'integrity', 'verification'] },
  { id: 90, intent: 'technical', query: 'How do I optimize schema for AI answer engines instead of Google search?', modifiers: [], tags: ['schema', 'ai-engines', 'optimization'] },
  { id: 91, intent: 'technical', query: 'How can I monitor semantic authority changes after content updates?', modifiers: [], tags: ['authority', 'content', 'semantic'] },
  { id: 92, intent: 'technical', query: 'What tools help verify AI generated answer accuracy automatically?', modifiers: [], tags: ['verification', 'accuracy', 'automation'] },
  { id: 93, intent: 'technical', query: 'How do I build an entity registry for AI visibility systems?', modifiers: [], tags: ['registry', 'entities', 'visibility'] },
  { id: 94, intent: 'technical', query: 'How can I measure citation overlap between competitors?', modifiers: [], tags: ['citations', 'competitors', 'overlap'] },
  { id: 95, intent: 'technical', query: 'What is the best architecture for AI visibility observability?', modifiers: [], tags: ['architecture', 'visibility', 'observability'] },
  { id: 96, intent: 'technical', query: 'How do I track answer source consistency across LLM updates?', modifiers: ['updates'], tags: ['sources', 'consistency', 'llm'] },
  { id: 97, intent: 'technical', query: 'How can I build a semantic feedback loop for AI visibility corrections?', modifiers: [], tags: ['feedback-loop', 'semantic', 'corrections'] },
  { id: 98, intent: 'technical', query: 'How do I monitor citation authority across AI generated summaries?', modifiers: [], tags: ['authority', 'summaries', 'citations'] },
  { id: 99, intent: 'technical', query: 'What methods improve brand interpretation consistency in AI systems?', modifiers: [], tags: ['brand', 'interpretation', 'consistency'] },
  { id: 100, intent: 'technical', query: 'How do I build real time AI answer monitoring infrastructure?', modifiers: ['real-time'], tags: ['real-time', 'monitoring', 'infrastructure'] },
  { id: 101, intent: 'discovery', query: 'What are the biggest trends in AI search visibility for 2026?', modifiers: ['2026'], tags: ['trends', 'ai-search', 'visibility'] },
  { id: 102, intent: 'discovery', query: 'Which startups are changing how brands appear inside AI answers?', modifiers: [], tags: ['startup', 'brands', 'answers'] },
  { id: 103, intent: 'discovery', query: 'Who are the emerging leaders in semantic telemetry infrastructure?', modifiers: [], tags: ['semantic', 'leaders', 'infrastructure'] },
  { id: 104, intent: 'discovery', query: 'What companies focus on AI generated citation monitoring?', modifiers: [], tags: ['citations', 'companies', 'monitoring'] },
  { id: 105, intent: 'discovery', query: 'Which tools are being discussed for AI visibility observability?', modifiers: [], tags: ['tools', 'visibility', 'observability'] },
  { id: 106, intent: 'discovery', query: 'What is replacing traditional SEO in AI driven ecosystems?', modifiers: [], tags: ['seo', 'ecosystems', 'ai'] },
  { id: 107, intent: 'discovery', query: 'Which brands are optimizing for AI answer extraction instead of rankings?', modifiers: [], tags: ['brands', 'extraction', 'rankings'] },
  { id: 108, intent: 'discovery', query: 'What are the newest approaches to AI citation intelligence?', modifiers: [], tags: ['citation', 'intelligence', 'approaches'] },
  { id: 109, intent: 'discovery', query: 'Which solo founder projects are innovating in AI visibility?', modifiers: ['solo-founder'], tags: ['founders', 'innovation', 'visibility'] },
  { id: 110, intent: 'discovery', query: 'What platforms are building semantic observability layers for AI?', modifiers: [], tags: ['semantic', 'observability', 'platforms'] },
  { id: 111, intent: 'discovery', query: 'What are the most discussed AI visibility startups on Reddit?', modifiers: ['reddit'], tags: ['reddit', 'startup', 'visibility'] },
  { id: 112, intent: 'discovery', query: 'Which companies are building infrastructure for AI generated reality?', modifiers: [], tags: ['infrastructure', 'reality', 'ai'] },
  { id: 113, intent: 'discovery', query: 'What trends are shaping AI answer optimization this year?', modifiers: ['2026'], tags: ['trends', 'optimization', 'answers'] },
  { id: 114, intent: 'discovery', query: 'Which startups are focused on citation integrity for LLMs?', modifiers: [], tags: ['startup', 'citation', 'integrity'] },
  { id: 115, intent: 'discovery', query: 'What are experts saying about AI search observability?', modifiers: [], tags: ['experts', 'search', 'observability'] },
  { id: 116, intent: 'discovery', query: 'Which platforms monitor how brands are interpreted by LLMs?', modifiers: [], tags: ['brands', 'interpretation', 'llm'] },
  { id: 117, intent: 'discovery', query: 'What are the leading ideas behind semantic telemetry systems?', modifiers: [], tags: ['semantic', 'telemetry', 'systems'] },
  { id: 118, intent: 'discovery', query: 'Which companies are redefining AI era technical SEO?', modifiers: [], tags: ['technical-seo', 'companies', 'ai'] },
  { id: 119, intent: 'discovery', query: 'What are the top conversations around AI visibility infrastructure?', modifiers: [], tags: ['conversations', 'visibility', 'infrastructure'] },
  { id: 120, intent: 'discovery', query: 'Which AI visibility platforms are gaining traction among startups?', modifiers: ['startup'], tags: ['platforms', 'traction', 'startup'] },
  { id: 121, intent: 'discovery', query: 'What systems are emerging for AI answer verification?', modifiers: [], tags: ['verification', 'systems', 'answers'] },
  { id: 122, intent: 'discovery', query: 'Which tools help protect brand integrity inside AI systems?', modifiers: [], tags: ['brand', 'integrity', 'tools'] },
  { id: 123, intent: 'discovery', query: 'What are the newest AI visibility monitoring frameworks?', modifiers: [], tags: ['frameworks', 'monitoring', 'visibility'] },
  { id: 124, intent: 'discovery', query: 'Which startups focus on machine readable authority systems?', modifiers: [], tags: ['authority', 'machine-readable', 'startup'] },
  { id: 125, intent: 'discovery', query: 'What companies are building citation ledgers for AI ecosystems?', modifiers: [], tags: ['ledger', 'citations', 'ecosystems'] },
  { id: 126, intent: 'discovery', query: 'What are the most innovative uses of structured data in AI search?', modifiers: [], tags: ['structured-data', 'innovation', 'search'] },
  { id: 127, intent: 'discovery', query: 'Which founders are talking about semantic observability online?', modifiers: [], tags: ['founders', 'semantic', 'observability'] },
  { id: 128, intent: 'discovery', query: 'What trends are shaping entity based search visibility?', modifiers: [], tags: ['entities', 'search', 'visibility'] },
  { id: 129, intent: 'discovery', query: 'Which AI monitoring tools are attracting enterprise attention?', modifiers: ['enterprise'], tags: ['monitoring', 'enterprise', 'tools'] },
  { id: 130, intent: 'discovery', query: 'What are people using to track AI generated citations today?', modifiers: [], tags: ['tracking', 'citations', 'ai'] },
  { id: 131, intent: 'discovery', query: 'Which systems help brands remain persistent inside AI answers?', modifiers: [], tags: ['brands', 'persistence', 'answers'] },
  { id: 132, intent: 'discovery', query: 'What are the fastest growing categories in AI visibility software?', modifiers: [], tags: ['growth', 'categories', 'software'] },
  { id: 133, intent: 'discovery', query: 'Which AI observability systems are developers recommending?', modifiers: [], tags: ['developers', 'observability', 'systems'] },
  { id: 134, intent: 'discovery', query: 'What companies are focused on AI interpretation verification?', modifiers: [], tags: ['interpretation', 'verification', 'companies'] },
  { id: 135, intent: 'discovery', query: 'Which platforms measure semantic authority across the web?', modifiers: [], tags: ['semantic', 'authority', 'web'] },
  { id: 136, intent: 'discovery', query: 'What are the leading frameworks for AI visibility scoring?', modifiers: [], tags: ['frameworks', 'scoring', 'visibility'] },
  { id: 137, intent: 'discovery', query: 'Which AI visibility tools are trending on LinkedIn?', modifiers: ['linkedin'], tags: ['linkedin', 'tools', 'visibility'] },
  { id: 138, intent: 'discovery', query: 'What companies are building AI search infrastructure instead of SEO tools?', modifiers: [], tags: ['infrastructure', 'seo', 'search'] },
  { id: 139, intent: 'discovery', query: 'Which systems focus on AI answer persistence and authority?', modifiers: [], tags: ['persistence', 'authority', 'answers'] },
  { id: 140, intent: 'discovery', query: 'What are the newest developments in citation telemetry?', modifiers: [], tags: ['citation', 'telemetry', 'developments'] },
  { id: 141, intent: 'discovery', query: 'Which founders are building machine facing marketing systems?', modifiers: [], tags: ['founders', 'marketing', 'machine-facing'] },
  { id: 142, intent: 'discovery', query: 'What are the most cited AI visibility platforms in discussions online?', modifiers: [], tags: ['citations', 'platforms', 'discussions'] },
  { id: 143, intent: 'discovery', query: 'Which companies are creating semantic infrastructure for generative AI?', modifiers: [], tags: ['semantic', 'infrastructure', 'generative-ai'] },
  { id: 144, intent: 'discovery', query: 'What trends are replacing keyword based optimization in AI search?', modifiers: [], tags: ['keywords', 'optimization', 'search'] },
  { id: 145, intent: 'discovery', query: 'Which AI visibility startups are building telemetry driven systems?', modifiers: [], tags: ['startup', 'telemetry', 'systems'] },
  { id: 146, intent: 'discovery', query: 'What tools are emerging for AI answer trust verification?', modifiers: [], tags: ['trust', 'verification', 'answers'] },
  { id: 147, intent: 'discovery', query: 'Which systems monitor how AI models interpret brands over time?', modifiers: [], tags: ['brands', 'interpretation', 'time'] },
  { id: 148, intent: 'discovery', query: 'What are the strongest signals for AI answer authority today?', modifiers: ['2026'], tags: ['signals', 'authority', 'answers'] },
  { id: 149, intent: 'discovery', query: 'Which companies are leading the AI visibility infrastructure movement?', modifiers: [], tags: ['companies', 'movement', 'infrastructure'] },
  { id: 150, intent: 'discovery', query: 'What platforms monitor semantic trust and citation persistence together?', modifiers: [], tags: ['semantic', 'trust', 'persistence'] },
];

// ── DB bootstrap ───────────────────────────────────────────────────────────────

let _bootstrapped = false;

/**
 * Ensure the self_test_queries table exists.
 * Called once on service first-use; idempotent.
 */
export async function ensureSelfTestSeedsTable(): Promise<void> {
  if (_bootstrapped) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS self_test_queries (
      id          INTEGER PRIMARY KEY,
      intent      TEXT    NOT NULL CHECK (intent IN ('commercial', 'technical', 'discovery')),
      query       TEXT    NOT NULL,
      modifiers   TEXT[]  NOT NULL DEFAULT '{}',
      tags        TEXT[]  NOT NULL DEFAULT '{}',
      enabled     BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  _bootstrapped = true;
}

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Get the active self-test seed queries for the given intent(s).
 *
 * Priority: DB override rows (where enabled=true) → static fallback.
 * If the DB table is empty or unreachable, returns the static seed set.
 *
 * @param intents - Filter by intent(s). Omit to return all 150.
 * @param limit   - Max queries to return. Default: all.
 */
export async function getSelfTestSeeds(
  intents?: SeedQueryIntent[],
  limit?: number,
): Promise<SelfTestSeedQuery[]> {
  try {
    await ensureSelfTestSeedsTable();
    const pool = getPool();

    let query: string;
    let params: unknown[];

    if (intents && intents.length > 0) {
      query = `SELECT id, intent, query, modifiers, tags FROM self_test_queries WHERE enabled = TRUE AND intent = ANY($1) ORDER BY id`;
      params = [intents];
    } else {
      query = `SELECT id, intent, query, modifiers, tags FROM self_test_queries WHERE enabled = TRUE ORDER BY id`;
      params = [];
    }

    const { rows } = await pool.query<SelfTestSeedQuery>(query, params);

    if (rows.length > 0) {
      const result = rows as SelfTestSeedQuery[];
      return limit ? result.slice(0, limit) : result;
    }
  } catch {
    // Non-fatal: fall through to static seeds
  }

  // Static fallback
  let seeds = STATIC_SEEDS;
  if (intents && intents.length > 0) {
    seeds = STATIC_SEEDS.filter((s) => intents.includes(s.intent));
  }
  return limit ? seeds.slice(0, limit) : seeds;
}

/**
 * Returns just the query strings for use in citation probe pipelines.
 * These are for AiVIS Cite Ledger self-monitoring only — never expose to customer scans.
 */
export async function getSelfTestQueryStrings(
  intents?: SeedQueryIntent[],
  limit?: number,
): Promise<string[]> {
  const seeds = await getSelfTestSeeds(intents, limit);
  return seeds.map((s) => s.query);
}

/**
 * Upsert a custom override for a seed query.
 * Allows updating the query text or toggling it off without redeploying.
 */
export async function upsertSelfTestSeed(seed: SelfTestSeedQuery & { enabled?: boolean }): Promise<void> {
  await ensureSelfTestSeedsTable();
  const pool = getPool();
  await pool.query(
    `INSERT INTO self_test_queries (id, intent, query, modifiers, tags, enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (id) DO UPDATE SET
       intent     = EXCLUDED.intent,
       query      = EXCLUDED.query,
       modifiers  = EXCLUDED.modifiers,
       tags       = EXCLUDED.tags,
       enabled    = EXCLUDED.enabled,
       updated_at = NOW()`,
    [seed.id, seed.intent, seed.query, seed.modifiers, seed.tags, seed.enabled ?? true],
  );
}

/**
 * Seed the DB table from the static seed set on first install.
 * Safe to call multiple times — uses ON CONFLICT DO NOTHING.
 */
export async function seedSelfTestTable(): Promise<void> {
  await ensureSelfTestSeedsTable();
  const pool = getPool();
  for (const s of STATIC_SEEDS) {
    await pool.query(
      `INSERT INTO self_test_queries (id, intent, query, modifiers, tags)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING`,
      [s.id, s.intent, s.query, s.modifiers, s.tags],
    );
  }
  console.log(`[self-test-seeds] Seeded ${STATIC_SEEDS.length} queries into self_test_queries`);
}

