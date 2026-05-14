/**
 * Brand Integrity Threat Classifier
 *
 * Categorizes detected anomalies into discrete threat types with severity
 * assessment. Each threat is linked to remediation guidance and impact
 * estimation.
 */

import type {
  BrandThreat,
  ThreatType,
  ThreatSeverity,
} from '../../../../shared/types.js';

export function classifyThreatSeverity(threat: Partial<BrandThreat>): ThreatSeverity {
  // Hallucinations and misattributions are always critical — they directly damage brand trust
  if (threat.type === 'HALLUCINATION') return 'CRITICAL';
  if (threat.type === 'MISATTRIBUTION') return 'CRITICAL';

  // Crawl blocks are critical — they prevent future citation opportunities
  if (threat.type === 'CRAWL_BLOCK') return 'CRITICAL';

  // Competitor displacement with high impact is high severity
  if (threat.type === 'COMPETITOR_DISPLACEMENT' && threat.estimatedImpact! > 20) {
    return 'HIGH';
  }

  // Entity drift with significant score loss
  if (threat.type === 'ENTITY_DRIFT' && threat.estimatedImpact! > 10) {
    return 'HIGH';
  }

  // Schema corruption affects discoverability
  if (threat.type === 'SCHEMA_CORRUPTION') return 'HIGH';

  // Canonical conflicts are medium severity — fixable but impact visibility
  if (threat.type === 'CANONICAL_CONFLICT') return 'MEDIUM';

  // Citation absence depends on context — medium baseline
  if (threat.type === 'CITATION_ABSENCE' && threat.estimatedImpact! > 15) {
    return 'HIGH';
  }

  return 'MEDIUM';
}

/**
 * Estimate the projected impact of a threat on brand visibility.
 * Impact is measured in estimated visibility score points (0-100 scale).
 */
export function estimateThreatImpact(params: {
  type: ThreatType;
  affectedModels: string[];
  evidenceCount: number;
  timeWindowHours?: number;
}): number {
  const { type, affectedModels, evidenceCount, timeWindowHours = 24 } = params;

  // Base impact by threat type
  const baseImpact: Record<ThreatType, number> = {
    HALLUCINATION: 25,              // severe — damages trust
    MISATTRIBUTION: 30,             // severe — lost citation
    CITATION_ABSENCE: 15,           // moderate — lost opportunity
    COMPETITOR_DISPLACEMENT: 20,    // moderate-high — losing slots
    ENTITY_DRIFT: 10,               // moderate — cumulative decay
    CRAWL_BLOCK: 35,                // very high — blocks future citations
    SCHEMA_CORRUPTION: 12,          // moderate — affects discoverability
    CANONICAL_CONFLICT: 8,          // low-moderate — fixable
  };

  let impact = baseImpact[type] || 10;

  // Scale by number of affected models (broader exposure = higher impact)
  const modelMultiplier = Math.min(affectedModels.length / 3, 2); // max 2x at 3+ models
  impact *= (1 + modelMultiplier * 0.3);

  // Scale by evidence count (more instances = more entrenched)
  const evidenceMultiplier = Math.min(evidenceCount / 5, 1.5); // max 1.5x at 5+ instances
  impact *= (1 + evidenceMultiplier * 0.2);

  // Recent threats (< 6 hours) have higher impact
  if (timeWindowHours < 6) {
    impact *= 1.2;
  }

  return Math.round(impact);
}

/**
 * Determine if a threat can be auto-remediated by ScoreFix.
 */
export function canAutoRemediate(type: ThreatType): boolean {
  // Types that ScoreFix can address with code changes
  const remediableTypes: ThreatType[] = [
    'SCHEMA_CORRUPTION',       // fix schema markup
    'CANONICAL_CONFLICT',      // fix canonical tags
    'CITATION_ABSENCE',        // add rich snippets to increase citation probability
  ];

  return remediableTypes.includes(type);
}

/**
 * Build a remediation guidance message for a threat.
 */
export function buildRemediationPath(threat: BrandThreat): string {
  switch (threat.type) {
    case 'HALLUCINATION':
      return (
        'IMMEDIATE: Contact affected AI model providers with factual correction evidence. ' +
        'Update your canonical facts registry in the Brand Integrity dashboard to prevent future ' +
        'hallucinations. Consider requesting the model retrain on corrected data.'
      );

    case 'MISATTRIBUTION':
      return (
        'URGENT: Use your ScoreFix add-on credits to generate a PR adding rich citations and ' +
        'metadata that make your canonical URL unambiguous to AI crawlers. ' +
        'Also consider reaching out to the competitor mentioned — their content may be conflicting with yours.'
      );

    case 'CITATION_ABSENCE':
      return (
        'MEDIUM: Your content is discoverable but not cited. ScoreFix can generate a PR ' +
        'to add structured data (FAQPage, BreadcrumbList, Organization schema) that increases ' +
        'citation probability. Also verify your robots.txt and canonical tags are correct.'
      );

    case 'COMPETITOR_DISPLACEMENT':
      return (
        'HIGH: A competitor is occupying citation slots you previously held. ' +
        'ScoreFix can generate a PR to strengthen your content authority signals and restore ' +
        'competitive advantage. Analyze what the competitor is doing differently.'
      );

    case 'ENTITY_DRIFT':
      return (
        'MONITOR: Your visibility score is decaying. This may indicate technical issues, ' +
        'crawl problems, or content degradation. Run a full audit and use ScoreFix to ' +
        'address any broken links, missing metadata, or schema errors.'
      );

    case 'CRAWL_BLOCK':
      return (
        'CRITICAL: AI crawlers are being blocked from your site. Check robots.txt, ' +
        'rate limits, WAF rules, and Cloudflare settings. Whitelist known AI crawler IPs ' +
        '(GPTBot, ClaudeBot, GoogleBot, etc.). Resolve blocking within 24 hours.'
      );

    case 'SCHEMA_CORRUPTION':
      return (
        'HIGH: Your structured data is broken or missing. ScoreFix can auto-generate a PR ' +
        'to fix JSON-LD, add missing schema types, and correct validation errors. ' +
        'Validate using Google\'s Rich Results tester after fix.'
      );

    case 'CANONICAL_CONFLICT':
      return (
        'MEDIUM: Your canonical tags may be conflicting or pointing to the wrong URL. ' +
        'ScoreFix can auto-fix. Ensure your primary domain is set as canonical and verify ' +
        'in Google Search Console.'
      );

    default:
      return 'Review the threat details and take appropriate corrective action based on threat type.';
  }
}

/**
 * Determine which models are most critical to remediate for this threat.
 */
export function prioritizeModelsByImpact(
  affectedModels: string[],
  type: ThreatType,
): string[] {
  // Model impact ranking (higher traffic = higher priority)
  const modelPriority: Record<string, number> = {
    'gpt-4': 95,       // largest public reach
    'gpt-3.5': 90,
    'claude-3': 85,
    'claude-opus': 85,
    'gemini-pro': 80,
    'llama-2': 70,
    'mistral': 60,
  };

  return affectedModels.sort(
    (a, b) => (modelPriority[b] || 50) - (modelPriority[a] || 50),
  );
}
