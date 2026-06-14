/**
 * Canonical PostHog event-type registry.
 *
 * Every event name captured through lib/analyticsCapture.ts must be a member
 * of this union — adding a new capture call without registering its event
 * name here is a type error, which keeps the PostHog event taxonomy in one
 * reviewable place instead of scattered string literals.
 */

export type AnalyticsEventType =
  | 'scan_started'
  | 'scan_completed'
  | 'node_clicked'
  | 'conflict_resolved'
  | 'fix_applied'
  | 'analysis_rerun'
  | 'user_decision'
  | 'analytics_error';

export const ANALYTICS_EVENT_TYPES: readonly AnalyticsEventType[] = [
  'scan_started',
  'scan_completed',
  'node_clicked',
  'conflict_resolved',
  'fix_applied',
  'analysis_rerun',
  'user_decision',
  'analytics_error',
] as const;
