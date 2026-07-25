// Minimal runtime shims for declared-but-missing exports.
// These provide safe defaults so consumers importing from the package root won't crash.

export const AIVIS_POSITIONING = { core_statement: "AIVIS Cite Ledger" };
export const BRAG_ACRONYM = "BRAG";
export const BRAG_EXPANSION = {};
export const BRAG_TRAIL_LABEL = "brag-trail";
export const CITATION_ENGINES = [];
export const CITATION_LEVELS = {};
export const CITATION_PRESET_HOURS = {
  '2x_month': 360,
  '4x_month': 180,
  weekly: 168,
  daily: 24,
  custom: 0,
};
export const CLIENT_TIER_LIMITS = {};
export const COMMON_FIELDS = [];
export const DATASET_VERTICALS = {};
export const DEFAULT_PLANS = {};
export const DEFAULT_SITE_PROFILE = {};
export const DISALLOWED_PHRASES = [];
export const ENTITLEMENTS = {};
export const ERROR_STATUS_CODES = {};
export const EXAMPLE_INSTANCES = {};
export const EXTENSION_API_ROUTES = [];
export const GLOBAL_RULES = {};
export const META_TAG_CHAR_REQUIREMENTS = {
  title: { min: 52, max: 58 },
  description: { min: 155, max: 160 },
};
export const PROMPT_GENERATION_RULES = {};
export const REQUIRED_FORENSIC_COMPONENTS = [];
export const SCRAPE_METHOD_BADGE_COLORS = {};
export const SCRAPE_METHOD_LABELS = {};
export const SCRAPE_PIPELINE_ORDER = [];
export const SUPPORT_TICKET_CATEGORIES = [];
export const SYNTHETIC_LABELS = {};
export const TEMPLATE_LIBRARY = {};
export const TEMPLATE_LIBRARY_VERSION = "0.0.0";
export const VALIDATION_RULES = {};
export const annualMonthlyPrice = {};

export function canAccess() {
  return false;
}
export function canonicalTierFromUi(ui) {
  return ui;
}
export function createAppError(msg, code) {
  return new Error(msg || "app error");
}
export function createDegradationState(reason) {
  return { degraded: true, reason };
}
export function formatTierLimit(limit) {
  return String(limit);
}
export function generateQualityWarning() {
  return null;
}
export function getAnalysisExecutionClass() {
  return "default";
}
export function getClientTierLimits() {
  return CLIENT_TIER_LIMITS;
}
export function getEnginesForTier() {
  return [];
}
export function getEntitlements() {
  return ENTITLEMENTS;
}
export function getPlanPrice(id) {
  return 0;
}
export function getPromptVersion() {
  return "v0";
}
export function getTemplateLibrary() {
  return TEMPLATE_LIBRARY;
}
export function getTextSummaryDepth() {
  return 0;
}
export function getTierAudience() {
  return [];
}
export function getTierLabel(t) {
  return t;
}
export function getTierPositioning() {
  return AIVIS_POSITIONING;
}
export function getTrialAdjustedLimits() {
  return {};
}
export function hasExceededLimits() {
  return false;
}
export function hasPermission() {
  return false;
}
export function isApiError() {
  return false;
}
export function isApiSuccess() {
  return true;
}
export function isAuthUser() {
  return false;
}
export function isValidAnalysisResponse() {
  return false;
}
export function isValidTier() {
  return true;
}
export function normalizePlan(p) {
  return p;
}
export function planById(id) {
  return (DEFAULT_PLANS && DEFAULT_PLANS[id]) || null;
}
export function shouldFlagAsIncomplete() {
  return false;
}
export function toAuditReport() {
  return {};
}
export function toUserProfileUi(u) {
  return u;
}
export function validateAIPlatformScores() {
  return true;
}
