import type { CanonicalTier } from '@aivis/shared-types';

export type NavTier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

export interface NavItem {
  to: string;
  labelKey: string;
  iconName:
    | 'LayoutDashboard'
    | 'Search'
    | 'BarChart3'
    | 'FileText'
    | 'Target'
    | 'Users'
    | 'FlaskConical'
    | 'Brain'
    | 'Wrench'
    | 'Globe'
    | 'Shield'
    | 'Settings'
    | 'CreditCard'
    | 'Zap'
    | 'Cpu'
    | 'ArrowLeftRight'
    | 'Eye'
    | 'Layers'
    | 'HelpCircle'
    | 'Network'
    | 'Code2'
    | 'TrendingUp'
    | 'Award'
    | 'FileSearch'
    | 'BookOpen'
    | 'Map'
    | 'Languages'
    | 'Database'
    | 'Activity'
    | 'Bot'
    | 'Package';
  tooltipKey?: string;
  minTier?: NavTier;
}

export interface NavGroup {
  key: string;
  titleKey: string;
  iconClass: string;
  iconBg: string;
  items: NavItem[];
}

export const APP_NAV_GROUPS: NavGroup[] = [
  // ── 1. VISIBILITY: find visibility problems ────────────────────────────
  {
    key: 'visibility',
    titleKey: 'sidebar.visibility',
    iconClass: 'text-[#22ff6e]',
    iconBg: 'bg-[#22ff6e]/10',
    items: [
      {
        to: '/app/home',
        labelKey: 'sidebar.dashboard',
        iconName: 'LayoutDashboard',
        tooltipKey: 'sidebar.tip.dashboard',
      },
      {
        to: '/app/scan',
        labelKey: 'sidebar.newAudit',
        iconName: 'Search',
        tooltipKey: 'sidebar.tip.newAudit',
      },
      {
        to: '/app/reports',
        labelKey: 'sidebar.auditHistory',
        iconName: 'FileText',
        tooltipKey: 'sidebar.tip.auditHistory',
      },
      {
        to: '/app/benchmarks',
        labelKey: 'sidebar.benchmarks',
        iconName: 'Award',
        tooltipKey: 'sidebar.tip.benchmarks',
      },
      {
        to: '/app/competitors',
        labelKey: 'sidebar.competitors',
        iconName: 'Users',
        tooltipKey: 'sidebar.tip.competitors',
        minTier: 'alignment',
      },
      {
        to: '/app/citations',
        labelKey: 'sidebar.citations',
        iconName: 'Target',
        tooltipKey: 'sidebar.tip.citations',
        minTier: 'alignment',
      },
      {
        to: '/app/evidence',
        labelKey: 'sidebar.evidenceRegistry',
        iconName: 'Database',
        tooltipKey: 'sidebar.tip.evidenceRegistry',
        minTier: 'alignment',
      },
      {
        to: '/app/seo-audit',
        labelKey: 'sidebar.seoInsights',
        iconName: 'FileSearch',
        tooltipKey: 'sidebar.tip.seoInsights',
        minTier: 'alignment',
      },
      {
        to: '/app/ai-site-crawl',
        labelKey: 'sidebar.aiSiteCrawl',
        iconName: 'Globe',
        tooltipKey: 'sidebar.tip.aiSiteCrawl',
        minTier: 'alignment',
      },
    ],
  },
  // ── 2. GROWTH: find growth opportunities ──────────────────────────────
  {
    key: 'growth',
    titleKey: 'sidebar.growth',
    iconClass: 'text-[#60a5fa]',
    iconBg: 'bg-[#60a5fa]/10',
    items: [
      {
        to: '/app/answer-presence',
        labelKey: 'sidebar.answerPresence',
        iconName: 'Eye',
        tooltipKey: 'sidebar.tip.answerPresence',
        minTier: 'alignment',
      },
      {
        to: '/app/prompt-intelligence',
        labelKey: 'sidebar.promptIntelligence',
        iconName: 'Brain',
        tooltipKey: 'sidebar.tip.promptIntelligence',
        minTier: 'alignment',
      },
      {
        to: '/app/keywords',
        labelKey: 'sidebar.keywords',
        iconName: 'Map',
        tooltipKey: 'sidebar.tip.keywords',
        minTier: 'alignment',
      },
      {
        to: '/app/llm-tracker',
        labelKey: 'sidebar.llmTracker',
        iconName: 'Activity',
        tooltipKey: 'sidebar.tip.llmTracker',
        minTier: 'alignment',
      },
      {
        to: '/app/gsc',
        labelKey: 'sidebar.gscConsole',
        iconName: 'BarChart3',
        tooltipKey: 'sidebar.tip.gscConsole',
        minTier: 'alignment',
      },
      {
        to: '/app/niche-discovery',
        labelKey: 'sidebar.nicheDiscovery',
        iconName: 'Globe',
        tooltipKey: 'sidebar.tip.nicheDiscovery',
        minTier: 'alignment',
      },
      {
        to: '/app/brand-integrity',
        labelKey: 'sidebar.brandIntegrity',
        iconName: 'Shield',
        tooltipKey: 'sidebar.tip.brandIntegrity',
        minTier: 'alignment',
      },
      {
        to: '/app/reverse-engineer',
        labelKey: 'sidebar.reverseEngineer',
        iconName: 'ArrowLeftRight',
        tooltipKey: 'sidebar.tip.reverseEngineer',
        minTier: 'alignment',
      },
      {
        to: '/app/semantic-queries',
        labelKey: 'sidebar.semanticQueries',
        iconName: 'FlaskConical',
        tooltipKey: 'sidebar.tip.semanticQueries',
        minTier: 'alignment',
      },
    ],
  },
  // ── 3. OPTIMIZATION: fix visibility problems ───────────────────────────
  {
    key: 'optimization',
    titleKey: 'sidebar.optimization',
    iconClass: 'text-[#ff5757]',
    iconBg: 'bg-[#ff5757]/10',
    items: [
      {
        to: '/app/score-fix',
        labelKey: 'sidebar.scorefix',
        iconName: 'Zap',
        tooltipKey: 'sidebar.tip.scorefix',
        minTier: 'starter',
      },
      {
        to: '/app/aloe/gaps',
        labelKey: 'sidebar.gapIntelligence',
        iconName: 'Brain',
        tooltipKey: 'sidebar.tip.gapIntelligence',
        minTier: 'alignment',
      },
      {
        to: '/app/aloe/auto-optimize',
        labelKey: 'sidebar.autoOptimize',
        iconName: 'Cpu',
        tooltipKey: 'sidebar.tip.autoOptimize',
        minTier: 'signal',
      },
      {
        to: '/app/aloe/pages',
        labelKey: 'sidebar.aloePages',
        iconName: 'FileText',
        tooltipKey: 'sidebar.tip.aloePages',
        minTier: 'alignment',
      },
      {
        to: '/app/aloe/edge',
        labelKey: 'sidebar.aloeEdge',
        iconName: 'Zap',
        tooltipKey: 'sidebar.tip.aloeEdge',
        minTier: 'signal',
      },
      {
        to: '/app/analytics',
        labelKey: 'sidebar.analytics',
        iconName: 'BarChart3',
        tooltipKey: 'sidebar.tip.analytics',
      },
    ],
  },
  // ── 4. ADVANCED: alignment+ or feature-flagged ────────────────────────
  {
    key: 'advanced',
    titleKey: 'sidebar.advanced',
    iconClass: 'text-[#ffb830]',
    iconBg: 'bg-[#ffb830]/10',
    items: [
      {
        to: '/app/pipeline',
        labelKey: 'sidebar.pipeline',
        iconName: 'Wrench',
        tooltipKey: 'sidebar.tip.pipeline',
        minTier: 'signal',
      },
      {
        to: '/app/dataset',
        labelKey: 'sidebar.dataset',
        iconName: 'Database',
        tooltipKey: 'sidebar.tip.dataset',
        minTier: 'signal',
      },
      {
        to: '/app/ai-terminal',
        labelKey: 'sidebar.aiTerminal',
        iconName: 'Cpu',
        tooltipKey: 'sidebar.tip.aiTerminal',
        minTier: 'signal',
      },
      {
        to: '/app/community',
        labelKey: 'sidebar.community',
        iconName: 'Users',
        tooltipKey: 'sidebar.tip.community',
        minTier: 'signal',
      },
      {
        to: '/app/prompt-binding',
        labelKey: 'sidebar.brandPrompts',
        iconName: 'Target',
        tooltipKey: 'sidebar.tip.brandPrompts',
        minTier: 'signal',
      },
      {
        to: '/app/forensic-workbench',
        labelKey: 'sidebar.forensicWorkbench',
        iconName: 'Layers',
        tooltipKey: 'sidebar.tip.forensicWorkbench',
        minTier: 'alignment',
      },
      {
        to: '/app/mcp',
        labelKey: 'sidebar.mcpConsole',
        iconName: 'Network',
        tooltipKey: 'sidebar.tip.mcpConsole',
        minTier: 'alignment',
      },
    ],
  },
  // ── 5. WORKSPACE: team, billing, integrations, account ────────────────
  {
    key: 'workspace',
    titleKey: 'sidebar.workspace',
    iconClass: 'text-[color:var(--text-dim)]',
    iconBg: 'bg-[rgba(17,24,20,0.92)]',
    items: [
      {
        to: '/app/profile',
        labelKey: 'sidebar.profile',
        iconName: 'Settings',
        tooltipKey: 'sidebar.tip.profile',
      },
      {
        to: '/app/billing',
        labelKey: 'sidebar.billing',
        iconName: 'CreditCard',
        tooltipKey: 'sidebar.tip.billing',
      },
      {
        to: '/app/team',
        labelKey: 'sidebar.team',
        iconName: 'Users',
        tooltipKey: 'sidebar.tip.team',
      },
      {
        to: '/app/monitors',
        labelKey: 'sidebar.monitors',
        iconName: 'Activity',
        tooltipKey: 'sidebar.tip.monitors',
      },
      {
        to: '/app/settings',
        labelKey: 'sidebar.settings',
        iconName: 'Settings',
        tooltipKey: 'sidebar.tip.settings',
      },
      {
        to: '/app/integrations',
        labelKey: 'sidebar.integrations',
        iconName: 'Network',
        tooltipKey: 'sidebar.tip.integrations',
        minTier: 'alignment',
      },
      {
        to: '/app/workflow',
        labelKey: 'sidebar.workflow',
        iconName: 'Layers',
        tooltipKey: 'sidebar.tip.workflow',
      },
      {
        to: '/app/badge',
        labelKey: 'sidebar.badge',
        iconName: 'Award',
        tooltipKey: 'sidebar.tip.badge',
      },
      {
        to: '/app/domain-rating',
        labelKey: 'sidebar.domainRating',
        iconName: 'TrendingUp',
        tooltipKey: 'sidebar.tip.domainRating',
        minTier: 'alignment',
      },
      {
        to: '/app/agency',
        labelKey: 'sidebar.agency',
        iconName: 'Users',
        tooltipKey: 'sidebar.tip.agency',
        minTier: 'agency',
      },
      {
        to: '/app/compliance-dashboard',
        labelKey: 'sidebar.compliance',
        iconName: 'Shield',
        tooltipKey: 'sidebar.tip.compliance',
        minTier: 'agency',
      },
      {
        to: '/app/api-docs',
        labelKey: 'sidebar.apiDocs',
        iconName: 'Code2',
        tooltipKey: 'sidebar.tip.apiDocs',
        minTier: 'signal',
      },
      {
        to: '/app/help',
        labelKey: 'sidebar.help',
        iconName: 'HelpCircle',
        tooltipKey: 'sidebar.tip.help',
      },
      {
        to: '/app/playbook',
        labelKey: 'sidebar.playbook',
        iconName: 'BookOpen',
        tooltipKey: 'sidebar.tip.playbook',
      },
      {
        to: '/app/agent-tools',
        labelKey: 'sidebar.agentTools',
        iconName: 'Bot',
        tooltipKey: 'sidebar.tip.agentTools',
      },
      {
        to: '/app/answer-sdk',
        labelKey: 'sidebar.answerSdk',
        iconName: 'Package',
        tooltipKey: 'sidebar.tip.answerSdk',
      },
    ],
  },
];

export interface RouteGuide {
  title: string;
  section: string;
  summary: string;
  nextStep: string;
  whatThisDoes?: string;
  whyItMatters?: string;
  whatToDoNext?: string;
  instructions?: string[];
  primaryActionPath?: string;
  primaryActionLabel?: string;
  minTier?: CanonicalTier;
}

const TIER_GATE_LABELS: Record<CanonicalTier, string> = {
  observer: 'Free',
  starter: 'Starter+',
  alignment: 'Alignment+',
  signal: 'Signal+',
  agency: 'Agency+',
  scorefix: 'Score Fix',
};

export function formatTierGateLabel(tier: CanonicalTier): string {
  return TIER_GATE_LABELS[tier] ?? tier;
}

interface RouteGuideRule {
  match: 'exact' | 'prefix';
  path: string;
  guide: RouteGuide;
}

interface PublicRouteGuideRule {
  match: 'exact' | 'prefix';
  path: string;
  guide: RouteGuide;
}

const ROUTE_GUIDES: RouteGuideRule[] = [
  {
    match: 'exact',
    path: '/app',
    guide: {
      title: 'Command Center',
      section: 'Core',
      summary: 'Your operating dashboard for audit status, trend health, and next priority fixes.',
      nextStep: 'Run a fresh audit or open the lowest-score report to route into remediation.',
      instructions: [
        'Review weakest account score first.',
        'Jump into its report evidence.',
        'Route blockers into Score Fix.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Audit',
    },
  },
  {
    match: 'exact',
    path: '/app/scan',
    guide: {
      title: 'Scan Entry',
      section: 'Scan',
      summary:
        'Submit a URL. The pipeline extracts entity signals, runs typed queries against live AI and web responses, and writes every result to the citation ledger.',
      nextStep:
        'After the scan completes, review the evidence record and route gaps into Score Fix.',
      instructions: [
        'Enter a canonical URL and submit.',
        'Watch the evidence pipeline run.',
        'Route detected gaps into the fix queue.',
      ],
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Scan History',
    },
  },
  {
    match: 'exact',
    path: '/app/overview',
    guide: {
      title: 'Legacy Overview',
      section: 'Scan',
      summary:
        'Historical overview of your audit runs. The primary flow is now Scan → Evidence → Registry.',
      nextStep: 'Run a new scan to produce fresh citation ledger entries.',
      instructions: [
        'Review past audit scores here.',
        'Use Scan History for evidence-linked reports.',
        'Run a new scan to generate fresh ledger data.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Scan',
    },
  },
  {
    match: 'exact',
    path: '/app/snapshot',
    guide: {
      title: 'Snapshot Capture',
      section: 'Core',
      summary:
        'Capture a point-in-time evidence state so score movement and drift can be measured objectively.',
      nextStep:
        'Store a baseline before major content or schema changes, then compare after deployment.',
      instructions: [
        'Capture baseline before changes.',
        'Ship implementation updates.',
        'Compare before vs after deltas.',
      ],
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Open Reports',
    },
  },
  {
    match: 'exact',
    path: '/app/reports',
    guide: {
      title: 'Evidence Reports',
      section: 'Core',
      summary:
        'Review all audits with evidence criteria passed, opportunities, and blocking issues.',
      nextStep: 'Sort by weakest score and convert each blocker into an implementation task.',
      instructions: [
        'Filter by lowest score first.',
        'Review evidence excerpts and gaps.',
        'Open Score Fix for execution.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Open Score Fix',
    },
  },
  {
    match: 'exact',
    path: '/app/analytics',
    guide: {
      title: 'Visibility Intelligence',
      section: 'Evidence',
      summary:
        'Track visibility state, AI interpretation drift, and remediation impact across audit cycles.',
      nextStep: 'Review blocker patterns, verify active fixes, and prioritize the next lift cycle.',
      instructions: [
        'Compare baseline vs latest visibility state.',
        'Identify structural blockers behind score movement.',
        'Validate remediation impact with evidence-linked deltas.',
      ],
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Compare Reports',
    },
  },
  {
    match: 'exact',
    path: '/app/evidence',
    guide: {
      title: 'Evidence Registry',
      section: 'Evidence',
      summary:
        'Review verified patterns extracted from audits, including mandatory SEO blockers and citation opportunities.',
      nextStep:
        'Filter by category, prioritize verified patterns, and route top blockers into Score Fix.',
      instructions: [
        'Review verified patterns first.',
        'Prioritize mandatory SEO failures.',
        'Convert patterns into implementation tasks.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Open Score Fix',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/community',
    guide: {
      title: 'Community',
      section: 'Extensions',
      summary:
        'Find Reddit discussions, review drafts, publish approved replies, and check AI citations.',
      nextStep:
        'Start with discovery targets, then route approved drafts into publication and citation auditing.',
      instructions: [
        'Run discovery on high-intent clusters.',
        'Review forensic drafts in HITL queue.',
        'Approve and track citation-hit deltas.',
      ],
      primaryActionPath: '/app/help',
      primaryActionLabel: 'Open Workflow FAQ',
      minTier: 'signal',
    },
  },
  {
    match: 'exact',
    path: '/app/ai-terminal',
    guide: {
      title: 'Entity Console',
      section: 'Extensions',
      summary:
        'See how often ChatGPT, Perplexity, Claude and Google AI name or link to your site, from the citation tests you have run.',
      nextStep:
        'Pick the questions where you are missing, fix those pages, then run a new test to see if it changed.',
      instructions: [
        'Choose the site you want to look at.',
        'Open any answer to read exactly what the engine said.',
        'Check who gets named instead of you, and on which questions.',
      ],
      primaryActionPath: '/app/citations',
      primaryActionLabel: 'Run a citation test',
      minTier: 'signal',
    },
  },
  {
    match: 'exact',
    path: '/app/prompt-intelligence',
    guide: {
      title: 'Prompt Intelligence',
      section: 'Extensions',
      summary: 'Map prompt clusters to missing answer blocks and retrieval gaps.',
      nextStep: 'Prioritize uncovered prompts and build pages that answer those intents directly.',
      instructions: [
        'Group prompts by intent kernel.',
        'Map missing answer blocks.',
        'Ship entity-anchored updates.',
      ],
      primaryActionPath: '/app/keywords',
      primaryActionLabel: 'Open Keywords',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/answer-presence',
    guide: {
      title: 'Answer Presence',
      section: 'Extensions',
      summary: 'Measure when your brand appears in AI answers and who displaces you.',
      nextStep:
        'Track presence by query group, then close weak categories with evidence-rich updates.',
      instructions: [
        'Track visibility by query cluster.',
        'Identify displacement competitors.',
        'Prioritize category recovery work.',
      ],
      primaryActionPath: '/app/competitors',
      primaryActionLabel: 'Compare Competitors',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/score-fix',
    guide: {
      title: 'Score Fix',
      section: 'Core',
      summary: 'Execute remediation using evidence-linked fix paths and implementation actions.',
      nextStep: 'Apply highest-impact fixes first, then rerun audit to verify score movement.',
      instructions: [
        'Work CRITICAL and HIGH blockers first.',
        'Implement exact fix checklist.',
        'Re-audit and confirm score lift.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Re-analyze',
    },
  },
  {
    match: 'exact',
    path: '/app/ai-site-crawl',
    guide: {
      title: 'AI Site Crawl',
      section: 'Core',
      summary:
        'Check every page of a site in your workspace for AI readiness and find the problems shared by the most pages.',
      nextStep:
        'Fix the problem that affects the most pages first, then crawl the site again to confirm scores went up.',
      instructions: [
        'Pick the site and start page.',
        'Fix the most common problems first.',
        'Crawl again and compare with the history.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Route to Score Fix',
    },
  },
  {
    match: 'exact',
    path: '/app/keywords',
    guide: {
      title: 'Keyword & Intent Coverage',
      section: 'Extensions',
      summary: 'Map high-value prompts to pages with explicit answer blocks and evidence anchors.',
      nextStep: 'Close uncovered intents by publishing deterministic, entity-locked content units.',
      instructions: [
        'Select high-impact intent kernels.',
        'Map each kernel to a destination page.',
        'Publish answer-first sections with entity anchors.',
      ],
      primaryActionPath: '/app/prompt-intelligence',
      primaryActionLabel: 'View Prompt Gaps',
    },
  },
  {
    match: 'exact',
    path: '/app/competitors',
    guide: {
      title: 'Competitor Evidence Comparison',
      section: 'Evidence',
      summary: 'Benchmark your citation footprint against competitors across shared query vectors.',
      nextStep: 'Turn competitor wins into explicit fix tickets with measurable evidence targets.',
      instructions: [
        'Compare overlap in answer surfaces.',
        'Find where competitors outrank your entity.',
        'Convert gaps into implementation tickets.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Route Fixes',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/citations',
    guide: {
      title: 'Citation Testing',
      section: 'Evidence',
      summary: 'Verify whether AI engines cite your pages and detect attribution drift early.',
      nextStep: 'Run tests per cluster and log citation outcomes into CITE LEDGER evidence trails.',
      instructions: [
        'Run citation tests by query cluster.',
        'Log result and source confidence.',
        'Escalate unstable citations for fixes.',
      ],
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Open Evidence Reports',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/brand-integrity',
    guide: {
      title: 'Brand Check',
      section: 'Extensions',
      summary: 'See what public sites say about your brand and whether they get your facts right.',
      whyItMatters: 'AI assistants repeat what they read online, including mistakes about you.',
      nextStep: 'Search for your brand, then add the facts AI assistants should always get right.',
      instructions: [
        'Type your brand name and press Find mentions.',
        'Open any mention that looks wrong and fix it at the source if you can.',
        'Add your key facts and turn on automatic checks.',
      ],
      primaryActionPath: '/app/answer-presence',
      primaryActionLabel: 'Track Presence',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/reverse-engineer',
    guide: {
      title: 'Reverse Engineer',
      section: 'Extensions',
      summary:
        'Inspect model output patterns and isolate what structures produce stable citations.',
      nextStep: 'Translate observed winning structures into deterministic publishing templates.',
      instructions: [
        'Capture high-performing answer patterns.',
        'Extract stable structure signatures.',
        'Apply signatures in content factory workflows.',
      ],
      primaryActionPath: '/app/pipeline',
      primaryActionLabel: 'Open Pipeline',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/crosspage-visibility-forge',
    guide: {
      title: 'Cross-Page Visibility Forge',
      section: 'Platform',
      summary:
        'Simulate how multi-page entity coherence impacts AI citation probability before publishing.',
      nextStep:
        'Run the forge, inspect weak coherence nodes, then route low-confidence pages into Score Fix.',
      instructions: [
        'Load cross-page fragments and target URL.',
        'Run MPEGS graph build and AVSM simulation.',
        'Route weak outputs into deterministic remediation.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Route to Score Fix',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/pipeline',
    guide: {
      title: 'Entity-Locked Generation Pipeline',
      section: 'Platform',
      summary:
        'Operate a controlled content lattice: stable entity cores, topic kernels, and deterministic structural mutations.',
      nextStep:
        'Publish only schema-safe outputs and log every generated artifact into CITE LEDGER.',
      instructions: [
        'Freeze entity core anchors.',
        'Generate kernels x structural mutations.',
        'Publish, verify, and ledger-log each output.',
      ],
      primaryActionPath: '/app/dataset',
      primaryActionLabel: 'Open Dataset Studio',
    },
  },
  {
    match: 'exact',
    path: '/app/forensic-workbench',
    guide: {
      title: 'Forensic Workbench',
      section: 'Registry',
      summary:
        'Compile crawl-proof evidence, model-behavior diagnostics, and thresholded GSC-to-AIO disconnect alerts.',
      nextStep:
        'Export the forensic JSON record and route top consensus fixes into implementation.',
      instructions: [
        'Tune loss thresholds for your domain risk profile.',
        'Validate disconnect and model-consensus evidence.',
        'Export report and hand off remediation snippets.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Open Score Fix',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/dataset',
    guide: {
      title: 'Dataset Studio',
      section: 'Signal',
      summary:
        'Collect source text into five verticals, label it with AI, add marked synthetic edge cases, and seal entries with a SHA-256 hash plus JSON-LD provenance.',
      nextStep: 'Paste source text (URLs are not fetched), annotate, review the labels, then seal.',
      instructions: [
        'Ingest: paste the source text; the URL is stored for reference only.',
        'Annotate: AI labels category, severity, entities and confidence from the text.',
        'Seal: hashes content and labels so later edits are detectable. It does not fact-check.',
      ],
      primaryActionPath: '/app/dataset',
      primaryActionLabel: 'Open Dataset Studio',
      minTier: 'signal',
    },
  },
  {
    match: 'exact',
    path: '/app/workflow',
    guide: {
      title: 'Execution Workflow',
      section: 'Platform',
      summary:
        'Run the evidence loop from audit signals to implementation, verification, and ledger closure.',
      nextStep: 'Move each blocker through fix, validation, and publication with no orphan tasks.',
      instructions: [
        'Create fix tasks from evidence.',
        'Ship changes in production.',
        'Verify and close in ledger.',
      ],
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Open Reports',
    },
  },
  {
    match: 'exact',
    path: '/app/benchmarks',
    guide: {
      title: 'Benchmark Index',
      section: 'Evidence',
      summary: 'Track how your AI visibility compares against category-level expectations.',
      nextStep: 'Use benchmark deltas to prioritize which systems need immediate hardening.',
      instructions: [
        'Read benchmark baseline.',
        'Measure your current variance.',
        'Prioritize highest-impact variance fixes.',
      ],
      primaryActionPath: '/app/analytics',
      primaryActionLabel: 'Open Visibility Intelligence',
    },
  },
  {
    match: 'exact',
    path: '/app/niche-discovery',
    guide: {
      title: 'Niche Discovery',
      section: 'Extensions',
      summary:
        'Identify underserved query clusters where your entity can gain citation share fastest.',
      nextStep: 'Launch focused lattice batches into low-competition query windows.',
      instructions: [
        'Find under-covered query clusters.',
        'Map cluster to entity-safe templates.',
        'Publish and measure citation pickup.',
      ],
      primaryActionPath: '/app/pipeline',
      primaryActionLabel: 'Generate Batch',
    },
  },
  {
    match: 'exact',
    path: '/app/domain-rating',
    guide: {
      title: 'Domain Rating',
      section: 'Platform Tools',
      summary: 'Evaluate authority and trust signals that influence retrieval confidence.',
      nextStep: 'Patch trust signal gaps before scaling content production.',
      instructions: [
        'Review trust and authority factors.',
        'Fix technical trust deficits.',
        'Re-audit to confirm lift.',
      ],
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Open Score Fix',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/mcp',
    guide: {
      title: 'MCP Console',
      section: 'Platform',
      summary:
        'Connect automation workflows for repeatable remediation and controlled publishing operations.',
      nextStep: 'Wire tool actions to evidence outputs and keep execution fully auditable.',
      instructions: [
        'Connect required MCP tools.',
        'Map tools to remediation workflow.',
        'Validate output and auditability.',
      ],
      primaryActionPath: '/app/workflow',
      primaryActionLabel: 'Open Workflow',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/gsc',
    guide: {
      title: 'GSC Console',
      section: 'Platform',
      summary:
        'Correlate search-console signals with AI visibility evidence to detect indexing vs comprehension gaps.',
      nextStep:
        'Use GSC coverage/performance anomalies to prioritize pages for entity and extractability hardening.',
      instructions: [
        'Review coverage and indexing anomalies.',
        'Map anomalies to low-visibility routes.',
        'Send selected pages into remediation.',
      ],
      primaryActionPath: '/app/analytics',
      primaryActionLabel: 'Open Visibility Intelligence',
      minTier: 'alignment',
    },
  },
  {
    match: 'exact',
    path: '/app/integrations',
    guide: {
      title: 'Integrations Hub',
      section: 'Agency',
      summary: 'Connect external systems for publishing, telemetry, and evidence synchronization.',
      nextStep: 'Enable only integrations that preserve entity consistency and audit traceability.',
      instructions: [
        'Connect core publishing channels.',
        'Enable telemetry and backfill checks.',
        'Audit entity retention post-sync.',
      ],
      primaryActionPath: '/app/api-docs',
      primaryActionLabel: 'Review API Docs',
      minTier: 'signal',
    },
  },
  {
    match: 'exact',
    path: '/app/home',
    guide: {
      title: 'Home',
      section: 'Overview',
      summary: 'Your latest audit score, citation gaps and the next fix to make, in one place.',
      nextStep: 'Open the top gap and run its fix path, then re-audit the page.',
      instructions: [
        'Start with the highest-impact gap listed.',
        'Run All (Alignment and up) re-checks every tracked page.',
        'Re-audit after each fix to confirm the score moved.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run an audit',
    },
  },
  {
    match: 'exact',
    path: '/app/llm-tracker',
    guide: {
      title: 'Live LLM Tracker',
      section: 'Visibility',
      summary:
        'Per-prompt citation tracking across ChatGPT, Perplexity, Claude and Google AI: whether you are named, your rank, sentiment, and the sources each engine cites.',
      nextStep:
        'Add the prompts your buyers ask, then check which engines name a competitor instead of you.',
      instructions: [
        "Add prompts in your buyers' own words.",
        'Compare engines side by side; a gap in one engine usually points to a missing source.',
        'Open cited sources to see what the engine trusts.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run an audit',
    },
  },
  {
    match: 'exact',
    path: '/app/semantic-queries',
    guide: {
      title: 'Semantic Query Library',
      section: 'Visibility',
      summary:
        '25 ready-made search operators mapped to the citation model (presence, persistence, displacement, decay) for your brand and a competitor.',
      nextStep:
        'Fill in your brand and one competitor, then run or copy the presence queries first.',
      instructions: [
        'Enter your brand and a competitor.',
        'Run presence queries before displacement or decay.',
        'Copy any query to test it in an AI engine yourself.',
      ],
      primaryActionPath: '/app/llm-tracker',
      primaryActionLabel: 'Open LLM Tracker',
    },
  },
  {
    match: 'exact',
    path: '/app/seo-audit',
    guide: {
      title: 'Technical SEO Audit',
      section: 'Technical',
      summary:
        'A 12-point technical SEO health check for one URL. It is separate from the AI visibility score.',
      nextStep:
        'Fix failing checks that block crawling first (status, robots, canonical), then the rest.',
      instructions: [
        'Enter the page URL and run the check.',
        'Crawl-blocking failures come first.',
        'Re-run after fixes to confirm each check passes.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run AI visibility audit',
    },
  },
  {
    match: 'exact',
    path: '/app/aloe/gaps',
    guide: {
      title: 'Gap Intelligence',
      section: 'ALOE',
      summary:
        'Why AI engines are not citing you, grouped by gap type, each with its exact fix path.',
      nextStep: 'Pick the gap with the most affected pages and run its fix.',
      instructions: [
        'Sort by affected pages.',
        'Open a gap to see the evidence behind it.',
        'Run the fix, then re-audit the affected pages.',
      ],
      primaryActionPath: '/app/aloe',
      primaryActionLabel: 'Back to ALOE home',
    },
  },
  {
    match: 'exact',
    path: '/app/aloe/pages',
    guide: {
      title: 'Page-Level Extractability',
      section: 'ALOE',
      summary:
        'Which pages AI can extract and cite, and what blocks each section from being used in answers.',
      nextStep: 'Open the lowest-scoring page and fix the blocked sections it lists.',
      instructions: [
        'Start with your most important pages.',
        "Each blocked section lists the reason it can't be extracted.",
        'Re-audit the page after editing it.',
      ],
      primaryActionPath: '/app/aloe/gaps',
      primaryActionLabel: 'Open Gap Intelligence',
    },
  },
  {
    match: 'exact',
    path: '/app/aloe/auto-optimize',
    guide: {
      title: 'Auto-Optimize',
      section: 'ALOE',
      summary:
        'Choose how automatic fixes are, from manual approval of every change to autonomous remediation.',
      nextStep: 'Start with manual approval and raise automation once you trust the fixes.',
      instructions: [
        'Manual approval shows every change before it ships.',
        'Higher levels apply fixes without asking.',
        'You can lower the level at any time.',
      ],
      primaryActionPath: '/app/aloe/gaps',
      primaryActionLabel: 'Open Gap Intelligence',
    },
  },
  {
    match: 'exact',
    path: '/app/aloe/edge',
    guide: {
      title: 'Edge Injection',
      section: 'ALOE',
      summary:
        "Serve answer blocks and schema at the edge to specific AI crawlers, without editing your site's code.",
      nextStep: 'Deploy one answer block to one page, then confirm crawlers receive it.',
      instructions: [
        'Pick a page and the AI crawlers to target.',
        'Preview the injected block before deploying.',
        'Re-audit to confirm the block is picked up.',
      ],
      primaryActionPath: '/app/aloe/pages',
      primaryActionLabel: 'Open page extractability',
    },
  },
  {
    match: 'exact',
    path: '/app/agency',
    guide: {
      title: 'Agency Workspace',
      section: 'Agency',
      summary:
        'Operate multi-client execution with consistent evidence workflows and standardized remediation loops.',
      nextStep: 'Enforce the same analyze-evidence-fix-verify cadence across all managed accounts.',
      instructions: [
        'Use a shared workflow per client.',
        'Track blockers and closure rate.',
        'Report score movement with evidence.',
      ],
      primaryActionPath: '/app/workflow',
      primaryActionLabel: 'Open Workflow',
    },
  },
  {
    match: 'exact',
    path: '/app/badge',
    guide: {
      title: 'Badge Embed',
      section: 'Agency',
      summary: 'Publish live trust/visibility badges to expose current evidence status externally.',
      nextStep: 'Embed the badge on key pages and keep it synced with verified report data.',
      instructions: [
        'Generate embed configuration.',
        'Place badge on high-trust pages.',
        'Confirm updates reflect latest runs.',
      ],
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Open Reports',
    },
  },
  {
    match: 'exact',
    path: '/app/api-docs',
    guide: {
      title: 'API Documentation',
      section: 'Agency',
      summary: 'Reference authenticated endpoints for audits, analytics, and evidence workflows.',
      nextStep:
        'Use scoped keys/tokens and implement deterministic ingestion + publication handlers.',
      instructions: [
        'Review endpoint contracts.',
        'Implement typed integrations.',
        'Validate responses against shared schema.',
      ],
      primaryActionPath: '/app/integrations',
      primaryActionLabel: 'Open Integrations',
      minTier: 'signal',
    },
  },
  {
    match: 'exact',
    path: '/app/settings',
    guide: {
      title: 'Workspace Settings',
      section: 'Account',
      summary: 'Configure workspace behavior, profile defaults, and operational preferences.',
      nextStep: 'Align defaults to your production workflow before scaling team execution.',
      instructions: [
        'Set workspace defaults.',
        'Configure team-visible preferences.',
        'Validate operational consistency.',
      ],
      primaryActionPath: '/app/team',
      primaryActionLabel: 'Manage Team',
    },
  },
  {
    match: 'exact',
    path: '/app/team',
    guide: {
      title: 'Team Management',
      section: 'Account',
      summary: 'Manage execution roles for audits, remediation, and publishing operations.',
      nextStep: 'Assign ownership per workflow stage to remove execution bottlenecks.',
      instructions: [
        'Assign clear role ownership.',
        'Route tasks by workflow stage.',
        'Review delivery throughput weekly.',
      ],
      primaryActionPath: '/app/workflow',
      primaryActionLabel: 'Open Workflow',
    },
  },
  {
    match: 'exact',
    path: '/app/billing',
    guide: {
      title: 'Billing & Plans',
      section: 'Account',
      summary: 'Manage tier entitlements and ensure features match operational scope.',
      nextStep:
        'Use tier capabilities that match your current execution volume and automation needs.',
      instructions: [
        'Review active plan scope.',
        'Confirm feature access requirements.',
        'Adjust tier for execution demands.',
      ],
      primaryActionPath: '/pricing',
      primaryActionLabel: 'View Pricing',
    },
  },
  {
    match: 'exact',
    path: '/app/profile',
    guide: {
      title: 'Profile',
      section: 'Account',
      summary:
        'Manage account identity details used across workspace ownership, reporting, and communication.',
      nextStep:
        'Keep profile and organization metadata current to maintain consistent audit attribution.',
      instructions: [
        'Review account identity fields.',
        'Update organization metadata.',
        'Confirm report attribution accuracy.',
      ],
      primaryActionPath: '/app/settings',
      primaryActionLabel: 'Open Settings',
    },
  },
  {
    match: 'exact',
    path: '/app/referrals',
    guide: {
      title: 'Referrals',
      section: 'Account',
      summary:
        'Track referral performance and partner-driven account growth tied to platform usage.',
      nextStep:
        'Review referral conversion quality and focus on channels with strongest activation outcomes.',
      instructions: [
        'Review referral source quality.',
        'Measure conversion and activation.',
        'Scale highest-performing channels.',
      ],
      primaryActionPath: '/app/billing',
      primaryActionLabel: 'Open Billing',
    },
  },
  {
    match: 'exact',
    path: '/app/compliance-dashboard',
    guide: {
      title: 'Compliance Dashboard',
      section: 'Account',
      summary: 'Monitor compliance posture for operational, policy, and governance requirements.',
      nextStep:
        'Resolve open compliance findings before large-scale publishing or automation rollouts.',
      instructions: [
        'Review open compliance checks.',
        'Assign owners per finding.',
        'Verify closure evidence.',
      ],
      primaryActionPath: '/app/team',
      primaryActionLabel: 'Assign Owners',
    },
  },
  {
    match: 'exact',
    path: '/app/notifications',
    guide: {
      title: 'Notifications',
      section: 'Account',
      summary: 'Configure alerting for audit failures, drift signals, and remediation events.',
      nextStep:
        'Set high-signal alerts only so teams respond quickly without notification fatigue.',
      instructions: [
        'Enable critical drift alerts.',
        'Route alerts to accountable owners.',
        'Tune noisy channels weekly.',
      ],
      primaryActionPath: '/app/settings',
      primaryActionLabel: 'Tune Settings',
    },
  },
  {
    match: 'exact',
    path: '/app/monitors',
    guide: {
      title: 'Monitors',
      section: 'Account',
      summary: 'Every scheduled rescan, competitor monitor, citation check and Brand Check in one list.',
      nextStep: 'Switch off what you do not need, then pick where each monitor sends its alerts.',
      instructions: [
        'Turn each monitor on or off and set how often it runs.',
        'Choose quick check (no AI) or full audit (uses one monthly audit).',
        'Pick email, in-app, Slack or webhook alerts per monitor.',
      ],
      primaryActionPath: '/app/monitors',
      primaryActionLabel: 'Manage monitors',
    },
  },
  {
    match: 'exact',
    path: '/app/admin',
    guide: {
      title: 'Admin Console',
      section: 'Account',
      summary: 'Administer system-level controls for cache, operations, and platform governance.',
      nextStep:
        'Use admin actions with auditability and rollback awareness to avoid production regressions.',
      instructions: [
        'Review pending admin tasks.',
        'Execute controlled operations only.',
        'Validate system health post-action.',
      ],
      primaryActionPath: '/app/compliance-dashboard',
      primaryActionLabel: 'Open Compliance',
    },
  },
  {
    match: 'prefix',
    path: '/app/audits/',
    guide: {
      title: 'Audit Detail',
      section: 'Evidence',
      summary: 'Deep evidence view for one run: findings, gaps, drift, and action recommendations.',
      nextStep: 'Use this as the source of truth for implementation tickets and re-audit criteria.',
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Back to Reports',
    },
  },
  {
    match: 'exact',
    path: '/tools/schema-validator',
    guide: {
      title: 'Schema Validator',
      section: 'Platform Tools',
      summary: 'Validate JSON-LD and structured entities exactly how crawlers consume them.',
      nextStep: 'Fix invalid fields and revalidate before rerunning a full site audit.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Full Audit',
    },
  },
  {
    match: 'exact',
    path: '/app/schema-validator',
    guide: {
      title: 'Schema Validator',
      section: 'Platform Tools',
      summary: 'Validate JSON-LD and structured entities exactly how crawlers consume them.',
      nextStep: 'Fix invalid fields and revalidate before rerunning a full site audit.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Full Audit',
    },
  },
  {
    match: 'exact',
    path: '/tools/robots-checker',
    guide: {
      title: 'Robots Checker',
      section: 'Platform Tools',
      summary: 'Verify crawler access policies for AI answer engines and search bots.',
      nextStep: 'Remove accidental blocks and confirm AI agents can fetch your key pages.',
      primaryActionPath: '/tools/server-headers',
      primaryActionLabel: 'Check Headers',
    },
  },
  {
    match: 'exact',
    path: '/app/robots-checker',
    guide: {
      title: 'Robots Checker',
      section: 'Platform Tools',
      summary: 'Verify crawler access policies for AI answer engines and search bots.',
      nextStep: 'Remove accidental blocks and confirm AI agents can fetch your key pages.',
      primaryActionPath: '/app/server-headers',
      primaryActionLabel: 'Check Headers',
    },
  },
  {
    match: 'exact',
    path: '/tools/content-extractability',
    guide: {
      title: 'Content Extractability',
      section: 'Platform Tools',
      summary: 'Evaluate whether page sections are machine-readable and retrieval-friendly.',
      nextStep:
        'Restructure long prose into direct answer blocks with explicit evidence statements.',
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Route to Fixes',
    },
  },
  {
    match: 'exact',
    path: '/app/content-extractability',
    guide: {
      title: 'Content Extractability',
      section: 'Platform Tools',
      summary: 'Evaluate whether page sections are machine-readable and retrieval-friendly.',
      nextStep:
        'Restructure long prose into direct answer blocks with explicit evidence statements.',
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Route to Fixes',
    },
  },
  {
    match: 'exact',
    path: '/tools/server-headers',
    guide: {
      title: 'Server Headers',
      section: 'Platform Tools',
      summary: 'Review technical trust headers that affect crawler behavior and reliability.',
      nextStep: 'Resolve missing security/caching signals and verify stable HTTP responses.',
      primaryActionPath: '/tools/robots-checker',
      primaryActionLabel: 'Check Robots',
    },
  },
  {
    match: 'exact',
    path: '/app/server-headers',
    guide: {
      title: 'Server Headers',
      section: 'Platform Tools',
      summary: 'Review technical trust headers that affect crawler behavior and reliability.',
      nextStep: 'Resolve missing security/caching signals and verify stable HTTP responses.',
      primaryActionPath: '/app/robots-checker',
      primaryActionLabel: 'Check Robots',
    },
  },
  {
    match: 'exact',
    path: '/tools/language-checker',
    guide: {
      title: 'Language Checker',
      section: 'Platform Tools',
      summary: 'Validate language tagging and clarity so retrieval models map content correctly.',
      nextStep: 'Align language declarations and copy intent per locale.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Audit URL',
    },
  },
  {
    match: 'exact',
    path: '/app/language-checker',
    guide: {
      title: 'Language Checker',
      section: 'Platform Tools',
      summary: 'Validate language tagging and clarity so retrieval models map content correctly.',
      nextStep: 'Align language declarations and copy intent per locale.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Audit URL',
    },
  },
  {
    match: 'exact',
    path: '/app/help',
    guide: {
      title: 'Help Center',
      section: 'Resources',
      summary: 'Access implementation guidance for audit workflows, scoring, and feature usage.',
      nextStep: 'Use task-based guides and route unclear outcomes back into support tickets.',
      primaryActionPath: '/guide',
      primaryActionLabel: 'Open Guide',
    },
  },
  {
    match: 'exact',
    path: '/tools',
    guide: {
      title: 'Platform Tools',
      section: 'Platform Tools',
      summary: 'Use focused diagnostics to isolate technical blockers before full audit reruns.',
      nextStep: 'Run the targeted tool, apply fixes, then verify through a full audit pass.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Full Audit',
    },
  },
  {
    match: 'prefix',
    path: '/tools/',
    guide: {
      title: 'Platform Tools',
      section: 'Platform Tools',
      summary: 'Use focused diagnostics to isolate technical blockers before full audit reruns.',
      nextStep: 'Run the targeted tool, apply fixes, then verify through a full audit pass.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Full Audit',
    },
  },
  {
    match: 'exact',
    path: '/audit/:id',
    guide: {
      title: 'Audit Detail',
      section: 'Evidence',
      summary: 'Deep evidence view for one run: findings, gaps, drift, and action recommendations.',
      nextStep: 'Use this as the source of truth for implementation tickets and re-audit criteria.',
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Back to Reports',
    },
  },
  {
    match: 'exact',
    path: '/app/playbook',
    guide: {
      title: 'AEO Playbook',
      section: 'Resources',
      summary:
        'The full workflow lifecycle for AI citation growth: measure, explain, fix, verify, track, and benchmark — with the 90-day Tech & SaaS glidepath.',
      nextStep:
        'Start with your docs and pricing pages — highest citation leverage for Tech & SaaS.',
      instructions: [
        'Run CITE LEDGER audits on docs and pricing pages first.',
        'Follow the fix prioritization list from highest lift to lowest.',
        'Re-audit every 2 weeks and track score history.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Audit',
    },
  },
  {
    match: 'exact',
    path: '/app/agent-tools',
    guide: {
      title: 'Agent Tools',
      section: 'Resources',
      summary:
        'Manage browser AI agent access to your AiVIS.biz Cite Ledger workspace via WebMCP — connected tools, session consent controls, and discovery endpoints.',
      nextStep: 'Try the Competitor Analysis or Citation Test tools to verify agent connectivity.',
      instructions: [
        'Browser AI agents discover tools automatically via /.well-known/webmcp.json.',
        "Use 'Try' buttons to test each tool with sample params and inspect the response.",
        "Click 'Revoke All Session Consents' to reset agent permissions without signing out.",
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Audit',
    },
  },
  {
    match: 'exact',
    path: '/app/answer-sdk',
    guide: {
      title: 'Answer Inclusion SDK',
      section: 'Resources',
      summary:
        'Generate AI-optimized entity manifests that tell AI systems exactly what your product is and how to cite it. Without these structured manifests, your entity has zero chance of being discovered or cited by AI models.',
      whyItMatters:
        'This page controls the critical step of generating AI-optimized entity manifests that tell AI systems exactly what your product is and how to cite it. Without these structured manifests, your entity has zero chance of being discovered or cited by AI models, making your entire visibility strategy ineffective.',
      nextStep:
        'Fill in your product name, description, and documentation URL — those three fields drive 70% of the readiness score.',
      instructions: [
        "Fill the form and click 'Generate Manifest' to get your readiness score.",
        'Publish generated assets at your domain root (llms.txt, /.ai/entity.json).',
        'Run `npx @aivisguru/cli check --url https://yoursite.com` after publishing to verify.',
        'Then run a full CITE LEDGER audit from /app/scan for evidence-backed findings.',
      ],
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Audit',
    },
  },
  {
    match: 'prefix',
    path: '/app/',
    guide: {
      title: 'Platform Workspace',
      section: 'App',
      summary:
        'Operate the evidence-first loop: audit, verify, remediate, and validate score movement.',
      nextStep: 'Pick one route objective, execute it fully, then log outcomes in your workflow.',
      primaryActionPath: '/app',
      primaryActionLabel: 'Back to Command Center',
    },
  },
];

const PUBLIC_ROUTE_GUIDES: PublicRouteGuideRule[] = [
  {
    match: 'exact',
    path: '/pricing',
    guide: {
      title: 'Pricing',
      section: 'Public',
      summary:
        'Choose the tier that matches your operational execution depth and automation needs.',
      nextStep: 'Match required workflows to tier gates, then start with one audit-to-fix loop.',
      primaryActionPath: '/auth?mode=signup',
      primaryActionLabel: 'Start Free',
    },
  },
  {
    match: 'exact',
    path: '/guide',
    guide: {
      title: 'Implementation Guide',
      section: 'Resources',
      summary:
        'Step-by-step operational guidance for running evidence-first AI visibility workflows.',
      nextStep: 'Follow one complete run: analyze, evidence review, remediation, and verification.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Audit',
    },
  },
  {
    match: 'exact',
    path: '/help',
    guide: {
      title: 'Help Center',
      section: 'Resources',
      summary: 'Troubleshoot product workflows and remove blockers in implementation.',
      nextStep: 'Use task-based guides and route unresolved issues into support.',
      primaryActionPath: '/guide',
      primaryActionLabel: 'Open Guide',
    },
  },
  {
    match: 'exact',
    path: '/api-docs',
    guide: {
      title: 'Public API Documentation',
      section: 'Resources',
      summary: 'Explore endpoint contracts, authentication, and integration patterns.',
      nextStep: 'Implement one deterministic flow first, then expand to automation.',
      primaryActionPath: '/integrations',
      primaryActionLabel: 'Open Integrations',
    },
  },
  {
    match: 'exact',
    path: '/methodology',
    guide: {
      title: 'Methodology',
      section: 'Evidence',
      summary: 'Understand scoring, evidence weighting, and attribution reliability principles.',
      nextStep: 'Use methodology definitions to interpret score changes with confidence.',
      primaryActionPath: '/methodology/cite-ledger',
      primaryActionLabel: 'Read CITE LEDGER',
    },
  },
  {
    match: 'prefix',
    path: '/methodology/',
    guide: {
      title: 'Methodology Reference',
      section: 'Evidence',
      summary:
        'Detailed protocol pages for CITE LEDGER, triple-check, BRAG, and entity resolution.',
      nextStep: 'Translate protocol rules directly into your implementation workflow.',
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'Open Reports',
    },
  },
  {
    match: 'prefix',
    path: '/evidence/',
    guide: {
      title: 'Evidence Library',
      section: 'Evidence',
      summary:
        'Browse ledger artifacts, citation outcomes, and drift logs used to support visibility claims.',
      nextStep: 'Use evidence examples to harden your own audit and remediation process.',
      primaryActionPath: '/app/citations',
      primaryActionLabel: 'Run Citation Test',
    },
  },
  {
    match: 'exact',
    path: '/blog',
    guide: {
      title: 'Blog Library',
      section: 'Resources',
      summary:
        'Operational content on AI visibility systems, retrieval behavior, and implementation patterns.',
      nextStep: 'Pick one playbook and execute it in your current sprint.',
      primaryActionPath: '/app/workflow',
      primaryActionLabel: 'Open Workflow',
    },
  },
  {
    match: 'prefix',
    path: '/blog/',
    guide: {
      title: 'Article',
      section: 'Resources',
      summary:
        'Actionable implementation article with direct relevance to evidence-first execution.',
      nextStep: 'Apply the documented steps to one live URL and verify score movement.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Analyze URL',
    },
  },
  {
    match: 'exact',
    path: '/blogs',
    guide: {
      title: 'Blog Library',
      section: 'Resources',
      summary:
        'Operational content on AI visibility systems, retrieval behavior, and implementation patterns.',
      nextStep: 'Pick one playbook and execute it in your current sprint.',
      primaryActionPath: '/app/workflow',
      primaryActionLabel: 'Open Workflow',
    },
  },
  {
    match: 'prefix',
    path: '/blogs/',
    guide: {
      title: 'Article',
      section: 'Resources',
      summary:
        'Actionable implementation article with direct relevance to evidence-first execution.',
      nextStep: 'Apply the documented steps to one live URL and verify score movement.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Analyze URL',
    },
  },
  {
    match: 'exact',
    path: '/media-kit',
    guide: {
      title: 'Media Kit',
      section: 'Resources',
      summary:
        'Official logo package and deterministic usage rules for press, social, and app icon surfaces.',
      nextStep:
        'Use the primary symbol for small-size contexts and keep the legacy logo for long-form collateral.',
      primaryActionPath: '/media-kit',
      primaryActionLabel: 'Open Media Kit',
    },
  },
  {
    match: 'prefix',
    path: '/platforms',
    guide: {
      title: 'Platform Pages',
      section: 'Resources',
      summary: 'Platform-specific diagnostics and guidance for answer-engine visibility readiness.',
      nextStep: 'Map your platform constraints to the recommended implementation path.',
      primaryActionPath: '/tools/content-extractability',
      primaryActionLabel: 'Run Extractability Check',
    },
  },
  {
    match: 'prefix',
    path: '/problems',
    guide: {
      title: 'Problem Library',
      section: 'Resources',
      summary: 'Root-cause pages for common AI visibility failures and technical trust gaps.',
      nextStep: 'Identify your dominant failure mode and apply the corresponding fix path.',
      primaryActionPath: '/app/score-fix',
      primaryActionLabel: 'Open Score Fix',
    },
  },
  {
    match: 'prefix',
    path: '/signals',
    guide: {
      title: 'Signal Library',
      section: 'Resources',
      summary:
        'Reference pages for technical and semantic signals that drive extractability and citation confidence.',
      nextStep: 'Audit weakest signals first, then verify improvements with a fresh run.',
      primaryActionPath: '/app/scan',
      primaryActionLabel: 'Run Audit',
    },
  },
  {
    match: 'prefix',
    path: '/industries',
    guide: {
      title: 'Industry Playbooks',
      section: 'Resources',
      summary: 'Sector-specific implementation views for evidence-first visibility programs.',
      nextStep: 'Adapt one industry playbook to your entity and query cluster model.',
      primaryActionPath: '/app/pipeline',
      primaryActionLabel: 'Open Pipeline',
    },
  },
  {
    match: 'prefix',
    path: '/compare',
    guide: {
      title: 'Competitive Comparison',
      section: 'Resources',
      summary: 'Compare tool and workflow approaches against an evidence-first operating model.',
      nextStep: 'Extract the winning operational pattern and apply it in your own runbook.',
      primaryActionPath: '/app/competitors',
      primaryActionLabel: 'Compare Competitors',
    },
  },
  {
    match: 'prefix',
    path: '/tools',
    guide: {
      title: 'Free Tools',
      section: 'Platform',
      summary:
        'Diagnostic utilities for schema validation, server headers, robot rules, and content extractability.',
      nextStep: 'Run one tool to surface structural gaps in your implementation.',
      primaryActionPath: '/tools/schema-validator',
      primaryActionLabel: 'Run Schema Validator',
    },
  },
  {
    match: 'prefix',
    path: '/audit/',
    guide: {
      title: 'Audit Details',
      section: 'Core',
      summary:
        'Review evidence from a completed audit showing opportunities, blockers, and citation opportunities.',
      nextStep: 'Route findings into Score Fix for implementation.',
      primaryActionPath: '/app/reports',
      primaryActionLabel: 'View All Reports',
    },
  },
];

export function getRouteGuide(pathname: string): RouteGuide | null {
  const exact = ROUTE_GUIDES.find((rule) => rule.match === 'exact' && rule.path === pathname);
  if (exact) return exact.guide;

  const prefix = ROUTE_GUIDES.find(
    (rule) => rule.match === 'prefix' && pathname.startsWith(rule.path)
  );
  if (prefix) return prefix.guide;

  return null;
}

export function getPublicRouteGuide(pathname: string): RouteGuide | null {
  const exact = PUBLIC_ROUTE_GUIDES.find(
    (rule) => rule.match === 'exact' && rule.path === pathname
  );
  if (exact) return exact.guide;

  const prefix = PUBLIC_ROUTE_GUIDES.find(
    (rule) => rule.match === 'prefix' && pathname.startsWith(rule.path)
  );
  if (prefix) return prefix.guide;

  return null;
}
