-- Prompt Intelligence Citation Monitor
-- Tracks prompt -> response -> citation behavior -> phrasing overlap -> movement over time.

CREATE TABLE IF NOT EXISTS prompt_citation_monitor_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  platform TEXT NOT NULL,
  prompt TEXT NOT NULL,
  intent_type TEXT NOT NULL CHECK (intent_type IN ('definition', 'how-to', 'comparison', 'problem')),
  target_page_url TEXT NOT NULL,
  expected_phrase TEXT NOT NULL,
  brand_mentioned BOOLEAN NOT NULL DEFAULT FALSE,
  concept_used BOOLEAN NOT NULL DEFAULT FALSE,
  exact_output_snippet TEXT,
  phrasing_match_score SMALLINT NOT NULL CHECK (phrasing_match_score BETWEEN 0 AND 5),
  citation_type TEXT NOT NULL CHECK (citation_type IN ('direct', 'partial', 'none')),
  position_in_answer TEXT NOT NULL CHECK (position_in_answer IN ('top', 'mid', 'bottom', 'none')),
  competing_sources_mentioned TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  notes TEXT,
  action_taken TEXT,
  next_test_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_prompt_monitor_user_tested_at
  ON prompt_citation_monitor_runs(user_id, tested_at DESC);

CREATE INDEX IF NOT EXISTS idx_prompt_monitor_user_platform
  ON prompt_citation_monitor_runs(user_id, platform);

CREATE INDEX IF NOT EXISTS idx_prompt_monitor_user_intent
  ON prompt_citation_monitor_runs(user_id, intent_type);

CREATE INDEX IF NOT EXISTS idx_prompt_monitor_next_test
  ON prompt_citation_monitor_runs(user_id, next_test_date)
  WHERE next_test_date IS NOT NULL;

CREATE TABLE IF NOT EXISTS prompt_phrase_stability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  phrase TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  platforms_seen_on TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  frequency_count INTEGER NOT NULL DEFAULT 0,
  variation_count INTEGER NOT NULL DEFAULT 0,
  stability_score NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (stability_score >= 0 AND stability_score <= 1),
  best_match_score SMALLINT NOT NULL DEFAULT 0 CHECK (best_match_score BETWEEN 0 AND 5),
  UNIQUE (user_id, phrase)
);

CREATE INDEX IF NOT EXISTS idx_phrase_stability_user_score
  ON prompt_phrase_stability(user_id, stability_score DESC, frequency_count DESC);
