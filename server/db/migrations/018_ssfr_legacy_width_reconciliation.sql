-- 018_ssfr_legacy_width_reconciliation.sql
-- Safely widens legacy SSFR columns that can fail background writes with
-- "value too long for type character varying(20)".
--
-- Root cause observed in older deployments:
-- - audit_rule_results.rule_id sized too narrowly for rule ids like
--   "signal_heading_hierarchy".
-- - audit_evidence.source narrowed in legacy schema variants.
-- - audit_fixpacks.type narrower than current fixpack type values.

DO $$
DECLARE
  v_data_type text;
  v_char_max integer;
BEGIN
  -- audit_rule_results.rule_id should be text to avoid future width regressions.
  SELECT data_type, character_maximum_length
  INTO v_data_type, v_char_max
  FROM information_schema.columns
  WHERE table_name = 'audit_rule_results'
    AND column_name = 'rule_id';

  IF v_data_type = 'character varying' AND COALESCE(v_char_max, 0) < 80 THEN
    ALTER TABLE audit_rule_results ALTER COLUMN rule_id TYPE TEXT;
  END IF;

  -- audit_evidence.source should be text (scraper/ai_pipeline labels may evolve).
  SELECT data_type, character_maximum_length
  INTO v_data_type, v_char_max
  FROM information_schema.columns
  WHERE table_name = 'audit_evidence'
    AND column_name = 'source';

  IF v_data_type = 'character varying' AND COALESCE(v_char_max, 0) < 64 THEN
    ALTER TABLE audit_evidence ALTER COLUMN source TYPE TEXT;
  END IF;

  -- audit_fixpacks.type should match current enum-like values.
  SELECT data_type, character_maximum_length
  INTO v_data_type, v_char_max
  FROM information_schema.columns
  WHERE table_name = 'audit_fixpacks'
    AND column_name = 'type';

  IF v_data_type = 'character varying' AND COALESCE(v_char_max, 0) < 30 THEN
    ALTER TABLE audit_fixpacks ALTER COLUMN type TYPE VARCHAR(30);
  END IF;
END $$;
