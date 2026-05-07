-- Migration 022: Add workspace_id to brand_mentions for multi-tenant shared scoping
-- Allows team members under a shared workspace to see each other's brand scans.
-- workspace_id is nullable TEXT (matches the audits.workspace_id pattern).
-- When NULL: data is personal (user_id-scoped only).
-- When set: data is workspace-shared (all team members with that workspace_id can read).

ALTER TABLE brand_mentions
  ADD COLUMN IF NOT EXISTS workspace_id TEXT;

-- Index for workspace-scoped queries (timeline, KPI, history)
CREATE INDEX IF NOT EXISTS idx_brand_mentions_workspace
  ON brand_mentions (workspace_id, LOWER(brand), detected_at DESC)
  WHERE workspace_id IS NOT NULL;
