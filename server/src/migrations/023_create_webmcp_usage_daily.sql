CREATE TABLE IF NOT EXISTS webmcp_usage_daily (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  action TEXT NOT NULL,
  human_requests INT NOT NULL DEFAULT 0,
  agent_requests INT NOT NULL DEFAULT 0,
  alerted_70 BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, date, action)
);

CREATE INDEX IF NOT EXISTS idx_webmcp_usage_daily_action_date
  ON webmcp_usage_daily (action, date);
