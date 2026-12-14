import React from 'react';
import { Bot } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import PublicPageFrame from '../components/PublicPageFrame.js';

export default function WebMcpPolicyPage() {
  usePageMeta({
    title: 'WebMCP Agent Policy',
    description:
      'Security controls, user protections, quota limits, and acceptable use rules for AI agent interactions with AiVIS.biz via WebMCP (Web Model Context Protocol).',
    path: '/webmcp-policy',
    structuredData: [
      buildWebPageSchema({
        path: '/webmcp-policy',
        name: 'AiVIS.biz WebMCP Agent Policy',
        description:
          'Security architecture, authentication, quota limits, data protection, and acceptable use rules governing AI agent tool usage on AiVIS.biz.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'WebMCP Agent Policy', path: '/webmcp-policy' },
      ]),
    ],
  });

  const linkCls = 'text-cyan-300/80 underline underline-offset-2 hover:text-cyan-200';
  const h2Cls = 'text-lg font-semibold text-white/90 mb-3 mt-10 first:mt-0 scroll-mt-20';
  const pCls = 'text-white/65 text-sm leading-relaxed mb-4';
  const liCls = 'text-white/65 text-sm leading-relaxed';

  return (
    <PublicPageFrame
      icon={Bot}
      title="WebMCP Agent Policy"
      subtitle="Security controls, quota limits, and acceptable use rules for AI agent interactions with AiVIS.biz"
      maxWidthClass="max-w-3xl"
    >
      <main id="webmcp-policy-content" aria-label="WebMCP agent policy content">
        <p className="text-white/40 text-sm mb-10">
          Effective Date: June 26, 2026 &nbsp;·&nbsp; Version 1.0
        </p>

        {/* TOC */}
        <nav
          className="mb-10 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
          aria-label="Policy sections"
        >
          <ul className="flex flex-wrap gap-2 text-xs text-white/70">
            {[
              ['#intro', 'Introduction'],
              ['#security', 'Security Architecture'],
              ['#auth', 'Authentication'],
              ['#quota', 'Quota & Rate Limits'],
              ['#data', 'Data Protection'],
              ['#use', 'Acceptable Use'],
              ['#controls', 'User Controls'],
              ['#changes', 'Changes'],
            ].map(([href, label]) => (
              <li key={href}>
                <a
                  href={href}
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white transition-colors"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        {/* 1 */}
        <section id="intro">
          <h2 className={h2Cls}>1. Introduction</h2>
          <p className={pCls}>
            AiVIS.biz uses WebMCP (Web Model Context Protocol) to let AI agents interact with our
            platform in a structured and secure way. This policy explains the security controls,
            user protections, and acceptable use rules for agent-to-agent WebMCP tool usage,
            including payment-related actions.
          </p>
        </section>

        {/* 2 */}
        <section id="security">
          <h2 className={h2Cls}>2. Security Architecture</h2>
          <ul className="space-y-3 mb-4">
            {(
              [
                [
                  'Browser Sandboxing',
                  'All WebMCP tools run inside the browser security context for the aivis.biz origin.',
                ],
                ['Explicit Consent', 'Users must approve tool usage before execution.'],
                [
                  'Server-Side Controls',
                  'All sensitive actions (audits, PR creation) are routed through our backend with authentication and quota enforcement.',
                ],
                [
                  'No Raw Credentials',
                  'GitHub tokens and other secrets are never exposed to the browser or agents.',
                ],
              ] as Array<[string, string]>
            ).map(([title, desc]) => (
              <li key={title as string} className="flex gap-3">
                <span className="mt-0.5 flex-shrink-0 w-1.5 h-1.5 rounded-full bg-[#ff7a45] mt-2" />
                <span className={liCls}>
                  <strong className="text-white/85">{title}</strong> — {desc}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* 3 */}
        <section id="auth">
          <h2 className={h2Cls}>3. Authentication and Authorization</h2>
          <ul className="space-y-2 mb-4 list-disc list-inside marker:text-[#ff7a45]">
            <li className={liCls}>Most tools require a logged-in AiVIS Cite Ledger account.</li>
            <li className={liCls}>
              Actions that change external systems (e.g. GitHub PRs) require explicit user
              authorization and repository access verification.
            </li>
            <li className={liCls}>Session tokens are short-lived and scoped.</li>
          </ul>
        </section>

        {/* 4 */}
        <section id="quota">
          <h2 className={h2Cls}>4. Quota and Rate Limits</h2>
          <p className={pCls}>
            To prevent abuse and keep usage fair, the following limits apply per calendar month.
            Additional per-IP and per-session rate limiting is enforced with clear error messages
            and upgrade prompts.
          </p>

          <div className="overflow-x-auto rounded-xl border border-white/10 mb-4">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.04]">
                  {[
                    'Tier',
                    'Audits / day',
                    'PRs / month',
                    'Competitor analysis / month',
                    'Citation tests / month',
                  ].map((h) => (
                    <th
                      key={h}
                      className="px-4 py-3 text-xs font-semibold text-white/50 uppercase tracking-wide whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {[
                  {
                    tier: 'Observer',
                    audits: '300',
                    prs: '8',
                    comp: '10',
                    cite: '15',
                    pill: 'bg-white/10 text-white/50',
                  },
                  {
                    tier: 'Starter',
                    audits: '85',
                    prs: '10',
                    comp: '20',
                    cite: '40',
                    pill: 'bg-green-500/15 text-green-400',
                  },
                  {
                    tier: 'Alignment',
                    audits: '20',
                    prs: '15',
                    comp: '40',
                    cite: '120',
                    pill: 'bg-blue-500/15 text-blue-400',
                  },
                  {
                    tier: 'Signal',
                    audits: '50',
                    prs: '40',
                    comp: '120',
                    cite: 'Custom',
                    pill: 'bg-purple-500/15 text-purple-400',
                  },
                  {
                    tier: 'Enterprise',
                    audits: 'Custom',
                    prs: 'Custom',
                    comp: 'Custom',
                    cite: 'Custom',
                    pill: 'bg-amber-500/15 text-amber-400',
                  },
                ].map((r) => (
                  <tr key={r.tier} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${r.pill}`}>
                        {r.tier}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-white/70 font-mono text-xs">{r.audits}</td>
                    <td className="px-4 py-3 text-white/70 font-mono text-xs">{r.prs}</td>
                    <td className="px-4 py-3 text-white/70 font-mono text-xs">{r.comp}</td>
                    <td className="px-4 py-3 text-white/70 font-mono text-xs">{r.cite}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-white/40 text-xs">
            Additional per-IP and per-session rate limiting applies. Enterprise plans available via{' '}
            <a href="mailto:security@aivis.biz" className={linkCls}>
              sales
            </a>
            .
          </p>
        </section>

        {/* 5 */}
        <section id="data">
          <h2 className={h2Cls}>5. Data Protection and Privacy</h2>
          <ul className="space-y-2 mb-4 list-disc list-inside marker:text-[#ff7a45]">
            <li className={liCls}>
              No sensitive user data is returned in tool responses unless explicitly authorized.
            </li>
            <li className={liCls}>
              All tool invocations are logged for security and billing purposes.
            </li>
            <li className={liCls}>
              Users can review and revoke agent permissions at any time in the Agent Tools
              Dashboard.
            </li>
          </ul>
          <p className={pCls}>
            For full details on data handling see the{' '}
            <Link to="/privacy" className={linkCls}>
              Privacy Policy
            </Link>
            .
          </p>
        </section>

        {/* 6 */}
        <section id="use">
          <h2 className={h2Cls}>6. Acceptable Use and Prohibited Activities</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-4">
              <p className="text-xs font-semibold text-emerald-400 uppercase tracking-wide mb-2">
                Allowed
              </p>
              <ul className="space-y-1.5">
                {[
                  'Personal and development workflows',
                  'Automated monitoring within quota limits',
                ].map((item) => (
                  <li key={item} className="flex gap-2 text-sm text-white/65">
                    <span className="text-emerald-400 mt-0.5">✓</span> {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-red-500/20 bg-red-500/[0.04] p-4">
              <p className="text-xs font-semibold text-red-400 uppercase tracking-wide mb-2">
                Prohibited
              </p>
              <ul className="space-y-1.5">
                {(
                  [
                    'Scraping or bulk data extraction',
                    'Denial-of-service style usage',
                    'Bypassing quotas or security controls',
                    'Competitive intelligence at industrial scale',
                  ] as string[]
                ).map((item) => (
                  <li key={item} className="flex gap-2 text-sm text-white/65">
                    <span className="text-red-400 mt-0.5">✗</span> {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className={pCls}>
            Violations may result in temporary or permanent suspension of WebMCP access.
          </p>
        </section>

        {/* 7 */}
        <section id="controls">
          <h2 className={h2Cls}>7. User Controls</h2>
          <div className="space-y-3 mb-4">
            {[
              [
                'Consent Management',
                'Granular per-tool consent with Allow Once, Session, or Always options.',
              ],
              [
                'Revocation',
                'Users can revoke all agent permissions instantly from account settings.',
              ],
              ['Transparency', 'Full usage history is available in the Agent Tools Dashboard.'],
            ].map(([title, desc]) => (
              <div
                key={title as string}
                className="flex gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-4 py-3"
              >
                <span className="mt-0.5 flex-shrink-0 w-1.5 h-1.5 rounded-full bg-[#ff7a45] mt-2" />
                <span className={liCls}>
                  <strong className="text-white/85">{title}</strong> — {desc}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 8 */}
        <section id="changes">
          <h2 className={h2Cls}>8. Changes to This Policy</h2>
          <p className={pCls}>
            We may update this policy with reasonable notice. Continued use of WebMCP tools after
            changes constitutes acceptance of the updated policy.
          </p>
          <p className={pCls}>
            Questions? Contact{' '}
            <a href="mailto:security@aivis.biz" className={linkCls}>
              security@aivis.biz
            </a>
            .
          </p>
        </section>
      </main>
    </PublicPageFrame>
  );
}
