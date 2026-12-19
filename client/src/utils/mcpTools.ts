/** Plan badges and tool counts for the MCP Console. */

// Fallback only: the server's own min_tier (TOOL_MIN_TIERS in mcpServer.ts)
// wins when /api/mcp/tools returns it, so the badge matches what is enforced.
const TOOL_TIERS: Record<string, string> = {
  run_audit: 'Starter+',
  get_audit: 'Alignment+',
  list_audits: 'Alignment+',
  get_analytics: 'Alignment+',
  get_evidence: 'Alignment+',
  run_page_validation: 'Score Fix add-on',
  list_competitors: 'Signal+',
  get_usage: 'Alignment+',
  run_citation_test: 'Alignment+',
  validate_queries_evidence: 'Signal+',
};

export function mcpTierLabel(tool: { name: string; min_tier?: string }): string {
  const t = String(tool.min_tier || '').toLowerCase();
  if (t === 'scorefix') return 'Score Fix add-on';
  if (['observer', 'starter', 'alignment', 'signal', 'agency'].includes(t)) {
    return `${t.charAt(0).toUpperCase()}${t.slice(1)}+`;
  }
  return TOOL_TIERS[tool.name] || 'Signal+';
}

/** Distinct tools, not counting alias entries that point at another tool. */
export function countDistinctTools(tools: Array<{ alias_of?: string | null }>): number {
  return tools.filter((t) => !t.alias_of).length;
}
