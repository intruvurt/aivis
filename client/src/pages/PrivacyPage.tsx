import React from 'react';
import { Shield } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import PublicPageFrame from '../components/PublicPageFrame.js';

export default function PrivacyPage() {
  usePageMeta({
    title: 'Privacy Policy',
    description:
      'How AiVIS Cite Ledger collects, uses, and protects data across AI analysis, citation testing, competitor tracking, and evidence-led visibility workflows.',
    path: '/privacy',
    structuredData: [
      buildWebPageSchema({
        path: '/privacy',
        name: 'AiVIS Cite Ledger Privacy Policy',
        description:
          'Data collection, usage, retention, and protection practices for the AiVIS Cite Ledger evidence-backed visibility platform.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Privacy Policy', path: '/privacy' },
      ]),
      buildFaqSchema(
        [
          {
            question: 'What data does AiVIS Cite Ledger send to AI providers during analysis?',
            answer:
              'AiVIS Cite Ledger sends extracted public page content and structural signals required to run visibility analysis. Account credentials, payment details, and private billing data are not sent to AI model providers.',
          },
          {
            question: 'Does AiVIS Cite Ledger sell personal data?',
            answer:
              'No. AiVIS Cite Ledger does not sell, rent, or trade personal information. Data sharing is limited to processors required to operate hosting, payments, email, security checks, and model routing.',
          },
          {
            question: 'How long are audit evidence records retained?',
            answer:
              'Core evidence tables including scan event logs and citation ledger records are retained while the account is active, then removed according to account deletion and legal retention rules described in this policy.',
          },
          {
            question: 'How can I request export or deletion of my data?',
            answer:
              'You can request access, export, correction, restriction, or deletion by contacting privacy@aivis.biz. AiVIS Cite Ledger responds within 30 days and applies the same rights baseline across supported regions.',
          },
        ],
        { path: '/privacy' }
      ),
    ],
  });

  const linkCls = 'text-cyan-300/80 underline underline-offset-2 hover:text-cyan-200';
  const emailCls = 'text-white/85 hover:text-white';

  return (
    <PublicPageFrame
      icon={Shield}
      title="Privacy Policy"
      subtitle="How AiVIS Cite Ledger collects, uses, and protects data in an evidence-backed visibility system"
      maxWidthClass="max-w-4xl"
    >
      <main id="privacy-main-content" aria-label="Privacy policy content">
        <p className="text-white/55 text-sm mb-10">Last updated: December 16, 2026</p>
        <nav
          className="mb-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
          aria-label="Privacy policy sections"
        >
          <ul className="flex flex-wrap gap-2 text-xs text-white/70">
            <li>
              <a
                href="#privacy-summary"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Summary
              </a>
            </li>
            <li>
              <a
                href="#privacy-data-collection"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Data collection
              </a>
            </li>
            <li>
              <a
                href="#privacy-ai-pipeline"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                AI pipeline
              </a>
            </li>
            <li>
              <a
                href="#privacy-retention"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Retention
              </a>
            </li>
            <li>
              <a
                href="#privacy-rights"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Rights
              </a>
            </li>
            <li>
              <a
                href="#privacy-contact"
                className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
              >
                Contact
              </a>
            </li>
          </ul>
        </nav>

        <div className="prose prose-invert prose-slate max-w-none space-y-8 text-white/75 leading-relaxed bg-charcoal-deep rounded-2xl p-6 border border-white/10">
          {/* ── Summary ── */}
          <section id="privacy-summary" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-white mb-3">Summary</h2>
            <p>
              AiVIS Cite Ledger is operated by{' '}
              <strong className="text-white">AiVIS Cite Ledger</strong>, a company based in Georgia,
              USA. We are the data controller for personal information collected through this
              Service.
            </p>
            <p className="mt-2">
              We collect data required to operate a deterministic visibility pipeline: audit
              execution, citation verification, evidence persistence, and account security. We do
              not sell personal data and we do not use personal data for ad targeting.
            </p>
            <p className="mt-2">
              You can request access, correction, export, restriction, or deletion at any time. This
              policy explains what enters the system, what leaves it, how long records are retained,
              and which processors operate specific parts of the platform.
            </p>
            <p className="mt-2">
              This Privacy Policy should be read alongside our{' '}
              <Link to="/terms" className={linkCls}>
                Terms of Service
              </Link>{' '}
              and{' '}
              <Link to="/disclosures" className={linkCls}>
                Consumer Disclosures
              </Link>
              .
            </p>
          </section>

          {/* ── 1 What We Collect ── */}
          <section id="privacy-data-collection" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-white mb-3">1. Information We Collect</h2>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">1.1 Account Information</h3>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>
                <strong className="text-white">Email address</strong> - required for registration
                and email verification.
              </li>
              <li>
                <strong className="text-white">Password</strong> - hashed with bcrypt before
                storage. We never store or log plaintext passwords.
              </li>
              <li>
                <strong className="text-white">Display name</strong> - optional, used in team
                workspaces and shared reports.
              </li>
              <li>
                <strong className="text-white">Google OAuth profile</strong> - if you sign in with
                Google, we receive your email, display name, and profile photo URL. We do not
                receive or store your Google password.
              </li>
            </ul>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              1.2 Analysis and Audit Data
            </h3>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>
                <strong className="text-white">Submitted URLs</strong> - the web addresses you
                provide for analysis.
              </li>
              <li>
                <strong className="text-white">Scraped page data</strong> - HTML structure, meta
                tags, Schema.org markup, headings, links, images, robots.txt, llms.txt, sitemap
                references, word count, and language extracted by our headless browser. This data is
                processed server-side and not shared with other users.
              </li>
              <li>
                <strong className="text-white">AI analysis results</strong> - visibility scores,
                BRAG evidence breakdowns, recommendations, and execution class metadata generated by
                the AI pipeline.
              </li>
              <li>
                <strong className="text-white">Competitor tracking data</strong> - URLs and analysis
                results for competitor sites you configure (Alignment+ tiers).
              </li>
              <li>
                <strong className="text-white">Citation test results</strong> - queries, model
                responses, and citation verdicts from live AI citation tests on higher paid plans.
              </li>
              <li>
                <strong className="text-white">Brand mention results</strong> - publicly available
                mentions discovered across supported public source categories.
              </li>
            </ul>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">1.3 Payment Information</h3>
            <p>
              Payments are processed by <strong className="text-white">Stripe, Inc.</strong> (PCI
              DSS Level 1 compliant) and/or <strong className="text-white">PayPal, Inc.</strong>{' '}
              (PCI DSS Level 1 compliant), depending on the payment method you select at checkout.
              AiVIS Cite Ledger never receives, processes, or stores full payment card numbers or
              bank account details. We retain only: payment processor customer ID, subscription
              status, plan tier, billing period, and invoice history.
            </p>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              1.4 Device and Technical Data
            </h3>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>Browser type and version (User-Agent header)</li>
              <li>
                IP address (used for rate limiting, abuse detection, and approximate geolocation)
              </li>
              <li>Referring domain and page navigation patterns</li>
              <li>Screen resolution and viewport size (when analytics consent is given)</li>
            </ul>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              1.5 API and Webhook Data
            </h3>
            <p>
              If you create API keys, we store a SHA-256 hash of each key alongside its scoped
              permissions. Plaintext keys are displayed once at creation and never stored. Webhook
              endpoint URLs and HMAC signing secrets you configure are stored server-side to enable
              delivery.
            </p>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              1.6 AiVIS Visibility Lens (Chrome extension)
            </h3>
            <p>
              The extension reads the page you have open only when you click one of its buttons. It
              collects that page&apos;s URL, title, meta description and canonical URL, and counts
              its H1 headings, structured-data blocks and links. It sends these to your AiVIS
              account at api.aivis.biz to save a snapshot, start an audit or watch the URL. Your API
              key and API base URL are stored only in your browser&apos;s extension storage on that
              device. The extension does not read other tabs, your browsing history, form fields or
              cookies, does not run in the background, and does not sell or share this data.
            </p>
          </section>

          {/* ── 2 How We Use ── */}
          <section id="privacy-ai-pipeline" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-white mb-3">
              2. How We Use Your Information
            </h2>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>
                <strong className="text-white">Service operation:</strong> Process analysis
                requests, execute the AI pipeline, deliver reports, manage subscriptions, enforce
                tier limits.
              </li>
              <li>
                <strong className="text-white">Account management:</strong> Email verification,
                password resets, session management, team workspace administration.
              </li>
              <li>
                <strong className="text-white">Transactional communications:</strong> Analysis
                completion notifications, billing receipts, security alerts, verification emails,
                report delivery. Sent via Resend.
              </li>
              <li>
                <strong className="text-white">Security and abuse prevention:</strong> Rate
                limiting, threat detection on submitted URLs (URLhaus, Google Safe Browsing), SSRF
                protection, bot detection, session anomaly detection.
              </li>
              <li>
                <strong className="text-white">Product improvement:</strong> Aggregate, anonymized
                usage analytics to improve scoring accuracy, pipeline reliability, and user
                experience.
              </li>
              <li>
                <strong className="text-white">Newsletter and product updates:</strong> Optional
                marketing emails (you can unsubscribe at any time). We never send marketing emails
                without your opt-in consent.
              </li>
            </ul>
            <p className="mt-2">
              We do <strong className="text-white">not</strong> use your data for targeted
              advertising, behavioral profiling, or sale to data brokers.
            </p>
          </section>

          {/* ── 3 AI Pipeline ── */}
          <section id="privacy-retention" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-white mb-3">
              3. AI Analysis Pipeline and Data Processing
            </h2>
            <p>When you submit a URL for analysis, the following data processing chain occurs:</p>
            <ol className="list-decimal list-inside space-y-1 ml-2 mt-2">
              <li>
                <strong className="text-white">Scraping:</strong> A headless browser (Puppeteer)
                loads the public page and extracts structural signals (HTML, meta tags, Schema.org,
                headings, links, images, word count, language, robots.txt, llms.txt).
              </li>
              <li>
                <strong className="text-white">Threat scan:</strong> The URL is checked against
                URLhaus and Google Safe Browsing feeds. Hostname heuristics (punycode, raw IP, risky
                TLDs) are also evaluated.
              </li>
              <li>
                <strong className="text-white">AI analysis:</strong> Extracted page data (not your
                personal information) is sent to large language models through{' '}
                <strong className="text-white">OpenRouter</strong> and, when enabled by runtime
                configuration, directly to <strong className="text-white">DeepSeek</strong> or a
                self-hosted <strong className="text-white">Ollama</strong> endpoint. The provider
                path depends on your tier, model availability, and server configuration.
              </li>
              <li>
                <strong className="text-white">Triple-check (Signal tier):</strong> Three sequential
                models independently analyze, critique, and validate results before producing a
                final score.
              </li>
              <li>
                <strong className="text-white">Existence mapping (Alignment+ tiers):</strong> The
                system generates typed intent queries, probes each query against live web search
                engines and AI models in parallel, and records each response as a discrete probe
                result.
              </li>
              <li>
                <strong className="text-white">Forensic event log:</strong> Every probe result,
                citation detection, and entity mention observation is written as an immutable event
                to the <code className="text-xs">scan_events</code> table, keyed to a{' '}
                <code className="text-xs">scan_id</code>. These records are append-only and are not
                modified after creation.
              </li>
              <li>
                <strong className="text-white">Citation ledger:</strong> Probe results are committed
                to the <code className="text-xs">citation_ledger</code> table, recording for each
                query: source URL, domain, position, whether the brand was mentioned or cited,
                confidence score, and AI model used. This is the primary evidence store for all
                visibility findings.
              </li>
              <li>
                <strong className="text-white">Registry computation:</strong> Citation coverage,
                authority alignment, and answer presence metrics are derived from{' '}
                <code className="text-xs">citation_ledger</code> and stored in{' '}
                <code className="text-xs">visibility_registry</code> and{' '}
                <code className="text-xs">query_coverage</code> tables.
              </li>
              <li>
                <strong className="text-white">Gap detection:</strong> Query-absence, citation-gap,
                and authority-gap records are computed from the registry and stored in{' '}
                <code className="text-xs">scan_gaps</code>. Each gap entry references the query, the
                brand, and competing domains that appeared instead.
              </li>
              <li>
                <strong className="text-white">Caching:</strong> Audit results are cached in our
                PostgreSQL database for performance. Cache duration varies by tier.
              </li>
            </ol>
            <p className="mt-2">
              <strong className="text-white">What is sent to AI models:</strong> Page content,
              extracted structural signals, and generated query texts only. Your email address,
              password, payment information, and account details are never transmitted to AI model
              providers.
            </p>
            <p className="mt-2">
              <strong className="text-white">Provider routing note:</strong> OpenRouter is the
              default model router, but AiVIS Cite Ledger can also send the same structured page
              signals to direct-provider or self-hosted model runtimes when the platform owner
              enables those paths. Provider credentials remain server-side and are never exposed to
              the client browser.
            </p>
            <p className="mt-2">
              <strong className="text-white">AI model training opt-out:</strong> AiVIS Cite Ledger
              routes all AI inference through data-processing agreements (DPAs) that prohibit use of
              submitted content for model training. When using OpenRouter, requests are sent with
              provider headers that opt out of training. When using Anthropic Claude directly, the
              API terms prohibit training on API-submitted content by default. We do not use your
              submitted URLs, page content, or audit results to train or fine-tune any AI model. If
              you have questions about a specific provider's data use, contact{' '}
              <a
                href="mailto:privacy@aivis.biz"
                className="underline text-white/80 hover:text-white"
              >
                privacy@aivis.biz
              </a>
              .
            </p>
          </section>

          {/* ── 4 Third-Party Services ── */}
          <section id="privacy-rights" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-white mb-3">
              4. Third-Party Service Providers
            </h2>
            <p>We share data with these service providers solely to operate the platform:</p>
            <table className="w-full text-sm mt-2 border-collapse">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="text-left py-2 text-white/90">Provider</th>
                  <th className="text-left py-2 text-white/90">Purpose</th>
                  <th className="text-left py-2 text-white/90">Data Shared</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                <tr>
                  <td className="py-2">OpenRouter</td>
                  <td className="py-2">AI model routing</td>
                  <td className="py-2">Page content, structural signals</td>
                </tr>
                <tr>
                  <td className="py-2">DeepSeek</td>
                  <td className="py-2">Direct AI model processing when enabled</td>
                  <td className="py-2">Page content, structural signals</td>
                </tr>
                <tr>
                  <td className="py-2">Ollama</td>
                  <td className="py-2">Self-hosted model runtime when enabled</td>
                  <td className="py-2">
                    Page content, structural signals processed on AiVIS-managed infrastructure
                  </td>
                </tr>
                <tr>
                  <td className="py-2">Stripe</td>
                  <td className="py-2">Payment processing</td>
                  <td className="py-2">Email, subscription tier</td>
                </tr>
                <tr>
                  <td className="py-2">PayPal</td>
                  <td className="py-2">Payment processing</td>
                  <td className="py-2">Email, subscription tier</td>
                </tr>
                <tr>
                  <td className="py-2">Render</td>
                  <td className="py-2">Application hosting</td>
                  <td className="py-2">Application logs, request metadata</td>
                </tr>
                <tr>
                  <td className="py-2">Neon</td>
                  <td className="py-2">PostgreSQL database</td>
                  <td className="py-2">All persisted application data</td>
                </tr>
                <tr>
                  <td className="py-2">Sentry</td>
                  <td className="py-2">
                    Server error telemetry; browser replay and performance when consented
                  </td>
                  <td className="py-2">
                    Server request/error metadata; masked browser replay and error context after
                    analytics consent
                  </td>
                </tr>
                <tr>
                  <td className="py-2">PostHog</td>
                  <td className="py-2">Browser product analytics when consented</td>
                  <td className="py-2">
                    Pageview and interaction analytics after analytics consent
                  </td>
                </tr>
                <tr>
                  <td className="py-2">Resend</td>
                  <td className="py-2">Email delivery</td>
                  <td className="py-2">Email address, message content</td>
                </tr>
                <tr>
                  <td className="py-2">Google Safe Browsing</td>
                  <td className="py-2">URL threat detection</td>
                  <td className="py-2">SHA-256 URL hash prefixes</td>
                </tr>
                <tr>
                  <td className="py-2">URLhaus (abuse.ch)</td>
                  <td className="py-2">Malware URL database</td>
                  <td className="py-2">URL lookups against public feed</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-3">
              We do not sell, rent, or trade personal information to any third party. Data shared
              with service providers is limited to what is necessary for the stated purpose.
            </p>
          </section>

          {/* ── 5 Brand Mention Scanning ── */}
          <section id="privacy-contact" className="scroll-mt-24">
            <h2 className="text-xl font-semibold text-white mb-3">5. Brand Mention Scanning</h2>
            <p>
              The brand mention feature scans publicly available content across supported external
              source categories to find references to a brand, domain, or configured keywords.
            </p>
            <p className="mt-2">
              Mention scanning queries public APIs and public web pages. We do not create accounts
              on, log into, or scrape private content from any of these platforms. Results are
              cached locally and associated with your account.
            </p>
          </section>

          {/* ── 6 Data Retention ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">6. Data Retention</h2>
            <table className="w-full text-sm mt-2 border-collapse">
              <thead>
                <tr className="border-b border-white/10">
                  <th className="text-left py-2 text-white/90">Data Type</th>
                  <th className="text-left py-2 text-white/90">Retention Period</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                <tr>
                  <td className="py-2">Analysis cache</td>
                  <td className="py-2">
                    Live cache entries expire after 7 days; expired or invalidated cache rows can
                    persist up to the current cleanup window (up to 90 days)
                  </td>
                </tr>
                <tr>
                  <td className="py-2">Audit history</td>
                  <td className="py-2">
                    Retained subject to tier history caps and account deletion workflow
                  </td>
                </tr>
                <tr>
                  <td className="py-2">scan_events (forensic event log)</td>
                  <td className="py-2">
                    Append-only while the account remains active, unless removed through deletion
                    workflows or required legal/security controls
                  </td>
                </tr>
                <tr>
                  <td className="py-2">citation_ledger (probe results)</td>
                  <td className="py-2">
                    Append-only while the account remains active, unless removed through deletion
                    workflows or required legal/security controls
                  </td>
                </tr>
                <tr>
                  <td className="py-2">visibility_registry / scan_gaps</td>
                  <td className="py-2">
                    Derived from ledger data; retained subject to account lifecycle and deletion
                    workflow
                  </td>
                </tr>
                <tr>
                  <td className="py-2">Account data</td>
                  <td className="py-2">
                    Retained until deletion request (processed within 30 days)
                  </td>
                </tr>
                <tr>
                  <td className="py-2">Security and access logs</td>
                  <td className="py-2">90 days, then automatically purged</td>
                </tr>
                <tr>
                  <td className="py-2">Stripe billing records</td>
                  <td className="py-2">As required by tax and financial regulations</td>
                </tr>
                <tr>
                  <td className="py-2">Email delivery logs</td>
                  <td className="py-2">30 days (via Resend)</td>
                </tr>
                <tr>
                  <td className="py-2">Brand mention results</td>
                  <td className="py-2">
                    Retained while account is active unless removed through deletion workflow
                  </td>
                </tr>
                <tr>
                  <td className="py-2">API key hashes</td>
                  <td className="py-2">Until key is revoked or account is deleted</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-3">
              After account deletion, we remove personal information within 30 calendar days.
              Anonymized, aggregate usage statistics may be retained indefinitely for product
              improvement.
            </p>
          </section>

          {/* ── 7 Browser Storage ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">
              7. Browser Storage and Cookies
            </h2>
            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              Essential (no consent required)
            </h3>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>
                <strong className="text-white">sessionStorage:</strong> Authentication JWT, cleared
                when the browser tab closes. Not a cookie; never sent to third parties.
              </li>
              <li>
                <strong className="text-white">localStorage:</strong> Consent preference and UI
                settings such as onboarding state, dismissed notices, and interface defaults. No
                personal data.
              </li>
              <li>
                <strong className="text-white">first-party cookies:</strong> The secure
                <span className="font-mono text-white"> aivis_session </span>
                cookie keeps authenticated sessions available across tabs and browser restarts, and
                the
                <span className="font-mono text-white"> aivis_cookie_consent </span>
                cookie mirrors your analytics consent preference for consistent behavior.
              </li>
            </ul>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              Analytics (consent required)
            </h3>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>
                <strong className="text-white">Sentry (browser):</strong> When a workspace member
                accepts the consent banner, we enable browser error tracking, performance
                monitoring, and masked session replay. Replays mask text and block media.
              </li>
              <li>
                <strong className="text-white">PostHog:</strong> When a workspace member accepts the
                consent banner, we enable browser-side product analytics for pageviews and
                interaction measurement.
              </li>
            </ul>

            <p className="mt-3 text-sm text-white/65">
              Separate from browser analytics, the platform owner may run server-side error and
              security telemetry to operate the service, investigate failures, and enforce abuse
              controls. That server observability does not rely on browser analytics consent.
            </p>

            <p className="mt-3">
              We do <strong className="text-white">not</strong> use tracking cookies, advertising
              pixels, Facebook/Meta pixels, Google remarketing tags, or any retargeting technology.
              You can withdraw analytics consent at any time from Settings.
            </p>
          </section>

          {/* ── 8 Security ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">8. Security Measures</h2>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>All data in transit encrypted via TLS 1.2+</li>
              <li>Passwords hashed using bcrypt with per-user salts</li>
              <li>API keys stored as SHA-256 hashes (plaintext shown once at creation)</li>
              <li>Webhook payloads signed with HMAC-SHA256</li>
              <li>SSRF protection: private/localhost/reserved IP ranges blocked server-side</li>
              <li>Content Security Policy (CSP) with per-request nonce</li>
              <li>Helmet middleware for HTTP security headers</li>
              <li>Rate limiting on authentication and analysis endpoints</li>
              <li>Email verification required for full account access</li>
              <li>Input sanitization via DOMPurify and Zod schema validation</li>
              <li>JWT tokens with time-limited expiration windows</li>
            </ul>
            <p className="mt-2">
              No system is impervious to all threats. If you discover a security vulnerability,
              please report it to{' '}
              <a href="mailto:security@aivis.biz" className={emailCls}>
                security@aivis.biz
              </a>
              . We commit to acknowledging reports within 72 hours.
            </p>
          </section>

          {/* ── 9 Your Rights ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">9. Your Rights</h2>
            <p>Regardless of where you are located, we extend the following rights to all users:</p>
            <ul className="list-disc list-inside space-y-1 ml-2 mt-2">
              <li>
                <strong className="text-white">Access:</strong> Request a copy of the personal data
                we hold about you.
              </li>
              <li>
                <strong className="text-white">Correction:</strong> Request correction of inaccurate
                personal data.
              </li>
              <li>
                <strong className="text-white">Deletion:</strong> Request deletion of your account
                and associated personal data.
              </li>
              <li>
                <strong className="text-white">Data portability:</strong> Request an export of your
                data in a machine-readable format (JSON). Available via the GDPR export feature in
                account settings or by request.
              </li>
              <li>
                <strong className="text-white">Opt-out:</strong> Withdraw analytics consent,
                unsubscribe from marketing emails, or disable specific integrations at any time.
              </li>
              <li>
                <strong className="text-white">Restriction:</strong> Request that we limit
                processing of your data under certain circumstances.
              </li>
            </ul>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              California Residents (CCPA/CPRA)
            </h3>
            <p>
              You have the right to know what personal information we collect, request its deletion,
              and opt out of its "sale." We do not sell personal information. You will not be
              discriminated against for exercising these rights.
            </p>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">
              European Economic Area (GDPR)
            </h3>
            <p>
              Our lawful basis for processing is: (a) contract performance (to deliver the Service
              you signed up for), (b) legitimate interest (security, abuse prevention, product
              improvement), and (c) consent (analytics, marketing emails). You may withdraw consent
              at any time without affecting the lawfulness of prior processing.
            </p>

            <h3 className="text-lg font-medium text-white/90 mt-4 mb-2">Georgia Residents</h3>
            <p>
              Georgia does not currently have a comprehensive consumer privacy statute. We
              voluntarily extend the same rights described above to all Georgia and US-based users.
            </p>

            <p className="mt-3">
              To exercise any right, email{' '}
              <a href="mailto:privacy@aivis.biz" className={emailCls}>
                privacy@aivis.biz
              </a>
              . We respond within 30 days.
            </p>
          </section>

          {/* ── 10 Children ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">10. Children's Privacy</h2>
            <p>
              AiVIS Cite Ledger is not intended for users under 16 years of age. We do not knowingly
              collect personal information from children. If you believe a child has created an
              account, contact us at{' '}
              <a href="mailto:privacy@aivis.biz" className={emailCls}>
                privacy@aivis.biz
              </a>{' '}
              and we will delete the account and associated data promptly.
            </p>
          </section>

          {/* ── 11 International ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">
              11. International Data Transfers
            </h2>
            <p>
              AiVIS Cite Ledger is operated from the United States. If you access the Service from
              outside the US, your personal data will be transferred to and processed in the United
              States.
            </p>
            <p className="mt-2">
              For transfers from the European Economic Area, we rely on Standard Contractual Clauses
              (SCCs) or equivalent safeguards as required by applicable law. Our sub-processors
              (Render, Neon, Sentry, Stripe, Resend) maintain their own data transfer mechanisms.
            </p>
          </section>

          {/* ── 12 Legal Disclosure ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">12. Legal Disclosure</h2>
            <p>
              We may disclose personal information if required by law, regulation, legal process, or
              enforceable governmental request. In such cases, we will:
            </p>
            <ul className="list-disc list-inside space-y-1 ml-2 mt-2">
              <li>Evaluate the validity and scope of the request.</li>
              <li>Challenge overly broad or improper requests where legally permissible.</li>
              <li>
                Notify the affected user before disclosure unless prohibited by law or court order.
              </li>
              <li>Limit disclosure to the minimum data necessary to comply.</li>
            </ul>
          </section>

          {/* ── 13 Changes ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">13. Changes to This Policy</h2>
            <p>
              Material changes to this Privacy Policy will be communicated via email or in-app
              notification at least 30 days before taking effect. Non-material clarifications may be
              applied without advance notice. The "Last updated" date at the top reflects the most
              recent revision.
            </p>
            <p className="mt-2">
              Continued use of the Service after the effective date of updated terms constitutes
              acceptance.
            </p>
          </section>

          {/* ── 14 Contact ── */}
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">14. Contact Us</h2>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>
                Privacy inquiries:{' '}
                <a href="mailto:privacy@aivis.biz" className={emailCls}>
                  privacy@aivis.biz
                </a>
              </li>
              <li>
                Data access / deletion requests:{' '}
                <a href="mailto:privacy@aivis.biz" className={emailCls}>
                  privacy@aivis.biz
                </a>
              </li>
              <li>
                Security vulnerabilities:{' '}
                <a href="mailto:security@aivis.biz" className={emailCls}>
                  security@aivis.biz
                </a>
              </li>
              <li>
                General support:{' '}
                <a href="mailto:support@aivis.biz" className={emailCls}>
                  support@aivis.biz
                </a>
              </li>
              <li>
                Phone:{' '}
                <a href="tel:+17069075299" className={emailCls}>
                  (706) 907-5299
                </a>
              </li>
            </ul>
            <p className="mt-3">We respond to privacy inquiries within 30 calendar days.</p>
            <p className="mt-4 text-white/60 text-sm">AiVIS Cite Ledger · Georgia, USA</p>
          </section>
        </div>
      </main>
    </PublicPageFrame>
  );
}
