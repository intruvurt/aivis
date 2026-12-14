// Minimal runtime shims for declared-but-missing exports.
// Never shim a name another `export *` in index.js already provides: two star
// exports of one name make it ambiguous and ES modules silently drop it.
// (isValidTier, planById, DEFAULT_PLANS, getTierAudience and getTierPositioning
// were removed for that reason; plans.js and tiers.js export the real ones.)
// These provide safe defaults so consumers importing from the package root won't crash.
// NOTE: CITATION_PRESET_HOURS, DATASET_VERTICALS, and META_TAG_CHAR_REQUIREMENTS are
// exported from billing.js and plans.js - do NOT add shim versions here.

export const AIVIS_POSITIONING = { core_statement: "AIVIS Cite Ledger" };
export const BRAG_ACRONYM = "BRAG";
export const BRAG_EXPANSION = {};
export const BRAG_TRAIL_LABEL = "brag-trail";
export const CITATION_ENGINES = [];
export const CITATION_LEVELS = {};
export const CLIENT_TIER_LIMITS = {};
export const COMMON_FIELDS = [];
export const DEFAULT_SITE_PROFILE = {};
export const DISALLOWED_PHRASES = [];
export const ENTITLEMENTS = {};
export const ERROR_STATUS_CODES = {};
export const EXAMPLE_INSTANCES = {};
export const EXTENSION_API_ROUTES = [];
export const GLOBAL_RULES = {};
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
export function getTierLabel(t) {
  return t;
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
export function normalizePlan(p) {
  return p;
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
