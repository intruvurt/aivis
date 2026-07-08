import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Code2, Heart, Package, Shield, Star, Users } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import PublicPageFrame from '../components/PublicPageFrame.js';

const LAST_UPDATED = 'April 27, 2026';

/* ── Open-source runtime dependencies ─────────────────────────── */
const coreDeps = [
  {
    name: 'React',
    version: '19',
    role: 'UI rendering layer and concurrent component model for the client shell',
    url: 'https://react.dev',
    license: 'MIT',
  },
  {
    name: 'Vite',
    version: '6',
    role: 'Build toolchain, dev server, and production bundler for the client',
    url: 'https://vitejs.dev',
    license: 'MIT',
  },
  {
    name: 'Express',
    version: '5',
    role: 'HTTP server and middleware framework for the analysis pipeline and API routes',
    url: 'https://expressjs.com',
    license: 'MIT',
  },
  {
    name: 'TypeScript',
    version: '5',
    role: 'Static type system used across the full monorepo (client, server, shared)',
    url: 'https://www.typescriptlang.org',
    license: 'Apache-2.0',
  },
  {
    name: 'Tailwind CSS',
    version: '3',
    role: 'Utility-first CSS framework used throughout the client UI',
    url: 'https://tailwindcss.com',
    license: 'MIT',
  },
  {
    name: 'Zod',
    role: 'Runtime schema validation for all incoming API payloads and environment variables',
    url: 'https://zod.dev',
    license: 'MIT',
  },
  {
    name: 'Puppeteer',
    role: 'Headless browser used to extract rendered HTML from target URLs in the scraper pipeline',
    url: 'https://pptr.dev',
    license: 'Apache-2.0',
  },
  {
    name: 'node-postgres (pg)',
    role: 'PostgreSQL client for Node.js, connection pooling and parameterized queries against the platform database',
    url: 'https://node-postgres.com',
    license: 'MIT',
  },
  {
    name: 'Stripe Node',
    role: 'Server-side Stripe SDK for subscription billing, webhook verification, and payment intent management',
    url: 'https://stripe.com/docs/libraries',
    license: 'MIT',
  },
  {
    name: 'Resend',
    role: 'Transactional email provider SDK used for verification, password reset, and welcome messages',
    url: 'https://resend.com',
    license: 'MIT',
  },
  {
    name: 'Sentry',
    role: 'Error monitoring and runtime exception tracking in production for both client and server',
    url: 'https://sentry.io',
    license: 'MIT (SDK)',
  },
  {
    name: 'PostHog JS',
    role: 'Product analytics for public marketing pages; disabled on authenticated app routes',
    url: 'https://posthog.com',
    license: 'MIT (SDK)',
  },
  {
    name: 'React Router',
    version: '6',
    role: 'Client-side routing, lazy-loaded code splitting, and navigation guards',
    url: 'https://reactrouter.com',
    license: 'MIT',
  },
  {
    name: 'Lucide React',
    role: 'Icon set used throughout the UI, fully tree-shaken at build time',
    url: 'https://lucide.dev',
    license: 'ISC',
  },
  {
    name: 'Recharts',
    role: 'Composable chart library used for citation trend and score history visualizations',
    url: 'https://recharts.org',
    license: 'MIT',
  },
  {
    name: 'react-hot-toast',
    role: 'Lightweight toast notification system for in-app feedback',
    url: 'https://react-hot-toast.com',
    license: 'MIT',
  },
  {
    name: 'Helmet',
    role: 'Protects the API with security headers to prevent common attacks',
    url: 'https://helmetjs.github.io',
    license: 'MIT',
  },
  {
    name: 'DOMPurify',
    role: 'Removes unsafe code and harmful content from user inputs',
    url: 'https://github.com/cure53/DOMPurify',
    license: 'Apache-2.0 / MPL-2.0',
  },
  {
    name: 'Turbo (Turborepo)',
    role: 'Speeds up the build process by caching previous builds',
    url: 'https://turbo.build',
    license: 'MIT',
  },
  {
    name: 'Zustand',
    role: 'Manages user login state, workspace settings, and app preferences',
    url: 'https://github.com/pmndrs/zustand',
    license: 'MIT',
  },
];

/* ── Third-party API providers & platforms ─────────────────────── */
const providers = [
  {
    name: 'OpenAI',
    role: 'Powers AI model analysis for paid plans',
    url: 'https://openai.com',
  },
  {
    name: 'Anthropic',
    role: 'Provides Claude AI for double-checking results (Signal tier)',
    url: 'https://anthropic.com',
  },
  {
    name: 'Google',
    role: 'Provides Gemini 2.5 Flash Lite for cross-model verification (Signal tier)',
    url: 'https://ai.google.dev',
  },
  {
    name: 'OpenRouter',
    role: 'Provides free AI models for the free Observer tier',
    url: 'https://openrouter.ai',
  },
  {
    name: 'Cloudflare',
    role: 'Protects the website, manages traffic, and prevents attacks',
    url: 'https://cloudflare.com',
  },
  {
    name: 'Railway',
    role: 'Hosts the API server and runs background jobs',
    url: 'https://railway.app',
  },
  {
    name: 'Railway',
    role: 'Hosts the application and the managed PostgreSQL database',
    url: 'https://railway.app',
  },
  {
    name: 'Stripe',
    role: 'Processes subscription payments and manages billing',
    url: 'https://stripe.com',
  },
  {
    name: 'Resend',
    role: 'Sends verification and password reset emails',
    url: 'https://resend.com',
  },
  {
    name: 'SerpAPI',
    role: 'Provides search engine data for better analysis (paid plans)',
    url: 'https://serpapi.com',
  },
];

/* ── Standards referenced ── */
const standards = [
  {
    name: 'RFC 9116',
    note: 'Standard format for security contact information',
    url: 'https://www.rfc-editor.org/rfc/rfc9116',
  },
  {
    name: 'schema.org',
    note: 'Helps search engines and AI understand what content is about',
    url: 'https://schema.org',
  },
  {
    name: 'OWASP Top 10',
    note: 'Security best practices we follow to keep the platform safe',
    url: 'https://owasp.org/www-project-top-ten/',
  },
  {
    name: 'JSON-LD 1.1',
    note: 'Format for adding structured data to web pages',
    url: 'https://www.w3.org/TR/json-ld11/',
  },
  {
    name: 'JSON-RPC 2.0',
    note: 'Protocol for AI tools to communicate with AiVIS',
    url: 'https://www.jsonrpc.org/specification',
  },
  {
    name: 'WCAG 2.2 AA',
    note: 'Standards we follow to make the site usable for everyone',
    url: 'https://www.w3.org/TR/WCAG22/',
  },
  {
    name: 'GDPR',
    note: 'EU privacy law we follow for data protection',
    url: 'https://gdpr.eu',
  },
  {
    name: 'MCP (Anthropic)',
    note: 'Protocol that lets AI tools use AiVIS.biz as a resource',
    url: 'https://modelcontextprotocol.io',
  },
];

/* ── Security researchers ── */
const researchers: Array<{ name: string; contribution: string; date?: string }> = [
  // Future researchers credited here after confirmed fix + consent
];

export default function AcknowledgementsPage() {
  usePageMeta({
    title: 'Acknowledgements, AiVIS Cite Ledger',
    description:
      'Credits for the open-source libraries, third-party providers, industry standards, and security researchers that make the AiVIS Cite Ledger evidence platform possible.',
    path: '/acknowledgements',
    structuredData: [
      buildWebPageSchema({
        path: '/acknowledgements',
        name: 'AiVIS Cite Ledger Acknowledgements',
        description:
          'Open-source dependencies, third-party providers, referenced standards, and security researcher credits for the AiVIS Cite Ledger AI visibility audit platform.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Acknowledgements', path: '/acknowledgements' },
      ]),
    ],
  });

  const linkCls = 'text-cyan-300/80 underline underline-offset-2 hover:text-cyan-200';
  const extLink = (url: string, label: string) => (
    <a href={url} className={linkCls} target="_blank" rel="noreferrer">
      {label}
    </a>
  );

  return (
    <PublicPageFrame
      icon={Heart}
      title="Acknowledgements"
      subtitle="The open-source libraries, API providers, standards, and researchers that make AiVIS Cite Ledger possible"
      maxWidthClass="max-w-4xl"
    >
      <main id="acknowledgements-main-content" aria-label="Acknowledgements content">
        <p className="text-white/50 text-sm mb-10">Last updated: {LAST_UPDATED}</p>

        <div className="space-y-14 text-white/75 leading-relaxed">
          {/* ── Intro ── */}
          <section>
            <p>
              AiVIS Cite Ledger is built on a foundation of open-source software, public standards,
              and hosted infrastructure services. This page documents all significant dependencies,
              providers, and referenced specifications to maintain full transparency about what
              powers the platform. It also credits security researchers who responsibly disclose
              vulnerabilities that result in verified fixes.
            </p>
            <p className="mt-3">
              Every entry below represents a real runtime dependency or referenced standard in the
              production system, not marketing copy. Versions are listed where materially relevant.
            </p>
          </section>

          {/* ── Core open-source ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-2 flex items-center gap-2">
              <Code2 className="w-5 h-5 text-cyan-400" /> Open-Source Dependencies
            </h2>
            <p className="text-sm text-white/45 mb-5">
              All packages used are published under OSI-approved open-source licences. Licence type
              is noted for each package.
            </p>
            <div className="rounded-xl border border-white/10 overflow-hidden">
              <div className="grid grid-cols-[1fr_auto] bg-white/5 px-5 py-2.5 text-xs font-medium text-white/35 uppercase tracking-wide">
                <span>Package</span>
                <span>Licence</span>
              </div>
              {coreDeps.map((dep) => (
                <div
                  key={dep.name}
                  className="px-5 py-4 border-t border-white/5 grid grid-cols-[1fr_auto] gap-4 items-start"
                >
                  <div>
                    <div className="flex items-center gap-2 mb-0.5">
                      <a
                        href={dep.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-semibold text-white hover:text-cyan-300 transition-colors"
                      >
                        {dep.name}
                      </a>
                      {dep.version && (
                        <span className="text-xs text-white/30 font-mono">v{dep.version}</span>
                      )}
                    </div>
                    <p className="text-xs text-white/50 leading-relaxed">{dep.role}</p>
                  </div>
                  <span className="text-xs font-mono text-emerald-400/70 whitespace-nowrap mt-0.5">
                    {dep.license}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* ── Third-party providers ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-2 flex items-center gap-2">
              <Package className="w-5 h-5 text-violet-400" /> Third-Party API Providers &amp;
              Platforms
            </h2>
            <p className="text-sm text-white/45 mb-5">
              These services are integrated via API and are subject to their own terms of service
              and privacy policies. AiVIS Cite Ledger holds data processor agreements where
              required.
            </p>
            <div className="rounded-xl border border-white/10 overflow-hidden">
              {providers.map((p) => (
                <div key={p.name} className="px-5 py-4 border-t border-white/5 first:border-0">
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-semibold text-white hover:text-cyan-300 transition-colors"
                  >
                    {p.name}
                  </a>
                  <p className="text-xs text-white/50 leading-relaxed mt-0.5">{p.role}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ── Standards ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-2 flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-amber-400" /> Standards &amp; Specifications
              Referenced
            </h2>
            <p className="text-sm text-white/45 mb-5">
              Implementation decisions across the pipeline are informed by these published
              standards.
            </p>
            <div className="rounded-xl border border-white/10 overflow-hidden">
              {standards.map((s) => (
                <div
                  key={s.name}
                  className="px-5 py-3.5 border-t border-white/5 first:border-0 flex items-start gap-4"
                >
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-semibold text-white hover:text-cyan-300 transition-colors w-44 shrink-0"
                  >
                    {s.name}
                  </a>
                  <p className="text-xs text-white/50 leading-relaxed">{s.note}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ── Security researchers ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-2 flex items-center gap-2">
              <Star className="w-5 h-5 text-amber-400" /> Security Researchers
            </h2>
            <p className="text-sm text-white/45 mb-5">
              Researchers who have responsibly disclosed vulnerabilities that led to confirmed fixes
              are credited here with their consent. Attribution requests can be sent to{' '}
              {extLink('mailto:security@aivis.biz', 'security@aivis.biz')}.
            </p>
            {researchers.length === 0 ? (
              <div className="rounded-xl border border-white/8 bg-white/[0.015] px-6 py-8 text-center">
                <Shield className="w-8 h-8 text-white/20 mx-auto mb-3" />
                <p className="text-sm text-white/35">
                  No researchers credited yet. If you discover a vulnerability, see the{' '}
                  <Link to="/security" className={linkCls}>
                    Security Policy
                  </Link>{' '}
                  for how to report it.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-white/10 overflow-hidden">
                {researchers.map((r) => (
                  <div key={r.name} className="px-5 py-4 border-t border-white/5 first:border-0">
                    <div className="flex items-center gap-3">
                      <Users className="w-4 h-4 text-amber-400/60 shrink-0" />
                      <span className="text-sm font-semibold text-white">{r.name}</span>
                      {r.date && <span className="ml-auto text-xs text-white/30">{r.date}</span>}
                    </div>
                    <p className="text-xs text-white/50 mt-1 ml-7">{r.contribution}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ── BRAG / built on ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3 flex items-center gap-2">
              <Heart className="w-5 h-5 text-red-400/70" /> Built on BRAG
            </h2>
            <p>
              The evidence framework that powers every AiVIS Cite Ledger audit, BRAG, originally
              developed as a belligerent anti-guessing RAG gate, is open source and available for
              adaptation. {extLink('https://github.com/dobleduche/brag', 'Explore BRAG on GitHub')}{' '}
              to understand the evidence-trailing methodology or customize it for your own app use
              case.
            </p>
            <p className="mt-3">
              AiVIS Cite Ledger is designed and built by Ryan Mason. The platform is powered by the
              community and open-source projects that make modern web technology possible.
            </p>
          </section>

          {/* ── Related ── */}
          <nav className="grid sm:grid-cols-3 gap-4 pt-4" aria-label="Related pages">
            {[
              { to: '/security', label: 'Security Policy', sub: 'Disclosure & safeguards' },
              { to: '/privacy', label: 'Privacy Policy', sub: 'Data collection & retention' },
              { to: '/compliance', label: 'Compliance', sub: 'GDPR & regulatory posture' },
            ].map(({ to, label, sub }) => (
              <Link
                key={to}
                to={to}
                className="flex items-center gap-3 p-4 rounded-lg border border-white/10 hover:border-cyan-500/30 transition-colors group"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white group-hover:text-cyan-300 transition-colors">
                    {label}
                  </div>
                  <div className="text-xs text-slate-500 truncate">{sub}</div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-600 shrink-0" />
              </Link>
            ))}
          </nav>
        </div>
      </main>
    </PublicPageFrame>
  );
}
