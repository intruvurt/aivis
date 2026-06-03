/**
 * AiVIS Email Triage Classifier
 *
 * Pure, deterministic classification of an inbound email into one triage
 * category (Priority 1..8 from the ops spec). No I/O, no side effects, fully
 * testable. The side-effects layer (Slack alert, ticket, ack, routing) consumes
 * a TriageDecision separately — see emailTriageSideEffects.ts.
 *
 * Portability note: this is a plain function with no platform or framework
 * dependency. It runs identically in a Cloudflare Email Worker (after parsing
 * the raw MIME), in the Node server, or in a test. Mailbox concepts in the
 * original spec (folders, labels, stars, retention) are NOT actions a classifier
 * performs — they are expressed here as intent fields (label, retentionDays,
 * primaryInbox) for a downstream mailbox layer (Gmail filters or Gmail API).
 *
 * Rule order: first matching rule wins. Rules are evaluated in the order below.
 * The spec lists spam as Priority 8 (last); a clear-phishing pre-guard runs
 * FIRST so a phishing message that mentions "invoice" cannot be misrouted to
 * Support/Infrastructure. This is a deliberate, documented deviation for safety.
 */

export type TriageCategory =
  | 'sales'
  | 'support'
  | 'business'
  | 'infrastructure'
  | 'github_cicd'
  | 'newsletters'
  | 'marketing'
  | 'spam';

export type TriageAction =
  | 'route'            // forward to the category address
  | 'forward_founder'  // additionally forward to the founder inbox
  | 'slack_alert'      // POST an ops Slack notification
  | 'create_ticket'    // open a support ticket
  | 'send_ack'         // send an acknowledgement reply
  | 'mark_important'   // intent flag for the mailbox layer
  | 'keep_inbox'       // intent flag: keep in primary inbox
  | 'reject'           // bounce (setReject) — phishing/fake invoice
  | 'drop';            // accept and do not forward — newsletters/marketing

export interface TriageDecision {
  priority: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  category: TriageCategory;
  /** Human label for the mailbox layer (Gmail label / folder name). */
  label: string;
  /** Suggested forward/route address, or null when dropped/rejected. */
  routeTo: string | null;
  /** Should this reach the executive/primary inbox. */
  primaryInbox: boolean;
  /** Mailbox-layer retention hint in days, or null for indefinite. */
  retentionDays: number | null;
  actions: TriageAction[];
  /** Which rule(s)/signals matched — for auditability and tuning. */
  reasons: string[];
}

export interface TriageEmail {
  from: string;
  to: string[];
  subject: string;
  /** Lower-cased header map. list-unsubscribe etc. */
  headers?: Record<string, string>;
  /** Optional plain-text body for marketing/spam phrase matching. */
  bodyText?: string;
}

export interface TriageConfig {
  founderAddress: string;
  /** Category -> forward address. */
  routes: Record<TriageCategory, string>;
  /** Explicit high-value enterprise sender domains (P1). */
  enterpriseDomains: string[];
  /** Trusted business domains (P3). */
  trustedDomains: string[];
}

const DEFAULT_TRUSTED_DOMAINS = [
  'github.com', 'stripe.com', 'openai.com', 'anthropic.com', 'google.com',
  'cloudflare.com', 'microsoft.com', 'amazon.com', 'aws.amazon.com', 'vercel.com',
  'railway.app', 'sentry.io', 'posthog.com', 'supabase.com', 'linkedin.com',
  'ycombinator.com',
];

const SALES_SUBJECT_TERMS = [
  'enterprise', 'agency', 'custom plan', 'custom tier', 'pricing', 'quote',
  'demo', 'partnership', 'procurement', 'purchase', 'contract',
];

const SUPPORT_SUBJECT_TERMS = [
  'help', 'support', 'issue', 'problem', 'bug', 'refund', 'billing',
  'invoice', 'login', 'account',
];

const SUPPORT_INBOX_PREFIXES = ['support@', 'help@', 'contact@'];

const INFRA_TERMS = [
  'deployment failure', 'security alert', 'auth failure', 'payment failure',
  'ssl expiration', 'domain issue', 'dns issue', 'database issue', 'api outage',
];

const CI_FAILURE_TERMS = [
  'workflow failed', 'build failed', 'ci failed', 'deployment failed', 'action failed',
];

const PRODUCTION_BRANCH_TERMS = ['production', 'main branch', 'release'];

const MARKETING_TERMS = [
  'cold outreach', 'link building', 'seo service', 'lead generation',
  'guest post', 'backlink offer', 'backlink',
];

const PHISHING_TERMS = [
  'crypto', 'bitcoin', 'wire transfer urgent', 'gift card', 'fake invoice',
  'account suspended', 'verify your password', 'unusual sign-in attempt',
  'you have won', 'claim your prize',
];

const SUSPICIOUS_TLDS = ['.zip', '.mov', '.top', '.xyz', '.click', '.country', '.gq', '.tk'];

function senderDomain(from: string): string {
  const at = from.lastIndexOf('@');
  if (at === -1) return '';
  return from.slice(at + 1).trim().toLowerCase().replace(/^.*<|>.*$/g, '');
}

function rootDomain(domain: string): string {
  const parts = domain.split('.');
  return parts.length > 2 ? parts.slice(-2).join('.') : domain;
}

function subjectLc(email: TriageEmail): string {
  return String(email.subject || '').toLowerCase();
}

function anyTerm(haystack: string, terms: string[]): string | null {
  for (const t of terms) if (haystack.includes(t)) return t;
  return null;
}

function isGovOrEdu(domain: string): boolean {
  return domain.endsWith('.gov') || domain.endsWith('.edu') ||
    domain.endsWith('.gov.uk') || domain.endsWith('.ac.uk') || /\.edu\.[a-z]{2}$/.test(domain);
}

/**
 * Classify one inbound email. Pure: same input always yields the same decision.
 */
export function classifyEmail(email: TriageEmail, config: TriageConfig): TriageDecision {
  const subject = subjectLc(email);
  const domain = senderDomain(email.from);
  const root = rootDomain(domain);
  const toList = (email.to || []).map((t) => t.toLowerCase());
  const body = String(email.bodyText || '').toLowerCase();
  const trusted = new Set([...DEFAULT_TRUSTED_DOMAINS, ...(config.trustedDomains || [])]);
  const enterprise = new Set((config.enterpriseDomains || []).map((d) => d.toLowerCase()));

  // ── Pre-guard: clear phishing / fake invoice (safety, runs before P1) ──────
  const phishTerm = anyTerm(subject, PHISHING_TERMS) || anyTerm(body, PHISHING_TERMS);
  const suspiciousTld = SUSPICIOUS_TLDS.some((tld) => domain.endsWith(tld));
  const freemailInvoice = /(gmail|outlook|yahoo|proton)\.com$/.test(root) &&
    /invoice|payment|wire/.test(subject);
  if ((phishTerm && !trusted.has(root)) || suspiciousTld || freemailInvoice) {
    return decision(8, 'spam', 'Spam', config, {
      routeTo: null,
      primaryInbox: false,
      retentionDays: 0,
      actions: ['reject'],
      reasons: [
        phishTerm ? `phishing term: ${phishTerm}` : '',
        suspiciousTld ? `suspicious TLD: ${domain}` : '',
        freemailInvoice ? 'freemail sender with invoice/payment subject' : '',
      ].filter(Boolean),
    });
  }

  // ── Priority 1: Sales opportunities ────────────────────────────────────────
  const salesTerm = anyTerm(subject, SALES_SUBJECT_TERMS);
  const enterpriseSender = enterprise.has(root) || isGovOrEdu(domain);
  if (salesTerm || enterpriseSender) {
    return decision(1, 'sales', 'Sales', config, {
      routeTo: config.routes.sales,
      primaryInbox: true,
      retentionDays: null,
      actions: ['route', 'forward_founder', 'slack_alert', 'mark_important', 'keep_inbox'],
      reasons: [
        salesTerm ? `sales subject term: ${salesTerm}` : '',
        enterpriseSender ? `high-value sender domain: ${domain}` : '',
      ].filter(Boolean),
    });
  }

  // ── Priority 2: Customer support ───────────────────────────────────────────
  const supportTerm = anyTerm(subject, SUPPORT_SUBJECT_TERMS);
  const supportInbox = toList.some((to) => SUPPORT_INBOX_PREFIXES.some((p) => to.startsWith(p)));
  if (supportTerm || supportInbox) {
    return decision(2, 'support', 'Support', config, {
      routeTo: config.routes.support,
      primaryInbox: true,
      retentionDays: null,
      actions: ['route', 'create_ticket', 'send_ack', 'keep_inbox'],
      reasons: [
        supportTerm ? `support subject term: ${supportTerm}` : '',
        supportInbox ? 'sent to a support inbox address' : '',
      ].filter(Boolean),
    });
  }

  // ── Priority 4 (checked before 3): Security & infrastructure ───────────────
  // Infra/security alerts must win over the generic "trusted domain" bucket so a
  // security alert from a trusted vendor is still treated as an incident.
  const infraTerm = anyTerm(subject, INFRA_TERMS) || anyTerm(body, INFRA_TERMS);
  if (infraTerm) {
    return decision(4, 'infrastructure', 'Infrastructure', config, {
      routeTo: config.routes.infrastructure,
      primaryInbox: true,
      retentionDays: null,
      actions: ['route', 'slack_alert', 'mark_important', 'keep_inbox'],
      reasons: [`infrastructure/security signal: ${infraTerm}`],
    });
  }

  // ── Priority 5: GitHub CI/CD noise ─────────────────────────────────────────
  const ciTerm = anyTerm(subject, CI_FAILURE_TERMS);
  if (root === 'github.com' && ciTerm) {
    const isProduction = PRODUCTION_BRANCH_TERMS.some((b) => subject.includes(b) || body.includes(b));
    if (isProduction) {
      // Exception: production/main/release failures escalate to Infrastructure.
      return decision(4, 'infrastructure', 'Infrastructure', config, {
        routeTo: config.routes.infrastructure,
        primaryInbox: true,
        retentionDays: null,
        actions: ['route', 'slack_alert', 'mark_important', 'keep_inbox'],
        reasons: [`production CI failure: ${ciTerm}`],
      });
    }
    return decision(5, 'github_cicd', 'Github-CICD', config, {
      routeTo: config.routes.github_cicd,
      primaryInbox: false,
      retentionDays: 14,
      actions: ['route'],
      reasons: [`non-production CI failure: ${ciTerm}`],
    });
  }

  // ── Priority 3: High-value / trusted business domains ──────────────────────
  if (trusted.has(root)) {
    return decision(3, 'business', 'Trusted', config, {
      routeTo: config.routes.business,
      primaryInbox: true,
      retentionDays: null,
      actions: ['route', 'keep_inbox'],
      reasons: [`trusted business domain: ${root}`],
    });
  }

  // ── Priority 6: Newsletters ────────────────────────────────────────────────
  const headers = email.headers || {};
  const hasUnsub = Boolean(headers['list-unsubscribe']) ||
    /unsubscribe/.test(String(headers['list-id'] || '')) ||
    /unsubscribe/.test(body);
  if (hasUnsub) {
    return decision(6, 'newsletters', 'Newsletters', config, {
      routeTo: config.routes.newsletters,
      primaryInbox: false,
      retentionDays: null,
      actions: ['drop'],
      reasons: ['list-unsubscribe header present'],
    });
  }

  // ── Priority 7: Marketing / cold outreach ──────────────────────────────────
  const mktTerm = anyTerm(subject, MARKETING_TERMS) || anyTerm(body, MARKETING_TERMS);
  if (mktTerm) {
    return decision(7, 'marketing', 'Marketing', config, {
      routeTo: config.routes.marketing,
      primaryInbox: false,
      retentionDays: null,
      actions: ['drop'],
      reasons: [`marketing/outreach term: ${mktTerm}`],
    });
  }

  // ── Default: uncategorized business mail keeps the inbox ───────────────────
  return decision(3, 'business', 'Trusted', config, {
    routeTo: config.routes.business,
    primaryInbox: true,
    retentionDays: null,
    actions: ['route', 'keep_inbox'],
    reasons: ['no rule matched; defaulted to business/keep-inbox (conservative)'],
  });
}

function decision(
  priority: TriageDecision['priority'],
  category: TriageCategory,
  label: string,
  _config: TriageConfig,
  rest: Omit<TriageDecision, 'priority' | 'category' | 'label'>,
): TriageDecision {
  return { priority, category, label, ...rest };
}
