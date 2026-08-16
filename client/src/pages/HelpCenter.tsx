// client/src/pages/HelpCenter.tsx
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useSwipeGesture } from '../hooks/useSwipeGesture.js';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildWebPageSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { motion, AnimatePresence } from 'framer-motion';
import { PUBLIC_APP_ORIGIN } from '../config.js';
import Spinner from '../components/Spinner.js';
import ThemeScope from '../components/ThemeScope.js';
import {
  Search,
  Mail,
  BookOpen,
  BarChart3,
  Users,
  FileText,
  CreditCard,
  Shield,
  Zap,
  ArrowLeft,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  HelpCircle,
  Eye,
  FlaskConical,
  Target,
  Plus,
  MessageSquare,
  Clock,
  CheckCircle2,
  AlertCircle,
  Ticket,
  Send,
  X,
  ArrowRight,
  Inbox,
  Filter,
} from 'lucide-react';
import { MARKETING_CLAIMS } from '../constants/marketingClaims.js';
import {
  BRAG_ACRONYM,
  BRAG_EXPANSION,
  BRAG_TRAIL_LABEL,
  SUPPORT_TICKET_CATEGORIES,
} from '@aivis/shared-types';
import {
  CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY,
  CITE_LEDGER_WEIGHT_SUMMARY,
} from '../config/citeLedgerDimensions.js';
import type {
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicket as SupportTicketType,
  SupportTicketStatus,
} from '@aivis/shared-types';
import { useSupportTickets, type MotionState } from '../hooks/useSupportTickets.js';
import { useAuthStore } from '../stores/authStore.js';
import { useTranslation } from 'react-i18next';
import SubtlePagination from '../components/SubtlePagination.js';

/* ────────────────────────────────────────────────────────────────────────────
 * Help Center data
 * ──────────────────────────────────────────────────────────────────────────── */

interface HelpArticle {
  q: string;
  a: string;
  tags: string[];
}

interface HelpCategory {
  id: string;
  label: string;
  icon: React.ElementType;
  description: string;
  linkTo?: string;
  articles: HelpArticle[];
}

const CATEGORIES: HelpCategory[] = [
  {
    id: 'getting-started',
    label: 'Getting Started',
    icon: Zap,
    description: 'First steps: accounts, audits, and scores.',
    articles: [
      {
        q: 'How do I run my first audit?',
        a: 'Sign up, verify your email, then enter any URL on the Dashboard. The audit takes 30-60 seconds and produces an evidence-backed visibility score.',
        tags: ['audit', 'start', 'url', 'dashboard'],
      },
      {
        q: 'What does the visibility score mean?',
        a: `The score is a citation probability indicator, the likelihood that AI answer systems (ChatGPT, Perplexity, Gemini, Claude, Google AI Overviews) will cite your content for relevant queries. It is not a traffic or ranking metric. Ranges: 0-19 Critical (AI cannot access or attribute your content), 20-39 Poor, 40-59 Fair, 60-79 Good, 80-100 Excellent. Most sites score 30-50 on their first audit. The ten scoring families (${CITE_LEDGER_WEIGHT_SUMMARY}) each contribute to the overall score and map to ${CITE_LEDGER_PLAIN_LANGUAGE_SUMMARY}. Hard-blocker caps apply when critical signals are missing.`,
        tags: ['score', 'visibility', 'citation', 'probability', 'categories', 'grades'],
      },
      {
        q: 'Can I audit any website?',
        a: 'You can audit any publicly accessible URL. Private pages, localhost, and IP addresses are blocked in production for security.',
        tags: ['url', 'audit', 'blocked', 'private'],
      },
      {
        q: 'Do I need technical knowledge?',
        a: 'Not at all. Reports are in plain language with prioritized recommendations. Each suggestion tells you what to change and why.',
        tags: ['beginner', 'easy', 'technical'],
      },
      {
        q: 'Where can I see system status and evidence provenance?',
        a: 'Visit /system-status-pipeline for the public infrastructure surface. It documents citation worker activity, audit throughput, extraction checks, fix pipeline execution context, crawler governance checks, schema validation flow, and provenance fields (crawl hash, extraction timestamp, consensus version, scoring revision).',
        tags: ['system status', 'pipeline', 'provenance', 'evidence', 'traceability'],
      },
    ],
  },
  {
    id: 'analysis',
    label: 'Analysis & Scores',
    icon: BarChart3,
    description: 'How audits work, scoring methodology, and understanding results.',
    linkTo: '/guide',
    articles: [
      {
        q: 'What does AiVIS Cite Ledger actually audit?',
        a: 'The scraper extracts 14 evidence signals: title tag, meta description, canonical URL, Open Graph tags, JSON-LD schema blocks, H1-H6 headings, internal/external links, word count, robots meta, image alt text, content body, and HTTPS status.',
        tags: ['audit', 'scrape', 'evidence', 'signals'],
      },
      {
        q: 'How is AI visibility different from SEO?',
        a: 'Traditional SEO targets Google link-based ranking. AI visibility is about whether answer engines can understand, trust, and cite your business when answers replace links. You can rank #1 on Google and still be invisible to ChatGPT if your content lacks clear structure.',
        tags: ['seo', 'ai', 'difference', 'chatgpt'],
      },
      {
        q: 'What is the triple-check pipeline?',
        a: `${MARKETING_CLAIMS.modelAllocation} Signal and Score Fix use the triple-check flow with score adjustment and validation; Score Fix adds an evidence-driven Actual Fix Plan with issue-level implementation checkpoints. Canonical source: ${MARKETING_CLAIMS.modelTruthUrl}.`,
        tags: ['triple-check', 'signal', 'scorefix', 'models', 'pipeline'],
      },
      {
        q: 'Why is my score so low?',
        a: 'Common issues: missing JSON-LD schema, no FAQ markup, thin meta descriptions, no clear H1 tag, insufficient internal linking. Check the recommendations section of your report for exact fixes.',
        tags: ['low score', 'improve', 'fix', 'recommendations'],
      },
      {
        q: 'What is the BRAG evidence system?',
        a: `${BRAG_ACRONYM} (${BRAG_EXPANSION}) is our zero-hallucination methodology. Every finding carries an ev_* evidence ID (ev_title, ev_schema, ev_headings, etc.) linked to a specific scraped element. AI models must cite these IDs for every claim. The Evidence Ledger groups all evidence by category with pass/warn/critical status so you can verify every finding in the ${BRAG_TRAIL_LABEL}.`,
        tags: ['brag', 'evidence', 'ledger', 'ev_', 'methodology', 'hallucination'],
      },
      {
        q: 'What is the Evidence Ledger?',
        a: 'The Evidence Ledger is a full audit trail displayed in your report. It groups all 16+ ev_* evidence points into categories (Meta, Headings, Content, Technical, Links, Social) and shows pass/warn/critical status for each. Recommendations are cross-linked to the evidence they cite, so you can trace any finding back to your actual page content.',
        tags: ['evidence', 'ledger', 'audit trail', 'categories', 'verification'],
      },
    ],
  },
  {
    id: 'bra',
    label: 'BRA Authority Checker',
    icon: Eye,
    description: 'Brand Reputation Authority: Reddit, LinkedIn, Substack, and Medium scanning.',
    linkTo: '/citations',
    articles: [
      {
        q: 'What is the BRA Authority Checker?',
        a: 'A granular authority/citation/backlink checker that audits Reddit, LinkedIn, Substack, and Medium for mentions of your brand. Each result is classified as spammy, direct promo, organic pain/solution, or neutral with a confidence score.',
        tags: ['bra', 'authority', 'reddit', 'linkedin', 'substack', 'medium'],
      },
      {
        q: 'What tier do I need?',
        a: 'Alignment, Signal, or Score Fix. Starter and Observer users see an upgrade prompt. Exact pricing and limits are shown on the live Pricing page. The authority check endpoint is POST /api/citations/authority-check.',
        tags: ['tier', 'paid', 'alignment', 'signal', 'scorefix', 'pricing'],
      },
      {
        q: 'What does content nature classification mean?',
        a: 'Every mention is tagged: "spammy" (low-quality/spam), "direct_promo" (overt self-promotion), "organic_pain_solution" (genuine recommendations), or "neutral" (informational). This helps you separate real authority signals from noise.',
        tags: ['classification', 'spammy', 'promo', 'organic', 'nature'],
      },
      {
        q: 'How is the authority score calculated?',
        a: 'Based on rank position in search results, snippet relevance, platform weight, and backlink presence. Each platform produces a 0-100 score. The overall Authority Index is the average across all four platforms.',
        tags: ['score', 'authority', 'calculation', 'algorithm'],
      },
    ],
  },
  {
    id: 'features',
    label: 'Platform Features',
    icon: FlaskConical,
    description: 'Competitors, citations, reverse engineer, keywords, reports.',
    articles: [
      {
        q: 'What is the Agent Crew pipeline?',
        a: 'Agent Crew is a Signal+ workflow pipeline with three execution modes: audit (citation audit), velocity (accelerated evidence sweep), and growth (autonomous entity-authority operations). It is not a separate billing tier, access requires Signal or higher. The pipeline includes four agent roles: Scout (discovery), Architect (forensic drafting), Publisher (approved distribution), and Auditor (citation-hit verification).',
        tags: ['agent crew', 'pipeline', 'mission control', 'entity authority', 'signal'],
      },
      {
        q: 'How does human approval work before publishing?',
        a: 'Drafts are written to the review queue with evidence links. Approvers can approve, edit, or reject. Every state change is logged so teams can audit who approved what and why before any external post occurs.',
        tags: ['review queue', 'approve', 'edit', 'reject', 'audit log'],
      },
      {
        q: 'How does AiVIS Cite Ledger prevent agent drift and hallucinated claims?',
        a: 'The orchestrator requires evidence-backed inputs from ledger/registry data. Drafts are constrained to forensic prompt policies, and the auditor layer records cited vs uncited outcomes with deterministic evidence hashes.',
        tags: ['drift', 'hallucination', 'evidence', 'ledger', 'auditor'],
      },
      {
        q: 'How does competitor tracking work?',
        a: 'Add up to 1 (Alignment), 10 (Signal), or 10 (Score Fix) competitor URLs. Compare AI visibility scores side-by-side. See where competitors outperform you and what to prioritize.',
        tags: ['competitor', 'compare', 'tracking'],
      },
      {
        q: 'What are the reverse engineer tools?',
        a: 'Four tools: Decompile (break down how an AI answer was built), Ghost (blueprint for appearing in AI answers), Model Diff (compare how different models answer the same query), and Simulate (probabilistic forecast of how answer engines may respond to your site after changes).',
        tags: ['reverse engineer', 'decompile', 'ghost', 'model diff', 'simulate'],
      },
      {
        q: 'What is citation testing?',
        a: 'Available on Starter and higher. Generates realistic, brand-agnostic category queries, runs them across grounded engines (Perplexity, Gemini, GPT-5 mini, Claude, and Grok), and tracks both mention and citation outcomes separately.',
        tags: ['citation', 'test', 'signal', 'scorefix', 'chatgpt', 'perplexity'],
      },
      {
        q: 'Can I export my report?',
        a: 'All plans include shareable report links. Free plan share links are redacted. CSV, PDF, and JSON export is available on paid plans. Free plan results are viewable in-app and saved to analysis history.',
        tags: ['export', 'download', 'share', 'report'],
      },
      {
        q: 'How do share links and public reports work?',
        a: 'After running an audit, click "Share" to generate a public link. Recipients can view the report without logging in. The link is encrypted and expires based on your settings in Settings → Share Link Expiration. Observer shares are redacted; paid tiers get full reports.',
        tags: ['share', 'public', 'report', 'link', 'export'],
      },
      {
        q: 'What is the MCP Server Console?',
        a: 'The MCP (Model Context Protocol) Console connects supported AI assistants like Claude Desktop, Cursor, or Windsurf directly to your AiVIS Cite Ledger workspace. In plain terms: you can run audits and fetch results without leaving your assistant. Technically, it exposes authenticated tool calls for citation tracking, competitor checks, brand integrity workflows, and monitoring endpoints. Requires Alignment or higher.',
        tags: ['mcp', 'server', 'console', 'agent', 'cursor', 'claude', 'protocol'],
      },
      {
        q: 'What is GSC Intelligence?',
        a: 'GSC Intelligence connects your Google Search Console data to AiVIS Cite Ledger. It detects declining pages, surfaces low-CTR opportunities, identifies keyword cannibalization, and merges real search performance data with AI visibility audits. Requires Alignment or higher. Connect via Settings → Search Console.',
        tags: ['gsc', 'google', 'search console', 'intelligence', 'ctr', 'keywords'],
      },
      {
        q: 'How does brand mention tracking work?',
        a: 'AiVIS Cite Ledger scans supported public sources for verified mentions of your brand and stores each observation with a timestamp and source link. In practice, this gives you a brand integrity monitoring timeline you can review by page, source, and trend direction. Use the Mentions page to validate whether trust signals are improving over time. Requires Alignment or higher.',
        tags: ['mentions', 'brand', 'tracking', 'reddit', 'hacker news', 'mastodon'],
      },
      {
        q: 'What is the best 2026 SEO/AEO learning path that actually moves rankings?',
        a: 'Use a practical sequence: (1) finish a modern SEO + AI fundamentals course, (2) implement one evidence-backed sprint on your own site each week, (3) verify movement with Prompt Intelligence and citation timeline data, and (4) keep only tactics that produce ledger-backed citation gains. High-signal programs are those that teach technical audits, content structuring for LLM retrieval, schema implementation, and measurement loops,not vanity metrics. Build around real prompts, entity clarity, and repeated scan → fix → verify cycles.',
        tags: ['course', 'learning', 'seo', 'aeo', 'prompt intelligence', 'rankings', '2026'],
      },
      {
        q: 'Can AiVIS Cite Ledger act as a full SEO/AEO training system for teams?',
        a: 'Yes. Teams can treat the Help Center + Guides + Prompt Intelligence as a practical curriculum: week 1 baseline audit, week 2 schema and entity fixes, week 3 prompt-coverage expansion, week 4 citation stability verification. Repeat monthly. This keeps training tied to traceable scan evidence instead of generic theory and helps teams prioritize changes that improve AI citation inclusion.',
        tags: [
          'training',
          'curriculum',
          'team enablement',
          'help center',
          'guides',
          'citation stability',
        ],
      },
      {
        q: 'What is keyword intelligence?',
        a: 'Keyword Intelligence extracts topical keywords from your audit results and shows how they relate to AI visibility. It identifies primary topics, semantic clusters, and content gaps. Use it to align your content strategy with what AI models look for.',
        tags: ['keywords', 'intelligence', 'topical', 'semantic', 'content'],
      },
      {
        q: 'What is the self-healing pipeline?',
        a: 'The self-healing pipeline turns AiVIS Cite Ledger from a scanner into a scan → diagnose → fix → verify → score-uplift machine. It chains evidence extraction, SSFR rule evaluation, deterministic scoring, fix classification, levelled fixpack generation, and optional rescan verification into a single automated workflow. Requires Alignment or higher.',
        tags: ['pipeline', 'self-healing', 'remediation', 'fixpack', 'rescan', 'scoring'],
      },
      {
        q: 'How do I run the self-healing pipeline?',
        a: 'Navigate to the Pipeline page (Alignment+ required). Enter a URL and choose a remediation mode: Advisory (report only), Assisted (fixpacks generated, you approve before applying), or Autonomous (fixpacks applied automatically). The pipeline scrapes, scores, classifies findings, and generates levelled fixpacks.',
        tags: ['pipeline', 'run', 'advisory', 'assisted', 'autonomous', 'mode'],
      },
      {
        q: 'What are fixpack levels?',
        a: 'Fixpacks are grouped into three levels. L1 (Instant): quick metadata fixes like meta tag rewrites, schema inserts/repairs, crawlability patches, and llms.txt creation. L2 (Structural): heading restructures, trust block additions, internal link patches, and content rewrites. L3 (Codebase): technical config patches and security hardening. Each level shows affected files, expected score uplift, and whether the fix is auto-applicable.',
        tags: ['fixpack', 'level', 'L1', 'L2', 'L3', 'instant', 'structural', 'codebase'],
      },
      {
        q: 'What is rescan verification?',
        a: 'After fixes are applied, trigger a rescan from the pipeline run detail page. AiVIS Cite Ledger re-scrapes the URL, re-scores it against the same 10 AVS-V3 dimensions, and produces an uplift proof showing score-before, score-after, the delta, and per-dimension improvements. This lets you measure the real impact of every fix.',
        tags: ['rescan', 'verification', 'uplift', 'proof', 'delta', 'score'],
      },
      {
        q: 'What are the 10 AVS-V3 scoring dimensions?',
        a: `The ten scoring families are ${CITE_LEDGER_WEIGHT_SUMMARY}. Each dimension is scored deterministically from scraped evidence, no AI calls are involved in the scoring engine. Hard-blocker caps enforce score ceilings when critical signals like robots.txt access or organization schema are missing.`,
        tags: ['scoring', 'dimensions', 'weights', 'hard-blocker', 'deterministic'],
      },
      {
        q: 'What are hard-blocker caps?',
        a: 'If critical evidence is missing, the pipeline caps your overall score regardless of other signals. Blocked AI crawlers (GPTBot/ClaudeBot/PerplexityBot) cap at 60, no title tag caps at 70, missing robots.txt caps at 80, missing Organization schema caps at 75, missing JSON-LD caps at 75. These caps reflect the reality that AI engines cannot cite what they cannot access or identify. Multiple hard blockers stack, the lowest applicable cap wins.',
        tags: ['hard-blocker', 'cap', 'robots', 'schema', 'title', 'ceiling'],
      },
      {
        q: 'What remediation modes are available?',
        a: 'Three modes: Advisory generates a report and fixpacks but takes no action. Assisted generates fixpacks and waits for your approval before marking them for application. Autonomous applies all auto-fixable patches without waiting. You choose the mode when launching a pipeline run.',
        tags: ['remediation', 'mode', 'advisory', 'assisted', 'autonomous', 'approval'],
      },
    ],
  },
  {
    id: 'billing',
    label: 'Plans & Billing',
    icon: CreditCard,
    description: 'Pricing, upgrades, cancellations, and payment questions.',
    linkTo: '/pricing',
    articles: [
      {
        q: 'What are the tiers?',
        a: 'Observer (free), Starter, Alignment, Signal, Agency, and Score Fix tiers are available. Plan limits and pricing are live-configured and always shown on the Pricing page. Starter, Alignment, Signal, and Agency are subscription tiers. Score Fix is a one-time add-on credit pack.',
        tags: ['pricing', 'tiers', 'plans', 'cost'],
      },
      {
        q: 'Can I cancel anytime?',
        a: 'Yes. Subscriptions (Starter/Alignment/Signal/Agency) can be managed from Billing and cancellation takes effect at the end of the current cycle. Score Fix is purchased as a one-time add-on pack.',
        tags: ['cancel', 'subscription', 'billing'],
      },
      {
        q: 'How is usage enforced?',
        a: 'Server-side hard caps. Your tier limit is checked before every analysis request. When you hit your monthly limit, you see a message with the next reset time.',
        tags: ['usage', 'limit', 'cap', 'audits'],
      },
      {
        q: 'How does the referral program work and where are the legal terms?',
        a: 'Use /app/referrals to access your invite link, live reward values, and activation thresholds. Referral rewards are calculated from in-app constants and account status at redemption time. For legal and consent requirements, review /terms and /privacy before running referral campaigns.',
        tags: ['referrals', 'invite', 'credits', 'legal', 'consent', 'terms', 'privacy'],
      },
    ],
  },
  {
    id: 'security',
    label: 'Privacy & Security',
    icon: Shield,
    description: 'Data handling, GDPR, and security information.',
    linkTo: '/privacy',
    articles: [
      {
        q: 'Is my data safe?',
        a: "Payments processed through Stripe (PCI Level 1). We never see card details. Analysis results are cached in our database. We don't sell data or run third-party trackers. Data export and deletion controls are available in Settings.",
        tags: ['data', 'security', 'privacy', 'gdpr', 'stripe'],
      },
      {
        q: 'Can I delete my account?',
        a: 'Yes. Go to Settings → Data Management (GDPR) section. You can download all your data or permanently delete your account and all associated data. The deletion workflow explicitly clears 35 dependent tables before deleting your user row, then relies on ON DELETE CASCADE for remaining linked tables.',
        tags: ['delete', 'account', 'gdpr', 'data'],
      },
      {
        q: 'Does AiVIS Cite Ledger detect malicious websites?',
        a: 'Yes. Every audit includes a real-time threat intelligence audit that runs in parallel with the analysis. We check your URL against URLhaus (known malicious URLs from abuse.ch), Google Safe Browsing API v4 (social engineering, malware, unwanted software), and hostname heuristics (punycode/IDN attacks, risky TLDs like .tk/.ml/.cf, raw IP hosting). Results appear in a Threat Intel banner with risk levels from Low to Critical.',
        tags: ['threat', 'malicious', 'security', 'urlhaus', 'safe browsing', 'audit'],
      },
      {
        q: 'What threat intelligence providers are used?',
        a: 'Three layers: (1) URLhaus from abuse.ch, a database of known malicious URLs with threat types and tags, (2) Google Safe Browsing API v4, which checks for social engineering, malware, and unwanted software, and (3) hostname heuristics that detect punycode homograph attacks, raw IP hosting, suspicious URL patterns, and risky top-level domains.',
        tags: ['urlhaus', 'google', 'safe browsing', 'heuristics', 'providers'],
      },
      {
        q: 'How do I verify dataset visibility capabilities and live feeds?',
        a: 'Signal+ users can validate dataset visibility surfaces from the Dataset and API layers. User-facing routes include /dataset and /visibility-ledger. API surfaces include /api/dataset/visibility/heat (snapshot ranking) and /api/dataset/visibility/stream (SSE updates). Use these together to verify retrieval context, visibility movement, and drift status over time.',
        tags: ['dataset', 'visibility', 'stream', 'heat index', 'signal', 'api'],
      },
      {
        q: 'Which MCP and WebMCP endpoints are live for agent integrations?',
        a: 'Start with discovery manifests at /.well-known/mcp.json and /.well-known/webmcp.json, then call tool endpoints on the API host with valid bearer credentials for your tier. In plain terms, these are the entry points for assistant-based automation. Technically, they expose tool contracts used for citation tracking, competitor workflows, brand integrity checks, and monitoring actions. Use /api-docs and /integrations to confirm current endpoint versions before production setup.',
        tags: ['mcp', 'webmcp', 'manifest', 'agent integration', 'api docs'],
      },
      {
        q: 'How do support ticket triggers and responses work?',
        a: 'Support triggers are available in the Help Center support widget and in the Settings support path. Ticket APIs include /api/support/tickets for list/create, /api/support/tickets/:id for ticket detail updates, and /api/support/tickets/stream for SSE state updates. Authenticated responses return scoped workspace data; unauthenticated calls return authorization errors.',
        tags: ['support', 'tickets', 'stream', 'sse', 'triggers', 'responses'],
      },
      {
        q: 'Where can I verify compliance policy, export, and audit-log endpoints?',
        a: 'Use /api/compliance/policy for the public policy contract and /api/compliance/audit-logs plus /api/compliance/export for authenticated compliance operations. These endpoints back the GDPR data management panel and provide verifiable response payloads for rights handling workflows.',
        tags: ['compliance', 'policy', 'gdpr', 'export', 'audit logs', 'api'],
      },
    ],
  },
  {
    id: 'aeo-content',
    label: 'AEO & Content Strategy',
    icon: Target,
    description:
      'Answer Engine Optimization fundamentals, content formats, and AI-extractable writing.',
    articles: [
      {
        q: 'What is Answer Engine Optimization (AEO)?',
        a: 'Process of structuring content to appear directly in AI-generated answers from ChatGPT, Perplexity, Claude, and Google AI. Goes beyond ranking by requiring schema markup, entity clarity, and direct answer formatting that search ranking alone does not provide.',
        tags: ['aeo', 'answer engine', 'optimization', 'definition'],
      },
      {
        q: 'How is AEO different from traditional SEO?',
        a: "SEO targets Google's link-graph ranking algorithm. AEO targets AI extraction and attribution. A page ranking number one on Google can be completely invisible in AI-generated answers if it lacks structured data and clear entity signals that AI models rely on for citation decisions.",
        tags: ['seo', 'aeo', 'difference', 'ranking'],
      },
      {
        q: 'Which AI platforms should I optimize for first?',
        a: 'Start with Perplexity (live retrieval, widely used for research queries) and Google AI Overview (dominant market share). Then extend to ChatGPT browsing and Claude. Organization schema, FAQ markup, and clean H1-H6 structure produce consistent citation benefits across all four platforms simultaneously.',
        tags: ['perplexity', 'chatgpt', 'claude', 'google', 'platforms', 'priority'],
      },
      {
        q: 'What content formats get cited most often in AI answers?',
        a: 'FAQ blocks (mapped to FAQPage JSON-LD), numbered how-to sections (HowTo schema), definition paragraphs (one sentence, entity-dense), and comparison tables. These map directly to the answer patterns AI models extract. Long essays without structural formatting are rarely cited as direct answers.',
        tags: ['content formats', 'faq', 'how-to', 'schema', 'extractable'],
      },
      {
        q: 'Does content length affect AI citation rates?',
        a: 'Depth matters more than length. A 400-word FAQ page with JSON-LD markup and entity-clear definitions often outperforms a 3,000-word essay without structured formatting. AI models extract specific answers from structured content, not documents, word count is not a citation signal.',
        tags: ['length', 'word count', 'depth', 'citation', 'format'],
      },
      {
        q: 'Does content freshness affect whether AI engines cite me?',
        a: 'Yes. Retrieval-based models like Perplexity weight recency heavily. Including datePublished and dateModified in your Article schema helps confirm freshness to retrieval systems. ChatGPT browsing also factors recency. Stale content without updated timestamps gets deprioritized in live retrieval queries over fresher competing sources.',
        tags: ['freshness', 'date', 'schema', 'perplexity', 'recency', 'dateModified'],
      },
      {
        q: 'What is a findability goal in AiVIS Cite Ledger?',
        a: 'A natural-language query describing what you want to appear for in AI answers. Example: "best project management tool for remote startups." The audit scores how well your content aligns to each goal you enter, showing a coverage percentage and listing which goals have no matching content on your site.',
        tags: ['findability', 'goal', 'query', 'coverage', 'alignment'],
      },
      {
        q: 'How do I write content AI can extract as a direct answer?',
        a: 'State the answer in the first two sentences of every section. Use the question itself as the heading (H2 or H3). Avoid burying answers in JavaScript-rendered components that the scraper cannot reach. Eliminate background context paragraphs that force reading before reaching the actual extractable answer.',
        tags: ['writing', 'direct answer', 'extraction', 'headings', 'structure'],
      },
      {
        q: 'What are semantic clusters and why do they matter for AI citation?',
        a: 'Groups of semantically related terms and entities that AI models use to validate topical authority. A page covering one narrow topic deeply is cited more reliably than a page broadly touching many unrelated topics. Deep topical coverage on a single subject increases your probability of being used as the primary cited source.',
        tags: ['semantic', 'clusters', 'topical authority', 'entity', 'depth'],
      },
      {
        q: 'How often should I update content to stay citation-ready?',
        a: 'Every 3-6 months at minimum, or whenever your industry data changes. AiVIS Cite Ledger scheduled rescans (Alignment+) automate this by running weekly or monthly audits and alerting you when citation-readiness signals decay before they visibly impact your live mention rate or visibility score.',
        tags: ['update', 'freshness', 'scheduled rescan', 'decay', 'maintenance'],
      },
    ],
  },
  {
    id: 'schema-structured-data',
    label: 'Schema & Structured Data',
    icon: FileText,
    description: 'JSON-LD types, validation, CMS support, and schema implementation guidance.',
    articles: [
      {
        q: 'What JSON-LD schema types matter most for AI visibility?',
        a: 'Organization (critical, hard-blocker if absent), WebPage, FAQPage, HowTo, and Article are highest-impact. Organization schema lets AI correctly attribute content to a named business entity. FAQPage and HowTo encode your most extractable answers in machine-readable format that AI models prioritize for direct answer extraction.',
        tags: ['json-ld', 'organization', 'faqpage', 'howto', 'article', 'schema types'],
      },
      {
        q: 'How do I add FAQ schema to my website?',
        a: 'Create a JSON-LD script block with @type FAQPage containing a mainEntity array. Each item needs @type Question with a question name and acceptedAnswer text value. Place it in the page head or before the closing body tag. Score Fix auto-generates ready-to-paste FAQ schema blocks for your existing page content.',
        tags: ['faqpage', 'json-ld', 'implementation', 'mainEntity', 'how to add'],
      },
      {
        q: 'Does my CMS automatically add the right JSON-LD schema?',
        a: 'Most CMSes do not add Organization or FAQPage schema by default. WordPress requires Yoast or RankMath plugins configured correctly. Webflow and Framer need manual code embeds. Squarespace and Wix have extremely limited schema support. Score Fix generates correct schema blocks tailored to your actual page content for any CMS.',
        tags: ['cms', 'wordpress', 'webflow', 'squarespace', 'wix', 'plugin', 'schema'],
      },
      {
        q: 'What is the difference between JSON-LD, Microdata, and RDFa?',
        a: 'JSON-LD is a separate script block, easy to add, maintain, and validate independently of your HTML. Microdata and RDFa embed attributes directly into HTML elements. All three are supported by Google and AI engines, but JSON-LD is the recommended and universally most maintainable format for new schema implementations.',
        tags: ['json-ld', 'microdata', 'rdfa', 'formats', 'difference'],
      },
      {
        q: 'Can I have more than one JSON-LD block on the same page?',
        a: 'Yes. Multiple separate JSON-LD script blocks and single @graph arrays are both valid. AiVIS Cite Ledger reads and validates every JSON-LD block individually during an audit, checking each for completeness, correct property names, and all required fields for that specific @type found on the page.',
        tags: ['multiple', 'json-ld', 'graph', 'blocks', 'validation'],
      },
      {
        q: 'Why does AiVIS Cite Ledger flag my schema as invalid or incomplete?',
        a: 'Common schema errors include: missing @context declaration, wrong @type casing, incorrect property names (sameAs vs SameAs), missing required fields like name or url on Organization, and structural nesting errors. Score Fix generates corrected schema with all required properties resolved, ready to directly replace your broken implementation.',
        tags: ['invalid', 'schema error', 'context', 'type', 'property', 'scorefix'],
      },
      {
        q: 'What is Organization schema and why does AiVIS Cite Ledger treat it as mandatory?',
        a: 'Organization schema declares your business identity to AI engines: name, url, logo, contact point, and sameAs links to verified external profiles. Without it, AI models cannot reliably attribute content to your named brand. AiVIS Cite Ledger applies a hard-blocker score cap of 50 when Organization is absent because unattributed content is effectively uncitable.',
        tags: ['organization', 'identity', 'mandatory', 'hard-blocker', 'cap', 'sameAs', 'brand'],
      },
      {
        q: 'How does HowTo schema increase AI citation rates?',
        a: 'HowTo schema maps numbered instructions to structured machine-readable steps. Perplexity and Google AI Overview extract these steps directly into how-to answer blocks, significantly increasing the probability your content appears as a step-by-step cited guide rather than as unstructured prose that gets paraphrased without attribution.',
        tags: ['howto', 'steps', 'perplexity', 'google', 'citation', 'how-to guide'],
      },
      {
        q: 'What is BreadcrumbList schema and does it help with AI visibility?',
        a: 'BreadcrumbList defines your page hierarchy for crawlers, signaling where a page sits within your content structure. While primarily a Google ranking signal, it also confirms page context and topical relationship to AI models evaluating whether your content is authoritative on a specific subject relative to its parent category.',
        tags: ['breadcrumb', 'hierarchy', 'context', 'schema', 'structure'],
      },
      {
        q: 'How do I validate my schema after adding it?',
        a: "Use Google's Rich Results Test, Schema.org validator, or validator.schema.org for initial checks. AiVIS Cite Ledger re-validates all schema blocks on every audit automatically. After applying Score Fix patches, trigger a rescan to get a new evidence-backed validation report showing exactly which schema types are now complete and which properties were corrected.",
        tags: ['validate', 'rich results', 'schema.org', 'testing', 'scorefix', 'rescan'],
      },
    ],
  },
  {
    id: 'score-improvement',
    label: 'How-To: Improving Your Score',
    icon: BarChart3,
    description: 'Practical steps to raise your visibility score across every audit category.',
    articles: [
      {
        q: 'What is the fastest change I can make to improve my visibility score?',
        a: 'Fix your meta title (under 60 characters, entity-rich) and meta description (120-160 characters, factual) first, both require no developer work and are re-scraped immediately on your next audit. Adding missing Organization JSON-LD schema is the next highest-impact fix and routinely adds 10-20 points in AiVIS Cite Ledger scoring.',
        tags: ['fast fix', 'meta title', 'meta description', 'organization schema', 'quick win'],
      },
      {
        q: 'What visibility score do I need to reliably get cited by AI engines?',
        a: 'AiVIS Cite Ledger research indicates 65+ correlates with consistent Perplexity citation. 80+ produces reliable citation across ChatGPT, Claude, and Google AI Overview simultaneously. Below 40, AI citation is rare and typically coincidental. Improving from 40 to 65 usually requires parallel schema fixes and content restructuring.',
        tags: ['score target', '65', '80', 'citation threshold', 'perplexity', 'chatgpt'],
      },
      {
        q: 'How do I fix a blocked AI crawler warning in my audit?',
        a: 'Open your robots.txt file and check for any Disallow rules targeting GPTBot, ClaudeBot, Google-Extended, or PerplexityBot. Remove or whitelist those rules. Also verify your meta robots tag contains no noindex or nosnippet directives. Rerun your AiVIS Cite Ledger audit after fixing to confirm the warning clears and your score cap lifts.',
        tags: ['robots.txt', 'gptbot', 'claudebot', 'perplexitybot', 'blocked', 'noindex'],
      },
      {
        q: 'How do I improve my Content Depth score?',
        a: 'Add a FAQ section with at least three specific Q&A pairs, expand thin paragraphs to 80+ words each, include at least one numbered how-to section, and add structured bulleted lists to key content blocks. Avoid hiding primary content inside JavaScript components that require user interaction to render, the scraper will not see it.',
        tags: ['content depth', 'faq', 'paragraphs', 'how-to', 'javascript', 'scraper'],
      },
      {
        q: 'My Heading Structure score is low. What should I change?',
        a: 'Confirm a single H1 tag matches your page\'s primary topic statement. Use H2 for major sections and H3 for subsections without ever skipping levels (no H1 → H3 jumps). Replace generic headings like "Our Approach" with keyword-aligned questions or factual statements. Headings are the primary extraction anchor AI models use to understand page structure.',
        tags: ['headings', 'h1', 'h2', 'h3', 'structure', 'hierarchy', 'extraction'],
      },
      {
        q: 'What meta description length performs best for AI extraction?',
        a: '120-160 characters works best. Write it as a single factual sentence that includes your brand name, primary topic, and a specific claim or benefit. Avoid generic phrases like "Welcome to our site" or "Learn more here." Entity-rich meta descriptions are extracted by AI crawlers as a primary compressed summary signal before the page body is processed.',
        tags: ['meta description', 'length', '160 characters', 'entity', 'summary'],
      },
      {
        q: 'Why did my score drop after I updated my website?',
        a: 'Common causes: a CMS plugin update overwrote your JSON-LD schema, JavaScript rendering now hides content blocks from the static scraper, robots.txt was reset during a CMS migration, or an H1 tag was accidentally removed. Use AiVIS Cite Ledger audit history to diff before-and-after evidence points and identify exactly which signal changed.',
        tags: [
          'score drop',
          'cms update',
          'schema overwritten',
          'robots.txt reset',
          'history',
          'diff',
        ],
      },
      {
        q: 'Does page load speed directly affect my visibility score?',
        a: 'Not directly, AiVIS Cite Ledger uses scrape-based evidence, not Lighthouse performance metrics. However, if JavaScript renders your critical content dynamically and the scraper cannot access it, your Content Depth, Heading Structure, and AI Readability scores all drop because those signals simply do not appear in the scraped evidence output.',
        tags: ['page speed', 'lighthouse', 'javascript', 'scraper', 'dynamic content'],
      },
      {
        q: 'How do I improve my AI Readability score specifically?',
        a: 'Write in plain language with sentences under 25 words. Use active voice, provide direct answers at the start of each section, and avoid legal-style hedging or technical jargon without definitions. Pages dense with passive voice, nested conditionals, or qualification-heavy language consistently score below 40 on AI Readability in AiVIS Cite Ledger audits.',
        tags: ['ai readability', 'plain language', 'active voice', 'jargon', 'sentence length'],
      },
      {
        q: 'What does the score improvement chart on the Analytics page show?',
        a: 'It charts your visibility score over time across all audits, showing category-by-category deltas with each run, trend direction, and a leaderboard comparison against tracked competitors when competitor tracking is active. Use it to validate that specific fixes are measurably improving individual categories rather than causing score regressions elsewhere.',
        tags: ['analytics', 'chart', 'trend', 'delta', 'competitors', 'history'],
      },
    ],
  },
  {
    id: 'citation-brand',
    label: 'Citation Testing & Brand Integrity',
    icon: Eye,
    description:
      'How citation tests work, mention rates, false positives, and brand citation strategy.',
    articles: [
      {
        q: 'How does the AiVIS Cite Ledger citation test actually work under the hood?',
        a: 'AiVIS Cite Ledger generates 3-5 natural-language category queries without seeding your brand name, runs each query across grounded engines in repeated passes, and reads structured citation metadata (`url_citation`) from model annotations. It stores both mention and citation signals with per-platform rates so trend analysis reflects discoverability, not one-off model noise.',
        tags: ['citation test', 'how it works', 'queries', 'platforms', 'parallel', 'mention'],
      },
      {
        q: 'What mention rate is considered strong for a brand in AI answers?',
        a: 'Industry average is below 15%. A mention rate above 30% across two or more AI platforms is strong performance. Rates above 60% on a single platform indicate your brand is being used as a primary reference source for that query category, which is the target for authority-based content and citation strategies.',
        tags: ['mention rate', 'benchmark', '15%', '30%', '60%', 'strong', 'average'],
      },
      {
        q: "Why isn't my brand mentioned even though I rank well on Google?",
        a: "Ranking and citation are separate mechanisms. AI citation depends on machine-readable schema, entity resolution, content extractability, and whether your brand exists in the AI model's training data or real-time retrieval index in a citable format. High domain authority and PageRank have no direct bearing on AI citation rates.",
        tags: ['not cited', 'ranking', 'domain authority', 'schema', 'retrieval', 'entity'],
      },
      {
        q: 'What is a false positive in citation test results?',
        a: 'A false positive occurs when an AI response includes your brand name in a negative, tangential, or generic context unrelated to a real recommendation. AiVIS Cite Ledger detects these through a citation revalidation service that applies contextual gates, negative mention detection, substantive support checks, and quality thresholds, to stored citation excerpts automatically.',
        tags: ['false positive', 'negative context', 'revalidation', 'gates', 'quality threshold'],
      },
      {
        q: 'How can I increase my brand mention rate in AI answers?',
        a: 'Strengthen Organization schema with complete sameAs links to LinkedIn, Crunchbase, and G2. Publish FAQ content that uses your brand name in direct answer positions. Earn mentions from high-authority off-page sources AI models reference. Then rerun AiVIS Cite Ledger citation tests to measure the before-and-after delta in your mention rate across each platform.',
        tags: [
          'increase mentions',
          'organization schema',
          'sameAs',
          'off-page',
          'FAQ content',
          'delta',
        ],
      },
      {
        q: 'Can I test specific queries I care about instead of auto-generated ones?',
        a: 'Yes. On the Citations page when starting a new test, enter custom queries manually alongside or instead of auto-generated suggestions. This lets you test brand-specific use cases like "best tool for X" comparisons or queries where competitors dominate your space, directly measuring your citation gap on the queries that matter most commercially.',
        tags: ['custom queries', 'manual', 'competitor', 'citation gap', 'specific queries'],
      },
      {
        q: 'What AI platforms does AiVIS Cite Ledger test citations against?',
        a: 'The default engine set includes Perplexity Sonar plus native-web grounded runs on Gemini, GPT-5 mini, Claude Sonnet, and Grok through OpenRouter. Results are reported per engine and per query because retrieval behavior differs across model families and over time.',
        tags: ['chatgpt', 'perplexity', 'claude', 'google', 'platforms', 'api', 'per-platform'],
      },
      {
        q: 'What is the mention quality score and how is it calculated?',
        a: 'A 0-100 score assigned to each citation result. Factors include: excerpt length and specificity, whether your brand appears as a primary recommendation versus buried in a list of many, competitive context, URL attribution presence, and whether the mention context is positive, neutral, or incidental. Results below 15 are auto-routed to the citation revalidation service.',
        tags: ['mention quality', 'score', 'calculation', '0-100', 'revalidation', 'excerpt'],
      },
      {
        q: 'How does AiVIS Cite Ledger track citation trends over time?',
        a: 'Every citation test result is stored with a timestamp. The Citations page charts mention rate, average quality score, and platform breakdown across all test runs chronologically. You can compare tests run weeks or months apart to detect gradual citation decay. Drop alerts trigger automatically when rate falls more than 15% between consecutive runs.',
        tags: ['trends', 'timeline', 'chronological', 'citation decay', 'drop alert', '15%'],
      },
      {
        q: 'What is a citation drop alert and what triggers it?',
        a: 'An automated notification that fires when your mention rate drops significantly between two consecutive citation test cycles. AiVIS Cite Ledger compares the most recent test against the previous one and alerts you with the previous rate, current rate, and drop magnitude so you can investigate which queries or platforms drove the decline.',
        tags: [
          'drop alert',
          'notification',
          'rate drop',
          'consecutive',
          'magnitude',
          'investigate',
        ],
      },
    ],
  },
  {
    id: 'ai-llm-tech',
    label: 'AI & LLM Technology',
    icon: BookOpen,
    description:
      'How AI models work, training cutoffs, entity resolution, hallucinations, and RAG.',
    articles: [
      {
        q: 'Why do different AI models cite different sources for the same query?',
        a: "Each model has a different training dataset, training cutoff date, and retrieval mechanism. Perplexity uses live web retrieval. ChatGPT relies on training data plus optional browsing. Claude prioritizes context window accuracy. A source prominent in one model's training corpus may be completely unknown to another model with a different cutoff or retrieval index.",
        tags: [
          'models differ',
          'training data',
          'cutoff',
          'retrieval',
          'chatgpt',
          'perplexity',
          'claude',
        ],
      },
      {
        q: 'What is a training cutoff and how does it affect my visibility?',
        a: "The date after which an AI model stopped ingesting new training data. Sites that launched, changed significantly, or published new content after a model's cutoff will not appear in non-retrieval-based answers from that model. Perplexity and Bing Chat are less affected because they use real-time retrieval to supplement training knowledge continuously.",
        tags: [
          'training cutoff',
          'launch date',
          'perplexity',
          'bing',
          'real-time retrieval',
          'new content',
        ],
      },
      {
        q: 'How do AI models decide which sources to cite in their answers?',
        a: 'Citation inclusion is usually a pipeline decision, not a single factor decision: entity identification, identity resolution, semantic consistency, retrieval ranking, and confidence thresholds at answer time. Schema helps only when it reinforces visible content and stable entity identifiers. The practical goal is retrieval confidence: the model can repeatedly resolve your entity and safely attribute a claim to your URL across query variants.',
        tags: [
          'citation decision',
          'source quality',
          'entity resolution',
          'schema',
          'browsing',
          'factors',
        ],
      },
      {
        q: 'What is GEO (Generative Engine Optimization) and how does it differ from AEO?',
        a: 'GEO specifically targets AI systems that generate answers, Perplexity, ChatGPT, Google AI Overview, Claude. AEO is the broader practice of optimizing for answer engines generally, which includes voice search and featured snippets. In practice the two overlap heavily, as both require structured data, entity clarity, and extractable content for reliable citation.',
        tags: ['geo', 'generative engine', 'aeo', 'difference', 'perplexity', 'voice search'],
      },
      {
        q: "Does my website need to be in Google's index to be cited by AI engines?",
        a: "Not universally. Perplexity and Bing Chat maintain independent retrieval indices. However, Google AI Overview and ChatGPT browsing are heavily influenced by Google's crawl and index. Strong Google indexation remains a prerequisite for most AI citation pathways, so confirming you are indexed should be verified before focusing exclusively on schema optimization.",
        tags: ['google index', 'indexed', 'perplexity', 'bing', 'chatgpt browsing', 'prerequisite'],
      },
      {
        q: 'What is entity resolution and why does it affect my AI citation rate?',
        a: 'Entity resolution is the process where systems decide whether multiple references point to the same entity. If your brand string, domain, founder association, and topic context are inconsistent, models split your identity across fragments and reduce attribution confidence. Higher resolution consistency increases citation probability because retrieval and grounding systems can resolve your entity deterministically.',
        tags: [
          'entity resolution',
          'knowledge graph',
          'brand name',
          'consistency',
          'attribution confidence',
        ],
      },
      {
        q: 'Does adding a Knowledge Graph API key make my site citable by itself?',
        a: 'No. A KG key improves entity disambiguation signals and collision detection, but it does not guarantee citation inclusion. Citation outcomes still depend on semantic consistency, evidence-backed content structure, crawler access, and retrieval confidence during answer generation. The key is useful inside ingestion and enrichment workflows, not as standalone front-end markup decoration.',
        tags: [
          'knowledge graph key',
          'entity disambiguation',
          'citation inclusion',
          'retrieval confidence',
          'ingestion',
        ],
      },
      {
        q: 'What is a canonical entity fingerprint and why does it matter?',
        a: 'A canonical entity fingerprint is a stable identity bundle: canonical domain, normalized brand name, founder linkage, sameAs references, category descriptors, and recurring topic associations. This bundle helps systems map scattered mentions back to one resolvable entity node. In practice, fingerprints reduce false collisions and improve repeated attribution across Google AI Overviews, ChatGPT retrieval, Perplexity, Claude, and Copilot contexts.',
        tags: [
          'canonical entity fingerprint',
          'identity bundle',
          'sameAs',
          'attribution',
          'entity node',
        ],
      },
      {
        q: 'What is a hallucination in AI and can it create false information about my brand?',
        a: 'A hallucination is when an AI model generates claims not grounded in actual source data. For brands, this can mean the model invents details about your product or confuses you with a similar competitor. AiVIS Cite Ledger citation testing detects hallucinated or false-context mentions through its revalidation service and automatically flags them as false positives.',
        tags: [
          'hallucination',
          'false information',
          'brand confusion',
          'false positive',
          'revalidation',
        ],
      },
      {
        q: 'Can I make AI models stop citing my competitors and start citing me instead?',
        a: 'You cannot suppress competitor citations directly. But you can outperform them structurally: stronger entity clarity, more comprehensive FAQ and HowTo schema, broader off-page mentions across trusted sources, and higher citation test performance give AI models statistically more reasons to cite you over them. The strategy is becoming a better-verified source, not removing a competing one.',
        tags: ['competitors', 'outperform', 'entity clarity', 'schema', 'strategy', 'suppress'],
      },
      {
        q: 'What is retrieval-augmented generation (RAG) and why does it matter for my site?',
        a: 'RAG is an architecture where AI models query external sources in real-time to supplement their static training knowledge. Perplexity, Bing Chat, and Google AI Overview all use RAG-style retrieval. Being indexed, structurally readable, and schema-complete is essential for appearing in RAG-powered answers because retrieval quality directly determines citation frequency.',
        tags: [
          'rag',
          'retrieval-augmented generation',
          'perplexity',
          'bing chat',
          'real-time',
          'indexed',
        ],
      },
      {
        q: 'How do Perplexity, ChatGPT, and Claude differ in how they attribute sources?',
        a: 'Perplexity uses live retrieval and shows numbered source citations inline with every answer. ChatGPT with browsing enabled shows source URLs but often omits them for training-knowledge-based responses. Claude is most conservative, prioritizing accuracy over attribution. Google AI Overview integrates citations from its trusted organic search index rather than arbitrary web retrieval.',
        tags: ['perplexity', 'chatgpt', 'claude', 'attribution', 'inline citations', 'differences'],
      },
    ],
  },
  {
    id: 'api-integrations',
    label: 'API & Integrations',
    icon: ArrowRight,
    description: 'API keys, OAuth, webhooks, MCP Console, CI/CD integration, and rate limits.',
    articles: [
      {
        q: 'How do I generate an AiVIS Cite Ledger API key?',
        a: 'Go to Settings → API and Integrations → Generate API Key. Keys are prefixed with avis_ and tied to your account tier. API access is available on Alignment+ plans. API keys are shown only once at generation, store them immediately in a secrets manager or environment variable because they cannot be retrieved again after leaving the page.',
        tags: ['api key', 'generate', 'avis_', 'settings', 'secrets manager', 'alignment'],
      },
      {
        q: 'What can I do with the AiVIS Cite Ledger REST API?',
        a: 'Run audits programmatically, retrieve full audit history, pull analytics data, access reverse-engineer tool outputs, query competitor tracking records, and manage scheduled rescans, all via standard HTTP requests. The complete OpenAPI 3.0.3 specification is available at /api/v1/openapi.json for importing into Postman, Insomnia, or any API client.',
        tags: ['rest api', 'audit', 'analytics', 'openapi', 'postman', 'programmatic'],
      },
      {
        q: 'Does AiVIS Cite Ledger support OAuth 2.0 for third-party integrations?',
        a: 'Yes, OAuth 2.0 per RFC 6749 is supported. Available scopes are read:audits, read:analytics, and write:audits. Register your OAuth client through the API to receive a client_id and secret, then use the standard authorize and token exchange flow to obtain short-lived avist_ access tokens for third-party integrations.',
        tags: ['oauth', 'oauth 2.0', 'rfc 6749', 'scopes', 'avist_', 'third-party'],
      },
      {
        q: 'How do I integrate AiVIS Cite Ledger into my CI/CD deploy pipeline?',
        a: 'Use your avis_ API key to POST to /api/v1/audits after each deployment completes. Configure a webhook at Settings → Webhooks to receive a score-change notification when the post-deploy audit finishes. This creates a continuous visibility verification loop where every code deploy automatically triggers an audit and flags score regressions before they compound.',
        tags: ['ci/cd', 'deploy', 'pipeline', 'webhook', 'regression', 'automation'],
      },
      {
        q: 'What does the AiVIS Cite Ledger Auto Score Fix PR GitHub App do and what permissions does it request?',
        a: 'The GitHub App connects a repository directly to AiVIS Cite Ledger Auto Score Fix so the platform can turn evidence-backed findings into pull requests without storing broad personal access tokens. It requests Contents: write, Pull requests: write, and Metadata: read so it can create a remediation branch, commit targeted changes, and open a PR against the selected repository or organization installation.',
        tags: [
          'github app',
          'auto score fix',
          'permissions',
          'contents write',
          'pull requests write',
          'metadata read',
        ],
      },
      {
        q: 'What is the MCP Server Console and who should use it?',
        a: 'The MCP Console exposes 15+ AiVIS Cite Ledger tools to supported AI assistants, including Claude Desktop, Cursor, and Windsurf, through the Model Context Protocol standard. Use it when you want citation tracking, competitor analysis, brand integrity diagnostics, and monitoring actions to run directly inside your assistant workflow. Requires Alignment+ tier and valid workspace credentials.',
        tags: [
          'mcp',
          'model context protocol',
          'claude desktop',
          'cursor',
          'windsurf',
          'coding agent',
        ],
      },
      {
        q: 'How do I connect Claude Desktop to AiVIS Cite Ledger via MCP?',
        a: 'Navigate to Help → MCP Console, copy your MCP endpoint URL and authorization token. Add them to your Claude Desktop configuration file under mcpServers with a descriptive name. Save and restart Claude Desktop. All AiVIS Cite Ledger tools then appear as native capabilities inside every Claude conversation without switching context.',
        tags: ['claude desktop', 'mcp config', 'endpoint', 'token', 'mcpServers', 'setup'],
      },
      {
        q: 'How do webhooks work in AiVIS Cite Ledger and how do I set one up?',
        a: 'Webhooks deliver real-time JSON payloads to your server when platform events occur, audit completed, score dropped, citation alert triggered, rescan finished. Configure them at Settings → Webhooks by providing your target URL. AiVIS Cite Ledger sends POST requests with an HMAC-SHA256 signature in the X-Signature header for cryptographic payload verification.',
        tags: ['webhooks', 'events', 'payload', 'hmac', 'x-signature', 'real-time', 'setup'],
      },
      {
        q: 'How do I verify that an AiVIS Cite Ledger webhook payload has not been tampered with?',
        a: 'Every webhook request includes an X-Signature header containing an HMAC-SHA256 hash of the raw request body signed with your webhook secret. Compute the same hash server-side using your stored secret and compare byte-by-byte. Reject any payload where signatures do not match to prevent replay attacks and request forgery from untrusted sources.',
        tags: [
          'webhook verification',
          'hmac-sha256',
          'x-signature',
          'replay attack',
          'forgery',
          'security',
        ],
      },
      {
        q: 'Can I schedule automated audits via the AiVIS Cite Ledger API?',
        a: 'Yes. Scheduled rescans (Alignment+ tiers) support daily, weekly, and monthly intervals configurable from the dashboard or via the API. POST to /api/v1/audits with a schedule parameter to set up recurring runs. Results are delivered via webhook or retrievable at GET /api/v1/audits with status and date-range filtering available.',
        tags: ['scheduled', 'automated audits', 'daily', 'weekly', 'monthly', 'api scheduling'],
      },
      {
        q: 'What rate limits apply to the AiVIS Cite Ledger external API?',
        a: 'Tier-based limits apply. Signal: 5,000 API requests per month. Score Fix: 5,000 API requests per month. Agency: 20,000 API requests per month. Requests exceeding the limit receive a 429 Too Many Requests response with a Retry-After header showing the next reset time. Scan quotas are tracked separately and displayed in Settings alongside API usage.',
        tags: [
          'rate limits',
          '429',
          'retry-after',
          'alignment',
          'signal',
          'scorefix',
          'monthly quota',
        ],
      },
    ],
  },
];

type HelpLocale = 'en' | 'es' | 'de' | 'fr' | 'uk';

const HELP_UI_COPY: Record<
  HelpLocale,
  {
    title: string;
    navKnowledge: string;
    navGuides: string;
    navTickets: string;
    newTicket: string;
    searchPlaceholder: string;
    noResultsPrefix: string;
    clearSearch: string;
    ctaTitle: string;
    ctaBody: string;
    submitTicket: string;
    signInSubmit: string;
    emailSupport: string;
  }
> = {
  en: {
    title: 'Help Center',
    navKnowledge: 'Knowledge Base',
    navGuides: 'Learning Guides',
    navTickets: 'My Tickets',
    newTicket: 'New Ticket',
    searchPlaceholder: 'Try: first audit, low score, schema fix, pricing, support ticket',
    noResultsPrefix: 'No articles match',
    clearSearch: 'Clear search',
    ctaTitle: "Can't find what you need?",
    ctaBody:
      'Submit a support ticket and our team will respond within 24 hours. Or chat with AiVIS Cite Ledger Guide for instant help.',
    submitTicket: 'Submit a Ticket',
    signInSubmit: 'Sign in to Submit Tickets',
    emailSupport: 'Email Support',
  },
  es: {
    title: 'Centro de Ayuda',
    navKnowledge: 'Base de Conocimiento',
    navGuides: 'Guias de Aprendizaje',
    navTickets: 'Mis Tickets',
    newTicket: 'Nuevo Ticket',
    searchPlaceholder: 'Buscar articulos, temas y funciones...',
    noResultsPrefix: 'No hay articulos que coincidan con',
    clearSearch: 'Limpiar busqueda',
    ctaTitle: 'No encuentras lo que necesitas?',
    ctaBody:
      'Envia un ticket de soporte y nuestro equipo respondera en menos de 24 horas. O conversa con AiVIS Cite Ledger Guide para ayuda inmediata.',
    submitTicket: 'Enviar Ticket',
    signInSubmit: 'Inicia sesion para enviar tickets',
    emailSupport: 'Soporte por email',
  },
  de: {
    title: 'Hilfezentrum',
    navKnowledge: 'Wissensdatenbank',
    navGuides: 'Lernleitfaeden',
    navTickets: 'Meine Tickets',
    newTicket: 'Neues Ticket',
    searchPlaceholder: 'Artikel, Themen und Funktionen durchsuchen...',
    noResultsPrefix: 'Keine Artikel gefunden fuer',
    clearSearch: 'Suche loeschen',
    ctaTitle: 'Nicht gefunden, was du brauchst?',
    ctaBody:
      'Sende ein Support-Ticket und unser Team antwortet innerhalb von 24 Stunden. Oder nutze den AiVIS Cite Ledger Guide fuer Soforthilfe.',
    submitTicket: 'Ticket senden',
    signInSubmit: 'Anmelden, um Tickets zu senden',
    emailSupport: 'Support per E-Mail',
  },
  fr: {
    title: 'Centre d aide',
    navKnowledge: 'Base de connaissances',
    navGuides: 'Guides d apprentissage',
    navTickets: 'Mes tickets',
    newTicket: 'Nouveau ticket',
    searchPlaceholder: 'Rechercher des articles, sujets et fonctions...',
    noResultsPrefix: 'Aucun article ne correspond a',
    clearSearch: 'Effacer la recherche',
    ctaTitle: 'Vous ne trouvez pas ce dont vous avez besoin ?',
    ctaBody:
      'Envoyez un ticket support et notre equipe repondra sous 24 heures. Ou discutez avec AiVIS Cite Ledger Guide pour une aide immediate.',
    submitTicket: 'Envoyer un ticket',
    signInSubmit: 'Connectez-vous pour envoyer des tickets',
    emailSupport: 'Support par email',
  },
  uk: {
    title: 'Центр допомоги',
    navKnowledge: 'База знань',
    navGuides: 'Навчальні гайди',
    navTickets: 'Мої тікети',
    newTicket: 'Новий тікет',
    searchPlaceholder: 'Пошук статей, тем і функцій...',
    noResultsPrefix: 'Немає статей за запитом',
    clearSearch: 'Очистити пошук',
    ctaTitle: 'Не знайшли потрібне?',
    ctaBody:
      'Створіть тікет підтримки, і команда відповість протягом 24 годин. Або скористайтеся AiVIS Cite Ledger Guide для швидкої допомоги.',
    submitTicket: 'Створити тікет',
    signInSubmit: 'Увійдіть, щоб створювати тікети',
    emailSupport: 'Підтримка email',
  },
} as const;

const CATEGORY_LABELS: Record<
  string,
  Record<'es' | 'de' | 'fr' | 'uk', { label: string; description: string }>
> = {
  'getting-started': {
    es: {
      label: 'Primeros Pasos',
      description: 'Primeros pasos: cuentas, auditorias y puntuaciones.',
    },
    de: { label: 'Erste Schritte', description: 'Erste Schritte: Konten, Audits und Scores.' },
    fr: {
      label: 'Demarrage',
      description: 'Premieres etapes: comptes, audits et scores.',
    },
    uk: { label: 'Початок роботи', description: 'Перші кроки: акаунти, аудити та оцінки.' },
  },
  analysis: {
    es: {
      label: 'Analisis y Puntuaciones',
      description: 'Como funcionan las auditorias y como interpretar resultados.',
    },
    de: {
      label: 'Analyse und Scores',
      description: 'Wie Audits funktionieren und wie Ergebnisse zu lesen sind.',
    },
    fr: {
      label: 'Analyse et scores',
      description: 'Comment fonctionnent les audits et comment lire les resultats.',
    },
    uk: { label: 'Аналіз і оцінки', description: 'Як працюють аудити та як читати результати.' },
  },
  bra: {
    es: {
      label: 'Verificador BRA Authority',
      description: 'Escaneo de reputacion y autoridad en plataformas clave.',
    },
    de: {
      label: 'BRA Authority Checker',
      description: 'Reputations- und Autoritaetspruefung auf wichtigen Plattformen.',
    },
    fr: {
      label: 'Verificateur d autorite BRA',
      description: 'Verification de reputation et d autorite sur les plateformes cle.',
    },
    uk: {
      label: 'Перевірка BRA Authority',
      description: 'Перевірка репутації та авторитетності на ключових платформах.',
    },
  },
  features: {
    es: {
      label: 'Funciones de Plataforma',
      description: 'Competidores, citas, ingenieria inversa, keywords y reportes.',
    },
    de: {
      label: 'Plattformfunktionen',
      description: 'Wettbewerber, Zitate, Reverse Engineering, Keywords und Reports.',
    },
    fr: {
      label: 'Fonctionnalites de la plateforme',
      description: 'Concurrents, citations, retro-ingenierie, mots-cles et rapports.',
    },
    uk: {
      label: 'Функції платформи',
      description: 'Конкуренти, цитування, reverse engineering, ключові слова та звіти.',
    },
  },
  billing: {
    es: { label: 'Planes y Facturacion', description: 'Precios, upgrades, cancelaciones y pagos.' },
    de: {
      label: 'Plaene und Abrechnung',
      description: 'Preise, Upgrades, Kuendigungen und Zahlung.',
    },
    fr: {
      label: 'Plans et facturation',
      description: 'Tarifs, upgrades, annulations et paiements.',
    },
    uk: { label: 'Плани й білінг', description: 'Ціни, апгрейди, скасування та оплати.' },
  },
  security: {
    es: {
      label: 'Privacidad y Seguridad',
      description: 'Manejo de datos, GDPR e informacion de seguridad.',
    },
    de: {
      label: 'Datenschutz und Sicherheit',
      description: 'Datenverarbeitung, DSGVO und Sicherheitsinformationen.',
    },
    fr: {
      label: 'Confidentialite et securite',
      description: 'Gestion des donnees, RGPD et informations de securite.',
    },
    uk: {
      label: 'Приватність і безпека',
      description: 'Обробка даних, GDPR і інформація про безпеку.',
    },
  },
  'aeo-content': {
    es: {
      label: 'AEO y Estrategia de Contenido',
      description: 'Fundamentos de AEO y formatos de contenido extraibles.',
    },
    de: {
      label: 'AEO und Content-Strategie',
      description: 'AEO-Grundlagen und extrahierbare Content-Formate.',
    },
    fr: {
      label: 'AEO et strategie de contenu',
      description: 'Fondamentaux AEO et formats de contenu extractibles.',
    },
    uk: {
      label: 'AEO та контент-стратегія',
      description: 'Основи AEO та формати контенту, придатні до екстракції.',
    },
  },
  'schema-structured-data': {
    es: {
      label: 'Schema y Datos Estructurados',
      description: 'Tipos JSON-LD, validacion e implementacion.',
    },
    de: {
      label: 'Schema und strukturierte Daten',
      description: 'JSON-LD-Typen, Validierung und Implementierung.',
    },
    fr: {
      label: 'Schema et donnees structurees',
      description: 'Types JSON-LD, validation et implementation.',
    },
    uk: {
      label: 'Schema та структуровані дані',
      description: 'JSON-LD типи, валідація та впровадження.',
    },
  },
  'score-improvement': {
    es: {
      label: 'Como mejorar tu puntuacion',
      description: 'Pasos practicos para subir tu score de visibilidad.',
    },
    de: {
      label: 'So verbesserst du deinen Score',
      description: 'Praktische Schritte zur Steigerung des Sichtbarkeits-Scores.',
    },
    fr: {
      label: 'Comment ameliorer votre score',
      description: 'Etapes pratiques pour augmenter votre score de visibilite.',
    },
    uk: {
      label: 'Як покращити оцінку',
      description: 'Практичні кроки для підвищення вашого score видимості.',
    },
  },
  'citation-brand': {
    es: {
      label: 'Pruebas de Citas y Visibilidad de Marca',
      description: 'Menciones, falsos positivos y estrategia de citacion.',
    },
    de: {
      label: 'Zitationstests und Marken-Sichtbarkeit',
      description: 'Erwaehnungsraten, False Positives und Zitierstrategie.',
    },
    fr: {
      label: 'Tests de citation et visibilite de marque',
      description: 'Mentions, faux positifs et strategie de citation.',
    },
    uk: {
      label: 'Тести цитування та видимість бренду',
      description: 'Згадки, false positive і стратегія цитування.',
    },
  },
};

function normalizeLocale(raw?: string): HelpLocale {
  const normalized = String(raw || 'en').toLowerCase();
  if (normalized.startsWith('es')) return 'es';
  if (normalized.startsWith('de')) return 'de';
  if (normalized.startsWith('fr')) return 'fr';
  if (normalized.startsWith('uk') || normalized.startsWith('ua')) return 'uk';
  return 'en';
}

const QUICK_LINKS = [
  { label: 'Command Center', to: '/app/scan', icon: BarChart3 },
  { label: 'Run Scan', to: '/app/scan', icon: Zap },
  { label: 'Observe', to: '/app/evidence', icon: BookOpen },
  { label: 'Diagnose', to: '/app/answer-presence', icon: HelpCircle },
  { label: 'Pricing', to: '/pricing', icon: CreditCard },
  { label: 'Settings', to: '/app/settings', icon: Shield },
];

/* ────────────────────────────────────────────────────────────────────────────
 * Ticket status helpers
 * ──────────────────────────────────────────────────────────────────────────── */
const STATUS_META: Record<
  SupportTicketStatus,
  { label: string; color: string; bg: string; icon: React.ElementType }
> = {
  open: {
    label: 'Open',
    color: 'text-cyan-300',
    bg: 'bg-cyan-500/15 border-cyan-400/30',
    icon: Inbox,
  },
  in_progress: {
    label: 'In Progress',
    color: 'text-amber-300',
    bg: 'bg-amber-500/15 border-amber-400/30',
    icon: Clock,
  },
  waiting_on_customer: {
    label: 'Awaiting Reply',
    color: 'text-orange-300',
    bg: 'bg-orange-500/15 border-orange-400/30',
    icon: MessageSquare,
  },
  resolved: {
    label: 'Resolved',
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/15 border-emerald-400/30',
    icon: CheckCircle2,
  },
  closed: {
    label: 'Closed',
    color: 'text-white/40',
    bg: 'bg-white/5 border-white/10',
    icon: CheckCircle2,
  },
};

const PRIORITY_META: Record<string, { label: string; dot: string }> = {
  low: { label: 'Low', dot: 'bg-white/30' },
  normal: { label: 'Normal', dot: 'bg-cyan-400' },
  high: { label: 'High', dot: 'bg-amber-400' },
  urgent: { label: 'Urgent', dot: 'bg-red-400' },
};

type HelpTab = 'knowledge' | 'guides' | 'tickets' | 'new-ticket' | 'ticket-detail';

type TicketFilter = SupportTicketStatus | 'all';

type GuideId = 'seo' | 'aeo' | 'geo' | 'playbook' | 'entity' | 'competitive';

interface LearningGuide {
  id: GuideId;
  title: string;
  subtitle: string;
  icon: React.ElementType;
  available: boolean;
}

const LEARNING_GUIDES: LearningGuide[] = [
  {
    id: 'seo',
    title: 'SEO',
    subtitle: 'Search Engine Optimization',
    icon: Target,
    available: true,
  },
  {
    id: 'aeo',
    title: 'AEO',
    subtitle: 'Answer Engine Optimization',
    icon: MessageSquare,
    available: true,
  },
  {
    id: 'geo',
    title: 'GEO',
    subtitle: 'Generative Engine Optimization',
    icon: Zap,
    available: true,
  },
  {
    id: 'playbook',
    title: 'Playbook',
    subtitle: 'Page-by-Page SEO + AEO + GEO',
    icon: BookOpen,
    available: true,
  },
  {
    id: 'entity',
    title: 'Entity Authority',
    subtitle: 'Build Your AI Knowledge Graph Presence',
    icon: FlaskConical,
    available: true,
  },
  {
    id: 'competitive',
    title: 'Competitive Intel',
    subtitle: 'Turn Competitor Data into Visibility Wins',
    icon: BarChart3,
    available: true,
  },
];

const HELP_GUIDE_COPY = {
  en: {
    guidesTitle: 'Self-Learning Guides',
    guidesSubtitle:
      'Plain-English tutorials on how search and AI visibility actually work. No jargon, no fluff.',
    startLearning: 'Start learning',
    comingSoon: 'Coming soon',
    seoTitle: 'SEO for Normal People',
    seoSubtitle: 'What actually matters if you want a page to rank',
    seoIntro1:
      'SEO is not magic. It is not tricking Google. It is making a page so clear, useful, and easy to trust that search engines feel safe showing it to people.',
    seoIntro2:
      'If you want to succeed with almost any page, you do not need to learn everything. You need to learn the few things that move a page from invisible to useful to trusted.',
    fiveJobsHeading: 'Think of SEO as five simple jobs',
    stepGuideHeading: 'The step-by-step guide',
  },
  es: {
    guidesTitle: 'Guias de autoaprendizaje',
    guidesSubtitle:
      'Tutoriales en lenguaje claro sobre como funcionan la busqueda y la visibilidad en IA. Sin jerga, sin relleno.',
    startLearning: 'Comenzar',
    comingSoon: 'Proximamente',
    seoTitle: 'SEO para gente normal',
    seoSubtitle: 'Lo que realmente importa para posicionar una pagina',
    seoIntro1:
      'El SEO no es magia. No se trata de enganar a Google. Se trata de hacer una pagina tan clara, util y confiable que los motores de busqueda se sientan seguros al mostrarla.',
    seoIntro2:
      'Para mejorar casi cualquier pagina no necesitas aprenderlo todo. Necesitas dominar los pocos elementos que la mueven de invisible a util y confiable.',
    fiveJobsHeading: 'Piensa el SEO como cinco tareas simples',
    stepGuideHeading: 'Guia paso a paso',
  },
  de: {
    guidesTitle: 'Selbstlern-Leitfaeden',
    guidesSubtitle:
      'Klar formulierte Tutorials dazu, wie Suche und KI-Sichtbarkeit wirklich funktionieren. Kein Jargon, kein Fuelltext.',
    startLearning: 'Jetzt lernen',
    comingSoon: 'Kommt bald',
    seoTitle: 'SEO fuer normale Menschen',
    seoSubtitle: 'Was wirklich zaehlt, wenn eine Seite ranken soll',
    seoIntro1:
      'SEO ist keine Magie und kein Trick gegen Google. Es geht darum, eine Seite so klar, nuetzlich und vertrauenswuerdig zu machen, dass Suchmaschinen sie gern anzeigen.',
    seoIntro2:
      'Um mit fast jeder Seite erfolgreich zu sein, musst du nicht alles lernen. Entscheidend sind die wenigen Dinge, die eine Seite von unsichtbar zu nuetzlich und vertrauenswuerdig bringen.',
    fiveJobsHeading: 'Denke SEO als fünf einfache Aufgaben',
    stepGuideHeading: 'Schritt-fuer-Schritt-Anleitung',
  },
  fr: {
    guidesTitle: 'Guides d auto-apprentissage',
    guidesSubtitle:
      'Des tutoriels en langage clair sur le fonctionnement reel de la recherche et de la visibilite IA. Sans jargon, sans remplissage.',
    startLearning: 'Commencer',
    comingSoon: 'Bientot disponible',
    seoTitle: 'Le SEO pour les gens normaux',
    seoSubtitle: 'Ce qui compte vraiment pour positionner une page',
    seoIntro1:
      'Le SEO n est pas magique et ne consiste pas a tromper Google. Il s agit de rendre une page si claire, utile et fiable que les moteurs de recherche se sentent en confiance pour la montrer.',
    seoIntro2:
      'Pour reussir avec presque n importe quelle page, vous n avez pas besoin de tout apprendre. Il suffit de maitriser les quelques elements qui font passer une page d invisible a utile puis a fiable.',
    fiveJobsHeading: 'Pensez au SEO comme a cinq taches simples',
    stepGuideHeading: 'Le guide pas a pas',
  },
  uk: {
    guidesTitle: 'Гайди для самонавчання',
    guidesSubtitle:
      'Прості туторіали про те, як насправді працюють пошук і AI-видимість. Без жаргону і води.',
    startLearning: 'Почати навчання',
    comingSoon: 'Скоро',
    seoTitle: 'SEO для звичайних людей',
    seoSubtitle: 'Що справді важливо, якщо ви хочете, щоб сторінка ранжувалась',
    seoIntro1:
      'SEO - це не магія і не спроба обдурити Google. Це про те, щоб зробити сторінку настільки зрозумілою, корисною й надійною, щоб пошукові системи охоче її показували.',
    seoIntro2:
      'Щоб покращити майже будь-яку сторінку, не потрібно знати все. Потрібно опанувати кілька речей, які переводять сторінку зі стану невидимості у корисність і довіру.',
    fiveJobsHeading: 'Думайте про SEO як про пʼять простих задач',
    stepGuideHeading: 'Покроковий гайд',
  },
} as const;

/* ────────────────────────────────────────────────────────────────────────────
 * Component
 * ──────────────────────────────────────────────────────────────────────────── */

const HELP_FAQ_ITEMS = CATEGORIES.flatMap((cat) =>
  cat.articles.map((a) => ({ question: a.q, answer: a.a }))
);

export default function HelpCenter() {
  const { i18n } = useTranslation();
  const locale = normalizeLocale(i18n.resolvedLanguage || i18n.language);
  const uiCopy = HELP_UI_COPY[locale];
  const guideCopy = HELP_GUIDE_COPY[locale];

  usePageMeta({
    title: 'Help Center | AiVIS Cite Ledger, AI Answer Audit System',
    description:
      'Fix AI citation blockers fast. Start with first-audit steps, low-score diagnosis, schema fixes, pricing guidance, and support workflows in one place.',
    path: '/help',
    structuredData: [
      { ...buildFaqSchema(HELP_FAQ_ITEMS), '@id': `${PUBLIC_APP_ORIGIN}/help#faq` },
      buildWebPageSchema({
        path: '/help',
        name: 'AiVIS Cite Ledger Help Center',
        description:
          'Platform documentation and frequently asked questions about AI citation intelligence and extraction auditing.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Help Center', path: '/help' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { token, user } = useAuthStore();
  const isLoggedIn = !!token;
  const requesterName =
    user?.display_name || user?.full_name || user?.name || user?.email || 'Signed-in user';
  const requesterEmail = user?.email || null;

  // Tab state — supports ?tab= deep-link (e.g. /app/help?tab=new-ticket)
  const VALID_TABS: HelpTab[] = ['knowledge', 'guides', 'tickets', 'new-ticket'];
  const paramTab = searchParams.get('tab') as HelpTab | null;
  const initialTab: HelpTab = paramTab && VALID_TABS.includes(paramTab) ? paramTab : 'knowledge';
  const [activeTab, setActiveTab] = useState<HelpTab>(initialTab);
  const tabContentRef = useRef<HTMLElement>(null);
  const swipeTabs: HelpTab[] = ['knowledge', 'guides', 'tickets'];
  const swipeTabNext = useCallback(
    () =>
      setActiveTab((t) => {
        const i = swipeTabs.indexOf(t);
        return i >= 0 && i < swipeTabs.length - 1 ? swipeTabs[i + 1] : t;
      }),
    []
  );
  const swipeTabPrev = useCallback(
    () =>
      setActiveTab((t) => {
        const i = swipeTabs.indexOf(t);
        return i > 0 ? swipeTabs[i - 1] : t;
      }),
    []
  );
  useSwipeGesture(tabContentRef, { onSwipeLeft: swipeTabNext, onSwipeRight: swipeTabPrev });
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set(['getting-started']));

  // Ticket form state — ?subject= pre-fills the subject when deep-linked
  const [ticketSubject, setTicketSubject] = useState(searchParams.get('subject') ?? '');
  const [ticketCategory, setTicketCategory] = useState<SupportTicketCategory>('general');
  const [ticketPriority, setTicketPriority] = useState<SupportTicketPriority>('normal');
  const [ticketDescription, setTicketDescription] = useState('');
  const [ticketSuccess, setTicketSuccess] = useState<string | null>(null);

  // Ticket reply state
  const [replyText, setReplyText] = useState('');

  type EscalationFilter = 'all' | 'sensitive_snippet_exposure';

  function getTicketEscalationType(ticket: SupportTicketType): string | null {
    const metadataRaw = (ticket as any)?.metadata;
    let metadata: any = metadataRaw;

    if (typeof metadataRaw === 'string') {
      try {
        metadata = JSON.parse(metadataRaw);
      } catch {
        metadata = null;
      }
    }

    const escalationType =
      metadata && typeof metadata.escalation_type === 'string'
        ? metadata.escalation_type.trim()
        : '';

    return escalationType || null;
  }
  // Ticket filter
  const [ticketFilter, setTicketFilter] = useState<TicketFilter>('all');
  const [escalationFilter, setEscalationFilter] = useState<EscalationFilter>('all');

  // Learning guide modal state
  const [openGuide, setOpenGuide] = useState<GuideId | null>(null);
  const [knowledgePage, setKnowledgePage] = useState(1);
  const [ticketPage, setTicketPage] = useState(1);

  const {
    tickets,
    activeTicket,
    total,
    isLoading: ticketsLoading,
    motion: ticketMotion,
    error: ticketsError,
    fetchTickets,
    streamTickets,
    fetchTicket,
    createTicket,
    replyToTicket,
    closeTicketById,
    setActiveTicket,
    clearError,
  } = useSupportTickets();

  const isTicketPhaseActive =
    ticketMotion.phase === 'requesting' ||
    ticketMotion.phase === 'receiving' ||
    ticketMotion.phase === 'resolving';
  const isFetchingTicketList = isTicketPhaseActive && ticketMotion.operation === 'list';
  const isCreatingTicket = isTicketPhaseActive && ticketMotion.operation === 'create';
  const isReplyingToTicket = isTicketPhaseActive && ticketMotion.operation === 'reply';
  const showTicketMotion = ticketMotion.phase !== 'idle' && ticketMotion.operation !== 'idle';

  const ticketPhaseMeta = useMemo(() => {
    const operationLabel: Record<MotionState['operation'], string> = {
      idle: 'Idle',
      list: 'Tickets',
      detail: 'Thread',
      create: 'Submission',
      reply: 'Reply',
      close: 'Closure',
    };

    const phaseLabel: Record<MotionState['phase'], string> = {
      idle: 'Idle',
      requesting: 'Requesting',
      receiving: 'Receiving',
      resolving: 'Resolving',
      complete: 'Complete',
      error: 'Error',
    };

    return {
      title: `${operationLabel[ticketMotion.operation]} • ${phaseLabel[ticketMotion.phase]}`,
      isError: ticketMotion.phase === 'error',
      isComplete: ticketMotion.phase === 'complete',
    };
  }, [ticketMotion.operation, ticketMotion.phase]);

  // Load tickets when switching to tickets tab
  useEffect(() => {
    if (activeTab === 'tickets' && isLoggedIn) {
      const cleanup = streamTickets(ticketFilter === 'all' ? undefined : ticketFilter);
      return () => cleanup();
    }
  }, [activeTab, isLoggedIn, ticketFilter, streamTickets]);

  const handleCreateTicket = async () => {
    if (!ticketSubject.trim() || !ticketDescription.trim()) return;
    const result = await createTicket({
      subject: ticketSubject.trim(),
      category: ticketCategory,
      priority: ticketPriority,
      description: ticketDescription.trim(),
      requester_name: requesterName,
      requester_email: requesterEmail ?? undefined,
    });
    if (result) {
      setTicketSuccess(`Ticket ${result.ticket_number} created successfully.`);
      setTicketSubject('');
      setTicketDescription('');
      setTicketCategory('general');
      setTicketPriority('normal');
      setTimeout(() => {
        setTicketSuccess(null);
        setActiveTab('tickets');
        fetchTickets();
      }, 2000);
    }
  };

  const handleReply = async () => {
    if (!replyText.trim() || !activeTicket) return;
    const success = await replyToTicket(activeTicket.ticket.id, replyText.trim());
    if (success) setReplyText('');
  };

  const handleOpenTicket = (ticket: SupportTicketType) => {
    fetchTicket(ticket.id);
    setActiveTab('ticket-detail');
    setReplyText('');
  };

  const toggleCategory = (catId: string) => {
    setExpandedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const translatedCategories = CATEGORIES.map((cat) => {
      if (locale === 'en') return cat;
      const overrides = CATEGORY_LABELS[cat.id]?.[locale as 'es' | 'de' | 'uk'];
      if (!overrides) return cat;
      return {
        ...cat,
        label: overrides.label,
        description: overrides.description,
      };
    });
    if (!q) return translatedCategories;
    return translatedCategories
      .map((cat) => ({
        ...cat,
        articles: cat.articles.filter(
          (a) =>
            a.q.toLowerCase().includes(q) ||
            a.a.toLowerCase().includes(q) ||
            a.tags.some((t) => t.includes(q))
        ),
      }))
      .filter((cat) => cat.articles.length > 0);
  }, [search, locale]);

  const totalArticles = CATEGORIES.reduce((n, c) => n + c.articles.length, 0);
  const openTicketCount = tickets.filter(
    (t) => t.status !== 'closed' && t.status !== 'resolved'
  ).length;

  const filteredTickets = useMemo(() => {
    if (escalationFilter === 'all') return tickets;
    return tickets.filter((ticket) => getTicketEscalationType(ticket) === escalationFilter);
  }, [tickets, escalationFilter]);

  const KNOWLEDGE_PAGE_SIZE = 4;
  const TICKET_PAGE_SIZE = 8;

  const knowledgeTotalPages = Math.max(1, Math.ceil(filtered.length / KNOWLEDGE_PAGE_SIZE));
  const pagedKnowledge = useMemo(() => {
    const start = (knowledgePage - 1) * KNOWLEDGE_PAGE_SIZE;
    return filtered.slice(start, start + KNOWLEDGE_PAGE_SIZE);
  }, [filtered, knowledgePage]);

  const ticketTotalPages = Math.max(1, Math.ceil(filteredTickets.length / TICKET_PAGE_SIZE));
  const pagedTickets = useMemo(() => {
    const start = (ticketPage - 1) * TICKET_PAGE_SIZE;
    return filteredTickets.slice(start, start + TICKET_PAGE_SIZE);
  }, [filteredTickets, ticketPage]);

  useEffect(() => {
    setKnowledgePage(1);
  }, [search, locale]);

  useEffect(() => {
    setTicketPage(1);
  }, [escalationFilter, ticketFilter]);

  useEffect(() => {
    setKnowledgePage((previous) => Math.min(previous, knowledgeTotalPages));
  }, [knowledgeTotalPages]);

  useEffect(() => {
    setTicketPage((previous) => Math.min(previous, ticketTotalPages));
  }, [ticketTotalPages]);

  const sensitiveEscalationCount = useMemo(
    () =>
      tickets.filter((ticket) => getTicketEscalationType(ticket) === 'sensitive_snippet_exposure')
        .length,
    [tickets]
  );

  return (
    <ThemeScope scope="help-center-page" className="text-white">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/8 bg-charcoal-deep">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate('/')}
                className="p-2 -ml-2 rounded-lg hover:bg-white/5 transition-colors"
                type="button"
                aria-label="Go back"
              >
                <ArrowLeft className="w-4 h-4 text-white/50" />
              </button>
              <div>
                <h1 className="text-lg font-semibold text-white flex items-center gap-2">
                  <HelpCircle className="w-4.5 h-4.5 text-cyan-400" />
                  {uiCopy.title}
                </h1>
                <p className="text-xs text-white/40 leading-tight mt-0.5">
                  Fix citation blockers fast: {totalArticles} articles &middot; {CATEGORIES.length}{' '}
                  topics
                </p>
              </div>
            </div>

            {isLoggedIn && (
              <button
                onClick={() => setActiveTab('new-ticket')}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-sm font-medium hover:bg-cyan-500/25 transition-all"
              >
                <Plus className="w-3.5 h-3.5" />
                {uiCopy.newTicket}
              </button>
            )}
          </div>

          {/* Tab navigation */}
          <div className="-mb-px flex items-center gap-1 overflow-x-auto pb-1">
            <TabButton
              active={activeTab === 'knowledge'}
              onClick={() => setActiveTab('knowledge')}
              icon={BookOpen}
              label={uiCopy.navKnowledge}
            />
            <TabButton
              active={activeTab === 'guides'}
              onClick={() => setActiveTab('guides')}
              icon={Target}
              label={uiCopy.navGuides}
            />
            <TabButton
              active={activeTab === 'tickets' || activeTab === 'ticket-detail'}
              onClick={() => {
                setActiveTab('tickets');
                setActiveTicket(null);
              }}
              icon={Ticket}
              label={uiCopy.navTickets}
              badge={openTicketCount > 0 ? openTicketCount : undefined}
              requiresAuth={!isLoggedIn}
            />
            {activeTab === 'new-ticket' && (
              <TabButton
                active
                icon={Plus}
                label={uiCopy.newTicket}
                onClick={() => {
                  setActiveTab('tickets');
                  setActiveTicket(null);
                }}
              />
            )}
            {activeTab === 'ticket-detail' && activeTicket && (
              <TabButton
                active
                icon={MessageSquare}
                label={activeTicket.ticket.ticket_number ?? ''}
                onClick={() => {
                  setActiveTab('tickets');
                  setActiveTicket(null);
                }}
              />
            )}
          </div>
        </div>
      </header>

      <main ref={tabContentRef} className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Semantic Control Playbook Intro */}
        <div className="mb-10 p-6 rounded-xl border border-white/10 bg-gradient-to-r from-white/[0.03] to-white/[0.01]">
          <p className="text-sm text-white/75 leading-relaxed">
            <span className="font-semibold text-cyan-400">Start here:</span> if AI answers are
            skipping your site, use this page to identify the blocker and fix it this week.
            Traditional SEO tracks clicks. AiVIS tracks whether AI can read, trust, and cite your
            content.
          </p>
          <div className="mt-4 grid gap-2 sm:grid-cols-3 text-xs">
            <button
              type="button"
              onClick={() => {
                setActiveTab('knowledge');
                setExpandedCats(new Set(['getting-started']));
                setSearch('first audit');
              }}
              className="rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-cyan-200 hover:bg-cyan-500/20 transition-colors"
            >
              New here: run first audit
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('knowledge');
                setExpandedCats(new Set(['analysis']));
                setSearch('low score');
              }}
              className="rounded-lg border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-amber-100 hover:bg-amber-500/20 transition-colors"
            >
              Score below 60: diagnose now
            </button>
            <button
              type="button"
              onClick={() => {
                if (isLoggedIn) {
                  setActiveTab('new-ticket');
                } else {
                  navigate('/auth?mode=signin');
                }
              }}
              className="rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-white/85 hover:bg-white/[0.09] transition-colors"
            >
              Need a human: open support
            </button>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {/* ──────────────── Knowledge Base Tab ──────────────── */}
          {activeTab === 'knowledge' && (
            <motion.div
              key="knowledge"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-8"
            >
              {/* Search bar */}
              <div className="max-w-2xl mx-auto">
                <div className="relative">
                  <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4.5 h-4.5 text-white/40" />
                  <input
                    type="text"
                    placeholder={uiCopy.searchPlaceholder}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pl-12 pr-4 py-3.5 rounded-xl bg-white/5 border border-white/10 text-white text-sm placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-cyan-400/30 focus:border-cyan-400/30 transition-all"
                  />
                  {search && (
                    <button
                      onClick={() => setSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-white/10 transition-colors"
                      aria-label="Clear search"
                      title="Clear search"
                    >
                      <X className="w-3.5 h-3.5 text-white/40" />
                    </button>
                  )}
                </div>
              </div>

              {/* Quick links */}
              {!search && (
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {QUICK_LINKS.map((link) => {
                    const Icon = link.icon;
                    return (
                      <Link
                        key={link.to}
                        to={link.to}
                        className="flex flex-col items-center gap-2 p-3.5 rounded-xl bg-white/[0.03] border border-white/8 hover:bg-white/[0.06] hover:border-white/15 transition-all group"
                      >
                        <Icon className="w-4.5 h-4.5 text-white/50 group-hover:text-cyan-400 transition-colors" />
                        <span className="text-[11px] text-white/55 font-medium group-hover:text-white/80 transition-colors">
                          {link.label}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}

              {/* Categories */}
              {filtered.length === 0 ? (
                <div className="text-center py-20">
                  <Search className="w-8 h-8 text-white/20 mx-auto mb-3" />
                  <p className="text-white/50 text-sm">
                    {uiCopy.noResultsPrefix} &ldquo;{search}&rdquo;
                  </p>
                  <button
                    onClick={() => setSearch('')}
                    className="text-xs text-cyan-400/70 hover:text-cyan-400 mt-2 transition-colors"
                  >
                    {uiCopy.clearSearch}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <SubtlePagination
                    page={knowledgePage}
                    totalPages={knowledgeTotalPages}
                    onPageChange={setKnowledgePage}
                    itemLabel="knowledge categories"
                  />

                  {pagedKnowledge.map((cat) => {
                    const Icon = cat.icon;
                    const isExpanded = search.length > 0 || expandedCats.has(cat.id);
                    return (
                      <section
                        key={cat.id}
                        className="rounded-xl bg-white/[0.03] border border-white/8 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => !search && toggleCategory(cat.id)}
                          className="w-full flex items-center gap-3 px-5 py-4 hover:bg-white/[0.02] transition-colors text-left"
                        >
                          <div className="w-9 h-9 rounded-lg bg-white/[0.06] border border-white/10 flex items-center justify-center shrink-0">
                            <Icon className="w-4.5 h-4.5 text-white/60" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold text-white">{cat.label}</h3>
                              <span className="text-[10px] text-white/30 bg-white/5 px-1.5 py-0.5 rounded-full">
                                {cat.articles.length}
                              </span>
                            </div>
                            <p className="text-xs text-white/40 mt-0.5">{cat.description}</p>
                          </div>
                          {cat.linkTo && (
                            <Link
                              to={cat.linkTo}
                              onClick={(e: React.MouseEvent) => e.stopPropagation()}
                              className="text-[10px] text-white/35 hover:text-cyan-400 flex items-center gap-1 transition-colors shrink-0"
                            >
                              Open <ExternalLink className="w-3 h-3" />
                            </Link>
                          )}
                          <ChevronDown
                            className={`w-4 h-4 text-white/30 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                          />
                        </button>

                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                              className="overflow-hidden"
                            >
                              <div className="px-5 pb-4 space-y-1.5">
                                {cat.articles.map((article) => {
                                  const key = `${cat.id}-${article.q}`;
                                  const isOpen = expandedId === key;
                                  return (
                                    <button
                                      key={key}
                                      onClick={() => setExpandedId(isOpen ? null : key)}
                                      className="w-full text-left rounded-lg bg-white/[0.02] border border-white/5 hover:border-white/10 transition-all"
                                      type="button"
                                    >
                                      <div className="flex items-center justify-between px-4 py-3">
                                        <span className="text-sm text-white/80 font-medium pr-4">
                                          {article.q}
                                        </span>
                                        <ChevronRight
                                          className={`w-3.5 h-3.5 text-white/30 transition-transform shrink-0 ${isOpen ? 'rotate-90' : ''}`}
                                        />
                                      </div>
                                      {isOpen && (
                                        <div className="px-4 pb-3.5 border-t border-white/5 pt-3">
                                          <p className="text-sm text-white/55 leading-relaxed">
                                            {article.a}
                                          </p>
                                        </div>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </section>
                    );
                  })}

                  <SubtlePagination
                    page={knowledgePage}
                    totalPages={knowledgeTotalPages}
                    onPageChange={setKnowledgePage}
                    itemLabel="knowledge categories"
                  />
                </div>
              )}

              {/* Contact support CTA */}
              <div className="rounded-xl bg-gradient-to-r from-cyan-500/8 to-violet-500/8 border border-white/8 p-6">
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-lg bg-cyan-500/15 border border-cyan-400/20 flex items-center justify-center shrink-0">
                    <MessageSquare className="w-5 h-5 text-cyan-400" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-base font-semibold text-white">{uiCopy.ctaTitle}</h3>
                    <p className="text-sm text-white/50 mt-1">{uiCopy.ctaBody}</p>
                    <div className="flex flex-wrap gap-3 mt-4">
                      {isLoggedIn ? (
                        <button
                          onClick={() => setActiveTab('new-ticket')}
                          className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-sm font-medium hover:bg-cyan-500/25 transition-all"
                        >
                          <Ticket className="w-4 h-4" />
                          {uiCopy.submitTicket}
                        </button>
                      ) : (
                        <Link
                          to="/auth?mode=signin"
                          className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-sm font-medium hover:bg-cyan-500/25 transition-all"
                        >
                          {uiCopy.signInSubmit}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                      <a
                        href="mailto:support@aivis.biz"
                        className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 border border-white/10 text-white/70 text-sm font-medium hover:text-white hover:bg-white/8 transition-all"
                      >
                        <Mail className="w-4 h-4" />
                        {uiCopy.emailSupport}
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {/* ──────────────── Learning Guides Tab ──────────────── */}
          {activeTab === 'guides' && (
            <motion.div
              key="guides"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              <div className="max-w-2xl">
                <h2 className="text-lg font-semibold text-white">{guideCopy.guidesTitle}</h2>
                <p className="text-sm text-white/50 mt-1">{guideCopy.guidesSubtitle}</p>
              </div>

              <div className="grid sm:grid-cols-3 gap-4">
                {LEARNING_GUIDES.map((guide) => {
                  const Icon = guide.icon;
                  return (
                    <button
                      key={guide.id}
                      type="button"
                      onClick={() => guide.available && setOpenGuide(guide.id)}
                      disabled={!guide.available}
                      className={`text-left rounded-xl border p-6 transition-all ${
                        guide.available
                          ? 'bg-white/[0.03] border-white/10 hover:bg-white/[0.06] hover:border-cyan-400/25 cursor-pointer group'
                          : 'bg-white/[0.015] border-white/5 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <div className="w-10 h-10 rounded-lg bg-white/[0.06] border border-white/10 flex items-center justify-center mb-4">
                        <Icon
                          className={`w-5 h-5 ${guide.available ? 'text-cyan-400' : 'text-white/30'}`}
                        />
                      </div>
                      <h3 className="text-base font-bold text-white">{guide.title}</h3>
                      <p className="text-xs text-white/40 mt-1">{guide.subtitle}</p>
                      {guide.available ? (
                        <span className="inline-flex items-center gap-1 mt-4 text-xs text-cyan-400/70 group-hover:text-cyan-400 transition-colors">
                          {guideCopy.startLearning} <ArrowRight className="w-3 h-3" />
                        </span>
                      ) : (
                        <span className="inline-block mt-4 text-[10px] text-white/30 bg-white/5 px-2 py-0.5 rounded-full">
                          {guideCopy.comingSoon}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* ──────────────── SEO Guide Modal ──────────────── */}
          <AnimatePresence>
            {openGuide === 'seo' && (
              <motion.div
                key="seo-guide-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-8 px-4"
                onClick={() => setOpenGuide(null)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.97 }}
                  transition={{ duration: 0.25 }}
                  className="relative w-full max-w-3xl bg-[#1e2536] border border-white/10 rounded-2xl shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal header */}
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#1e2536] border-b border-white/8 rounded-t-2xl">
                    <div>
                      <h2 className="text-lg font-bold text-white">{guideCopy.seoTitle}</h2>
                      <p className="text-xs text-white/40 mt-0.5">{guideCopy.seoSubtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenGuide(null)}
                      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                      aria-label="Close guide"
                    >
                      <X className="w-5 h-5 text-white/50" />
                    </button>
                  </div>

                  {/* Modal body */}
                  <div className="px-6 py-6 space-y-8 text-white/75 text-sm leading-relaxed max-h-[80vh] overflow-y-auto">
                    {/* Intro */}
                    <div className="space-y-3">
                      <p>{guideCopy.seoIntro1}</p>
                      <p>{guideCopy.seoIntro2}</p>
                    </div>

                    {/* The five jobs */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        {guideCopy.fiveJobsHeading}
                      </h3>
                      <div className="space-y-4">
                        <GuideBlock number={1} heading="Make sure the page deserves to exist">
                          A page should solve one clear problem for one clear kind of person. If the
                          page is trying to do ten things at once, it usually ranks for none of
                          them. Before writing anything, answer in plain words: what exact question
                          is this page here to answer, and why should someone trust this page more
                          than the others?
                        </GuideBlock>
                        <GuideBlock number={2} heading="Make sure search engines can find it">
                          A page cannot rank if it is hard to crawl or index. At the basic level,
                          the page needs to be publicly accessible, not blocked, linked from
                          somewhere on your site, and ideally included in a sitemap.
                        </GuideBlock>
                        <GuideBlock number={3} heading="Make sure the page instantly makes sense">
                          This is where most people lose. A good page says what it is about without
                          forcing the reader or Google to guess. Your title should say what the page
                          is. Your main heading should match the topic. The first part of the page
                          should make the answer obvious. The sections below should expand that
                          answer cleanly.
                        </GuideBlock>
                        <GuideBlock number={4} heading="Make sure the page is genuinely useful">
                          The internet is drowning in pages that say almost the same thing. The
                          pages that win usually explain more clearly, answer faster, show proof,
                          show examples, or cover the topic more completely.
                        </GuideBlock>
                        <GuideBlock
                          number={5}
                          heading="Make sure the site demonstrates brand integrity"
                        >
                          Even a strong page struggles when the overall site feels weak, thin, or
                          confusing. People and search engines both look for signals like who is
                          behind the site, whether the site seems maintained, whether pages are
                          internally linked well, and whether the content feels written by somebody
                          who knows what they are talking about.
                        </GuideBlock>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* The 12-step guide */}
                    <div className="space-y-6">
                      <h3 className="text-base font-semibold text-white">
                        {guideCopy.stepGuideHeading}
                      </h3>

                      <GuideStep num={1} title="Pick one goal for the page">
                        <p>Every page needs one main job. Not five. One.</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>A homepage can introduce the business</li>
                          <li>A service page can sell one service</li>
                          <li>A blog post can answer one question</li>
                          <li>A location page can target one place plus one service</li>
                        </ul>
                        <p className="mt-2">
                          When a page tries to rank for everything, it usually becomes fuzzy. Fuzzy
                          pages do not win.
                        </p>
                        <p className="mt-2 text-cyan-300/70 text-xs italic">
                          Good question to ask: If someone lands here from Google, what do I want
                          them to learn or do?
                        </p>
                      </GuideStep>

                      <GuideStep num={2} title="Know what the searcher wants">
                        <p>Before making the page, ask what kind of search this is.</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Some searches want an answer</li>
                          <li>Some want to compare options</li>
                          <li>Some want to buy</li>
                          <li>Some want to find a local business</li>
                          <li>Some want a specific brand or website</li>
                        </ul>
                        <p className="mt-2">
                          The page has to match the mood of the search. If someone searches
                          &ldquo;best CRM for nonprofits,&rdquo; they probably want comparison and
                          recommendations. If they search &ldquo;HubSpot login,&rdquo; they want a
                          direct path.
                        </p>
                      </GuideStep>

                      <GuideStep num={3} title="Put the main phrase in the right places">
                        <p>
                          You do not need keyword stuffing. You need clarity. Use the main phrase
                          naturally in:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>The page title</li>
                          <li>The main heading</li>
                          <li>The opening paragraph</li>
                          <li>One or two subheadings</li>
                          <li>The URL if possible</li>
                        </ul>
                        <p className="mt-2">
                          That is usually enough to help a page stay focused without sounding
                          robotic.
                        </p>
                      </GuideStep>

                      <GuideStep num={4} title="Answer fast, then go deeper">
                        <p>
                          Do not make people dig through filler. Give the core answer early, then
                          expand with details, examples, steps, and proof.
                        </p>
                        <p className="mt-2">A strong page often feels like this:</p>
                        <ol className="list-decimal list-inside space-y-1 mt-2 text-white/60">
                          <li>Here is the answer</li>
                          <li>Here is what that means</li>
                          <li>Here is how to do it</li>
                          <li>Here is proof or an example</li>
                          <li>Here is what to do next</li>
                        </ol>
                        <p className="mt-2">
                          That format works because it respects time and builds trust.
                        </p>
                      </GuideStep>

                      <GuideStep num={5} title="Make the page easy to scan">
                        <p>Most people do not read. They scan. Use:</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Clear headings</li>
                          <li>Short paragraphs</li>
                          <li>Plain words</li>
                          <li>Lists when helpful</li>
                          <li>Real examples</li>
                          <li>Specific language instead of vague claims</li>
                        </ul>
                        <p className="mt-2">
                          Good pages are readable. They do not feel like a legal document or a
                          college essay.
                        </p>
                      </GuideStep>

                      <GuideStep num={6} title="Make every page say something original">
                        <p>
                          This is one of the biggest differences between pages that float and pages
                          that sink. Do not just rewrite what everyone else says. Add something:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Your process</li>
                          <li>Your take</li>
                          <li>A screenshot or checklist</li>
                          <li>Real examples or mistakes to avoid</li>
                          <li>Pricing context</li>
                          <li>Before-and-after results</li>
                          <li>Actual experience</li>
                        </ul>
                      </GuideStep>

                      <GuideStep num={7} title="Help Google trust the page">
                        <p>Trust is built by little things stacking together.</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Show who wrote the content if relevant</li>
                          <li>Make it clear what the business does</li>
                          <li>Have an About page</li>
                          <li>Have contact information</li>
                          <li>Keep the site updated</li>
                          <li>Link related pages together</li>
                          <li>Avoid weird, thin, empty pages</li>
                        </ul>
                      </GuideStep>

                      <GuideStep num={8} title="Do the boring basics once">
                        <p>
                          This is the only slightly technical part most people actually need. Make
                          sure:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>The page can load</li>
                          <li>The page works on mobile</li>
                          <li>The page is not blocked from indexing</li>
                          <li>The site has a sitemap</li>
                          <li>Important pages are linked from other pages</li>
                          <li>Titles and descriptions are set</li>
                          <li>Images have meaningful descriptions when relevant</li>
                        </ul>
                        <p className="mt-2">
                          You do not need to become an engineer to win. You just need the basics not
                          to be broken.
                        </p>
                      </GuideStep>

                      <GuideStep
                        num={9}
                        title="Build pages around topics, not just isolated keywords"
                      >
                        <p>
                          One page can rank, but a cluster of related pages usually ranks better
                          over time.
                        </p>
                        <p className="mt-2">If you have a service, build:</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>One main service page</li>
                          <li>Supporting pages for common questions</li>
                          <li>Comparison pages</li>
                          <li>Pricing or process pages</li>
                          <li>Case studies if possible</li>
                        </ul>
                        <p className="mt-2">
                          This helps search engines understand that your site is not just mentioning
                          a topic. It is actually about that topic.
                        </p>
                      </GuideStep>

                      <GuideStep num={10} title="Use internal links like paths, not decoration">
                        <p>
                          When you mention something important, link to the page that explains it
                          better. This helps people move through your site and helps search engines
                          understand how your pages connect.
                        </p>
                      </GuideStep>

                      <GuideStep num={11} title="Update pages that are almost good">
                        <ul className="list-disc list-inside space-y-1 text-white/60">
                          <li>
                            If a page gets views but few clicks, improve the title and description
                          </li>
                          <li>If it gets visits but no action, improve the page itself</li>
                          <li>If it ranks on page two, deepen the content and sharpen the focus</li>
                          <li>If it is outdated, refresh it</li>
                        </ul>
                        <p className="mt-2">
                          A lot of wins do not come from new pages. They come from fixing pages that
                          are half alive.
                        </p>
                      </GuideStep>

                      <GuideStep num={12} title="Do not fear AI content, fear useless content">
                        <p>
                          AI-generated content is not automatically bad. What matters is whether the
                          content is helpful, original enough, and made for people rather than
                          low-effort filler. The real problem is not using AI. The problem is
                          publishing something lazy and calling it done.
                        </p>
                      </GuideStep>
                    </div>

                    <hr className="border-white/8" />

                    {/* Quick summary */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">The short version</h3>
                      <p>A page wins when it is:</p>
                      <ul className="space-y-1.5 text-white/60">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Easy to
                          find
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Easy to
                          understand
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Easy to
                          trust
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Actually
                          useful
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Focused on
                          one real search need
                        </li>
                      </ul>
                    </div>

                    {/* Pre-publish checklist */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-3">
                      <h3 className="text-base font-semibold text-white">
                        Before publishing any page, ask:
                      </h3>
                      <ul className="space-y-2 text-white/60">
                        {[
                          'What exact question or need does this page solve?',
                          'Is the title clear?',
                          'Does the heading clearly match the topic?',
                          'Does the first section answer the question fast?',
                          'Does the page have useful detail, not filler?',
                          'Does it add anything original?',
                          'Is it linked from somewhere on the site?',
                          'Can search engines crawl and index it?',
                          'Would a real person trust this page?',
                        ].map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <span className="mt-0.5 w-4 h-4 rounded border border-white/15 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-white/50 text-xs mt-2">
                        If the answer is yes to most of those, the page has a real chance.
                      </p>
                    </div>

                    {/* Mistakes */}
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold text-white">Big mistakes to avoid</h3>
                      <ul className="space-y-1.5 text-white/60">
                        {[
                          'Writing pages just to target keywords',
                          'Copying competitors too closely',
                          'Burying the answer under filler',
                          'Making titles vague',
                          'Publishing thin pages with no real value',
                          'Ignoring internal links',
                          'Expecting one article to rank forever without updates',
                          'Thinking SEO is only about technical setup',
                        ].map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <X className="w-3 h-3 text-red-400/60 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <hr className="border-white/8" />

                    {/* 2026 SEO: AI Crawler Layer */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">The AI Crawler Layer</h3>
                      </div>
                      <p>
                        In 2026, search traffic now competes with AI answer traffic. Three AI
                        systems &mdash; ChatGPT Search, Perplexity, and Google AI Overviews &mdash;
                        each run their own crawlers. If your{' '}
                        <code className="text-cyan-300/80 bg-white/5 px-1 rounded text-xs">
                          robots.txt
                        </code>{' '}
                        blocks them, you are invisible in AI answers no matter how well your pages
                        rank.
                      </p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-2">
                        <p className="text-xs font-semibold text-white/60 uppercase tracking-wider">
                          AI Crawlers to allow
                        </p>
                        <div className="space-y-1.5 text-xs font-mono text-white/50">
                          <div className="flex items-center justify-between">
                            <span className="text-cyan-300/70">GPTBot</span>
                            <span>ChatGPT Search + ChatGPT web browsing</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-cyan-300/70">PerplexityBot</span>
                            <span>Perplexity AI answers</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-cyan-300/70">ClaudeBot</span>
                            <span>Anthropic Claude web retrieval</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-cyan-300/70">Googlebot</span>
                            <span>Google Search + AI Overviews</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-cyan-300/70">Bingbot</span>
                            <span>Copilot + Bing AI answers</span>
                          </div>
                        </div>
                      </div>
                      <p className="text-white/50 text-xs">
                        AiVIS checks your crawler access configuration as part of the audit. A
                        blocked AI crawler is scored as a critical crawlability gap &mdash; it shows
                        in your Entity Clarity and Extraction scores immediately.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* Entity-First Architecture */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          Entity-First Content Architecture
                        </h3>
                      </div>
                      <p>
                        Traditional SEO built pages around keywords. In 2026, the lever is entity
                        association &mdash; whether AI systems link your brand to the right category
                        before they surface results.
                      </p>
                      <p>
                        An entity association is built in layers. If you only do the first layer, AI
                        systems know you exist but cannot confidently place you. You need all four:
                      </p>
                      <div className="space-y-3">
                        {[
                          {
                            layer: '1',
                            label: 'Name clarity',
                            detail:
                              'Your brand name appears in your title, H1, and first paragraph. Consistently. Not abbreviated, not assumed.',
                          },
                          {
                            layer: '2',
                            label: 'Category statement',
                            detail:
                              'A sentence on your homepage or About page explicitly names the category you compete in. "We are a knowledge management tool" beats letting Google infer it.',
                          },
                          {
                            layer: '3',
                            label: 'Schema entity declaration',
                            detail:
                              'SoftwareApplication, Organization, or Product schema with applicationCategory, description, and sameAs linking to external profiles.',
                          },
                          {
                            layer: '4',
                            label: 'Third-party corroboration',
                            detail:
                              'Your brand name appears on G2, Product Hunt, Capterra, or GitHub in connection with that same category phrase. AI systems cross-reference these.',
                          },
                        ].map(({ layer, label, detail }) => (
                          <div key={layer} className="flex gap-3">
                            <span className="w-6 h-6 rounded-full bg-cyan-500/10 border border-cyan-400/20 flex items-center justify-center text-[10px] text-cyan-300 font-bold shrink-0 mt-0.5">
                              {layer}
                            </span>
                            <div>
                              <p className="text-sm font-medium text-white/85">{label}</p>
                              <p className="text-xs text-white/50 mt-0.5">{detail}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-4 text-xs text-white/60">
                        <span className="text-cyan-300 font-medium">AiVIS shortcut: </span>
                        Run an audit and check the Entity Clarity score. Any score below 70 means at
                        least one of these layers is incomplete. The gap list tells you exactly
                        which layer is missing.
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Topic Cluster Strategy */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          The Category Ownership Gap
                        </h3>
                      </div>
                      <p>
                        The most expensive SEO mistake in 2026 is having a brand page but no
                        category ownership. AI systems use the same signals search engines do: if
                        your site has one page about your product but no content about the category
                        it belongs to, AI systems cannot confidently place you in retrieval results.
                      </p>
                      <p>
                        The fix is a query-matched content cluster. For each category query your
                        brand should appear in, there should be a corresponding page:
                      </p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-3">
                        <p className="text-xs font-semibold text-white/50 uppercase tracking-wider">
                          Example: a project management tool
                        </p>
                        <div className="space-y-1.5 text-xs text-white/50 font-mono">
                          <div className="flex justify-between items-center">
                            <span className="text-white/70">/project-management-software</span>
                            <span className="text-emerald-400/60">pillar page</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-white/70">
                              /project-management-software-comparison
                            </span>
                            <span className="text-cyan-400/60">comparison</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-white/70">/free-project-management-tools</span>
                            <span className="text-cyan-400/60">intent-match</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-white/70">
                              /project-management-for-small-teams
                            </span>
                            <span className="text-cyan-400/60">use-case</span>
                          </div>
                          <div className="flex justify-between items-center">
                            <span className="text-white/70">
                              /what-is-project-management-software
                            </span>
                            <span className="text-cyan-400/60">definition</span>
                          </div>
                        </div>
                        <p className="text-[11px] text-white/35 mt-1">
                          Each page targets one real query. Together they establish category
                          ownership.
                        </p>
                      </div>
                      <p className="text-white/50 text-xs">
                        AiVIS audit results show exactly which category queries your brand is
                        missing from. The &ldquo;Search Visibility Gaps&rdquo; in your audit results
                        are the specific pages you need to build.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* Use AiVIS as SEO diagnostic */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Using AiVIS as your SEO diagnostic
                      </h3>
                      <p className="text-sm text-white/60">
                        Instead of guessing which SEO improvements matter, run an audit and read the
                        score breakdown. Each of the ten scoring families maps directly to a fixable
                        SEO layer:
                      </p>
                      <div className="space-y-2 text-xs">
                        {[
                          {
                            dim: 'Entity Clarity',
                            fix: 'Schema markup, brand name placement, category statement',
                          },
                          {
                            dim: 'Content Extraction',
                            fix: 'Semantic HTML, answer placement, structured sections',
                          },
                          {
                            dim: 'LLM Interpretability',
                            fix: 'Plain language, defined terms, crawlable structure',
                          },
                          {
                            dim: 'Citation & Authority',
                            fix: 'Third-party mentions, backlinks, review profiles',
                          },
                          {
                            dim: 'Crawler Accessibility',
                            fix: 'robots.txt, sitemap, AI bot allowlist',
                          },
                          {
                            dim: 'Freshness',
                            fix: 'Visible dates, content updates, changelog pages',
                          },
                          {
                            dim: 'Answer Presence',
                            fix: 'Category content cluster, FAQ pages, comparison pages',
                          },
                        ].map(({ dim, fix }) => (
                          <div key={dim} className="flex gap-3 items-start">
                            <span className="text-cyan-300/60 font-medium shrink-0 w-36">
                              {dim}
                            </span>
                            <span className="text-white/45">{fix}</span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] text-white/35 mt-1">
                        A score below 60 on any dimension is a gap worth fixing this week. Above 80
                        on all ten means your SEO foundation is solid.
                      </p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ──────────────── AEO Guide Modal ──────────────── */}
          <AnimatePresence>
            {openGuide === 'aeo' && (
              <motion.div
                key="aeo-guide-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-8 px-4"
                onClick={() => setOpenGuide(null)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.97 }}
                  transition={{ duration: 0.25 }}
                  className="relative w-full max-w-3xl bg-[#1e2536] border border-white/10 rounded-2xl shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal header */}
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#1e2536] border-b border-white/8 rounded-t-2xl">
                    <div>
                      <h2 className="text-lg font-bold text-white">AEO for Normal People</h2>
                      <p className="text-xs text-white/40 mt-0.5">
                        What actually matters for answer engines
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenGuide(null)}
                      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                      aria-label="Close guide"
                    >
                      <X className="w-5 h-5 text-white/50" />
                    </button>
                  </div>

                  {/* Modal body */}
                  <div className="px-6 py-6 space-y-8 text-white/75 text-sm leading-relaxed max-h-[80vh] overflow-y-auto">
                    {/* Intro */}
                    <div className="space-y-3">
                      <p>
                        AEO stands for Answer Engine Optimization - the practice of shaping your
                        page so an AI engine can grab the answer fast and use it directly in a
                        generated response.
                      </p>
                      <p>
                        SEO asks:{' '}
                        <em className="text-cyan-300/70">&ldquo;Can this page rank?&rdquo;</em>
                        <br />
                        AEO asks:{' '}
                        <em className="text-cyan-300/70">&ldquo;Can this page answer?&rdquo;</em>
                      </p>
                      <p>
                        When someone types a question into ChatGPT, Perplexity, Google AI Overview,
                        or any AI assistant, the model has to pick a source to pull the answer from.
                        AEO is about making your page the one that gets picked.
                      </p>
                    </div>

                    {/* What AEO looks like on a real page */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        What AEO looks like on a real page
                      </h3>
                      <div className="space-y-4">
                        <GuideBlock number={1} heading="A clear question is answered immediately">
                          A heading asks the question, and the very next element - a sentence or a
                          short paragraph - delivers the answer directly. No preamble, no filler, no
                          &ldquo;in today&rsquo;s world&rdquo; warm-up. The answer comes first.
                        </GuideBlock>
                        <GuideBlock number={2} heading="The answer is machine-extractable">
                          The answer lives in clean, semantic HTML - a paragraph, a list, or a
                          definition block - not buried inside an image, a JavaScript widget, or a
                          collapsed accordion that never renders for crawlers.
                        </GuideBlock>
                        <GuideBlock number={3} heading="Supporting detail follows logically">
                          After the direct answer, the page expands with context, steps, examples,
                          or evidence. This mirrors how an AI model structures a response: lead with
                          the answer, then explain.
                        </GuideBlock>
                        <GuideBlock number={4} heading="Structured data backs it up">
                          Schema markup - FAQ, HowTo, Article, Product - tells the engine exactly
                          what the content is and how to extract it. This is not decoration; this is
                          the machine-readable contract.
                        </GuideBlock>
                        <GuideBlock number={5} heading="The entity is named, not assumed">
                          The brand, product, or concept is stated explicitly on the page. AI models
                          do not infer well from context alone. If you want to be cited, say who you
                          are and what your thing does in plain text.
                        </GuideBlock>
                        <GuideBlock number={6} heading="Recency and freshness are visible">
                          A visible publish or update date, a changelog, or a &ldquo;last
                          reviewed&rdquo; note all signal that the page is maintained. AI models
                          with access to recency signals prefer content that is clearly current.
                        </GuideBlock>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* The overlap with SEO */}
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold text-white">The overlap with SEO</h3>
                      <p>
                        AEO and SEO are not enemies. Most of what makes a page good for search
                        engines also makes it good for answer engines. Clear headings, fast load
                        times, mobile-friendliness, internal links, HTTPS, structured data - all of
                        that matters for both.
                      </p>
                      <p>
                        The difference is emphasis. AEO shifts the priority from &ldquo;get this
                        page into the top 10 blue links&rdquo; to &ldquo;make this page the one an
                        AI model chooses to extract the answer from.&rdquo;
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* What changes with AEO */}
                    <div className="space-y-6">
                      <h3 className="text-base font-semibold text-white">
                        What changes when you think AEO
                      </h3>

                      <GuideStep num={1} title="Answer placement becomes critical">
                        <p>
                          In SEO, you might open an article with a story or context. In AEO, the
                          answer needs to come early - ideally in the first paragraph under the
                          heading - because the extraction window is short. If the answer is buried
                          on paragraph six, it probably will not get picked.
                        </p>
                      </GuideStep>

                      <GuideStep num={2} title="Structured data stops being optional">
                        <p>
                          Schema markup has always helped SEO, but for AEO it is closer to required.
                          FAQ schema, HowTo schema, Product schema, and Article schema give the
                          engine a clean contract to pull from. Without it, the engine is guessing -
                          and it will often guess someone else&rsquo;s page instead.
                        </p>
                      </GuideStep>

                      <GuideStep num={3} title="Entity clarity matters more than keyword density">
                        <p>
                          SEO traditionally focused on keywords. AEO focuses on entities - who you
                          are, what you offer, where you operate, and what category you belong to.
                          An AI model is trying to build a knowledge graph entry for your brand.
                          Give it the facts explicitly: name, description, location, offerings,
                          differentiators.
                        </p>
                      </GuideStep>

                      <GuideStep num={4} title="Citations become the new backlinks">
                        <p>
                          In traditional SEO, backlinks are votes of trust. In AEO, citations are
                          votes of authority. When your content gets cited by an AI model - with a
                          source link or an inline reference - that is the AEO equivalent of a
                          high-authority backlink. To earn citations, your content must be specific,
                          factual, and directly answerable.
                        </p>
                      </GuideStep>
                    </div>

                    <hr className="border-white/8" />

                    {/* Practical AEO checklist */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-3">
                      <h3 className="text-base font-semibold text-white">
                        Practical AEO checklist
                      </h3>
                      <ul className="space-y-2 text-white/60">
                        {[
                          'Does the page answer a specific question within the first paragraph?',
                          'Is the answer in clean text (not locked inside images, tabs, or JavaScript)?',
                          'Does the page use FAQ, HowTo, Article, or Product schema?',
                          'Is the brand or entity named explicitly (not just implied)?',
                          'Does the page expand the answer with steps, examples, or evidence?',
                          'Is there a visible publish or update date?',
                          'Would an AI model be able to extract a complete, accurate answer from this page in under 5 seconds?',
                        ].map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <span className="mt-0.5 w-4 h-4 rounded border border-white/15 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-white/50 text-xs mt-2">
                        If most of these are yes, your page is AEO-ready.
                      </p>
                    </div>

                    {/* Quick summary */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">The short version</h3>
                      <p>An AEO-ready page is one where:</p>
                      <ul className="space-y-1.5 text-white/60">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> The answer
                          is immediate and extractable
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> The entity
                          is named, not assumed
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Structured
                          data provides a machine-readable contract
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Supporting
                          detail expands the answer logically
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Freshness
                          signals are visible
                        </li>
                      </ul>
                    </div>

                    {/* The framing */}
                    <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-5 space-y-2">
                      <p className="text-white/80 text-sm font-medium">
                        SEO helps your page get found.
                      </p>
                      <p className="text-cyan-300/80 text-sm font-semibold">
                        AEO helps your page get used as the answer.
                      </p>
                      <p className="text-white/50 text-xs mt-2">
                        The best pages do both - they rank in search results <em>and</em> they get
                        cited by AI models. That is the full visibility stack.
                      </p>
                    </div>

                    {/* Mistakes to avoid */}
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold text-white">Mistakes that kill AEO</h3>
                      <ul className="space-y-1.5 text-white/60">
                        {[
                          'Burying the answer below paragraphs of context or backstory',
                          'Locking key content inside JavaScript-rendered tabs or accordions',
                          'Using images or infographics as the primary content (not crawlable)',
                          'Leaving out structured data entirely',
                          'Not naming the entity - assuming the reader (or model) already knows',
                          'No publish or update date anywhere on the page',
                          'Writing for keyword density instead of answering the actual question',
                          'Treating AEO as a replacement for SEO instead of a complement',
                        ].map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <X className="w-3 h-3 text-red-400/60 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <hr className="border-white/8" />

                    {/* 2026: Platform-specific AEO */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          Platform-Specific AEO
                        </h3>
                      </div>
                      <p>
                        In 2026 there is no single &ldquo;answer engine.&rdquo; ChatGPT Search,
                        Perplexity, Google AI Overviews, and Claude web retrieval each use different
                        signals to decide what to pull. Optimizing for the average is losing
                        strategy. Here is what each one actually leans into:
                      </p>
                      <div className="space-y-4">
                        {[
                          {
                            platform: 'ChatGPT Search',
                            color: 'text-emerald-300',
                            border: 'border-emerald-400/15',
                            bg: 'bg-emerald-500/[0.04]',
                            signals: [
                              'Bing-indexed content: ChatGPT Search uses Bing as its retrieval backbone',
                              'Domain authority matters — established domains get sourced more reliably',
                              'Clean, parseable HTML: avoid heavy JS rendering',
                              'First-paragraph answers: extraction window is roughly the opening 150 words',
                              'Source attribution is shown — your brand name in the title/H1 gets cited verbatim',
                            ],
                          },
                          {
                            platform: 'Perplexity',
                            color: 'text-purple-300',
                            border: 'border-purple-400/15',
                            bg: 'bg-purple-500/[0.04]',
                            signals: [
                              'Semantic relevance is heavily weighted — match the exact query intent',
                              'High-density factual sections near the top of the page perform best',
                              'Inline citations are shown — page title + URL get displayed',
                              'Fresh content has an edge: Perplexity prioritizes recent and updated pages',
                              'Section headings that mirror the query phrase trigger reliable extraction',
                            ],
                          },
                          {
                            platform: 'Google AI Overviews',
                            color: 'text-blue-300',
                            border: 'border-blue-400/15',
                            bg: 'bg-blue-500/[0.04]',
                            signals: [
                              'Pages already ranking in the top 10 for the query get priority consideration',
                              'FAQ schema and HowTo schema significantly increase inclusion likelihood',
                              'E-E-A-T signals (experience, expertise, authoritativeness, trust) are core inputs',
                              'Informational queries trigger AI Overviews — not navigational or transactional',
                              'Answer must appear in a single extractable block, not spread across the page',
                            ],
                          },
                        ].map(({ platform, color, border, bg, signals }) => (
                          <div
                            key={platform}
                            className={`rounded-xl border ${border} ${bg} p-4 space-y-2`}
                          >
                            <p className={`text-sm font-semibold ${color}`}>{platform}</p>
                            <ul className="space-y-1 text-xs text-white/55">
                              {signals.map((s) => (
                                <li key={s} className="flex items-start gap-2">
                                  <span
                                    className={`mt-1 w-1 h-1 rounded-full shrink-0 ${color.replace('text-', 'bg-').replace('/300', '/50')}`}
                                  />
                                  {s}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* The 40-word answer rule */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          The 40-Word Answer Rule
                        </h3>
                      </div>
                      <p>
                        Every page with an AEO goal needs an extractable answer in the first
                        40&ndash;60 words of its main content. Not in the intro. Not in a callout
                        box. In the first paragraph under the main heading, in plain HTML.
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-lg bg-red-500/[0.06] border border-red-400/15 p-3 space-y-1.5">
                          <p className="text-xs font-semibold text-red-300/70">Fails extraction</p>
                          <p className="text-xs text-white/45 italic">
                            &ldquo;In today&rsquo;s fast-paced business environment, knowledge
                            management has become increasingly important for organizations looking
                            to stay competitive. In this comprehensive guide, we will
                            explore&hellip;&rdquo;
                          </p>
                          <p className="text-[11px] text-red-400/50 mt-1">
                            AI model gives up by word 30. Picks someone else&rsquo;s page.
                          </p>
                        </div>
                        <div className="rounded-lg bg-emerald-500/[0.06] border border-emerald-400/15 p-3 space-y-1.5">
                          <p className="text-xs font-semibold text-emerald-300/70">
                            Wins extraction
                          </p>
                          <p className="text-xs text-white/45 italic">
                            &ldquo;Knowledge management software helps teams capture, organize, and
                            retrieve information in one place. Just a Moment is a knowledge
                            management tool built for async teams who need searchable, linked notes
                            without the wiki overhead.&rdquo;
                          </p>
                          <p className="text-[11px] text-emerald-400/50 mt-1">
                            Answer + brand + category in 40 words. Extractable and citable.
                          </p>
                        </div>
                      </div>
                      <p className="text-white/50 text-xs">
                        The AiVIS Content Extraction score measures exactly this. A low extraction
                        score almost always traces back to slow answer delivery &mdash; the fix is
                        moving the core answer earlier, not rewriting the whole page.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* FAQ Schema Injection Strategy */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          FAQ Schema Injection Strategy
                        </h3>
                      </div>
                      <p>
                        FAQ schema is one of the highest-ROI AEO moves in 2026. Each FAQ block is an
                        individual extraction unit &mdash; a question-answer pair that AI models can
                        grab independently of the rest of the page.
                      </p>
                      <p>
                        The technique is to reverse-engineer the exact queries AI systems are
                        answering about your category, then build FAQ blocks that match those
                        queries word for word.
                      </p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-3">
                        <p className="text-xs font-semibold text-white/50 uppercase tracking-wider">
                          High-value FAQ targets (use exact query phrasing)
                        </p>
                        <ul className="space-y-1.5 text-xs text-white/50">
                          {[
                            'What is the best [category] for [use case]?',
                            'How does [your brand] compare to [competitor]?',
                            'Is [your brand] free?',
                            'What does [your brand] do?',
                            'How does [your brand] work?',
                            'Is [your brand] good for [specific audience]?',
                          ].map((q) => (
                            <li key={q} className="flex items-start gap-2">
                              <span className="text-cyan-400/40 shrink-0 mt-0.5">Q:</span>
                              <span>{q}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="text-[11px] text-white/30">
                          Use AiVIS Prompt Intelligence to find exactly which of these queries AI
                          models are already answering about your category &mdash; and which ones
                          are missing your brand.
                        </p>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* AiVIS Answer Presence workflow */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Using AiVIS to benchmark AEO
                      </h3>
                      <p className="text-sm text-white/60">
                        The Answer Presence section of every AiVIS audit tells you exactly which
                        queries your brand was found for and which ones it missed. Use this as your
                        AEO scoreboard:
                      </p>
                      <div className="space-y-2 text-xs text-white/50">
                        {[
                          {
                            step: '1',
                            action: 'Run an audit',
                            detail:
                              'The audit tests your brand against category-level and brand-level queries across web search.',
                          },
                          {
                            step: '2',
                            action: 'Read the evidence section',
                            detail:
                              'Green items = queries where your brand was found. Red gaps = queries where you were absent.',
                          },
                          {
                            step: '3',
                            action: 'Prioritize by gap type',
                            detail:
                              'Comparative gaps ("X vs Y") convert better than informational gaps ("what is X") — fix those first.',
                          },
                          {
                            step: '4',
                            action: 'Create the missing content',
                            detail:
                              'Each gap maps to a specific page type: comparison page, FAQ page, use-case page, or category pillar.',
                          },
                          {
                            step: '5',
                            action: 'Re-audit after 2–4 weeks',
                            detail:
                              'Content takes time to index and be picked up by AI retrieval. The Answer Presence score will reflect improvement.',
                          },
                        ].map(({ step, action, detail }) => (
                          <div key={step} className="flex gap-3 items-start">
                            <span className="w-5 h-5 rounded-full bg-cyan-500/10 border border-cyan-400/20 flex items-center justify-center text-[10px] text-cyan-300 font-bold shrink-0 mt-0.5">
                              {step}
                            </span>
                            <div>
                              <span className="text-white/80 font-medium">{action} &mdash; </span>
                              <span>{detail}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ──────────────── GEO Guide Modal ──────────────── */}
          <AnimatePresence>
            {openGuide === 'geo' && (
              <motion.div
                key="geo-guide-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-8 px-4"
                onClick={() => setOpenGuide(null)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.97 }}
                  transition={{ duration: 0.25 }}
                  className="relative w-full max-w-3xl bg-[#1e2536] border border-white/10 rounded-2xl shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal header */}
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#1e2536] border-b border-white/8 rounded-t-2xl">
                    <div>
                      <h2 className="text-lg font-bold text-white">GEO for Normal People</h2>
                      <p className="text-xs text-white/40 mt-0.5">
                        What actually matters for generative engine visibility
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenGuide(null)}
                      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                      aria-label="Close guide"
                    >
                      <X className="w-5 h-5 text-white/50" />
                    </button>
                  </div>

                  {/* Modal body */}
                  <div className="px-6 py-6 space-y-8 text-white/75 text-sm leading-relaxed max-h-[80vh] overflow-y-auto">
                    {/* Intro */}
                    <div className="space-y-3">
                      <p>
                        GEO stands for Generative Engine Optimization. The term comes from academic
                        research proposing a framework for improving visibility in generative engine
                        responses.
                      </p>
                      <p>
                        Plain English: it means shaping your site so AI systems are more likely to
                        use you, mention you, or cite you when they generate an answer.
                      </p>
                      <p>The easiest way to separate it from AEO:</p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-1.5">
                        <p>
                          AEO asks:{' '}
                          <em className="text-cyan-300/70">
                            &ldquo;Can this page be pulled as the answer?&rdquo;
                          </em>
                        </p>
                        <p>
                          GEO asks:{' '}
                          <em className="text-cyan-300/70">
                            &ldquo;Will this brand or page be used when AI builds the answer?&rdquo;
                          </em>
                        </p>
                      </div>
                      <p>
                        That sounds close because it is close. But the center of gravity is
                        different. AEO is more page-level and extraction-level &mdash; it cares
                        about whether a page is easy to lift into a direct answer. GEO is broader.
                        It cares about whether your site is a trusted source in the larger AI
                        response system at all. That includes citations, mentions, grounding, source
                        selection, and whether your brand is associated with the topic strongly
                        enough to survive when AI compresses the web into one response.
                      </p>
                    </div>

                    {/* The clean line */}
                    <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-5 space-y-1.5">
                      <p className="text-white/70 text-sm">
                        SEO helps you <span className="text-white font-medium">rank</span>.
                      </p>
                      <p className="text-white/70 text-sm">
                        AEO helps you <span className="text-white font-medium">answer</span>.
                      </p>
                      <p className="text-cyan-300/80 text-sm font-semibold">
                        GEO helps you get <span className="text-cyan-300">used</span>.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* What changes with GEO */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        What changes when you optimize for GEO
                      </h3>
                      <p>
                        You stop thinking only about one page ranking for one keyword. You start
                        thinking about whether AI systems can clearly identify:
                      </p>
                      <ul className="space-y-1.5 text-white/60 ml-1">
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/60 shrink-0" /> who
                          you are
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/60 shrink-0" /> what
                          you are known for
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/60 shrink-0" /> why
                          your claims are trustworthy
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/60 shrink-0" /> what
                          topic cluster you actually own
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/60 shrink-0" />{' '}
                          whether your content is strong enough to be cited or referenced
                        </li>
                      </ul>
                    </div>

                    <hr className="border-white/8" />

                    {/* What GEO leans into */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        What GEO leans harder into
                      </h3>
                      <div className="space-y-4">
                        <GuideBlock number={1} heading="Clear brand and entity identity">
                          AI systems need to know exactly who you are before they will cite you.
                          Your brand name, what you do, and what category you belong to should be
                          stated explicitly &mdash; not assumed, not buried, not left for the model
                          to guess.
                        </GuideBlock>
                        <GuideBlock number={2} heading="Consistent naming across the site">
                          If your homepage calls the product one thing, your about page calls it
                          another, and your blog uses a third variation, AI systems struggle to
                          build a coherent entity entry. Consistency is how you get a clean
                          knowledge graph node.
                        </GuideBlock>
                        <GuideBlock number={3} heading="Strong topical depth">
                          One article on a topic does not make you an authority. A cluster of
                          connected pages &mdash; a main page, supporting questions, comparison
                          pages, case studies &mdash; signals real ownership. GEO rewards sites that
                          genuinely cover a topic, not sites that mention it once.
                        </GuideBlock>
                        <GuideBlock number={4} heading="Original insights, data, or examples">
                          AI models already have access to a compressed version of generic content.
                          What they value for citation is content that adds something new: original
                          data, real examples, specific numbers, unique methodology, or first-party
                          evidence.
                        </GuideBlock>
                        <GuideBlock number={5} heading="Credible brand integrity signals">
                          Author bios, company information, About pages, external references &mdash;
                          these are the signals AI systems use to decide whether a source is safe to
                          cite. The research that introduced GEO found that effectiveness varied by
                          domain, meaning trust is weighed differently depending on the topic.
                        </GuideBlock>
                        <GuideBlock
                          number={6}
                          heading="Content that is easy to quote, summarize, or attribute"
                        >
                          AI models compress information. If your content is structured so that key
                          claims are in clean paragraphs, lists, or definition blocks, it is easier
                          for the model to extract and attribute. Walls of text with no structure
                          get compressed away.
                        </GuideBlock>
                        <GuideBlock number={7} heading="Off-site presence that AI can verify">
                          AI systems often favor sources that appear credible beyond their own
                          walls. Mentions, links, and references on third-party platforms &mdash;
                          forums, news, Q&amp;A sites, open-source projects &mdash; give the model
                          independent confirmation that you exist and matter.
                        </GuideBlock>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* How GEO is measured */}
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold text-white">
                        How GEO becomes measurable
                      </h3>
                      <p>
                        A common criticism of GEO is that it sounds theoretical. That is changing.
                        Bing now provides AI Performance reporting covering cited pages and
                        grounding phrases. Google&rsquo;s site-owner documentation for AI features
                        says inclusion in AI experiences follows the same fundamental approach as
                        Search.
                      </p>
                      <p>The practical signals that make GEO measurable:</p>
                      <ul className="space-y-1.5 text-white/60">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> AI mention
                          / citation presence
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Cited
                          pages in Bing AI Performance
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Grounding
                          phrase visibility
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Source
                          inclusion in AI-generated responses
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> Brand
                          mention frequency across third-party platforms
                        </li>
                      </ul>
                      <p className="text-white/50 text-xs mt-1">
                        If somebody says they do GEO but they cannot measure AI mentions, cited
                        pages, grounding visibility, or source inclusion, they are probably just
                        repainting old SEO and charging new money.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* Practical GEO checklist */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-3">
                      <h3 className="text-base font-semibold text-white">
                        Practical GEO checklist
                      </h3>
                      <ul className="space-y-2 text-white/60">
                        {[
                          'Is it obvious what your company or page is about?',
                          'Do you use consistent language for your brand, product, and expertise?',
                          'Do your pages cover topics deeply, not just thin keyword slices?',
                          'Do you include real proof, examples, or original information?',
                          'Are your best pages easy to scan and easy to cite?',
                          'Are your About, author, company, and trust pages strong?',
                          'Do you have topic authority across multiple connected pages, not one lonely article?',
                          'Do you have mentions, links, or references outside your own site?',
                        ].map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <span className="mt-0.5 w-4 h-4 rounded border border-white/15 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-white/50 text-xs mt-2">
                        If most of these are yes, your site has real GEO readiness.
                      </p>
                    </div>

                    {/* Quick summary */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">The short version</h3>
                      <ul className="space-y-1.5 text-white/60">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> SEO is
                          about being found in search results
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> AEO is
                          about being pulled as an answer
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" /> GEO is
                          about being included when AI assembles the answer
                        </li>
                      </ul>
                      <p className="mt-2 text-white/60">Or even shorter:</p>
                      <ul className="space-y-1 text-white/60">
                        <li>
                          <span className="text-white font-medium">SEO</span> = rank
                        </li>
                        <li>
                          <span className="text-white font-medium">AEO</span> = answer
                        </li>
                        <li>
                          <span className="text-cyan-300 font-medium">GEO</span> = citation and
                          presence
                        </li>
                      </ul>
                    </div>

                    {/* The framing close */}
                    <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-5 space-y-2">
                      <p className="text-white/80 text-sm">
                        If SEO gets your page into the race, and AEO helps your page answer the
                        question&hellip;
                      </p>
                      <p className="text-cyan-300/80 text-sm font-semibold">
                        GEO is what makes AI say your name while giving that answer.
                      </p>
                    </div>

                    {/* Mistakes to avoid */}
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold text-white">Mistakes that kill GEO</h3>
                      <ul className="space-y-1.5 text-white/60">
                        {[
                          'Inconsistent brand naming across your own pages',
                          'No About, author, or company trust pages',
                          'Thin content that mentions a topic without covering it',
                          'Zero third-party mentions or references anywhere',
                          'Generic content with nothing original to cite',
                          'Treating GEO as a label for the same old SEO work',
                          'No structured data to give AI a machine-readable contract',
                          'No measurable AI visibility metrics &mdash; just guessing',
                        ].map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <X className="w-3 h-3 text-red-400/60 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <hr className="border-white/8" />

                    {/* 2026: Entity Disambiguation Protocol */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          Entity Disambiguation Protocol
                        </h3>
                      </div>
                      <p>
                        AI systems build internal entity graphs. If your brand name is ambiguous
                        &mdash; shared with another company, a common word, or a place &mdash; the
                        model will frequently resolve queries to the wrong entity and skip your
                        brand entirely. Entity disambiguation is how you fix that.
                      </p>
                      <div className="space-y-3">
                        <GuideBlock number={1} heading="Deploy the full entity schema block">
                          The minimum viable schema for GEO in 2026 includes:{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            @type
                          </code>
                          ,{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            name
                          </code>
                          ,{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            alternateName
                          </code>{' '}
                          (every known variation),{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            url
                          </code>
                          ,{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            description
                          </code>
                          ,{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            applicationCategory
                          </code>{' '}
                          or{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            knowsAbout
                          </code>
                          , and{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            sameAs
                          </code>{' '}
                          pointing to every verified external profile.
                        </GuideBlock>
                        <GuideBlock number={2} heading="Build your sameAs web">
                          The{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            sameAs
                          </code>{' '}
                          property is how AI systems cross-reference your entity with external
                          knowledge bases. Priority profiles to create or claim: LinkedIn company
                          page, Crunchbase, GitHub organization, Product Hunt, G2, Wikidata (if
                          eligible), and any industry-specific directory. Each link gives the model
                          an independent anchor to resolve your entity correctly.
                        </GuideBlock>
                        <GuideBlock number={3} heading="Use the same name everywhere">
                          If your homepage says &ldquo;Acme,&rdquo; your LinkedIn says &ldquo;Acme
                          Inc.,&rdquo; your schema says &ldquo;Acme Technologies,&rdquo; and GitHub
                          says &ldquo;acme-hq,&rdquo; you have four entity candidates in the AI
                          model&rsquo;s graph. None has enough signal weight to be selected
                          confidently. Pick the canonical form and use it everywhere &mdash;
                          exactly.
                        </GuideBlock>
                        <GuideBlock
                          number={4}
                          heading="Add a machine-readable 'known for' statement"
                        >
                          On your homepage or About page, include a short, factual sentence in this
                          format: &ldquo;[Brand] is a [category] that [primary function].&rdquo;
                          This sentence is the core extraction target for entity resolution queries.
                          It should be in plain HTML, in the first visible text block, and match
                          your schema{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            description
                          </code>{' '}
                          field verbatim.
                        </GuideBlock>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Third-party evidence strategy */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          Third-Party Evidence Strategy
                        </h3>
                      </div>
                      <p>
                        AI systems are trained on the public internet and use live retrieval when
                        generating answers. Your own website is one source. But AI models weight
                        independent third-party mentions heavily &mdash; they serve as corroboration
                        that your brand is real, active, and relevant to the claimed category.
                      </p>
                      <p>Build evidence on the platforms LLMs actually retrieve from:</p>
                      <div className="space-y-3">
                        {[
                          {
                            tier: 'Tier 1 — Always',
                            color: 'text-emerald-300',
                            bg: 'bg-emerald-500/[0.04]',
                            border: 'border-emerald-400/12',
                            sites: [
                              {
                                name: 'G2',
                                note: 'create and maintain a product profile; encourage reviews',
                              },
                              {
                                name: 'Product Hunt',
                                note: 'launch page with full description, category tags, and replies',
                              },
                              {
                                name: 'GitHub',
                                note: 'organization profile + repos; cited heavily for tech brands',
                              },
                              {
                                name: 'LinkedIn',
                                note: 'company page with category, description, and regular activity',
                              },
                            ],
                          },
                          {
                            tier: 'Tier 2 — High Value',
                            color: 'text-cyan-300',
                            bg: 'bg-cyan-500/[0.04]',
                            border: 'border-cyan-400/12',
                            sites: [
                              {
                                name: 'Capterra',
                                note: 'especially effective for B2B software category visibility',
                              },
                              {
                                name: 'AlternativeTo',
                                note: 'comparison signals — links your brand to competitors',
                              },
                              {
                                name: 'Crunchbase',
                                note: 'entity validation for AI systems using business knowledge bases',
                              },
                              {
                                name: 'Hacker News',
                                note: 'Show HN posts and discussions get cited in technical queries',
                              },
                            ],
                          },
                          {
                            tier: 'Tier 3 — Category-Specific',
                            color: 'text-white/50',
                            bg: 'bg-white/[0.02]',
                            border: 'border-white/8',
                            sites: [
                              {
                                name: 'Reddit threads',
                                note: 'community mentions in relevant subreddits are frequently retrieved',
                              },
                              {
                                name: 'Stack Overflow / Stack Exchange',
                                note: 'for dev tools and APIs',
                              },
                              {
                                name: 'Trustpilot or industry review sites',
                                note: 'trust validation for consumer brands',
                              },
                              {
                                name: 'Wikipedia',
                                note: 'the strongest entity signal of all — pursue only if the notability bar is met',
                              },
                            ],
                          },
                        ].map(({ tier, color, bg, border, sites }) => (
                          <div
                            key={tier}
                            className={`rounded-xl border ${border} ${bg} p-4 space-y-2`}
                          >
                            <p className={`text-xs font-semibold ${color}`}>{tier}</p>
                            <ul className="space-y-1.5 text-xs text-white/50">
                              {sites.map(({ name, note }) => (
                                <li key={name} className="flex gap-2">
                                  <span className="text-white/70 font-medium shrink-0 w-28">
                                    {name}
                                  </span>
                                  <span>{note}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Citation gap remediation workflow */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          The Citation Gap Remediation Workflow
                        </h3>
                      </div>
                      <p>
                        GEO without measurement is marketing. The practical workflow runs in cycles:
                      </p>
                      <div className="space-y-3">
                        {[
                          {
                            step: '1',
                            title: 'Audit and capture the gap list',
                            body: 'Run an AiVIS audit. The gap list in your results shows every query where your brand was absent from retrieval results, sorted by gap type. This is your working list.',
                          },
                          {
                            step: '2',
                            title: 'Classify by priority',
                            body: 'Comparative gaps ("brand vs competitor") convert best — fix these first. Category gaps ("best [X] tools") establish topical authority — fix second. Informational gaps ("what is [X]") are easiest to close with FAQ content — fix third.',
                          },
                          {
                            step: '3',
                            title: 'Create the missing content or evidence',
                            body: 'Each gap maps to a specific fix. A comparison gap needs a comparison page. A category gap needs a pillar page. An entity gap needs schema + third-party profiles. A trust gap needs About/author pages.',
                          },
                          {
                            step: '4',
                            title: 'Submit and accelerate indexing',
                            body: 'Use Google Search Console URL inspection to request indexing. For AI crawlers specifically, no equivalent submission tool exists yet — you rely on their regular crawl. Making sure new pages are in your sitemap accelerates pickup.',
                          },
                          {
                            step: '5',
                            title: 'Re-audit in 3–4 weeks',
                            body: 'Content takes time to be indexed and ingested. Re-run the audit after a full crawl cycle. Watch the Answer Presence score and the gap count. A reducing gap list is direct GEO progress.',
                          },
                          {
                            step: '6',
                            title: 'Run a live citation test',
                            body: 'Use AiVIS Citation Testing to verify whether AI platforms are now citing your brand for specific queries. This is the ground-truth measurement for GEO — the gap list shows search visibility, but citation testing shows actual AI retrieval.',
                          },
                        ].map(({ step, title, body }) => (
                          <div key={step} className="flex gap-3">
                            <span className="w-6 h-6 rounded-full bg-cyan-500/10 border border-cyan-400/20 flex items-center justify-center text-[10px] text-cyan-300 font-bold shrink-0 mt-0.5">
                              {step}
                            </span>
                            <div>
                              <p className="text-sm font-medium text-white/85">{title}</p>
                              <p className="text-xs text-white/50 mt-0.5">{body}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-4 text-xs text-white/60">
                        <span className="text-cyan-300 font-medium">Realistic timelines: </span>
                        Entity schema changes and third-party profile creation show results in
                        2&ndash;4 weeks. Category content pages take 4&ndash;8 weeks to gain
                        traction. Citation test results that reflect new content typically take
                        3&ndash;6 weeks. GEO is a compounding investment, not a one-week fix.
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Prompt Intelligence reconnaissance */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Prompt Intelligence as GEO research
                      </h3>
                      <p className="text-sm text-white/60">
                        Before building content, find out what queries AI systems are already
                        answering in your category &mdash; and whether your brand appears in those
                        answers. AiVIS Prompt Intelligence gives you this:
                      </p>
                      <div className="space-y-2 text-xs text-white/50">
                        {[
                          'Which specific queries trigger AI-generated answers in your category',
                          'Which competitors are being named in those answers',
                          'Which queries have zero brand citations (the highest-opportunity gaps)',
                          'What language and framing the AI models use when describing your category',
                          'Which comparison queries are live and being answered without your brand',
                        ].map((item) => (
                          <li key={item} className="flex items-start gap-2 list-none">
                            <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </div>
                      <p className="text-[11px] text-white/35">
                        Use this data to prioritize your content calendar. The queries where
                        competitors are being named but you are not are your highest-priority GEO
                        targets.
                      </p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ──────────────── Playbook Guide Modal ──────────────── */}
          <AnimatePresence>
            {openGuide === 'playbook' && (
              <motion.div
                key="playbook-guide-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-8 px-4"
                onClick={() => setOpenGuide(null)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.97 }}
                  transition={{ duration: 0.25 }}
                  className="relative w-full max-w-3xl bg-[#1e2536] border border-white/10 rounded-2xl shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal header */}
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#1e2536] border-b border-white/8 rounded-t-2xl">
                    <div>
                      <h2 className="text-lg font-bold text-white">The Page-by-Page Playbook</h2>
                      <p className="text-xs text-white/40 mt-0.5">
                        What every page should do for SEO, AEO, and GEO at once
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenGuide(null)}
                      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                      aria-label="Close guide"
                    >
                      <X className="w-5 h-5 text-white/50" />
                    </button>
                  </div>

                  {/* Modal body */}
                  <div className="px-6 py-6 space-y-8 text-white/75 text-sm leading-relaxed max-h-[80vh] overflow-y-auto">
                    {/* Intro */}
                    <div className="space-y-3">
                      <p>Every page should do three jobs at once:</p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-1.5">
                        <p>
                          <span className="text-white font-medium">SEO</span> &mdash; help the page
                          get found in search
                        </p>
                        <p>
                          <span className="text-white font-medium">AEO</span> &mdash; help the page
                          answer the question fast
                        </p>
                        <p>
                          <span className="text-cyan-300 font-medium">GEO</span> &mdash; help AI
                          trust the page enough to use or cite it
                        </p>
                      </div>
                      <p>
                        This is the reusable playbook. Follow it for every page you publish or
                        update.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* The 12 steps */}
                    <div className="space-y-6">
                      <GuideStep num={1} title="Give the page one job">
                        <p>
                          Every page needs one clear purpose. Not &ldquo;rank for everything.&rdquo;
                          Not &ldquo;kind of about this and kind of about that.&rdquo; One page, one
                          main problem, one main promise.
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>A service page sells one service</li>
                          <li>A blog post answers one question</li>
                          <li>A location page targets one service in one place</li>
                          <li>A product page explains one product clearly</li>
                        </ul>
                        <p className="mt-2 text-cyan-300/70 text-xs italic">
                          If the page has no sharp purpose, everything else gets blurry.
                        </p>
                      </GuideStep>

                      <GuideStep num={2} title="Match the page to the searcher's real need">
                        <p>Before writing, ask: what is the person actually trying to do?</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Are they trying to learn?</li>
                          <li>Compare options?</li>
                          <li>Buy something?</li>
                          <li>Find a local provider?</li>
                          <li>Get a fast definition?</li>
                        </ul>
                        <p className="mt-2">
                          Your page should match that mood. Reconstruction failure and citation gap
                          remediation systems surface the most relevant and useful results, not just
                          pages with matching words.
                        </p>
                      </GuideStep>

                      <GuideStep num={3} title="Make the topic obvious immediately">
                        <p>Do not make Google, Bing, or the reader guess. Put the main idea in:</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>The title tag</li>
                          <li>The main heading</li>
                          <li>The first paragraph</li>
                          <li>The URL if possible</li>
                        </ul>
                        <p className="mt-3">A simple pattern:</p>
                        <div className="rounded-lg bg-white/[0.03] border border-white/8 p-3 mt-2 space-y-1 text-white/50 text-xs">
                          <p>
                            <span className="text-white/70 font-medium">Title:</span> What the page
                            is about
                          </p>
                          <p>
                            <span className="text-white/70 font-medium">H1:</span> The same topic in
                            plain language
                          </p>
                          <p>
                            <span className="text-white/70 font-medium">Opening:</span> Direct
                            explanation of what the page covers
                          </p>
                        </div>
                      </GuideStep>

                      <GuideStep num={4} title="Answer fast">
                        <p>
                          This is where AEO starts. The page should answer the core question near
                          the top. Not after three paragraphs of throat-clearing. Not buried under
                          brand fluff.
                        </p>
                        <div className="rounded-lg bg-white/[0.03] border border-white/8 p-3 mt-2 text-white/50 text-xs italic">
                          &ldquo;What is AEO? AEO means making your content easy for search engines
                          and AI systems to pull as a direct answer.&rdquo;
                        </div>
                        <p className="mt-2">
                          That works because it is clean, direct, and extractable.
                        </p>
                      </GuideStep>

                      <GuideStep num={5} title="Build the rest of the page with clear sections">
                        <p>
                          After the fast answer, go deeper. Use headings that sound like real
                          questions or clear subtopics:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>What it is</li>
                          <li>Why it matters</li>
                          <li>How it works</li>
                          <li>Examples</li>
                          <li>Mistakes to avoid</li>
                          <li>What to do next</li>
                        </ul>
                        <p className="mt-2">
                          This helps humans scan and helps engines understand the content structure.
                        </p>
                      </GuideStep>

                      <GuideStep num={6} title="Write like a human, not a brochure">
                        <p>The page should sound clear, grounded, and specific.</p>
                        <div className="grid grid-cols-2 gap-3 mt-2">
                          <div>
                            <p className="text-xs font-medium text-emerald-400/70 mb-1">Good</p>
                            <ul className="list-disc list-inside space-y-0.5 text-white/50 text-xs">
                              <li>Short paragraphs</li>
                              <li>Plain words</li>
                              <li>Real examples</li>
                              <li>Specific claims</li>
                              <li>Simple definitions</li>
                            </ul>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-red-400/70 mb-1">Bad</p>
                            <ul className="list-disc list-inside space-y-0.5 text-white/50 text-xs">
                              <li>Vague marketing lines</li>
                              <li>Long filler intros</li>
                              <li>Keyword stuffing</li>
                              <li>Trying to sound &ldquo;smart&rdquo;</li>
                            </ul>
                          </div>
                        </div>
                      </GuideStep>

                      <GuideStep num={7} title="Add something original">
                        <p>
                          This is where SEO starts getting stronger and GEO starts becoming real. Do
                          not just repeat what ten other pages already say. Add something that makes
                          your page worth using:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Your process or framework</li>
                          <li>Original examples or screenshots</li>
                          <li>A checklist</li>
                          <li>Pricing context</li>
                          <li>Mistakes you have seen in the real world</li>
                          <li>Data, proof, or experience</li>
                        </ul>
                        <p className="mt-2 text-cyan-300/70 text-xs italic">
                          The more useful and reusable your content is, the better your odds of
                          being included in AI-generated answers.
                        </p>
                      </GuideStep>

                      <GuideStep num={8} title="Make the page easy to trust">
                        <p>
                          GEO lives here. AI systems are more likely to use pages that feel safe,
                          clear, and attributable. The page and site should make these things
                          obvious:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Who wrote this</li>
                          <li>What company this is</li>
                          <li>What the company does</li>
                          <li>Why this source should be trusted</li>
                          <li>How to contact you</li>
                          <li>When the content was updated (if relevant)</li>
                        </ul>
                      </GuideStep>

                      <GuideStep num={9} title="Use the right structured data where it fits">
                        <p>Do not turn schema into religion. Use it where it matches the page.</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Article schema for articles</li>
                          <li>FAQ schema for real FAQ sections</li>
                          <li>
                            QAPage only when the page truly is a question with user-submitted
                            answers
                          </li>
                          <li>Organization or business schema for the brand/site</li>
                        </ul>
                        <p className="mt-2">
                          Schema supports clarity. Schema does not replace clarity.
                        </p>
                      </GuideStep>

                      <GuideStep num={10} title="Link to your other relevant pages">
                        <p>Internal links are not decoration. They are paths.</p>
                        <p className="mt-2">
                          If one page mentions a service, concept, tool, or related topic you
                          explain elsewhere, link to it. That helps users keep moving and helps
                          search engines understand your site structure.
                        </p>
                      </GuideStep>

                      <GuideStep num={11} title="Make sure the page is reachable and indexable">
                        <p>The boring part that still matters:</p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>The page loads properly</li>
                          <li>It works on mobile</li>
                          <li>It is linked from somewhere on the site</li>
                          <li>It is not blocked from crawling or indexing</li>
                          <li>It is included in your sitemap if possible</li>
                        </ul>
                        <p className="mt-2">
                          Search engines need to discover and index a page before it can compete.
                        </p>
                      </GuideStep>

                      <GuideStep num={12} title="End with a clear next step">
                        <p>
                          A good page does not just answer. It moves the user somewhere sensible:
                        </p>
                        <ul className="list-disc list-inside space-y-1 mt-2 text-white/60">
                          <li>Contact us</li>
                          <li>Book a demo</li>
                          <li>Read the next guide</li>
                          <li>Compare plans</li>
                          <li>Request an audit</li>
                          <li>See examples</li>
                        </ul>
                        <p className="mt-2">
                          This is not only about conversion. It also helps the page feel complete
                          and purposeful.
                        </p>
                      </GuideStep>
                    </div>

                    <hr className="border-white/8" />

                    {/* Quick reference box */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-3">
                      <h3 className="text-base font-semibold text-white">
                        What to do on every page
                      </h3>
                      <ul className="space-y-2 text-white/60">
                        {[
                          'Make the page about one thing.',
                          'Match what the searcher actually wants.',
                          'Make the topic obvious in the title, heading, and opening.',
                          'Answer fast.',
                          'Use clear sections and simple language.',
                          'Add something original.',
                          'Make the page easy to trust.',
                          'Use fitting schema.',
                          'Link to related pages.',
                          'Make sure the page can be found and indexed.',
                          'End with a clear next step.',
                        ].map((item, i) => (
                          <li key={item} className="flex items-start gap-2">
                            <span className="mt-0.5 w-5 h-5 rounded-full bg-cyan-500/10 border border-cyan-400/20 flex items-center justify-center text-[10px] text-cyan-300 font-bold shrink-0">
                              {i + 1}
                            </span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Memory hook */}
                    <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-5 space-y-2">
                      <p className="text-white/80 text-sm font-medium">The one-line memory hook:</p>
                      <p className="text-white/60 text-sm">
                        <span className="text-white font-medium">SEO</span> gets the page
                        discovered. <span className="text-white font-medium">AEO</span> gets the
                        page extracted. <span className="text-cyan-300 font-semibold">GEO</span>{' '}
                        gets the page used.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* Audit-first workflow */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          Run the Audit First, Not Last
                        </h3>
                      </div>
                      <p>
                        Most people write content first and audit later. The better workflow is the
                        reverse: audit first to find out what is missing, then write the content
                        that fills the specific gaps the audit identified.
                      </p>
                      <p>
                        This changes the economics. Instead of publishing 20 pages and hoping some
                        help, you publish 5 pages that each target a confirmed, measured gap. The
                        conversion rate from &ldquo;content created&rdquo; to &ldquo;visibility
                        gained&rdquo; goes up by an order of magnitude.
                      </p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-3">
                        <p className="text-xs font-semibold text-white/50 uppercase tracking-wider">
                          The audit-first loop
                        </p>
                        <div className="space-y-3">
                          {[
                            {
                              step: 'Audit',
                              icon: '→',
                              desc: 'Run an AiVIS audit on your URL. Takes 60 seconds.',
                            },
                            {
                              step: 'Read the gap list',
                              icon: '→',
                              desc: 'Every gap is a specific query where your brand was absent from retrieval. These are your content targets.',
                            },
                            {
                              step: 'Fix by gap type',
                              icon: '→',
                              desc: 'Entity gap → schema fix. Content gap → new page. Citation gap → comparison page or review profile. Authority gap → third-party evidence.',
                            },
                            {
                              step: 'Publish and index',
                              icon: '→',
                              desc: 'Submit to Search Console. Add the new pages to your sitemap. Link to them from your main nav or hub page.',
                            },
                            {
                              step: 'Re-audit in 3–4 weeks',
                              icon: '→',
                              desc: 'Measure the delta. Watch the specific gap categories that should have moved. A shrinking gap list is progress.',
                            },
                            {
                              step: 'Run a citation test',
                              icon: '✓',
                              desc: 'Use Citation Testing to verify that AI platforms are now surfacing your brand for the specific queries you targeted.',
                            },
                          ].map(({ step, icon, desc }) => (
                            <div key={step} className="flex gap-3 items-start">
                              <span className="text-cyan-400/40 font-mono text-xs shrink-0 mt-0.5 w-4">
                                {icon}
                              </span>
                              <div>
                                <span className="text-white/80 text-xs font-medium">{step}: </span>
                                <span className="text-white/45 text-xs">{desc}</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Priority matrix */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          The Fix Priority Matrix
                        </h3>
                      </div>
                      <p>
                        Not all gaps are equal. Here is how to prioritize when your audit returns
                        more gaps than you can fix this week:
                      </p>
                      <div className="space-y-3">
                        {[
                          {
                            priority: 'Fix today',
                            color: 'text-red-300',
                            bg: 'bg-red-500/[0.06]',
                            border: 'border-red-400/12',
                            items: [
                              'AI crawler blocked in robots.txt — costs you zero AI citations until fixed',
                              'No entity schema on homepage — AI systems cannot identify your brand',
                              'JavaScript-only rendering — pages are invisible to most AI crawlers',
                              'Canonical domain not consistent (www vs non-www) — entity splits',
                            ],
                          },
                          {
                            priority: 'Fix this week',
                            color: 'text-amber-300',
                            bg: 'bg-amber-500/[0.04]',
                            border: 'border-amber-400/12',
                            items: [
                              'Comparative gaps — "Brand vs Competitor" queries with high buying intent',
                              'Category gaps your brand should own based on what you sell',
                              'No visible publish/update dates on key pages',
                              'Missing sameAs profiles (G2, Product Hunt, LinkedIn)',
                            ],
                          },
                          {
                            priority: 'Fix this month',
                            color: 'text-cyan-300',
                            bg: 'bg-cyan-500/[0.04]',
                            border: 'border-cyan-400/12',
                            items: [
                              'Informational gaps — "What is X" and "How to X" content pages',
                              'FAQ schema on high-traffic pages that answer common questions',
                              'Author/About pages for E-E-A-T trust signals',
                              'Internal linking audit — make sure new category pages are linked from nav',
                            ],
                          },
                          {
                            priority: 'Ongoing',
                            color: 'text-white/50',
                            bg: 'bg-white/[0.02]',
                            border: 'border-white/8',
                            items: [
                              'Monthly re-audit on your primary URL',
                              'Quarterly citation test across all platforms',
                              'New competitor tracking when new players enter your category',
                              'Content refresh on pages that were fixed but still show low scores',
                            ],
                          },
                        ].map(({ priority, color, bg, border, items }) => (
                          <div
                            key={priority}
                            className={`rounded-xl border ${border} ${bg} p-4 space-y-2`}
                          >
                            <p className={`text-xs font-bold uppercase tracking-wider ${color}`}>
                              {priority}
                            </p>
                            <ul className="space-y-1 text-xs text-white/50">
                              {items.map((item) => (
                                <li key={item} className="flex items-start gap-2">
                                  <span
                                    className={`mt-1.5 w-1 h-1 rounded-full shrink-0 ${color.replace('text-', 'bg-').replace('/300', '/50').replace('/50', '/40')}`}
                                  />
                                  {item}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* The 48-hour quick win */}
                    <div className="space-y-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-cyan-400/60 bg-cyan-400/8 border border-cyan-400/15 px-2 py-0.5 rounded-full">
                          2026
                        </span>
                        <h3 className="text-base font-semibold text-white">
                          The 48-Hour Quick Win Protocol
                        </h3>
                      </div>
                      <p>
                        If you just ran your first audit and want the fastest possible improvement,
                        here is the 48-hour sequence that moves the most metrics with the least
                        effort:
                      </p>
                      <div className="space-y-2">
                        {[
                          {
                            time: 'Hour 1',
                            action: 'Add entity schema to your homepage',
                            impact: 'Entity Clarity score lifts immediately on next audit',
                          },
                          {
                            time: 'Hour 2',
                            action: 'Check robots.txt — allow GPTBot, PerplexityBot, ClaudeBot',
                            impact: 'Crawler Accessibility score; AI citation eligibility restored',
                          },
                          {
                            time: 'Hours 3–4',
                            action:
                              'Rewrite your homepage opening paragraph with brand + category + primary function in the first 40 words',
                            impact: 'Content Extraction and LLM Interpretability scores',
                          },
                          {
                            time: 'Hours 5–8',
                            action: 'Create or claim your G2 and Product Hunt profiles',
                            impact:
                              'Third-party evidence; Citation & Authority score over 2–4 weeks',
                          },
                          {
                            time: 'Hours 9–16',
                            action:
                              'Build one comparison page targeting your most-competitive query gap',
                            impact:
                              'Highest-priority citation gap closed; comparison queries start to resolve',
                          },
                          {
                            time: 'Hours 17–24',
                            action: 'Add FAQ schema to your homepage and top-traffic page',
                            impact:
                              'AEO eligibility for Google AI Overviews and Perplexity extraction',
                          },
                          {
                            time: 'Hours 25–48',
                            action:
                              'Submit all updated pages to Google Search Console for re-indexing',
                            impact: 'Accelerates pickup time for all changes above',
                          },
                        ].map(({ time, action, impact }) => (
                          <div
                            key={time}
                            className="flex gap-3 items-start rounded-lg bg-white/[0.02] border border-white/6 p-3"
                          >
                            <span className="text-[10px] text-cyan-300/60 font-mono font-bold shrink-0 w-16 mt-0.5">
                              {time}
                            </span>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs text-white/80 font-medium">{action}</p>
                              <p className="text-[11px] text-white/40 mt-0.5">{impact}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="text-white/40 text-xs text-center">
                        After 48 hours: re-run your AiVIS audit. Most of these changes will reflect
                        in your score immediately (schema, robots.txt, content). Third-party
                        evidence and new pages take 2–4 weeks to propagate.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* The full visibility stack */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        The full 2026 visibility stack
                      </h3>
                      <p className="text-sm text-white/60">
                        A site that does all of this is on the right side of every major AI and
                        search retrieval system in 2026:
                      </p>
                      <div className="space-y-2 text-xs">
                        {[
                          {
                            layer: 'Technical foundation',
                            items:
                              'Fast, crawlable, mobile-ready. No broken pages. AI bots allowed in robots.txt.',
                          },
                          {
                            layer: 'Entity clarity',
                            items:
                              'Schema on every key page. Consistent naming. sameAs web in place. Machine-readable description on homepage.',
                          },
                          {
                            layer: 'Content depth',
                            items:
                              'Category pillar page. Comparison pages for top competitors. Use-case pages for key audiences. FAQ pages with schema.',
                          },
                          {
                            layer: 'Answer readiness',
                            items:
                              '40-word answer rule on all key pages. FAQ schema on every page that answers a known question. HowTo schema for process pages.',
                          },
                          {
                            layer: 'Third-party evidence',
                            items:
                              'G2, Product Hunt, Capterra, GitHub, LinkedIn all active and consistent with on-site entity.',
                          },
                          {
                            layer: 'Measurement loop',
                            items:
                              'Monthly AiVIS audit. Quarterly citation test. Score trends tracked over time. Gap list shrinking each cycle.',
                          },
                        ].map(({ layer, items }) => (
                          <div key={layer} className="flex gap-3 items-start">
                            <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                            <div>
                              <span className="text-white/80 font-medium">{layer}: </span>
                              <span className="text-white/45">{items}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ──────────────── Entity Authority Guide Modal ──────────────── */}
          <AnimatePresence>
            {openGuide === 'entity' && (
              <motion.div
                key="entity-guide-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-8 px-4"
                onClick={() => setOpenGuide(null)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.97 }}
                  transition={{ duration: 0.25 }}
                  className="relative w-full max-w-3xl bg-[#1e2536] border border-white/10 rounded-2xl shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#1e2536] border-b border-white/8 rounded-t-2xl">
                    <div>
                      <h2 className="text-lg font-bold text-white">Entity Authority</h2>
                      <p className="text-xs text-white/40 mt-0.5">
                        How AI systems build their knowledge of your brand &mdash; and how to
                        control it
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenGuide(null)}
                      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                      aria-label="Close guide"
                    >
                      <X className="w-5 h-5 text-white/50" />
                    </button>
                  </div>

                  <div className="px-6 py-6 space-y-8 text-white/75 text-sm leading-relaxed max-h-[80vh] overflow-y-auto">
                    {/* Intro */}
                    <div className="space-y-3">
                      <p>
                        Every AI system &mdash; ChatGPT, Perplexity, Claude, Gemini &mdash;
                        maintains an internal knowledge graph. It is not a database you can submit
                        to. It is built from training data, live retrieval, and cross-referenced
                        signals across the public internet.
                      </p>
                      <p>
                        Entity Authority is your brand&rsquo;s standing in that graph. A brand with
                        high entity authority gets named, cited, and recommended without prompting.
                        A brand with low entity authority gets skipped &mdash; even when it is the
                        best answer.
                      </p>
                      <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-4 space-y-1.5">
                        <p className="text-white/80 text-sm font-medium">
                          Domain Authority ranks your site.
                        </p>
                        <p className="text-cyan-300/80 text-sm font-semibold">
                          Entity Authority ranks your brand in the mind of AI.
                        </p>
                        <p className="text-white/40 text-xs mt-1">
                          They are related but not the same. A brand can have high DA and almost
                          zero entity authority if AI systems cannot resolve who it is or what it
                          does.
                        </p>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* How knowledge graphs work */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        How AI knowledge graphs work
                      </h3>
                      <p>
                        AI models build entity representations from three sources: training data
                        (what was on the internet at training time), live retrieval (what can be
                        found now when the model searches), and cross-reference signals (whether
                        multiple independent sources agree on who you are).
                      </p>
                      <div className="space-y-3">
                        {[
                          {
                            src: 'Training data',
                            desc: 'Your brand&rsquo;s entry in the model&rsquo;s parametric memory. Formed at training time. Cannot be directly edited. Influenced by how widely and consistently your brand was written about on the web before the training cutoff.',
                            impact: 'High — determines baseline recognition',
                          },
                          {
                            src: 'Live retrieval',
                            desc: 'When a model searches the web in real time, it finds your current pages, third-party profiles, and mentions. This layer is updateable: fix your site today and retrieval-based models will notice within weeks.',
                            impact: 'High — fully within your control',
                          },
                          {
                            src: 'Cross-reference signals',
                            desc: 'Whether multiple independent sources (G2, LinkedIn, GitHub, news articles, forums) agree on what your brand is and does. Models use corroboration to resolve ambiguous entities and assign confidence scores.',
                            impact: 'Critical — breaks ties between competing entities',
                          },
                        ].map(({ src, desc, impact }) => (
                          <div
                            key={src}
                            className="rounded-lg bg-white/[0.03] border border-white/8 p-4 space-y-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <p className="text-sm font-medium text-white/85">{src}</p>
                              <span className="text-[10px] text-cyan-300/50 font-mono">
                                {impact}
                              </span>
                            </div>
                            <p
                              className="text-xs text-white/50"
                              dangerouslySetInnerHTML={{ __html: desc.replace(/&rsquo;/g, '’') }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Entity signals ranked */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Entity authority signals, ranked by impact
                      </h3>
                      <div className="space-y-3">
                        <GuideBlock number={1} heading="Wikipedia or Wikidata presence">
                          The single strongest entity authority signal. Wikipedia is included in
                          almost every AI training corpus. Wikidata is a structured knowledge base
                          that many AI systems query directly. If your brand is notable enough, a
                          Wikipedia article or Wikidata entry resolves entity ambiguity better than
                          any other signal combined. Pursue this only when the notability bar is
                          genuinely met &mdash; the bar is high, but the payoff is disproportionate.
                        </GuideBlock>
                        <GuideBlock number={2} heading="Consistent entity schema with sameAs web">
                          Schema markup on your homepage with{' '}
                          <code className="text-cyan-300/70 bg-white/5 px-1 rounded text-xs">
                            sameAs
                          </code>{' '}
                          links pointing to every verified external profile. Each sameAs link is an
                          anchor point that helps models resolve your entity correctly. A brand with
                          8 sameAs links (LinkedIn, GitHub, G2, Crunchbase, Product Hunt, Twitter/X,
                          Wikidata, industry directory) has 8 cross-references all pointing to the
                          same canonical identity.
                        </GuideBlock>
                        <GuideBlock
                          number={3}
                          heading="Named entity in multiple independent sources"
                        >
                          When your brand name appears in the same factual context across
                          independent sources (a G2 review saying &ldquo;Company X is a project
                          management tool&rdquo; + a Capterra listing + a GitHub org page + a
                          Product Hunt launch), models assign higher confidence to that entity
                          characterization. Disagreement between sources (different descriptions,
                          different categories) dilutes entity authority.
                        </GuideBlock>
                        <GuideBlock number={4} heading="Category-specific coverage depth">
                          Models associate entities with topics based on what percentage of
                          retrieved results about the brand also mention the target category. A
                          brand that has 20 pages about project management &mdash; comparison pages,
                          use-case pages, FAQ pages &mdash; is strongly associated with project
                          management. A brand with one homepage that mentions it is stronger in
                          entity recall for those queries.
                        </GuideBlock>
                        <GuideBlock number={5} heading="Author and expert entity linkage">
                          Individual author entities linked to a brand amplify authority. When a
                          recognized expert (even modest following, consistent niche output)
                          publishes under your brand and has their own consistent online presence,
                          the brand inherits some of that entity weight. This is why bylines, author
                          schema, and author profiles matter beyond just E-E-A-T.
                        </GuideBlock>
                        <GuideBlock number={6} heading="Temporal consistency">
                          An entity that has been consistently named and described the same way for
                          3+ years is treated as more reliable than an entity that changed its name,
                          description, or category. Rebrands and pivots are expensive for entity
                          authority &mdash; they split your history between two entity nodes in the
                          model&rsquo;s graph.
                        </GuideBlock>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Building from zero */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Building entity authority from zero
                      </h3>
                      <p>
                        New brands have no training-data presence. Every signal has to be built
                        through the live retrieval and cross-reference layers. Here is the sequence
                        that moves fastest:
                      </p>
                      <div className="space-y-2">
                        {[
                          {
                            week: 'Week 1',
                            action: 'Deploy entity schema on homepage',
                            detail:
                              'SoftwareApplication or Organization with name, description, applicationCategory, url, and at least 3 sameAs links.',
                          },
                          {
                            week: 'Week 1',
                            action: 'Claim G2, Product Hunt, Capterra, LinkedIn',
                            detail:
                              'Use the exact same brand name, category description, and tagline on every profile. Inconsistency fragments the entity.',
                          },
                          {
                            week: 'Week 2',
                            action: 'Publish your "known for" page',
                            detail:
                              'A standalone page (or a strong About page) that states: what the brand is, what category it belongs to, who it is for, and what makes it different. Write it as a factual entry, not a sales pitch.',
                          },
                          {
                            week: 'Week 2',
                            action: 'Create a Crunchbase and GitHub org profile',
                            detail:
                              'Even for non-VC-backed companies, Crunchbase is a trusted structured entity source. GitHub org pages are weighted heavily for developer-adjacent brands.',
                          },
                          {
                            week: 'Weeks 3–6',
                            action: 'Publish category content cluster',
                            detail:
                              'Five to ten pages targeting the category-level queries your brand should rank for. This builds the topical co-occurrence signal that links your brand to the category.',
                          },
                          {
                            week: 'Weeks 4–8',
                            action: 'Earn or generate third-party mentions',
                            detail:
                              'Press coverage, podcast mentions, forum discussions, community posts where your brand is named in context. Each independent mention is a cross-reference signal.',
                          },
                          {
                            week: 'Month 3+',
                            action: 'Pursue expert/author linkage',
                            detail:
                              'Build author profiles for key team members. Publish bylined content. Each author entity that links back to your brand amplifies category authority.',
                          },
                        ].map(({ week, action, detail }) => (
                          <div
                            key={action}
                            className="flex gap-3 items-start rounded-lg bg-white/[0.02] border border-white/6 p-3"
                          >
                            <span className="text-[10px] text-cyan-300/50 font-mono font-bold shrink-0 w-16 mt-0.5">
                              {week}
                            </span>
                            <div>
                              <p className="text-xs text-white/80 font-medium">{action}</p>
                              <p className="text-[11px] text-white/40 mt-0.5">{detail}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Measuring entity authority */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Measuring entity authority with AiVIS
                      </h3>
                      <p>
                        Entity authority is not a score you can look up. It is inferred from a
                        cluster of measurable signals. AiVIS surfaces these through the audit:
                      </p>
                      <div className="space-y-2 text-sm">
                        {[
                          {
                            metric: 'Entity Clarity score',
                            meaning:
                              'How cleanly AI systems can identify who you are from your on-page signals. Below 70 = entity ambiguity.',
                          },
                          {
                            metric: 'Answer Presence score',
                            meaning:
                              'Whether your brand is found when category-level queries are run. Rising score = growing entity-category association.',
                          },
                          {
                            metric: 'Citation & Authority score',
                            meaning:
                              'Third-party signal strength. Low score = weak corroboration layer; needs external evidence.',
                          },
                          {
                            metric: 'Gap list — entity_clarity type',
                            meaning:
                              'These gaps specifically flag where AI systems failed to identify your entity. Each one is a concrete entity authority problem.',
                          },
                          {
                            metric: 'Citation test results',
                            meaning:
                              'Ground truth: whether ChatGPT, Perplexity, Claude, and Gemini actually cite your brand for queries you should appear in.',
                          },
                        ].map(({ metric, meaning }) => (
                          <div key={metric} className="flex gap-3 items-start">
                            <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                            <div>
                              <span className="text-white/80 font-medium text-xs">{metric}: </span>
                              <span className="text-white/45 text-xs">{meaning}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                      <p className="text-white/40 text-xs">
                        Entity authority compound-builds over time. An audit today and an audit in
                        90 days after consistent entity-building work should show measurable delta
                        in Entity Clarity, Answer Presence, and Citation & Authority simultaneously.
                      </p>
                    </div>

                    <hr className="border-white/8" />

                    {/* Mistakes */}
                    <div className="space-y-3">
                      <h3 className="text-base font-semibold text-white">
                        Entity authority killers
                      </h3>
                      <ul className="space-y-1.5 text-white/60">
                        {[
                          'Different brand names on different platforms — G2 says one thing, LinkedIn says another',
                          'No sameAs links in schema — models have nothing to cross-reference',
                          'Category descriptions that change with every marketing refresh',
                          'Rebranding without redirecting or updating all external profiles',
                          'Schema on interior pages but not the homepage',
                          'Author content with no consistent author schema or profile',
                          'Third-party profiles that are claimed but left empty or outdated',
                          'No explicit category statement anywhere on the site',
                        ].map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <X className="w-3 h-3 text-red-400/60 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ──────────────── Competitive Intel Guide Modal ──────────────── */}
          <AnimatePresence>
            {openGuide === 'competitive' && (
              <motion.div
                key="competitive-guide-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 backdrop-blur-sm overflow-y-auto py-8 px-4"
                onClick={() => setOpenGuide(null)}
              >
                <motion.div
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 24, scale: 0.97 }}
                  transition={{ duration: 0.25 }}
                  className="relative w-full max-w-3xl bg-[#1e2536] border border-white/10 rounded-2xl shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-[#1e2536] border-b border-white/8 rounded-t-2xl">
                    <div>
                      <h2 className="text-lg font-bold text-white">Competitive Intelligence</h2>
                      <p className="text-xs text-white/40 mt-0.5">
                        Turn competitor visibility data into your fastest improvement opportunities
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOpenGuide(null)}
                      className="p-2 rounded-lg hover:bg-white/10 transition-colors"
                      aria-label="Close guide"
                    >
                      <X className="w-5 h-5 text-white/50" />
                    </button>
                  </div>

                  <div className="px-6 py-6 space-y-8 text-white/75 text-sm leading-relaxed max-h-[80vh] overflow-y-auto">
                    {/* Intro */}
                    <div className="space-y-3">
                      <p>
                        The fastest path to better AI visibility is rarely building from scratch. It
                        is finding exactly where competitors are beating you &mdash; and in which
                        queries &mdash; then systematically closing those gaps.
                      </p>
                      <p>
                        Competitor data does two things that your own audit cannot do alone: it
                        shows you the ceiling (what is achievable in your category right now) and it
                        reveals the specific gaps where you are losing to brands you directly
                        compete with.
                      </p>
                      <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4 space-y-1.5">
                        <p className="text-white/60 text-sm">Your audit without competitor data:</p>
                        <p className="text-white/85 text-sm font-medium">
                          &ldquo;Your Entity Clarity score is 58.&rdquo;
                        </p>
                        <p className="text-white/40 text-xs mt-1">
                          Useful, but you don&rsquo;t know if 58 is good or terrible in your
                          category.
                        </p>
                        <hr className="border-white/8 my-2" />
                        <p className="text-white/60 text-sm">Your audit with competitor data:</p>
                        <p className="text-cyan-300/80 text-sm font-semibold">
                          &ldquo;Your Entity Clarity score is 58. Your top 3 competitors average 81.
                          The gap is in schema deployment and sameAs coverage.&rdquo;
                        </p>
                        <p className="text-white/40 text-xs mt-1">
                          Now you know the gap, the size of it, and where to start.
                        </p>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* The three types of competitive insight */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Three types of competitive insight
                      </h3>
                      <div className="space-y-4">
                        <GuideBlock number={1} heading="Score gap analysis">
                          Compare your scores across the ten scoring families against
                          competitors&rsquo; scores. The dimensions where the gap is largest are
                          your highest-leverage fix opportunities &mdash; not necessarily the ones
                          where your absolute score is lowest, but the ones where competitors have
                          figured something out that you have not.
                        </GuideBlock>
                        <GuideBlock number={2} heading="Query presence comparison">
                          Which queries is your competitor found for that you are not? These are
                          your citation gaps relative to a specific competitor. A gap that only
                          affects you (not the whole category) usually traces to a specific
                          structural or content difference between your site and theirs.
                        </GuideBlock>
                        <GuideBlock number={3} heading="Competitor citation sources">
                          When a competitor appears in search results for a query you are missing
                          from, which domains are citing them? Those domains are your target list
                          for third-party evidence building. Getting on G2 will not help if the
                          winning signal in your category comes from a specific niche forum or
                          review site.
                        </GuideBlock>
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* The competitor audit workflow */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        The Competitor Audit Workflow
                      </h3>
                      <p>Run this sequence when you add a new competitor to track in AiVIS:</p>
                      <div className="space-y-2">
                        {[
                          {
                            step: '1',
                            title: 'Audit your URL and one competitor URL back to back',
                            detail:
                              'Run both audits within the same day so the retrieval conditions are comparable. Score differences that appear over different days can reflect retrieval variance, not real structural differences.',
                          },
                          {
                            step: '2',
                            title: 'Read the 10-dimension score comparison',
                            detail:
                              'Focus on the families where the competitor beats you by 15+ points. Small gaps (under 10 points) may be noise. Large gaps almost always have a specific traceable cause.',
                          },
                          {
                            step: '3',
                            title: "Read the competitor's gap list",
                            detail:
                              "Your competitor's gap list shows where they are weak. If a gap shows up on both your audit and theirs, it is a category-level problem (nobody has solved it yet — opportunity). If it only shows on yours, it is a fixable you-specific problem.",
                          },
                          {
                            step: '4',
                            title: 'Identify the dominant sources in their citation evidence',
                            detail:
                              'When competitors appear in results you miss, the "dominant sources" field in their evidence shows which third-party sites are citing them. This is your target list for external evidence building.',
                          },
                          {
                            step: '5',
                            title: 'Build the comparison content',
                            detail:
                              'Every competitor you track is also a comparison page opportunity. "Your Brand vs CompetitorName" pages are among the highest-converting content in any SaaS or software category — and they are heavily retrieved by AI systems answering comparison queries.',
                          },
                          {
                            step: '6',
                            title: 'Re-audit both URLs after fixes',
                            detail:
                              'Measure the delta on both sides. A competitor who is not improving while you are will show a closing gap. A competitor actively improving shows you the benchmark is moving.',
                          },
                        ].map(({ step, title, detail }) => (
                          <div
                            key={step}
                            className="flex gap-3 items-start rounded-lg bg-white/[0.02] border border-white/6 p-3"
                          >
                            <span className="w-6 h-6 rounded-full bg-cyan-500/10 border border-cyan-400/20 flex items-center justify-center text-[10px] text-cyan-300 font-bold shrink-0 mt-0.5">
                              {step}
                            </span>
                            <div>
                              <p className="text-xs text-white/80 font-medium">{title}</p>
                              <p className="text-[11px] text-white/40 mt-0.5">{detail}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Comparison content strategy */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Comparison content: the highest-ROI competitive play
                      </h3>
                      <p>
                        Comparison queries (&ldquo;Brand A vs Brand B&rdquo;, &ldquo;best
                        alternative to Brand X&rdquo;) are retrieved by AI systems at a
                        disproportionately high rate. A buyer asking an AI &ldquo;what is the best
                        Notion alternative&rdquo; is about to make a purchase decision. The brand
                        that appears in that answer wins.
                      </p>
                      <p>The formula for a comparison page that gets cited:</p>
                      <div className="space-y-2 text-xs">
                        {[
                          {
                            element: 'Honest positioning',
                            desc: 'State clearly what each product is better at. AI models down-weight pages that read as pure sales copy. Pages that acknowledge competitor strengths while stating your differentiation get cited more reliably.',
                          },
                          {
                            element: 'Feature comparison table',
                            desc: 'A structured table comparing specific, factual features. Tables are highly extractable by AI systems — they are formatted exactly as structured data without needing schema.',
                          },
                          {
                            element: 'Use-case targeting',
                            desc: 'Each comparison page should also name the use case: "Brand A vs Brand B for remote teams" or "Brand A vs Brand B for enterprise." This adds a third entity (the use case) that triggers retrieval when that audience searches.',
                          },
                          {
                            element: 'FAQ section with schema',
                            desc: 'Include a FAQ at the bottom answering: "Which is better for X?", "Is Brand A worth it vs Brand B?", "What does Brand A do that Brand B does not?" These match how comparison queries are phrased in AI prompts.',
                          },
                          {
                            element: 'Competitor entity in schema',
                            desc: 'On the comparison page, referencing the competitor entity in a structured way (mentioning their official URL, their category) helps AI systems correctly understand the comparison context.',
                          },
                        ].map(({ element, desc }) => (
                          <div key={element} className="flex gap-3 items-start">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400/50 shrink-0 mt-1.5" />
                            <div>
                              <span className="text-white/75 font-medium">{element}: </span>
                              <span className="text-white/45">{desc}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Selecting which competitors to track */}
                    <div className="space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Which competitors to track
                      </h3>
                      <p>
                        Not all competitors are equally useful to track. The most valuable ones for
                        AI visibility intelligence are:
                      </p>
                      <div className="space-y-3">
                        {[
                          {
                            type: 'The category leader',
                            why: 'They have the highest entity authority in your category. Their audit reveals what the ceiling looks like for schema, content depth, and third-party evidence in this space.',
                          },
                          {
                            type: 'The fastest-growing challenger',
                            why: 'They are doing something new that is working. Their gap list will be shorter than yours or the leader&rsquo;s. What they are doing differently is likely your next move.',
                          },
                          {
                            type: 'The brand you appear alongside most',
                            why: 'If AI systems frequently mention both you and this competitor in the same answer, you are competing directly in the retrieval layer. Beating them on a few key dimensions will shift the balance.',
                          },
                          {
                            type: 'The brand winning your highest-value queries',
                            why: 'Run a citation test for your most important category query. Whoever appears in that answer is your most important competitor to audit &mdash; regardless of market share.',
                          },
                        ].map(({ type, why }) => (
                          <div
                            key={type}
                            className="rounded-lg bg-white/[0.03] border border-white/8 p-3 space-y-1"
                          >
                            <p className="text-sm font-medium text-white/85">{type}</p>
                            <p className="text-xs text-white/45">{why}</p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Competitive monitoring cadence */}
                    <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5 space-y-4">
                      <h3 className="text-base font-semibold text-white">
                        Competitive monitoring cadence
                      </h3>
                      <div className="space-y-2 text-xs text-white/55">
                        {[
                          {
                            cadence: 'Weekly',
                            action:
                              'Check score trends for tracked competitors in AiVIS Analytics. A sudden score jump from a competitor usually means they made a significant on-site change — worth investigating.',
                          },
                          {
                            cadence: 'Monthly',
                            action:
                              'Re-audit your top 2–3 competitors and compare gap lists. New gaps appearing on their audit are category shifts. Gaps disappearing from theirs are moves you should study.',
                          },
                          {
                            cadence: 'Quarterly',
                            action:
                              'Run a full citation test for your top 5 category queries. See which competitors appear, in which positions, and on which platforms. This is the ground-truth competitive map.',
                          },
                          {
                            cadence: 'On trigger',
                            action:
                              'Audit any competitor immediately after they announce a major product update, rebrand, or funding round. These events often coincide with site changes that affect their AI visibility scores.',
                          },
                        ].map(({ cadence, action }) => (
                          <div key={cadence} className="flex gap-3 items-start">
                            <span className="text-cyan-300/60 font-mono font-bold shrink-0 w-16">
                              {cadence}
                            </span>
                            <span>{action}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <hr className="border-white/8" />

                    {/* Closing */}
                    <div className="rounded-xl bg-cyan-500/[0.06] border border-cyan-400/15 p-5 space-y-2">
                      <p className="text-white/80 text-sm font-medium">
                        The competitive intelligence mindset shift:
                      </p>
                      <p className="text-white/60 text-sm">
                        Stop asking &ldquo;how do I improve my score?&rdquo; Start asking
                        &ldquo;what specific things is [competitor] doing that I am not?&rdquo;
                      </p>
                      <p className="text-cyan-300/70 text-xs mt-2">
                        Your audit tells you your score. Their audit tells you the path.
                      </p>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ──────────────── My Tickets Tab ──────────────── */}
          {activeTab === 'tickets' && (
            <motion.div
              key="tickets"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="space-y-6"
            >
              {!isLoggedIn ? (
                <div className="text-center py-20">
                  <Ticket className="w-10 h-10 text-white/20 mx-auto mb-3" />
                  <p className="text-white/50 mb-4">
                    Sign in to view and manage your support tickets
                  </p>
                  <Link
                    to="/auth?mode=signin"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-sm font-medium hover:bg-cyan-500/25 transition-all"
                  >
                    Sign In <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ) : (
                <>
                  {/* Ticket list header */}
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-white">Support Tickets</h2>
                      <p className="text-xs text-white/40 mt-0.5">
                        {total} total ticket{total !== 1 ? 's' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1 bg-white/5 border border-white/8 rounded-lg p-0.5">
                        {(
                          [
                            'all',
                            'open',
                            'in_progress',
                            'waiting_on_customer',
                            'resolved',
                            'closed',
                          ] as TicketFilter[]
                        ).map((f) => (
                          <button
                            key={f}
                            onClick={() => setTicketFilter(f)}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                              ticketFilter === f
                                ? 'bg-white/10 text-white'
                                : 'text-white/40 hover:text-white/60'
                            }`}
                          >
                            {f === 'all'
                              ? 'All'
                              : f === 'in_progress'
                                ? 'In Progress'
                                : f === 'waiting_on_customer'
                                  ? 'Awaiting Reply'
                                  : f.charAt(0).toUpperCase() + f.slice(1)}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1 bg-red-500/10 border border-red-400/20 rounded-lg p-0.5">
                        {(['all', 'sensitive_snippet_exposure'] as EscalationFilter[]).map(
                          (filterValue) => (
                            <button
                              key={filterValue}
                              onClick={() => setEscalationFilter(filterValue)}
                              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                                escalationFilter === filterValue
                                  ? 'bg-red-500/20 text-red-200'
                                  : 'text-red-200/70 hover:text-red-100'
                              }`}
                            >
                              {filterValue === 'all' ? 'All Escalations' : 'Sensitive Exposure'}
                            </button>
                          )
                        )}
                      </div>
                      <button
                        onClick={() => setActiveTab('new-ticket')}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-xs font-medium hover:bg-cyan-500/25 transition-all"
                      >
                        <Plus className="w-3 h-3" />
                        New
                      </button>
                    </div>
                  </div>

                  {ticketsError && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-400/20 text-red-300 text-sm">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {ticketsError}
                    </div>
                  )}

                  {showTicketMotion && (
                    <div
                      className={`rounded-lg border p-3 ${
                        ticketPhaseMeta.isError
                          ? 'bg-red-500/10 border-red-400/20'
                          : ticketPhaseMeta.isComplete
                            ? 'bg-emerald-500/10 border-emerald-400/20'
                            : 'bg-cyan-500/10 border-cyan-400/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-4 mb-2">
                        <p className="text-[11px] uppercase tracking-wider font-semibold text-white/70">
                          {ticketPhaseMeta.title}
                        </p>
                        <p className="text-[11px] text-white/60">
                          {Math.round(ticketMotion.progress)}%
                        </p>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <motion.div
                          className={`h-full ${
                            ticketPhaseMeta.isError
                              ? 'bg-red-400/80'
                              : ticketPhaseMeta.isComplete
                                ? 'bg-emerald-400/80'
                                : 'bg-cyan-400/80'
                          }`}
                          initial={{ width: 0 }}
                          animate={{
                            width: `${Math.min(100, Math.max(0, ticketMotion.progress))}%`,
                          }}
                          transition={{ duration: 0.25, ease: 'easeOut' }}
                        />
                      </div>
                      <p className="text-xs text-white/55 mt-2">{ticketMotion.label}</p>
                    </div>
                  )}

                  {isFetchingTicketList && filteredTickets.length === 0 ? (
                    <div className="text-center py-16">
                      <Spinner className="w-6 h-6 mx-auto" />
                      <p className="text-white/40 text-sm mt-3">{ticketMotion.label}</p>
                    </div>
                  ) : filteredTickets.length === 0 ? (
                    <div className="text-center py-20">
                      <Inbox className="w-10 h-10 text-white/15 mx-auto mb-3" />
                      <p className="text-white/40 text-sm">
                        {escalationFilter === 'all'
                          ? 'No tickets found'
                          : 'No escalated tickets found'}
                      </p>
                      <button
                        onClick={() => setActiveTab('new-ticket')}
                        className="mt-3 text-xs text-cyan-400/70 hover:text-cyan-400 transition-colors"
                      >
                        Create your first ticket
                      </button>
                    </div>
                  ) : (
                    <motion.div layout className="space-y-2">
                      <SubtlePagination
                        page={ticketPage}
                        totalPages={ticketTotalPages}
                        onPageChange={setTicketPage}
                        itemLabel="support tickets"
                      />

                      {pagedTickets.map((ticket) => {
                        const statusMeta =
                          STATUS_META[ticket.status as SupportTicketStatus] || STATUS_META.open;
                        const priorityMeta = PRIORITY_META[ticket.priority] || PRIORITY_META.normal;
                        const escalationType = getTicketEscalationType(ticket);
                        const StatusIcon = statusMeta.icon;
                        return (
                          <motion.button
                            key={ticket.id}
                            onClick={() => handleOpenTicket(ticket)}
                            className="w-full text-left rounded-xl bg-white/[0.03] border border-white/8 hover:bg-white/[0.05] hover:border-white/12 transition-all p-4 group"
                            type="button"
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ duration: 0.22, ease: 'easeOut' }}
                            layout
                          >
                            <div className="flex items-start gap-3.5">
                              <div
                                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${statusMeta.bg}`}
                              >
                                <StatusIcon className={`w-4 h-4 ${statusMeta.color}`} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors truncate">
                                    {ticket.subject}
                                  </span>
                                  {escalationType === 'sensitive_snippet_exposure' && (
                                    <span className="inline-flex items-center gap-1 rounded-full border border-red-400/35 bg-red-500/15 px-2 py-0.5 text-[10px] font-medium text-red-200">
                                      Security Escalation
                                    </span>
                                  )}
                                  <span className="text-[10px] text-white/25 font-mono shrink-0">
                                    {ticket.ticket_number}
                                  </span>
                                </div>
                                <div className="flex items-center gap-3 mt-1.5">
                                  <span
                                    className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border ${statusMeta.bg} ${statusMeta.color}`}
                                  >
                                    {statusMeta.label}
                                  </span>
                                  <span className="flex items-center gap-1 text-[10px] text-white/35">
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${priorityMeta.dot}`}
                                    />
                                    {priorityMeta.label}
                                  </span>
                                  <span className="text-[10px] text-white/25">
                                    {SUPPORT_TICKET_CATEGORIES.find(
                                      (c) => c.value === ticket.category
                                    )?.label || ticket.category}
                                  </span>
                                  <span className="text-[10px] text-white/20">
                                    {new Date(ticket.created_at).toLocaleDateString()}
                                  </span>
                                </div>
                              </div>
                              <ChevronRight className="w-4 h-4 text-white/20 group-hover:text-white/40 transition-colors shrink-0 mt-1" />
                            </div>
                          </motion.button>
                        );
                      })}

                      <SubtlePagination
                        page={ticketPage}
                        totalPages={ticketTotalPages}
                        onPageChange={setTicketPage}
                        itemLabel="support tickets"
                      />
                    </motion.div>
                  )}

                  {sensitiveEscalationCount > 0 && (
                    <p className="text-[11px] text-red-200/80">
                      {sensitiveEscalationCount} sensitive-exposure escalation
                      {sensitiveEscalationCount === 1 ? '' : 's'} in queue.
                    </p>
                  )}
                </>
              )}
            </motion.div>
          )}

          {/* ──────────────── New Ticket Tab ──────────────── */}
          {activeTab === 'new-ticket' && (
            <motion.div
              key="new-ticket"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="max-w-2xl mx-auto space-y-6"
            >
              {!isLoggedIn ? (
                <div className="text-center py-20">
                  <Ticket className="w-10 h-10 text-white/20 mx-auto mb-3" />
                  <p className="text-white/50 mb-4">Sign in to create a support ticket</p>
                  <Link
                    to="/auth?mode=signin"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-sm font-medium hover:bg-cyan-500/25 transition-all"
                  >
                    Sign In <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ) : (
                <>
                  <div>
                    <h2 className="text-lg font-semibold text-white">Submit a Support Ticket</h2>
                    <p className="text-sm text-white/40 mt-1">
                      Describe your issue and our team will respond within 24 hours.
                    </p>
                  </div>

                  {ticketSuccess && (
                    <div className="flex items-center gap-2 p-4 rounded-xl bg-emerald-500/10 border border-emerald-400/20">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <p className="text-sm text-emerald-300">{ticketSuccess}</p>
                    </div>
                  )}

                  {ticketsError && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-red-500/10 border border-red-400/20 text-red-300 text-sm">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      {ticketsError}
                      <button
                        onClick={clearError}
                        className="ml-auto text-red-400/60 hover:text-red-400"
                        aria-label="Dismiss error"
                        title="Dismiss error"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="space-y-5 rounded-xl bg-white/[0.03] border border-white/8 p-6">
                    {/* Requester context */}
                    <div className="rounded-lg bg-cyan-500/8 border border-cyan-400/20 p-3.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-cyan-200/80">
                        Requester
                      </p>
                      <p className="text-sm font-medium text-white mt-1">{requesterName}</p>
                      {requesterEmail && (
                        <p className="text-xs text-white/45 mt-0.5">{requesterEmail}</p>
                      )}
                    </div>

                    {/* Subject */}
                    <div>
                      <label
                        htmlFor="ticket-subject"
                        className="block text-xs font-semibold text-white/60 uppercase tracking-wider mb-2"
                      >
                        Subject
                      </label>
                      <input
                        id="ticket-subject"
                        name="ticketSubject"
                        type="text"
                        autoComplete="off"
                        value={ticketSubject}
                        onChange={(e) => setTicketSubject(e.target.value)}
                        placeholder="Brief summary of your issue"
                        maxLength={200}
                        className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-cyan-400/25 focus:border-cyan-400/25 transition-all"
                      />
                    </div>

                    {/* Category + Priority row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="ticket-category"
                          className="block text-xs font-semibold text-white/60 uppercase tracking-wider mb-2"
                        >
                          Category
                        </label>
                        <select
                          id="ticket-category"
                          name="ticketCategory"
                          value={ticketCategory}
                          onChange={(e) =>
                            setTicketCategory(e.target.value as SupportTicketCategory)
                          }
                          className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/25 focus:border-cyan-400/25 transition-all"
                        >
                          {SUPPORT_TICKET_CATEGORIES.map((cat) => (
                            <option
                              key={cat.value}
                              value={cat.value}
                              className="bg-[#2f3747] text-white"
                            >
                              {cat.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="ticket-priority"
                          className="block text-xs font-semibold text-white/60 uppercase tracking-wider mb-2"
                        >
                          Priority
                        </label>
                        <select
                          id="ticket-priority"
                          name="ticketPriority"
                          value={ticketPriority}
                          onChange={(e) =>
                            setTicketPriority(e.target.value as SupportTicketPriority)
                          }
                          className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-cyan-400/25 focus:border-cyan-400/25 transition-all"
                        >
                          <option value="low" className="bg-[#2f3747]">
                            Low
                          </option>
                          <option value="normal" className="bg-[#2f3747]">
                            Normal
                          </option>
                          <option value="high" className="bg-[#2f3747]">
                            High
                          </option>
                          <option value="urgent" className="bg-[#2f3747]">
                            Urgent
                          </option>
                        </select>
                      </div>
                    </div>

                    {/* Description */}
                    <div>
                      <label
                        htmlFor="ticket-description"
                        className="block text-xs font-semibold text-white/60 uppercase tracking-wider mb-2"
                      >
                        Description
                      </label>
                      <textarea
                        id="ticket-description"
                        name="ticketDescription"
                        autoComplete="off"
                        value={ticketDescription}
                        onChange={(e) => setTicketDescription(e.target.value)}
                        placeholder="Describe your issue in detail. Include steps to reproduce, expected behavior, and any relevant URLs or IDs."
                        maxLength={5000}
                        rows={6}
                        className="w-full rounded-lg bg-white/[0.04] border border-white/10 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-cyan-400/25 focus:border-cyan-400/25 transition-all resize-none"
                      />
                      <p className="text-[10px] text-white/25 mt-1 text-right">
                        {ticketDescription.length}/5000
                      </p>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-3 pt-2">
                      <button
                        onClick={handleCreateTicket}
                        disabled={
                          isCreatingTicket ||
                          ticketSubject.trim().length < 3 ||
                          ticketDescription.trim().length < 10
                        }
                        className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500/20 border border-cyan-400/30 text-cyan-300 text-sm font-semibold hover:bg-cyan-500/30 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                      >
                        {isCreatingTicket ? (
                          <Spinner className="w-4 h-4" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        {isCreatingTicket ? ticketMotion.label : 'Submit Ticket'}
                      </button>
                      <button
                        onClick={() => setActiveTab('tickets')}
                        className="px-4 py-2.5 rounded-lg text-white/40 text-sm hover:text-white/60 transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {/* ──────────────── Ticket Detail Tab ──────────────── */}
          {activeTab === 'ticket-detail' && activeTicket && (
            <motion.div
              key="ticket-detail"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="max-w-3xl mx-auto space-y-6"
            >
              {/* Ticket header */}
              <div className="rounded-xl bg-white/[0.03] border border-white/8 p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11px] font-mono text-white/30">
                        {activeTicket.ticket.ticket_number}
                      </span>
                      {(() => {
                        const s =
                          STATUS_META[activeTicket.ticket.status as SupportTicketStatus] ||
                          STATUS_META.open;
                        return (
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full border ${s.bg} ${s.color}`}
                          >
                            {s.label}
                          </span>
                        );
                      })()}
                      {(() => {
                        const p =
                          PRIORITY_META[activeTicket.ticket.priority] || PRIORITY_META.normal;
                        return (
                          <span className="flex items-center gap-1 text-[10px] text-white/35">
                            <span className={`w-1.5 h-1.5 rounded-full ${p.dot}`} />
                            {p.label} priority
                          </span>
                        );
                      })()}
                    </div>
                    <h2 className="text-lg font-semibold text-white">
                      {activeTicket.ticket.subject}
                    </h2>
                    <div className="flex items-center gap-3 mt-2 text-xs text-white/35">
                      <span>
                        {SUPPORT_TICKET_CATEGORIES.find(
                          (c) => c.value === activeTicket.ticket.category
                        )?.label || activeTicket.ticket.category}
                      </span>
                      <span>&middot;</span>
                      <span>
                        Created {new Date(activeTicket.ticket.created_at).toLocaleString()}
                      </span>
                      {activeTicket.ticket.resolved_at && (
                        <>
                          <span>&middot;</span>
                          <span>
                            Resolved {new Date(activeTicket.ticket.resolved_at).toLocaleString()}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeTicket.ticket.status !== 'closed' && (
                      <button
                        onClick={() =>
                          closeTicketById(activeTicket.ticket.id).then(() =>
                            setActiveTab('tickets')
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-white/50 text-xs font-medium hover:text-white/80 hover:border-white/15 transition-all"
                      >
                        Close Ticket
                      </button>
                    )}
                    <button
                      onClick={() => {
                        setActiveTab('tickets');
                        setActiveTicket(null);
                      }}
                      className="p-2 rounded-lg hover:bg-white/5 transition-colors"
                      aria-label="Close ticket detail"
                      title="Close ticket detail"
                    >
                      <X className="w-4 h-4 text-white/40" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Messages thread */}
              <div className="space-y-3">
                {activeTicket.messages.map((msg) => {
                  const isUser = msg.sender_type === 'user';
                  const isSystem = msg.sender_type === 'system';
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-xl p-4 ${
                        isUser
                          ? 'bg-white/[0.03] border border-white/8'
                          : isSystem
                            ? 'bg-cyan-500/5 border border-cyan-400/15'
                            : 'bg-emerald-500/5 border border-emerald-400/15'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-2">
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold ${
                            isUser
                              ? 'bg-white/10 text-white/60'
                              : isSystem
                                ? 'bg-cyan-500/20 text-cyan-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {isUser ? 'Y' : isSystem ? 'S' : 'A'}
                        </div>
                        <span className="text-xs font-medium text-white/60">
                          {isUser ? 'You' : isSystem ? 'System' : 'Support Team'}
                        </span>
                        <span className="text-[10px] text-white/25 ml-auto">
                          {new Date(msg.created_at).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-sm text-white/70 leading-relaxed whitespace-pre-wrap">
                        {msg.message}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Reply form */}
              {activeTicket.ticket.status !== 'closed' && (
                <div className="rounded-xl bg-white/[0.03] border border-white/8 p-4">
                  <textarea
                    id="ticket-reply"
                    name="ticketReply"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Type your reply..."
                    maxLength={5000}
                    rows={3}
                    className="w-full rounded-lg bg-white/[0.04] border border-white/8 px-4 py-3 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-2 focus:ring-cyan-400/25 focus:border-cyan-400/25 transition-all resize-none mb-3"
                  />
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] text-white/20">{replyText.length}/5000</p>
                    <button
                      onClick={handleReply}
                      disabled={!replyText.trim() || isReplyingToTicket}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 text-sm font-medium hover:bg-cyan-500/25 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                    >
                      {isReplyingToTicket ? (
                        <Spinner className="w-3.5 h-3.5" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {isReplyingToTicket ? ticketMotion.label : 'Send Reply'}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </ThemeScope>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
 * Guide sub-components
 * ──────────────────────────────────────────────────────────────────────────── */
function GuideBlock({
  number,
  heading,
  children,
}: {
  number: number;
  heading: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3">
      <span className="shrink-0 w-7 h-7 rounded-full bg-cyan-500/15 border border-cyan-400/20 flex items-center justify-center text-xs font-bold text-cyan-300">
        {number}
      </span>
      <div>
        <p className="text-sm font-semibold text-white">{heading}</p>
        <p className="text-sm text-white/60 mt-1 leading-relaxed">{children}</p>
      </div>
    </div>
  );
}

function GuideStep({
  num,
  title,
  children,
}: {
  num: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl bg-white/[0.02] border border-white/6 p-5">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="shrink-0 w-6 h-6 rounded-md bg-cyan-500/15 border border-cyan-400/20 flex items-center justify-center text-[10px] font-bold text-cyan-300">
          {num}
        </span>
        <h4 className="text-sm font-semibold text-white">{title}</h4>
      </div>
      <div className="text-sm text-white/60 leading-relaxed">{children}</div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
 * Tab Button
 * ──────────────────────────────────────────────────────────────────────────── */
function TabButton({
  active,
  onClick,
  icon: Icon,
  label,
  badge,
  requiresAuth,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ElementType;
  label: string;
  badge?: number;
  requiresAuth?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={requiresAuth}
      className={`shrink-0 whitespace-nowrap flex items-center gap-1.5 px-4 py-3 text-sm font-medium border-b-2 transition-all ${
        active
          ? 'border-cyan-400 text-cyan-300'
          : 'border-transparent text-white/40 hover:text-white/60 hover:border-white/10'
      } ${requiresAuth ? 'opacity-40 cursor-not-allowed' : ''}`}
    >
      <Icon className="w-3.5 h-3.5" />
      {label}
      {badge !== undefined && badge > 0 && (
        <span className="ml-1 px-1.5 py-0.5 text-[10px] font-semibold bg-cyan-500/20 text-cyan-300 rounded-full">
          {badge}
        </span>
      )}
    </button>
  );
}
