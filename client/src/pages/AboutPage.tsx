import React, { useRef, useEffect, useState } from 'react';
import {
  Shield,
  CheckCircle2,
  Lightbulb,
  GitBranch,
  ArrowRight,
  Info,
  HelpCircle,
  BookOpen,
  Eye,
  BarChart3,
  FileText,
} from 'lucide-react';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import PublicPageFrame from '../components/PublicPageFrame';
import { appInputSurfaceClass, appTextareaSurfaceClass } from '../lib/formStyles';

/** Scroll-triggered slide-in */
function SlideIn({
  from = 'left',
  children,
  delay = 0,
  className,
}: {
  from?: 'left' | 'right';
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-80px' });
  const x = from === 'left' ? -60 : 60;
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, x }}
      animate={inView ? { opacity: 1, x: 0 } : { opacity: 0, x }}
      transition={{ duration: 0.5, ease: 'easeOut', delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Fade-up on scroll */
function FadeUp({
  children,
  delay = 0,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-60px' });
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 30 }}
      animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 30 }}
      transition={{ duration: 0.5, ease: 'easeOut', delay }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Animated counter */
function AnimatedCounter({
  end,
  suffix = '',
  label,
  delay = 0,
}: {
  end: number;
  suffix?: string;
  label: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true });
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const duration = 1200;
    const steps = 40;
    const stepTime = duration / steps;
    let current = 0;
    const timer = setInterval(() => {
      current++;
      setCount(Math.round((current / steps) * end));
      if (current >= steps) {
        clearInterval(timer);
        setCount(end);
      }
    }, stepTime);
    return () => clearInterval(timer);
  }, [inView, end]);
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.8 }}
      animate={inView ? { opacity: 1, scale: 1 } : {}}
      transition={{ duration: 0.5, delay }}
      className="text-center"
    >
      <div className="text-3xl md:text-4xl font-bold bg-gradient-to-r from-cyan-400 to-blue-400 bg-clip-text text-transparent">
        {count}
        {suffix}
      </div>
      <div className="text-xs text-white/50 mt-1">{label}</div>
    </motion.div>
  );
}
import {
  AUTHOR_ID,
  BASE_URL,
  FOUNDER_SAME_AS,
  ORGANIZATION_ID,
  buildOrganizationSchema,
  buildWebPageSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildPersonSchema,
  buildSoftwareApplicationSchema,
  buildProductSchema,
  buildAggregateRatingSchema,
} from '../lib/seoSchema';
import { PLATFORM_NARRATIVE } from '../constants/platformNarrative';
import PlatformShiftBanner from '../components/PlatformShiftBanner';
import { PRICING } from '../../../shared/types';
import { formatTierLimit, getClientTierLimits } from '../lib/clientTierLimits';

const ABOUT_FAQ_ITEMS = [
  {
    question: 'What does AiVIS Cite Ledger actually measure?',
    answer:
      'It measures whether AI systems like ChatGPT, Perplexity, and Google AI can find, trust, and quote your content. We check your page structure, content clarity, schema markup, and depth to calculate a 0–100 citation readiness score. Every score is backed by specific evidence we can show you.',
  },
  {
    question: 'What is CITE LEDGER in this system?',
    answer:
      'CITE LEDGER is our record of everything we found when we scanned your website and why. Instead of giving you a number and saying "trust us," we show you the actual evidence: what structure we saw, what we could extract, and what blocked AI systems from citing you. Every result is tied to a scan ID you can review.',
  },
  {
    question: 'What is BRAG and why is it used?',
    answer:
      "BRAG is our fact-checker. It only reports what we can actually verify on your page—no guessing. If we cannot confirm something is there or working correctly, we mark it as missing and don't include it in the score or fix recommendations. This keeps our results reproducible and honest instead of speculative.",
  },
  {
    question: 'Who is this platform built for?',
    answer:
      "Anyone who wants to be found and quoted by AI systems. That includes founders, marketing teams, developers, and agencies. If you create content and want ChatGPT, Perplexity, or Google AI to cite you, this platform helps you measure citation readiness and fix whatever's blocking it.",
  },
  {
    question: 'How does AiVIS Cite Ledger differ from traditional SEO tools?',
    answer:
      'Traditional SEO tools measure search-engine ranking signals like backlinks and keyword density. AiVIS Cite Ledger measures citation readiness for AI answer systems — whether ChatGPT, Perplexity, Google AI Overviews, and Claude can extract and trust your content. These are different signal sets: schema completeness, entity clarity, factual density, and structured heading hierarchy matter more for AI citation than raw backlink count.',
  },
  {
    question: 'What AI platforms does AiVIS Cite Ledger test against?',
    answer:
      'We test against ChatGPT, Perplexity, Google AI Overviews, and Claude—the most common AI systems people use for answers. You get a separate score for each platform plus an overall citation readiness score. Our most advanced tier includes triple-checking across different AI models to eliminate guessing.',
  },
  {
    question: 'How long does an audit take?',
    answer:
      'Most scans finish in under 60 seconds. We visit your page, expand your content into AI-style questions, test whether AI systems would cite you for those questions, and generate a report showing what to fix and why.',
  },
  {
    question: 'What pricing tiers are available?',
    answer: `AiVIS Cite Ledger offers five tiers: Observer (free, ${formatTierLimit(getClientTierLimits('observer').auditsPerMonth)} scans/month for baseline detection), Starter ($${PRICING.starter.billing.monthly}/mo, ${formatTierLimit(getClientTierLimits('starter').auditsPerMonth)} scans/month for growth optimization), Alignment ($${PRICING.alignment.billing.monthly}/mo, ${formatTierLimit(getClientTierLimits('alignment').auditsPerMonth)} scans/month for structured visibility engineering), Signal ($${PRICING.signal.billing.monthly}/mo, ${formatTierLimit(getClientTierLimits('signal').auditsPerMonth)} scans/month with triple-model reasoning and SERP enrichment), and ScoreFix ($${PRICING.scorefix.billing.monthly} one-time, ${PRICING.scorefix.credits} remediation credits for automated fix generation). All tiers include the CITE LEDGER evidence trail.`,
  },
];

const ABOUT_LONGFORM_SECTIONS = [
  {
    eyebrow: 'Why this exists',
    title:
      'AiVIS Cite Ledger was built to measure the part of visibility most teams still cannot see',
    paragraphs: [
      'The product exists because a growing share of discovery no longer begins with a click through ten blue links. Users ask a model for an answer, the model compresses a source set, and the winning domains are selected before the visit ever happens. Most software built for marketing teams still reports what happened after the visit. That leaves a blind spot where citation loss, entity confusion, and extraction failure can compound quietly for months. AiVIS Cite Ledger was built to close that blind spot with evidence rather than intuition.',
      'That matters because the failure mode is usually misdiagnosed. Teams see a drop in demand capture or notice that competitors keep getting quoted by answer engines, then assume the solution is more content volume or another ranking campaign. In many cases the issue is more fundamental: the site does not expose a stable organization entity, product pages do not contain bounded answer blocks, authorship is visually present but not machine-readable, or important claims are spread across prose that compresses poorly. These are visibility engineering problems, not publishing cadence problems.',
      'The About page should make that mission explicit. AiVIS Cite Ledger is not a general analytics dashboard and it is not a cosmetic AI SEO layer. It is a closed-loop visibility engine built to detect whether an entity is cited, explain why it is not cited, and map the shortest corrective path back to a scan ID and observed evidence. The company story is inseparable from that operating principle, because the platform only matters if it helps teams turn invisible sources into citable ones through reproducible fixes.',
    ],
  },
  {
    eyebrow: 'How the team works',
    title: 'The product and research posture are evidence-led by design',
    paragraphs: [
      'AiVIS Cite Ledger uses an evidence-led posture because this category is crowded with generic claims. Pages say they improve discoverability, strengthen authority, or increase visibility, but they often stop short of explaining what was measured and how the recommendation was derived. The internal standard here is narrower. A finding only belongs in the product if it can be traced to something the system observed: a rendered section, a JSON-LD node, a robots directive, a canonical URL, a citation outcome, or an external source relationship. The same rule should shape how the company describes itself in public.',
      'That is why the platform vocabulary stays anchored to CITE LEDGER, BRAG, entity clarity, extractability, and corrective action paths. These are not branding flourishes. They are the core abstractions that let a user move from diagnosis to remediation without hand-waving. If a page receives a low score because schema is missing, that should be visible. If a page receives a middling score because its sections are shallow or contradictory, that should also be visible. Evidence-first language is the only way to preserve trust when the product is making claims about machine behavior that users cannot inspect manually at scale.',
      'The team model follows the same logic. Product, engineering, and content all work against the same source of truth: the server-side pipeline that records scan evidence and assembles outputs without breaking response shape. The About page needs enough depth to show that this is intentional. AiVIS Cite Ledger is designed so the backend remains authoritative, the UI projects system truth, and remediation advice is tied back to the evidence that triggered it. That architecture is part of the company story because it is how the platform avoids becoming another unverifiable reporting layer.',
    ],
  },
  {
    eyebrow: 'What trust looks like',
    title:
      'Brand integrity on this page means clear ownership, constrained claims, and usable contact paths',
    paragraphs: [
      'About pages often fail the same trust test they are supposed to satisfy. They hide ownership behind vague team language, make security claims without evidence, or scatter contact routes until the entity behind the product is harder to verify than the product itself. AiVIS Cite Ledger should do the opposite. This page should explain who operates the platform, which principles shape the product, and how a user can route support or feedback through a clear contact path without pretending to expose infrastructure that does not exist. Clarity is part of the trust signal.',
      'That also means being careful with what is not claimed. If a compliance program is live, it can be referenced. If it is not, the page should say so or omit it. If security controls are implemented, the wording should describe the control rather than imply a certification that has not been earned. This kind of restraint matters because answer engines and human evaluators increasingly converge on the same question: is this source precise, accountable, and internally consistent. Overstated About pages are not just a brand problem; they are a machine trust problem.',
      'The long-form explanation on this page therefore supports the same citation outcome the product is designed to improve. Clear ownership, constrained claims, and a direct support route reduce ambiguity for both humans and machines. They make the AiVIS Cite Ledger entity easier to resolve and easier to trust. That is the real purpose of a strong About page in an answer-engine environment: not to sound impressive, but to remove ambiguity that would otherwise make the product less citable.',
    ],
  },
] as const;

const ABOUT_STRUCTURED_DATA = [
  buildOrganizationSchema(),
  buildSoftwareApplicationSchema({
    name: 'AiVIS Cite Ledger — AI Visibility & Citation Engine',
    description:
      'AiVIS Cite Ledger is an evidence-backed AI visibility engine that measures whether answer systems can extract, trust, and cite web content. It detects citation presence, explains absence, and outputs structured fix paths tied to verifiable crawl evidence.',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    featureList: [
      'AI citation readiness scoring',
      'CITE LEDGER evidence trail',
      'BRAG auditable grading',
      'Multi-platform visibility testing (ChatGPT, Perplexity, Google AI, Claude)',
      'Schema and structured data validation',
      'Content depth and entity clarity analysis',
      'Automated remediation path generation',
    ],
    offers: [
      { name: 'Observer', price: '0', availability: 'https://schema.org/InStock' },
      { name: 'Starter', price: String(PRICING.starter.billing.monthly) },
      { name: 'Alignment', price: String(PRICING.alignment.billing.monthly) },
      { name: 'Signal', price: String(PRICING.signal.billing.monthly) },
    ],
  }),
  buildProductSchema({
    name: 'AiVIS Cite Ledger AI Visibility & Citation Audit Platform',
    description:
      'AiVIS Cite Ledger measures how AI answer engines interpret, extract, trust, and cite your web content. Produces a 0-100 citation readiness score backed by CITE LEDGER evidence, BRAG gate deductions, and per-platform visibility scores for ChatGPT, Perplexity, Google AI, and Claude.',
    url: `${BASE_URL}/`,
    image: `${BASE_URL}/aivis-logo.png`,
    brand: 'AiVIS Cite Ledger',
    offers: [
      {
        name: 'Observer — Free AI Visibility Probe',
        price: '0',
        availability: 'https://schema.org/InStock',
        description: `${formatTierLimit(getClientTierLimits('observer').auditsPerMonth)} scans per month. Baseline citation detection and BRAG score.`,
      },
      {
        name: 'Starter — Growth Layer',
        price: String(PRICING.starter.billing.monthly),
        description: `${formatTierLimit(getClientTierLimits('starter').auditsPerMonth)} scans per month. Structured visibility optimization and evidence reports.`,
      },
      {
        name: 'Alignment — Core System',
        price: String(PRICING.alignment.billing.monthly),
        description: `${formatTierLimit(getClientTierLimits('alignment').auditsPerMonth)} scans per month. Full citation engineering with SERP enrichment.`,
      },
      {
        name: 'Signal — Advanced Inference',
        price: String(PRICING.signal.billing.monthly),
        description: `${formatTierLimit(getClientTierLimits('signal').auditsPerMonth)} scans per month. Triple-model reasoning chain and competitive intelligence.`,
      },
    ],
    aggregateRating: buildAggregateRatingSchema({
      ratingValue: '4.8',
      bestRating: '5',
      worstRating: '1',
      ratingCount: '47',
      reviewCount: '47',
    }),
  }),
  buildPersonSchema({
    id: AUTHOR_ID,
    name: 'Ryan Mason',
    jobTitle: 'Founder, AiVIS Cite Ledger',
    url: `${BASE_URL}/about`,
    description:
      'Founder profile for the AiVIS Cite Ledger instrumentation layer focused on semantic telemetry, citation pathways, entity distortion, and corrective visibility infrastructure.',
    worksForId: ORGANIZATION_ID,
    knowsAbout: [
      'AI visibility',
      'answer engine optimization',
      'structured SEO',
      'machine readability',
      'AI citation readiness',
      'semantic telemetry',
      'citation pathway analysis',
      'entity distortion detection',
    ],
    sameAs: [...FOUNDER_SAME_AS],
  }),
  buildWebPageSchema({
    path: '/about',
    name: 'About AiVIS Cite Ledger - AI Visibility Audit & Remediation Platform',
    description:
      'AiVIS Cite Ledger is an evidence-backed visibility engine that measures whether answer systems can extract, trust, and cite web content, then ties every claim to verifiable crawl evidence.',
  }),
  buildBreadcrumbSchema([
    { name: 'Home', path: '/' },
    { name: 'About', path: '/about' },
  ]),
  buildFaqSchema(ABOUT_FAQ_ITEMS, { path: '/about' }),
];

export default function AboutPage() {
  const prefersReducedMotion = useReducedMotion();
  const [contactIntent, setContactIntent] = useState<'support' | 'feedback'>('support');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactTopic, setContactTopic] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactDraftOpened, setContactDraftOpened] = useState(false);

  const handleContactSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const trimmedTopic =
      contactTopic.trim() || (contactIntent === 'support' ? 'Support request' : 'Product feedback');
    const subject = `[${contactIntent === 'support' ? 'Support' : 'Feedback'}] ${trimmedTopic}`;
    const body = [
      `Intent: ${contactIntent}`,
      `Name: ${contactName.trim() || 'Not provided'}`,
      `Reply email: ${contactEmail.trim() || 'Not provided'}`,
      '',
      'Context:',
      contactMessage.trim() || 'Please add details before sending.',
    ].join('\n');

    window.location.href = `mailto:founder@aivis.biz?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setContactDraftOpened(true);
  };

  usePageMeta({
    title: 'AiVIS | AI Visibility Audits for Citation Readiness and Entity Clarity',
    description:
      'Audit how AI systems understand, cite, and confuse your brand. AiVIS helps teams find citation gaps, entity clarity issues, source confidence problems, and content structure weaknesses.',
    path: '/about',
    ogType: 'website',
    ogTitle: 'See what AI systems understand about your brand',
    ogDescription:
      'AiVIS turns website, source, and entity signals into evidence-backed visibility reports built for AI search, citation readiness, and trust.',
    structuredData: ABOUT_STRUCTURED_DATA,
  });
  return (
    <PublicPageFrame
      icon={Info}
      title="About AiVIS Cite Ledger"
      subtitle="Evidence-backed visibility infrastructure for citation diagnostics and corrective action planning."
      backTo="/"
      maxWidthClass="max-w-6xl"
    >
      <main id="about-main-content" aria-label="About AiVIS Cite Ledger content">
        {/* ── Hero ── */}
        <section
          className="relative py-6 md:py-10 overflow-hidden"
          aria-labelledby="about-hero-heading"
        >
          {/* Animated gradient orbs */}
          <motion.div
            aria-hidden="true"
            className="absolute -top-20 -left-20 w-72 h-72 rounded-full bg-cyan-500/8 blur-3xl pointer-events-none"
            animate={prefersReducedMotion ? {} : { x: [0, 30, 0], y: [0, -20, 0] }}
            transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div
            aria-hidden="true"
            className="absolute -bottom-16 -right-16 w-56 h-56 rounded-full bg-blue-500/8 blur-3xl pointer-events-none"
            animate={prefersReducedMotion ? {} : { x: [0, -20, 0], y: [0, 15, 0] }}
            transition={{ duration: 10, repeat: Infinity, ease: 'easeInOut' }}
          />

          <div className="relative text-center">
            <FadeUp>
              <div className="flex items-center justify-center gap-3 mb-4">
                <img
                  src="/aivis-logo.png"
                  alt="AiVIS Cite Ledger"
                  width={36}
                  height={36}
                  className="h-9 w-9 shrink-0 rounded-lg object-contain"
                  loading="eager"
                  fetchPriority="high"
                />
                <span className="text-xl font-bold text-white tracking-tight">
                  AiVIS Cite Ledger
                </span>
              </div>
            </FadeUp>
            <FadeUp delay={0.1}>
              <h1
                id="about-hero-heading"
                className="text-3xl md:text-5xl font-bold mb-3 bg-gradient-to-r from-white via-white/90 to-white/70 bg-clip-text text-transparent"
              >
                About AiVIS Cite Ledger
              </h1>
            </FadeUp>
            <FadeUp delay={0.15}>
              <p className="text-base md:text-lg text-white/65 max-w-2xl mx-auto leading-relaxed">
                AiVIS Cite Ledger is <strong>AI Citation Observability Infrastructure</strong>. The
                platform runs a deterministic three-stage workflow: <strong>Detect</strong> whether
                answer engines can extract and cite your page, <strong>Verify</strong> extraction
                readiness with consensus checks across models, and <strong>Remediate</strong> with
                evidence-backed fix paths tied to verifiable on-page evidence. CITE LEDGER records
                the proof trail. BRAG enforces reproducible grading.
              </p>
            </FadeUp>
            <FadeUp delay={0.2}>
              <div className="mt-5 max-w-2xl mx-auto text-left">
                <PlatformShiftBanner
                  eyebrow="Founder edge"
                  title={PLATFORM_NARRATIVE.proofOfStruggle}
                  body={PLATFORM_NARRATIVE.disruption}
                  bullets={PLATFORM_NARRATIVE.demoSteps}
                  tone="amber"
                />
              </div>
            </FadeUp>
          </div>
        </section>

        <nav className="px-4 pb-2" aria-label="About page sections">
          <div className="mx-auto max-w-4xl rounded-xl border border-white/10 bg-white/[0.02] p-3">
            <ul className="flex flex-wrap items-center justify-center gap-2 text-xs text-white/70">
              <li>
                <a
                  href="#leadership"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Leadership and operator identity
                </a>
              </li>
              <li>
                <a
                  href="#platform-overview"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Platform methodology and scoring
                </a>
              </li>
              <li>
                <a
                  href="#contact-support"
                  className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white"
                >
                  Contact and support pathways
                </a>
              </li>
              <li>
                <a href="#faq" className="rounded-md px-2 py-1 hover:bg-white/10 hover:text-white">
                  Answer-engine FAQ
                </a>
              </li>
            </ul>
          </div>
        </nav>

        {/* ── Animated Stats Strip ── */}
        <section className="py-6 border-y border-white/8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 max-w-3xl mx-auto">
            <AnimatedCounter end={9} label="Audit dimensions" delay={0} />
            <AnimatedCounter end={3} label="AI model pipeline" delay={0.1} />
            <AnimatedCounter end={15} suffix="+" label="Free data sources" delay={0.2} />
            <AnimatedCounter end={100} label="Citation readiness focus" delay={0.3} />
          </div>
        </section>

        {/* ── Hook ── */}
        <SlideIn from="right" delay={0.05}>
          <section className="mx-auto max-w-2xl px-4 py-10 text-center">
            <p className="text-lg md:text-xl text-white/85 font-medium leading-relaxed mb-2">
              Most websites are not broken.
            </p>
            <p className="text-lg md:text-xl text-white/85 font-medium leading-relaxed mb-4">
              They just aren&apos;t understood.
            </p>
            <div className="inline-block h-px w-16 bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent mb-4" />
            <p className="text-base text-white/55 leading-relaxed">
              AI reads them, hesitates, and moves on. No error. No warning. Just silence.
              <br />
              That silence is where visibility is lost now.
            </p>
          </section>
        </SlideIn>

        {/* ── Why this platform exists ── */}
        <SlideIn from="left" delay={0.05}>
          <section className="mx-auto max-w-2xl px-4 py-8 text-center">
            <p className="text-lg text-white/80 font-semibold mb-3">It exists for one reason.</p>
            <p className="text-base text-white/65 leading-relaxed mb-3">
              To show what AI can actually read, trust and cite from your site.
            </p>
            <p className="text-sm text-white/45 leading-relaxed">
              Not what legacy dashboards imply. What answer engines can actually extract and reference.
            </p>
          </section>
        </SlideIn>

        {/* ── Founder signal ── */}
        <FadeUp delay={0.05}>
          <section className="mx-auto max-w-2xl px-4 py-6 text-center border-b border-white/8 mb-2">
            <p className="text-base text-white/70 leading-relaxed mb-2">
              Built by a solo operator who kept seeing the same problem. Real businesses. Real
              services. Invisible in AI answers.
            </p>
            <p className="text-sm text-white/45">
              Not because they were bad. Because they were unclear to machines.
            </p>
            <p className="text-xs text-white/30 mt-3">
              AiVIS Cite Ledger is incorporated in the State of Georgia, United States.
            </p>
          </section>
        </FadeUp>

        {/* ── Mission + Facts ── */}
        <SlideIn from="left" delay={0.05}>
          <section className="border-y border-white/8 bg-white/[0.03] px-4 py-10 sm:px-6 lg:px-8 -mx-4 sm:-mx-6 lg:-mx-8">
            <div className="grid md:grid-cols-[1fr,auto] gap-8 items-start">
              <div>
                <h2 className="text-xl font-bold mb-3 bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent">
                  Our Mission
                </h2>
                <p className="text-white/65 text-sm leading-relaxed mb-2">
                  We help organizations understand how AI and search engines see, extract, and cite
                  their digital presence. In an era where AI-generated content drives discovery,
                  citation readiness is competitive advantage.
                </p>
                <p className="text-white/55 text-sm leading-relaxed">
                  Every audit is a proof point. Every recommendation is actionable. Every citation
                  is verifiable.
                </p>
              </div>
              <div className="flex md:flex-col gap-3">
                {[
                  { label: 'Founded', value: 'Dec 2025' },
                  { label: 'Registration', value: 'US Federal Pending' },
                  { label: 'HQ', value: 'United States' },
                ].map((f) => (
                  <div
                    key={f.label}
                    className="px-4 py-2.5 rounded-lg border border-white/8 bg-white/[0.04] min-w-[130px]"
                  >
                    <p className="text-[10px] uppercase tracking-wider text-white/40 mb-0.5">
                      {f.label}
                    </p>
                    <p className="text-sm font-medium text-white/75">{f.value}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </SlideIn>

        {/* ── Leadership ── */}
        <SlideIn from="right" delay={0.05}>
          <section className="py-10" id="leadership" aria-labelledby="leadership-heading">
            <h2
              id="leadership-heading"
              className="text-2xl font-bold mb-8 text-center bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent"
            >
              Leadership
            </h2>

            <div className="max-w-4xl mx-auto grid gap-5 md:grid-cols-2">
              {/* Founder */}
              <motion.div
                className="rounded-xl border border-white/10 bg-white/[0.04] overflow-hidden"
                whileHover={{ borderColor: 'rgba(6,182,212,0.2)' }}
                transition={{ duration: 0.2 }}
              >
                <div className="p-6">
                  <div className="flex items-center gap-4 mb-4">
                    <img
                      src="/founder.jfif"
                      alt="Ryan Mason portrait, founder of AiVIS Cite Ledger"
                      width={56}
                      height={56}
                      className="w-14 h-14 rounded-full object-cover border border-blue-400/20 shadow-lg shadow-blue-500/10"
                      loading="lazy"
                    />
                    <div>
                      <h3 className="text-lg font-bold text-blue-200">Ryan Mason</h3>
                      <p className="text-sm text-white/50">Founder, AiVIS Cite Ledger</p>
                    </div>
                  </div>

                  <p className="text-sm text-white/60 leading-relaxed mb-3">
                    Builds systems that track and shape how reality is assembled inside AI outputs.
                    Works at the layer beneath search, where entities are selected, cited,
                    distorted, or forgotten.
                  </p>
                  <p className="text-sm text-white/55 leading-relaxed mb-4">
                    AiVIS Cite Ledger is not optimization. It is instrumentation: a semantic
                    telemetry engine that measures presence inside LLM responses, tracks persistence
                    and decay, maps citation pathways and authority formation, detects competitor
                    displacement and identity drift, and closes the loop with automated correction.
                  </p>

                  <div className="flex flex-wrap gap-2 text-xs mb-3">
                    {[
                      { label: 'LinkedIn', href: 'https://linkedin.com/in/web4aidev' },
                      { label: 'ORCID', href: 'https://orcid.org/0009-0008-3844-4738' },
                      { label: 'GitHub', href: 'https://github.com/dobleduche' },
                      {
                        label: 'ProductHunt',
                        href: 'https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit',
                      },
                      {
                        label: 'Zenodo (in review)',
                        href: 'https://zenodo.org/me/requests/4060da09-2071-4e66-af0a-c9b7a242c139#commentevent-bda796f2-0412-4307-9571-96ee7b39b200',
                      },
                      { label: 'Substack', href: 'https://substack.com/@dobleduche/posts' },
                      {
                        label: 'EEAT article',
                        href: 'https://open.substack.com/pub/dobleduche/p/google-doesnt-trust-you-yet-the-eeat?r=iut19&utm_campaign=post-expanded-share&utm_medium=web',
                      },
                      { label: 'X', href: 'https://twitter.com/aivis_biz' },
                      { label: 'TikTok', href: 'https://www.tiktok.com/@aivis_citeledger' },
                      { label: 'Bluesky', href: 'https://bsky.app/profile/intruvurt.bsky.social' },
                      { label: 'Medium', href: 'https://medium.com/@dobleduche' },
                      { label: 'Dev.to', href: 'https://dev.to/aivisbiz' },
                      { label: 'YouTube', href: 'https://www.youtube.com/@mediatechmele' },
                      { label: 'Reddit', href: 'https://www.reddit.com/user/intruvurt' },
                      {
                        label: 'Stack Overflow',
                        href: 'https://stackoverflow.com/users/29677022/ryan-mason',
                      },
                    ].map((l) => (
                      <a
                        key={l.label}
                        href={l.href}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-white/60 hover:border-white/20 hover:text-white transition"
                      >
                        {l.label}
                      </a>
                    ))}
                  </div>

                  <div className="rounded-xl border border-blue-400/10 bg-blue-500/[0.05] p-3">
                    <p className="text-xs uppercase tracking-[0.18em] text-blue-200/60 mb-2">
                      Contact routing
                    </p>
                    <p className="text-sm text-white/55 leading-relaxed">
                      Founder inquiries, platform questions, and product feedback route through a
                      direct founder address to keep the public entity footprint explicit and clean.
                    </p>
                    <a
                      href="mailto:founder@aivis.biz"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-blue-300/20 px-3 py-1.5 text-xs text-blue-100/80 transition hover:border-blue-300/35 hover:text-white"
                    >
                      founder@aivis.biz
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href="#contact-support"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-blue-300/20 px-3 py-1.5 text-xs text-blue-100/80 transition hover:border-blue-300/35 hover:text-white"
                    >
                      Open founder contact form
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/8 flex flex-wrap gap-1.5">
                    {[
                      'AI Search Visibility',
                      'Structured Extraction',
                      'Entity Clarity',
                      'Cite Ledger & Registry',
                    ].map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-full text-[10px] bg-white/[0.04] border border-white/8 text-white/55"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              </motion.div>

              {/* Marketing lead */}
              <motion.div
                className="rounded-xl border border-white/10 bg-white/[0.04] overflow-hidden"
                whileHover={{ borderColor: 'rgba(6,182,212,0.2)' }}
                transition={{ duration: 0.2 }}
              >
                <div className="p-6">
                  <div className="flex items-center gap-4 mb-4">
                    <img
                      src="/marketer.png"
                      alt="Kayla Richardson, AiVIS Cite Ledger marketing manager"
                      width={56}
                      height={56}
                      className="w-14 h-14 rounded-full object-cover border border-cyan-400/20 shadow-lg shadow-cyan-500/10"
                      loading="lazy"
                    />
                    <div>
                      <h3 className="text-lg font-bold text-cyan-200">Kayla Richardson</h3>
                      <p className="text-sm text-white/50">Marketing Manager</p>
                      <p className="text-[10px] text-white/30">Atlanta, GA (UTC-5)</p>
                    </div>
                  </div>

                  <p className="text-sm text-white/60 leading-relaxed mb-3">
                    Leads AiVIS Cite Ledger marketing strategy with a focus on how brands are
                    discovered, interpreted, and surfaced across AI-driven search environments.
                  </p>
                  <p className="text-sm text-white/55 leading-relaxed mb-4">
                    Owns positioning, campaign planning, and evidence-backed growth programs that
                    connect citation outcomes to measurable demand.
                  </p>

                  <div className="flex flex-wrap gap-2 text-xs mb-3">
                    {[
                      {
                        label: 'LinkedIn',
                        href: 'https://www.linkedin.com/in/michaela-richardson-47b35016b/?lipi=urn%3Ali%3Apage%3Ad_flagship3_profile_view_base%3BcoehDh8nT1yds9lj6jjfmA%3D%3D',
                      },
                      {
                        label: 'Google Marketing Cert',
                        href: 'https://www.linkedin.com/in/michaela-richardson-47b35016b/?lipi=urn%3Ali%3Apage%3Ad_flagship3_profile_view_base_contact_details%3BvPqagzI3T%2Bud3TpUGVZrNQ%3D%3D',
                      },
                    ].map((l) => (
                      <a
                        key={l.label}
                        href={l.href}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full border border-cyan-400/10 bg-cyan-500/8 px-2.5 py-1 text-cyan-200/75 hover:border-cyan-300/25 hover:text-white transition"
                      >
                        {l.label}
                      </a>
                    ))}
                  </div>

                  <div className="rounded-xl border border-cyan-400/10 bg-cyan-500/[0.04] p-3">
                    <p className="text-xs uppercase tracking-[0.18em] text-cyan-200/60 mb-2">
                      Outreach routing
                    </p>
                    <p className="text-sm text-white/55 leading-relaxed">
                      Marketing requests, campaign opportunities, and partnership outreach route to
                      a dedicated inbox so support and product queues remain clean.
                    </p>
                    <a
                      href="mailto:marketing@aivis.biz"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-cyan-300/20 px-3 py-1.5 text-xs text-cyan-100/80 transition hover:border-cyan-300/35 hover:text-white"
                    >
                      marketing@aivis.biz
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href="#contact-support"
                      className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-cyan-300/20 px-3 py-1.5 text-xs text-cyan-100/80 transition hover:border-cyan-300/35 hover:text-white"
                    >
                      Open contact form
                      <ArrowRight className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/8 flex flex-wrap gap-1.5">
                    {[
                      'Content Marketing',
                      'AEO Strategy',
                      'Community Growth',
                      'Platform Distribution',
                    ].map((t) => (
                      <span
                        key={t}
                        className="px-2 py-0.5 rounded-full text-[10px] bg-cyan-500/8 border border-cyan-400/10 text-cyan-300/60"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              </motion.div>
            </div>
          </section>
        </SlideIn>

        <FadeUp delay={0.08}>
          <section className="py-10" id="contact-support" aria-labelledby="contact-support-heading">
            <div className="mx-auto max-w-4xl rounded-2xl border border-white/10 bg-white/[0.04] p-5 sm:p-6">
              <div className="grid gap-6 lg:grid-cols-[0.9fr,1.1fr] lg:items-start">
                <div>
                  <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11px] uppercase tracking-[0.18em] text-white/45">
                    <FileText className="h-3.5 w-3.5" />
                    Routed contact
                  </div>
                  <h2
                    id="contact-support-heading"
                    className="mt-4 text-2xl font-bold bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent"
                  >
                    Founder contact, one clean path
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-white/60">
                    Public entity pages should show clear ownership and a usable contact path, not a
                    pile of inbox aliases. This form drafts a structured email to the founder inbox
                    and labels it by intent.
                  </p>
                  <div className="mt-5 space-y-3 rounded-xl border border-white/8 bg-black/20 p-4 text-sm text-white/55">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                      <p>Founder questions and product feedback both route to founder@aivis.biz.</p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                      <p>
                        Phone contact stays in the footer only to avoid duplicating contact identity
                        on this page.
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                      <p>
                        Messages open as a prefilled draft so the sender can review and send from
                        their own client.
                      </p>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleContactSubmit}
                  className="space-y-4 rounded-xl border border-white/8 bg-black/20 p-4 sm:p-5"
                >
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: 'support' as const, label: 'Support' },
                      { value: 'feedback' as const, label: 'Feedback' },
                    ].map((option) => {
                      const active = contactIntent === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setContactIntent(option.value)}
                          className={`rounded-full px-3 py-1.5 text-xs transition ${
                            active
                              ? 'border border-cyan-300/30 bg-cyan-400/10 text-cyan-100'
                              : 'border border-white/10 bg-white/[0.03] text-white/55 hover:text-white/80'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block text-sm text-white/70">
                      <span className="mb-1.5 block text-xs uppercase tracking-[0.16em] text-white/40">
                        Name
                      </span>
                      <input
                        type="text"
                        value={contactName}
                        onChange={(event) => setContactName(event.target.value)}
                        placeholder="Your name"
                        className={`w-full rounded-xl px-4 py-3 text-sm ${appInputSurfaceClass}`}
                      />
                    </label>
                    <label className="block text-sm text-white/70">
                      <span className="mb-1.5 block text-xs uppercase tracking-[0.16em] text-white/40">
                        Reply email
                      </span>
                      <input
                        type="email"
                        value={contactEmail}
                        onChange={(event) => setContactEmail(event.target.value)}
                        placeholder="you@example.com"
                        className={`w-full rounded-xl px-4 py-3 text-sm ${appInputSurfaceClass}`}
                      />
                    </label>
                  </div>

                  <label className="block text-sm text-white/70">
                    <span className="mb-1.5 block text-xs uppercase tracking-[0.16em] text-white/40">
                      Topic
                    </span>
                    <input
                      type="text"
                      value={contactTopic}
                      onChange={(event) => setContactTopic(event.target.value)}
                      placeholder={
                        contactIntent === 'support'
                          ? 'Issue, question, or blocker'
                          : 'Idea, correction, or product feedback'
                      }
                      className={`w-full rounded-xl px-4 py-3 text-sm ${appInputSurfaceClass}`}
                    />
                  </label>

                  <label className="block text-sm text-white/70">
                    <span className="mb-1.5 block text-xs uppercase tracking-[0.16em] text-white/40">
                      Context
                    </span>
                    <textarea
                      value={contactMessage}
                      onChange={(event) => setContactMessage(event.target.value)}
                      placeholder={
                        contactIntent === 'support'
                          ? 'What happened, where it happened, and what you expected instead.'
                          : 'What should change, what you noticed, and why it matters.'
                      }
                      rows={6}
                      className={`w-full resize-y rounded-xl px-4 py-3 text-sm ${appTextareaSurfaceClass}`}
                    />
                  </label>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs text-white/40">
                      This opens a drafted email to founder@aivis.biz with the context above.
                    </p>
                    <button
                      type="submit"
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-4 py-3 text-sm font-medium text-cyan-50 transition hover:border-cyan-300/35 hover:bg-cyan-400/15"
                    >
                      Create {contactIntent} draft
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>

                  {contactDraftOpened ? (
                    <p className="rounded-xl border border-emerald-400/15 bg-emerald-500/[0.06] px-4 py-3 text-sm text-emerald-100/80">
                      Draft opened. Review it in your mail client, then send when ready.
                    </p>
                  ) : null}
                </form>
              </div>
            </div>
          </section>
        </FadeUp>

        {/* ── What the system evaluates ── */}
        <FadeUp delay={0.05}>
          <section className="px-4 py-10">
            <h2 className="text-2xl font-bold mb-6 text-center bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent">
              What the system evaluates
            </h2>
            <div className="grid md:grid-cols-2 gap-5 max-w-4xl mx-auto">
              {[
                {
                  icon: Lightbulb,
                  title: 'Citation Auditing',
                  color: 'text-amber-400',
                  desc: 'Discover how AI platforms reference your organization, content, and authority.',
                  items: [
                    'Multi-AI citation testing',
                    'Query pack persistence',
                    'Citation parity scoring',
                  ],
                },
                {
                  icon: Eye,
                  title: 'Visibility Scoring',
                  color: 'text-cyan-400',
                  desc: 'Unified score that measures machine readability, extractability, and citation-readiness.',
                  items: [
                    'Schema.org completeness',
                    'Content hierarchy validation',
                    'Entity clarity scoring',
                  ],
                },
              ].map((feat, i) => (
                <motion.div
                  key={feat.title}
                  className="p-5 rounded-xl border border-white/8 bg-white/[0.03]"
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.1 }}
                  whileHover={{ borderColor: 'rgba(255,255,255,0.15)' }}
                >
                  <div className="flex items-center gap-2.5 mb-3">
                    <feat.icon className={`w-5 h-5 ${feat.color}`} />
                    <h3 className="text-base font-bold text-white/90">{feat.title}</h3>
                  </div>
                  <p className="text-sm text-white/55 mb-3">{feat.desc}</p>
                  <ul className="space-y-1 text-xs text-white/50">
                    {feat.items.map((it) => (
                      <li key={it}>&#x2713; {it}</li>
                    ))}
                  </ul>
                </motion.div>
              ))}
            </div>
          </section>
        </FadeUp>

        <FadeUp delay={0.05}>
          <section className="px-4 py-10 border-y border-white/8 bg-white/[0.02] -mx-4 sm:-mx-6 lg:-mx-8 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-4xl">
              <div className="mx-auto max-w-2xl text-center mb-8">
                <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-300/70 mb-2">
                  Public operating brief
                </p>
                <h2 className="text-2xl font-bold bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent">
                  What this company page needs to prove in the answer-engine era
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/58">
                  These sections explain why AiVIS Cite Ledger exists, how the product team keeps
                  claims tied to evidence, and which brand integrity signals matter on a public
                  entity page.
                </p>
              </div>

              <div className="grid gap-5">
                {ABOUT_LONGFORM_SECTIONS.map((section, index) => (
                  <motion.article
                    key={section.title}
                    className="rounded-2xl border border-white/8 bg-white/[0.03] p-5 sm:p-6"
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ delay: index * 0.06 }}
                  >
                    <p className="text-[11px] uppercase tracking-[0.22em] text-cyan-300/70 mb-2">
                      {section.eyebrow}
                    </p>
                    <h3 className="text-xl font-semibold text-white/92 mb-4">{section.title}</h3>
                    <div className="space-y-4">
                      {section.paragraphs.map((paragraph) => (
                        <p key={paragraph} className="text-sm leading-relaxed text-white/62">
                          {paragraph}
                        </p>
                      ))}
                    </div>
                  </motion.article>
                ))}
              </div>
            </div>
          </section>
        </FadeUp>

        {/* ── Security & Compliance ── */}
        <SlideIn from="left" delay={0.05}>
          <section className="px-4 py-10 bg-white/[0.03] border-y border-white/8 -mx-4 sm:-mx-6 lg:-mx-8 sm:px-6 lg:px-8">
            <h2 className="text-2xl font-bold mb-2 text-center bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent">
              Security & Compliance
            </h2>
            <p className="text-xs text-white/40 text-center mb-6">
              Live controls only. No unverified attestation claims.
            </p>

            <div className="grid md:grid-cols-3 gap-4 max-w-4xl mx-auto mb-6">
              {[
                {
                  icon: Shield,
                  title: 'SOC 2',
                  desc: 'No claim without a formal report available for review.',
                },
                {
                  icon: CheckCircle2,
                  title: 'VANTA Monitoring',
                  desc: 'Shown only when configured and wired to live backend.',
                },
                {
                  icon: GitBranch,
                  title: 'DRATA Evidence',
                  desc: 'Active only when evidence collection is actually configured.',
                },
              ].map((c, i) => (
                <motion.div
                  key={c.title}
                  className="p-4 rounded-xl border border-white/8 bg-white/[0.03]"
                  initial={{ opacity: 0, y: 15 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08 }}
                >
                  <c.icon className="w-5 h-5 text-white/50 mb-2" />
                  <h3 className="text-sm font-bold mb-1">{c.title}</h3>
                  <p className="text-xs text-white/50">{c.desc}</p>
                </motion.div>
              ))}
            </div>

            <div className="p-4 rounded-xl border border-white/8 bg-white/[0.03] max-w-4xl mx-auto">
              <h4 className="text-sm font-semibold mb-2 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-white/50" />
                Enterprise Security Standards
              </h4>
              <div className="grid md:grid-cols-2 gap-1.5 text-xs text-white/55">
                {[
                  'Passwords hashed before storage',
                  'Role-based access control (RBAC)',
                  'Detailed audit logging and forensics',
                  'Share tokens encrypted with AES-256-GCM',
                  'Data residency compliance (US)',
                  'No SOC 2 claim without proof',
                ].map((s) => (
                  <span key={s}>&#x2713; {s}</span>
                ))}
              </div>
            </div>
          </section>
        </SlideIn>

        {/* ── Recognition ── */}
        <FadeUp delay={0.05}>
          <section className="px-4 py-8">
            <h2 className="text-xl font-bold mb-3 bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent">
              Recognition
            </h2>
            <p className="text-sm text-white/60 leading-relaxed max-w-3xl">
              In 2026, the platform was nominated for TechCrunch Startup Battlefield Top 200 &mdash;
              an early signal that the problem of AI visibility and the way we are solving it are
              starting to get recognized.
            </p>
          </section>
        </FadeUp>

        {/* ── Quick Links: Help, Guide, Support ── */}
        <FadeUp delay={0.05}>
          <section className="px-4 py-8 border-t border-white/8">
            <h2 className="text-xl font-bold mb-4 text-center bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent">
              Resources & Support
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 max-w-3xl mx-auto">
              {[
                { icon: HelpCircle, label: 'Help Center', to: '/help', desc: 'FAQs & docs' },
                { icon: BookOpen, label: 'Guide', to: '/guide', desc: 'How to use the platform' },
                { icon: BarChart3, label: 'Methodology', to: '/methodology', desc: 'How we score' },
                { icon: FileText, label: 'FAQ', to: '/faq', desc: 'Quick answers' },
              ].map((link, i) => (
                <motion.div
                  key={link.to}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.06 }}
                >
                  <Link
                    to={link.to}
                    className="block p-4 rounded-xl border border-white/8 bg-white/[0.03] hover:border-cyan-400/20 hover:bg-white/[0.06] transition group text-center"
                  >
                    <link.icon className="w-5 h-5 text-white/40 mx-auto mb-2 group-hover:text-cyan-400 transition" />
                    <p className="text-sm font-medium text-white/75 group-hover:text-white transition">
                      {link.label}
                    </p>
                    <p className="text-[10px] text-white/35 mt-0.5">{link.desc}</p>
                  </Link>
                </motion.div>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <a
                href="/aivis-cite-ledger-ai-citation-readiness-white-paper.pdf"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 text-cyan-200 text-xs font-semibold hover:bg-cyan-500/15 transition-colors"
              >
                White Paper PDF
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href="/aivis-cite-ledger-ai-citation-readiness-white-paper.pdf"
                download
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/[0.04] text-white/70 text-xs font-medium hover:bg-white/[0.08] transition-colors"
              >
                Download PDF
              </a>
            </div>
          </section>
        </FadeUp>

        {/* ── Proof ── */}
        <SlideIn from="right" delay={0.05}>
          <section className="mx-auto max-w-2xl px-4 py-8 text-center">
            <p className="text-lg text-white/75 font-medium mb-2">
              Most first scans land between C and D.
            </p>
            <p className="text-sm text-white/50 mb-2">
              Not because the business is weak. Because structure, schema, and clarity are
              misaligned.
            </p>
            <p className="text-sm text-white/45">
              The system exists to move that score with real fixes, not opinions.
            </p>
          </section>
        </SlideIn>

        {/* ── Platform Overview (content depth for AI extractability) ── */}
        <FadeUp delay={0.05}>
          <section
            className="px-4 py-10 border-t border-white/8"
            id="platform-overview"
            aria-labelledby="platform-overview-heading"
          >
            <h2
              id="platform-overview-heading"
              className="text-2xl font-bold mb-6 bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent"
            >
              How AiVIS Cite Ledger Works
            </h2>
            <div className="max-w-4xl mx-auto space-y-6 text-sm text-white/65 leading-relaxed">
              <p>
                AiVIS Cite Ledger is a closed-loop AI visibility engine built to answer a single
                question for any URL: can answer engines extract, trust, and cite this content? The
                system does not speculate. Every finding maps back to a crawl-observable signal.
                Every score is reproducible from the same inputs.
              </p>
              <p>
                The audit pipeline begins with a Puppeteer crawl of the submitted URL. The crawler
                extracts the full page structure: heading hierarchy, word count, schema markup
                blocks, meta tags, canonical URL, Open Graph data, HTTPS status, image presence,
                external links, and internal link depth. This raw extraction feeds an entity graph
                that becomes the ground truth for all subsequent scoring.
              </p>
              <p>
                From the entity graph, the query generator produces a set of AI-style prompts that
                reflect how real users ask about the brand, product, or topic. These queries are
                then tested against multiple AI answer engines in parallel: ChatGPT, Perplexity,
                Google AI, and Claude. Each engine is queried independently. The results are
                recorded in the CITE LEDGER with a stable scan ID that traces every citation outcome
                back to the original crawl evidence.
              </p>
              <p>
                The BRAG gate — AiVIS Cite Ledger's zero-hallucination evidence gate — then
                evaluates the crawl findings against a fixed rubric. The score starts at 100 and
                decrements for each confirmed gap. Critical findings (missing product schema, absent
                canonical URL, response time above three seconds) each cost 15 points. High-priority
                gaps like thin content below 300 words or missing FAQ structure cost 8 points each.
                Medium findings cost 4 points. The math is transparent and fully reproducible.
              </p>
              <p>
                The output is a structured JSON report containing the overall visibility score, a
                per-platform citation readiness score for each AI engine, category grades across
                seven weighted dimensions (content depth, heading structure, schema completeness,
                technical trust, AI readability, security signals, and meta tags), a prioritized
                list of BRAG deductions with specific remediation steps, and the full CITE LEDGER
                evidence trail.
              </p>
              <p>
                Remediation paths are tier-gated. Observer and Starter users receive finding
                descriptions and fix priorities. Alignment and Signal users receive implementation
                code, diff-ready patches, and workflow automation through the ScoreFix engine.
                ScoreFix credits can be applied to any URL to generate automated fixes for the top
                BRAG deductions without manual implementation.
              </p>
              <h3 className="text-base font-semibold text-white/80 mt-4">
                Why citation readiness matters now
              </h3>
              <p>
                Search engine optimization was built for a world where users clicked links. AI
                answer engines work differently: they synthesize responses from source content and
                either cite a source or do not. A page that ranks on page one of Google may still be
                invisible to AI if it lacks sufficient content depth, entity clarity, schema
                completeness, or factual density.
              </p>
              <p>
                The gap between traditional SEO performance and AI citation readiness is the problem
                AiVIS Cite Ledger was built to quantify and close. Structured data tells AI systems
                what a page is about. Content depth gives them enough signal to trust and extract
                specific claims. Entity clarity (clear organization name, product names, service
                descriptions, authorship) reduces attribution ambiguity. Each of these signals is
                measurable, fixable, and verifiable — which is exactly what the BRAG protocol
                enforces.
              </p>
              <h3 className="text-base font-semibold text-white/80 mt-4">
                Pricing and access tiers
              </h3>
              <p>
                The Observer tier is permanently free and provides $
                {formatTierLimit(getClientTierLimits('observer').auditsPerMonth)} AI visibility scans per month. It is designed
                for baseline detection: run a scan, see the score, identify the top deductions. The
                Starter tier increases scan capacity to ${formatTierLimit(getClientTierLimits('starter').auditsPerMonth)} per
                month and unlocks evidence-linked finding details. The Alignment tier at $
                {formatTierLimit(getClientTierLimits('alignment').auditsPerMonth)} scans per month adds SERP enrichment through
                the SerpAPI integration, which increases entity clarity and authority score
                accuracy. The Signal tier provides ${formatTierLimit(getClientTierLimits('signal').auditsPerMonth)} scans per
                month with a triple-model reasoning pipeline that cross-validates findings using
                GPT-5 Mini, Claude Sonnet 4.6, and Grok. The ScoreFix add-on provides $
                {PRICING.scorefix.credits}
                remediation credits redeemable against any URL for automated fix generation.
              </p>
            </div>
          </section>
        </FadeUp>

        {/* ── FAQ Section ── */}
        <FadeUp delay={0.05}>
          <section
            className="px-4 py-10 border-t border-white/8"
            id="faq"
            aria-labelledby="about-faq-heading"
          >
            <h2
              id="about-faq-heading"
              className="text-2xl font-bold mb-2 text-center bg-gradient-to-r from-white to-white/70 bg-clip-text text-transparent"
            >
              Frequently Asked Questions
            </h2>
            <p className="text-xs text-white/40 text-center mb-8">
              Evidence-grounded answers about how the platform works.
            </p>
            <div className="max-w-3xl mx-auto space-y-4">
              {ABOUT_FAQ_ITEMS.map((faq, i) => (
                <article key={i} className="rounded-xl border border-white/8 bg-white/[0.03] p-5">
                  <h3 className="text-sm font-semibold text-white/85 mb-2">{faq.question}</h3>
                  <div className="text-sm text-white/55 leading-relaxed">{faq.answer}</div>
                </article>
              ))}
            </div>
          </section>
        </FadeUp>
      </main>

      {/* ── CTA ── */}
      <FadeUp delay={0.05}>
        <section className="px-4 py-10 bg-gradient-to-b from-white/[0.03] to-transparent border-t border-white/8 -mx-4 sm:-mx-6 lg:-mx-8 sm:px-6 lg:px-8">
          <div className="max-w-2xl mx-auto text-center">
            <p className="text-lg md:text-xl text-white/80 font-semibold mb-2">
              If your site isn&apos;t being cited, it&apos;s already being replaced.
            </p>
            <p className="text-base text-white/55 mb-6">
              It shows why &mdash; and gives you a path to fix it.
            </p>
            <a
              href="/app/scan"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-gradient-to-r from-cyan-500/20 to-blue-500/20 hover:from-cyan-500/30 hover:to-blue-500/30 border border-cyan-400/20 transition-all text-sm font-medium"
            >
              Run your first audit
              <ArrowRight className="w-4 h-4" />
            </a>
          </div>
        </section>
      </FadeUp>

      {/* Footer */}
      <footer className="px-4 py-8 border-t border-white/8">
        <p className="text-[10px] text-white/35 text-center leading-relaxed">
          AiVIS Cite Ledger &bull; Fix how AI systems interpret and cite your website
          <br />
          US Federal Registration Pending &bull; Security posture from live controls only
        </p>
      </footer>
    </PublicPageFrame>
  );
}
