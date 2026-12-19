import { useState, useEffect, useRef, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { generateHomepageMeta } from '../homepage/index.js';
import { useAuthStore } from '../stores/authStore.js';
import { landingSchema } from '../seo/schemaRegistry.js';
import EntityDisambiguation from '../components/seo/EntityDisambiguation.js';
import { PRICING as CANONICAL_PRICING, type CanonicalTier } from '@aivis/shared-types';
import { BRAND_LOCKUP_ALT, BRAND_LOCKUP_WEBP } from '../lib/brandAssets.js';

const LANDING_BRAND_IMAGES = {
  // Real free scan of aivis.biz, 18 Dec 2026 (public report /audits/81ec7f31-...).
  mockup: '/images/brand/aivis-biz-free-scan-2026-12-18.webp',
  explain: '/images/brand/explain-results.webp',
  aesthetic: '/images/brand/cite-ledger-aesthetic.webp',
};

/* ─────────────────────────────────────────────
   DATA
───────────────────────────────────────────── */
const DIM_DATA = [
  {
    name: 'Retrieval Authority',
    score: 'B',
    pct: 68,
    color: 'var(--signal)',
    bg: 'rgba(0,230,184,0.14)',
  },
  {
    name: 'Semantic Compression',
    score: 'D',
    pct: 22,
    color: '#ef4444',
    bg: 'rgba(239,68,68,0.14)',
  },
  {
    name: 'Citation Reliability',
    score: 'C',
    pct: 51,
    color: '#f59e0b',
    bg: 'rgba(245,158,11,0.14)',
  },
  {
    name: 'Entity & Heading Signals',
    score: 'A',
    pct: 88,
    color: '#10b981',
    bg: 'rgba(16,185,129,0.14)',
  },
  { name: 'Answer Stability', score: 'C', pct: 48, color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
  {
    name: 'Interpretation Drift',
    score: 'D',
    pct: 18,
    color: '#ef4444',
    bg: 'rgba(239,68,68,0.14)',
  },
  {
    name: 'Substitution Risk',
    score: 'B',
    pct: 72,
    color: 'var(--signal)',
    bg: 'rgba(0,230,184,0.14)',
  },
];

const CIRC = 2 * Math.PI * 33; // ≈207
function sampleScore() {
  // Weighted random: biased toward "needs work" range so the demo looks actionable
  const pool = [34, 38, 41, 44, 47, 49, 51, 53, 54, 56, 58, 61, 63, 66, 69, 72, 74, 77];
  return pool[Math.floor(Math.random() * pool.length)];
}
function scoreReadiness(n: number): {
  label: string;
  color: string;
  critical: number;
  high: number;
} {
  if (n >= 80) return { label: 'Low Risk', color: '#10b981', critical: 0, high: 2 };
  if (n >= 65) return { label: 'Moderate Risk', color: '#10b981', critical: 1, high: 3 };
  if (n >= 50) return { label: 'Elevated Risk', color: '#f59e0b', critical: 2, high: 5 };
  if (n >= 35) return { label: 'High Risk', color: '#f97316', critical: 3, high: 6 };
  return { label: 'Extraction Failure', color: '#ef4444', critical: 5, high: 7 };
}

type DimGrade = 'A' | 'B' | 'C' | 'D';
const gradeColor: Record<DimGrade, string> = {
  A: '#10b981',
  B: 'var(--signal)',
  C: '#f59e0b',
  D: '#ef4444',
};

import {
  CANONICAL_DIMENSIONS,
  CANONICAL_WEIGHTS,
  CANONICAL_DIMENSION_LABELS,
} from '@aivis/shared-types';

const DIMS: Array<{
  color: string;
  icon: string;
  wt: string;
  name: string;
  desc: string;
  bar: number;
  beta?: boolean;
}> = CANONICAL_DIMENSIONS.map((dim, index) => {
  const colors = [
    'var(--signal)',
    '#8b5cf6',
    '#10b981',
    '#f59e0b',
    '#3b82f6',
    '#f43f5e',
    '#ef4444',
    '#14b8a6',
    '#06b6d4',
    '#7c3aed',
  ];
  const icons = ['📡', '🧬', '📊', '🏷️', '🔁', '📉', '⚔️', '🗺️', '🛡️', '🧾'];
  const weights = [
    'Critical diagnostic',
    'Critical diagnostic',
    'Primary diagnostic',
    'Primary diagnostic',
    'Core diagnostic',
    'Core diagnostic',
    'Core diagnostic',
    'Supporting diagnostic',
    'Supporting diagnostic',
    'Supporting diagnostic',
  ];
  const descriptions = {
    schema_structured_data:
      'Completeness and correctness of schema.org and JSON-LD blocks that make entity attributes machine-readable. Rich, consistent structured data increases the chance an LLM will surface and attribute facts to your entity.',
    entity_heading_signals:
      'Stability and unambiguity of your entity in AI-structured representations. If models cannot reliably resolve your entity name to a unique, consistent identity, extraction is unpredictable—and so is attribution.',
    authority_eeat:
      'Measures whether LLM systems treat your entity as a credible, citable source at all. Low retrieval authority means AI answers bypass your content regardless of its quality—the entity is not in the candidate set.',
    meta_tags_open_graph:
      'Title tag, meta description, Open Graph tags, and canonical consistency. These are the fields AI systems use to attribute and contextualize pages before reading the full body.',
    content_depth:
      'Does the page provide enough specific, verifiable claims for a model to extract something useful? Thin pages, promotional copy with no factual claims, and pages that restate the same idea multiple times all score poorly here.',
    crawlability_bot_access:
      'Can answer engines reliably access, govern, and classify the page? This covers robots.txt, sitemap consistency, llms.txt, canonical access, and machine-readable delivery paths.',
    renderability_page_speed:
      'Can the content be extracted structurally? This measures semantic HTML quality, heading hierarchy, paragraph granularity, page load time, LCP, and image alt coverage.',
    citation_signal_quality:
      'Meta description length, meta/OG description consistency, TL;DR positioned near top, answer blocks with clear attribution anchors.',
    indexability_link_graph:
      'Canonical URL set, internal links present, external links to authoritative sources, XML sitemap accessibility.',
    security_trust_signals:
      'HTTPS integrity, trust-page coverage, author or organization attribution, and other site-reliability signals that reduce citation risk.',
  };

  return {
    color: colors[index],
    icon: icons[index],
    wt: weights[index],
    name: CANONICAL_DIMENSION_LABELS[dim],
    desc: descriptions[dim as keyof typeof descriptions],
    bar: 100 - index * 5,
  };
});

const BRAG = [
  {
    char: 'B',
    word: 'Based',
    desc: 'Every finding is derived from real, crawl-observable evidence from your live page in this run. Nothing is assumed. Nothing is synthesized from training data. We extracted it, you can verify it.',
  },
  {
    char: 'R',
    word: 'Retrieval',
    desc: 'The audit focuses entirely on citation readiness—the specific signals that determine whether an AI model includes your content in its generated answer. Not traditional search ranking. Not "brandability." On higher paid plans, real queries are sent to Perplexity, ChatGPT, Gemini, and Claude to check actual model output. Starter and free audits measure structural readiness: the on-page signals that predict citation.',
  },
  {
    char: 'A',
    word: 'Auditable',
    desc: 'Every finding includes a traceable evidence ID. Open it, and you see the exact schema block, heading, meta tag, or content section that triggered the finding. You can verify it yourself, right now. No waiting for support, no guessing.',
  },
  {
    char: 'G',
    word: 'Grading',
    desc: "Findings are graded A–D by citation impact. A = doesn't block citation. D = actively suppresses it. Fix the D's first. They're the loudest silence.",
  },
];

const EVIDENCE = [
  {
    id: 'BRAG-SC-001',
    finding: 'Organization schema present—legalName, @id, and sameAs populated and anchored',
    grade: 'A' as DimGrade,
  },
  {
    id: 'BRAG-CD-007',
    finding:
      'Answer-first content block detected—methodology, score dimensions, and remediation outputs are stated in crawlable page text',
    grade: 'A' as DimGrade,
  },
  {
    id: 'BRAG-HS-003',
    finding:
      'Single H1 with H2/H3 hierarchy detected—page outline maps product definition, evidence model, methodology, pricing, and FAQ sections',
    grade: 'A' as DimGrade,
  },
  {
    id: 'BRAG-AR-002',
    finding:
      'llms.txt discovery file published, AI retrieval workflows receive canonical methodology, pricing, guide, and interface links',
    grade: 'A' as DimGrade,
  },
  {
    id: 'BRAG-MT-004',
    finding: 'Canonical tag present and self-referencing correctly, no ambiguity for attribution',
    grade: 'A' as DimGrade,
  },
  {
    id: 'BRAG-TT-011',
    finding: 'HTTPS enforced, HSTS header confirmed, security & trust signals baseline passes',
    grade: 'B' as DimGrade,
  },
];

const FAQS = [
  {
    q: 'What exactly does AiVIS diagnose?',
    a: 'AiVIS runs an interpretation diagnostic across multiple failure families (see Interpretation Ledger). Each family gets its own grade and evidence trail — hash-locked citations, query patterns, timestamps, and model versions. The output is an interpretation failure map, not a single composite score.',
  },
  {
    q: 'How is this different from Semrush, Ahrefs, or traditional SEO tools?',
    a: 'SEO tools optimize for keyword ranking in blue-link search. AiVIS diagnoses LLM extraction failure — the specific failure classes that cause AI answer engines to misinterpret, misattribute, or substitute your entity. A page can rank #1 on Google and be completely invisible or mischaracterized by AI answer synthesis. These are separate infrastructure problems.',
  },
  {
    q: 'What is BRAG and why does the evidence layer matter?',
    a: 'BRAG (Based-Retrieval-Auditable-Grading) ties every diagnostic finding to a real, verifiable element — each carrying a unique evidence ID you can open and verify immediately. The evidence record is immutable: hash-locked to the specific crawl state when the failure was detected. This is the core moat: a provable paper trail of interpretation failure (and post-remediation improvement) that no generated report can replicate.',
  },
  {
    q: 'What happens when a failure class is detected?',
    a: 'Remediation is deployed as a precision operation targeting the specific failure class — not a generic fix pack. Persistent Semantic Compression or Entity Signal failures trigger structured semantic repair. The remediation is tracked in the evidence ledger so you can prove the intervention and measure its effect on subsequent diagnostic runs.',
  },
  {
    q: 'My site ranks #1 for my target keyword. Why would AI still get my entity wrong?',
    a: 'Ranking signals and LLM extraction signals are orthogonal. AI models use different criteria: entity disambiguation, semantic compressibility, cross-query consistency, and model-family consensus. A page that ranks #1 can still fail Semantic Compression (the model paraphrases your claim incorrectly) or Substitution Risk (a competitor gets cited for queries that should resolve to you). AiVIS makes these failures observable and addressable.',
  },
];

const PRICING_CARDS: Array<{
  name: string;
  price: string;
  period: string;
  featured: boolean;
  desc: string;
  feats: string[];
  misses: string[];
  cta: string;
  plan: CanonicalTier;
  ghost: boolean;
}> = [
  {
    name: 'Observer',
    price: String(CANONICAL_PRICING.observer.billing.monthly),
    period: '/mo',
    featured: false,
    desc: 'Get the full interpretation diagnostic with zero friction. No card, no signup wall. See exactly which failure classes affect your entity.',
    feats: [
      `${CANONICAL_PRICING.observer.limits.scans} diagnostics per month`,
      `All diagnostic family grades`,
      'Extraction Risk Index',
      'Public share links',
    ],
    misses: ['Evidence IDs', 'Competitor analysis', 'Prioritized fix packs'],
    cta: 'Start Free, No Card',
    plan: 'observer',
    ghost: true,
  },
  {
    name: 'Starter',
    price: String(CANONICAL_PRICING.starter.billing.monthly),
    period: '/mo',
    featured: false,
    desc: 'For founders and solo teams who need the evidence trail behind the diagnostic. Full evidence IDs, failure-class detail, remediation tracking over time.',
    feats: [
      `${CANONICAL_PRICING.starter.limits.scans} audits per month`,
      'Full evidence IDs',
      'Priority-ranked findings',
      'Fix recommendations',
    ],
    misses: ['Multi-model validation', 'GitHub PR generation'],
    cta: 'Get Starter',
    plan: 'starter',
    ghost: true,
  },
  {
    name: 'Alignment',
    price: String(CANONICAL_PRICING.alignment.billing.monthly),
    period: '/mo',
    featured: true,
    desc: 'For teams tracking interpretation failure over time. Multi-entity diagnostics, competitor substitution analysis, and historical drift tracking across model families.',
    feats: [
      `${CANONICAL_PRICING.alignment.limits.scans} audits per month`,
      'Full evidence IDs',
      'Competitor retrieval analysis',
      'Historical score tracking',
      'Priority fix packs',
    ],
    misses: ['Triple-Check consensus'],
    cta: 'Start Free Trial',
    plan: 'alignment',
    ghost: false,
  },
  {
    name: 'Signal',
    price: String(CANONICAL_PRICING.signal.billing.monthly),
    period: '/mo',
    featured: false,
    desc: 'For agencies that need multi-model consensus and measured extraction evidence. Triple-Check runs live LLM probes across model families — real queries, real output, model-version-stamped evidence records.',
    feats: [
      `${CANONICAL_PRICING.signal.limits.scans} audits per month`,
      'Full Triple-Check (3 models)',
      'Multi-model consensus',
      'White-label reports',
      'API access',
    ],
    misses: ['GitHub PR generation'],
    cta: 'Get Signal',
    plan: 'signal',
    ghost: true,
  },
  {
    name: 'Score Fix',
    price: String(CANONICAL_PRICING.scorefix.billing.monthly),
    period: ' one-time',
    featured: false,
    desc: 'Precision semantic remediation for specific failure classes. Deep diagnostic on your entity, root-cause failure mapping, and targeted semantic repairs deployed as GitHub PRs.',
    feats: [
      'Single-URL deep audit',
      'Full Triple-Check pipeline',
      `${CANONICAL_PRICING.scorefix.credits} repair credits`,
      'Evidence-linked GitHub PRs',
      'Batch remediation workflows',
      'Post-merge score re-check',
    ],
    misses: [],
    cta: 'Get Score Fix',
    plan: 'scorefix',
    ghost: true,
  },
];

/* ─────────────────────────────────────────────
   COMPONENT
───────────────────────────────────────────── */
export default function Landing() {
  const location = useLocation();
  const navigate = useNavigate();
  const token = useAuthStore((s) => s.token);
  const isSignedIn = useAuthStore((s) => s.isAuthenticated || !!s.token || !!s.user);
  const logout = useAuthStore((s) => s.logout);
  const [siteUrl, setSiteUrl] = useState('');
  const [ctaUrl, setCtaUrl] = useState('');
  const [navOpen, setNavOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [scoreNum, setScoreNum] = useState(0);
  const [ringOffset, setRingOffset] = useState(CIRC);
  const [barWidths, setBarWidths] = useState<number[]>(DIM_DATA.map(() => 0));
  const [dimAnim, setDimAnim] = useState<boolean[]>(DIMS.map(() => false));
  const [fiVis, setFiVis] = useState<Record<string, boolean>>({});
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const scoreStarted = useRef(false);
  const scoreTarget = useRef(sampleScore());
  const readiness = scoreReadiness(scoreTarget.current);

  const pricingCtaHref = (plan: CanonicalTier) => {
    if (plan === 'observer') {
      // Free tier: authed → full scanner; anonymous → public first audit (no wall).
      return token ? '/app/scan' : '/scan';
    }

    const pricingIntent = `/pricing?tier=${encodeURIComponent(plan)}&confirm=1`;
    return token
      ? pricingIntent
      : `/auth?mode=signup&redirect=${encodeURIComponent(pricingIntent)}`;
  };

  const homepageMeta = generateHomepageMeta();

  usePageMeta({
    title: homepageMeta.title,
    fullTitle: homepageMeta.title,
    description: homepageMeta.description,
    path: location.pathname === '/landing' ? '/landing' : '/',
    structuredData: landingSchema,
  });

  /* nav scroll */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* mobile menu: close on click outside, Escape key, or nav-link click */
  useEffect(() => {
    if (!navOpen) return;

    const onPointerDown = (e: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setNavOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNavOpen(false);
        // Return focus to the toggle button for keyboard users
        const toggle = navRef.current?.querySelector<HTMLButtonElement>('.pg-menu-btn');
        toggle?.focus();
      }
    };
    const onLinkClick = (e: Event) => {
      const target = e.target as HTMLElement;
      if (target.closest('.pg-nav-links a')) {
        setNavOpen(false);
      }
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onLinkClick);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('click', onLinkClick);
    };
  }, [navOpen]);

  /* score animation, trigger once after mount */
  useEffect(() => {
    if (scoreStarted.current) return;
    scoreStarted.current = true;
    const dur = 1700;
    const t0 = performance.now();
    function step(now: number) {
      const p = Math.min((now - t0) / dur, 1);
      const e = 1 - Math.pow(1 - p, 3);
      setScoreNum(Math.round(e * scoreTarget.current));
      setRingOffset(CIRC - CIRC * ((e * scoreTarget.current) / 100));
      if (p < 1) requestAnimationFrame(step);
    }
    const raf = setTimeout(() => requestAnimationFrame(step), 900);
    const bars = setTimeout(() => setBarWidths(DIM_DATA.map((d) => d.pct)), 1250);
    return () => {
      clearTimeout(raf);
      clearTimeout(bars);
    };
  }, []);

  /* intersection observer for .fi fade-in elements */
  useEffect(() => {
    const targets = document.querySelectorAll<HTMLElement>('[data-fi]');
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const id = (e.target as HTMLElement).dataset.fi!;
            setFiVis((prev) => ({ ...prev, [id]: true }));
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -36px 0px' }
    );
    targets.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  /* intersection observer for dimension card bars */
  useEffect(() => {
    const cards = document.querySelectorAll<HTMLElement>('[data-dim-card]');
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            const i = parseInt((e.target as HTMLElement).dataset.dimCard!, 10);
            setDimAnim((prev) => {
              const n = [...prev];
              n[i] = true;
              return n;
            });
            io.unobserve(e.target);
          }
        });
      },
      { threshold: 0.2 }
    );
    cards.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!carouselRef.current) return;
    const count = DIMS.filter((d) => !d.beta).length;
    if (carouselIndex < 0 || carouselIndex >= count) return;
    const slide = carouselRef.current.querySelector<HTMLElement>(
      `[data-dim-slide="${carouselIndex}"]`
    );
    if (!slide) return;
    carouselRef.current.scrollTo({ left: slide.offsetLeft, behavior: 'smooth' });
  }, [carouselIndex]);

  useEffect(() => {
    if (carouselPaused) return;
    const interval = window.setInterval(() => {
      setCarouselIndex((current) => {
        const count = DIMS.filter((d) => !d.beta).length;
        return current + 1 >= count ? 0 : current + 1;
      });
    }, 6000);
    return () => window.clearInterval(interval);
  }, [carouselPaused]);

  const fi = (id: string) => ({
    'data-fi': id,
    style: {
      opacity: fiVis[id] ? 1 : 0,
      transform: fiVis[id] ? 'none' : 'translateY(22px)',
      transition: 'opacity .6s ease, transform .6s ease',
    } as React.CSSProperties,
  });

  const toAnalyzeUrl = (rawUrl: string, source: 'hero' | 'cta') => {
    const url = rawUrl.trim();
    const isAuthed = typeof token === 'string' && token.trim().length > 0;

    const params = new URLSearchParams();
    if (url) {
      const normalized = url.startsWith('http') ? url : `https://${url}`;
      params.set('url', normalized);
      params.set('autostart', '1');
      params.set('source', source);
    }

    // Authenticated users go straight to the full in-app scanner. Anonymous
    // visitors get their promised first audit with NO signup wall via the public
    // /scan page (one free audit, then prompted to create a free account).
    const scanTarget = `/app/scan${params.toString() ? `?${params.toString()}` : ''}`;
    const guestTarget = `/scan${params.toString() ? `?${params.toString()}` : ''}`;
    navigate(isAuthed ? scanTarget : guestTarget);
  };

  const handleHeroSubmit = (e: FormEvent) => {
    e.preventDefault();
    toAnalyzeUrl(siteUrl, 'hero');
  };

  const handleCtaSubmit = (e: FormEvent) => {
    e.preventDefault();
    toAnalyzeUrl(ctaUrl, 'cta');
  };

  /* ───── CSS ───── */
  const css = `
    :root{
      --bg:#07080a;--surface:#14161a;--surface-2:#1a1d22;--surface-3:#1f262d;
      --border:rgba(255,255,255,0.12);--border-cyan:rgba(0,230,184,0.28);
      --cyan:#00e6b8;--cyan-light:#22d3ee;--cyan-dim:rgba(0,230,184,0.12);
      --amber:#f59e0b;--amber-dim:rgba(245,158,11,0.12);
      --emerald:#10b981;--emerald-dim:rgba(16,185,129,0.12);
      --red:#ef4444;--red-dim:rgba(239,68,68,0.12);
      --violet:#8b5cf6;--rose:#f43f5e;--blue:#3b82f6;--teal:#14b8a6;
      --text:#ffffff;--text-muted:#d0d0d0;--text-dim:#9e9e9e;
      --fd:'Syne Variable',sans-serif;--fm:'JetBrains Mono',monospace;--fb:'DM Sans',sans-serif;
      --r:12px;--r-sm:8px;--r-lg:16px;--r-xl:24px;--nav-h:84px;
    }
    .pg{background:var(--bg);color:var(--text);font-family:var(--fb);min-height:100vh;overflow-x:hidden}
    .pg *{box-sizing:border-box;margin:0;padding:0}
    .pg a{color:inherit;text-decoration:none}

    /* NAV */
    .pg-nav{position:fixed;top:0;left:0;right:0;z-index:100;height:var(--nav-h);display:flex;align-items:center;padding:0 clamp(16px,4vw,48px);transition:background .3s,border-bottom .3s}
    .pg-nav.scrolled{background:rgba(5,7,15,.9);backdrop-filter:blur(18px);border-bottom:1px solid var(--border)}
    .pg-nav-inner{width:100%;max-width:1200px;margin:0 auto;display:flex;align-items:center;gap:28px}
    .pg-logo{display:flex;align-items:center;gap:9px;flex-shrink:0}
    .pg-logo-img{height:68px;width:auto;display:block;object-fit:contain;object-position:left center}
    .pg-nav-links{display:flex;align-items:center;gap:22px;margin-left:auto}
    .pg-nav-link{font-size:13px;font-weight:500;color:var(--text-muted);transition:color .2s}
    .pg-nav-link:hover{color:var(--text)}
    .pg-nav-login{font-weight:600;color:var(--cyan)}
    .pg-nav-login:hover{color:var(--cyan-light)}
    button.pg-nav-link{background:none;border:0;padding:0;font-family:inherit;cursor:pointer}
    .pg-nav-cta{display:inline-flex;align-items:center;gap:6px;padding:8px 17px;border-radius:var(--r-sm);background:var(--cyan);color:#05070f;font-family:var(--fd);font-size:12.5px;font-weight:700;transition:background .2s,transform .15s,box-shadow .2s}
    .pg-nav-cta:hover{background:var(--cyan-light);transform:translateY(-1px);box-shadow:0 0 20px rgba(0,230,184,.4)}
    .pg-menu-btn{display:none;background:rgba(255,255,255,.92);border:1px solid rgba(255,255,255,.2);border-radius:6px;padding:6px 8px;color:#0a0c12;cursor:pointer;margin-left:auto}
    @media(max-width:768px){
      .pg-nav-links{display:none}
      .pg-nav-links.open{display:flex;flex-direction:column;position:fixed;top:var(--nav-h);left:0;right:0;background:rgba(5,7,15,.97);backdrop-filter:blur(20px);border-bottom:1px solid var(--border);padding:20px 24px;gap:16px;align-items:flex-start;z-index:99}
      .pg-menu-btn{display:flex}
    }

    /* SECTION */
    .pg-sec{padding:clamp(72px,9vw,128px) clamp(16px,4vw,48px)}
    .pg-con{max-width:1200px;margin:0 auto}

    /* COMMON */
    .pg-tag{display:inline-flex;align-items:center;gap:7px;font-family:var(--fm);font-size:10.5px;font-weight:500;letter-spacing:.1em;text-transform:uppercase;color:var(--cyan);padding:4px 11px;border:1px solid rgba(0,230,184,.22);border-radius:100px;background:var(--cyan-dim);margin-bottom:18px}
    .pg-tag::before{content:'';width:5px;height:5px;border-radius:50%;background:var(--cyan);flex-shrink:0}
    .pg-h2{font-family:var(--fd);font-size:clamp(28px,4vw,44px);font-weight:800;line-height:1.08;letter-spacing:-.028em;margin-bottom:14px}
    .pg-h2 .ac{color:var(--cyan)}
    .pg-entity-note{margin-top:22px;padding:14px 18px;border:1px solid var(--border);border-radius:var(--r);background:var(--surface);max-width:760px}
    .pg-entity-note-h{font-family:var(--fd);font-size:15px;font-weight:700;margin-bottom:6px;color:var(--text)}
    .pg-entity-note-p{font-size:13.5px;line-height:1.7;color:var(--text-muted)}
    .pg-sub{font-size:clamp(14px,1.5vw,16px);color:var(--text-muted);line-height:1.72;max-width:600px}
    .pg-sub a{color:var(--cyan);font-weight:500}
    .pg-sub a:hover{text-decoration:underline}

    /* BUTTONS */
    .btn-p{display:inline-flex;align-items:center;gap:8px;padding:13px 26px;background:var(--cyan);color:#05070f;font-family:var(--fd);font-size:14.5px;font-weight:700;border-radius:var(--r);border:none;cursor:pointer;transition:background .2s,transform .15s,box-shadow .2s;text-decoration:none;position:relative;overflow:hidden}
    .btn-p::after{content:'';position:absolute;inset:0;background:linear-gradient(135deg,rgba(255,255,255,.12),transparent);pointer-events:none}
    .btn-p:hover{background:var(--cyan-light);transform:translateY(-2px);box-shadow:0 8px 28px rgba(0,230,184,.4)}
    .btn-g{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 22px;background:#f4f7f8;color:#0a0c12!important;border:1px solid rgba(255,255,255,.95);border-radius:10px;font-weight:650;transition:background .18s ease,border-color .18s ease,color .18s ease,transform .18s ease,box-shadow .18s ease}.btn-g:hover{background:#fff;color:#05070f!important;border-color:#fff;box-shadow:0 8px 22px rgba(0,0,0,.18);transform:translateY(-1px)}.btn-g:active{transform:translateY(0);box-shadow:none}.btn-g:focus-visible{outline:3px solid #22d3ee;outline-offset:3px}.btn-g:disabled,.btn-g[aria-disabled="true"]{background:rgba(255,255,255,.45);color:rgba(10,12,18,.5)!important;cursor:not-allowed;box-shadow:none;transform:none}

    /* SOURCE PILL */
    .src{display:inline-flex;align-items:center;gap:5px;font-family:var(--fm);font-size:9.5px;color:var(--text-dim);border:1px solid var(--border);border-radius:100px;padding:3px 9px;background:var(--surface-2);transition:color .2s,border-color .2s;text-decoration:none}
    .src:hover{color:var(--cyan);border-color:var(--border-cyan)}

    /* HERO */
    .pg-hero{position:relative;min-height:100vh;display:flex;align-items:center;padding:calc(var(--nav-h) + 56px) clamp(16px,4vw,48px) clamp(56px,8vw,96px);overflow:hidden}
    .hero-bg{position:absolute;inset:0;pointer-events:none}
    .hero-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(0,230,184,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(0,230,184,.035) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at 50% 0%,black 25%,transparent 78%);-webkit-mask-image:radial-gradient(ellipse at 50% 0%,black 25%,transparent 78%)}
    .hero-glow-t{position:absolute;top:-220px;left:50%;transform:translateX(-50%);width:900px;height:700px;background:radial-gradient(ellipse at center,rgba(0,230,184,.1) 0%,transparent 68%);filter:blur(50px)}
    .hero-glow-br{position:absolute;bottom:-80px;right:-150px;width:600px;height:500px;background:radial-gradient(ellipse at center,rgba(245,158,11,.055) 0%,transparent 70%);filter:blur(60px)}
    .hero-inner{position:relative;z-index:2;max-width:1200px;margin:0 auto;width:100%;display:grid;grid-template-columns:1fr 1fr;gap:clamp(40px,6vw,80px);align-items:center}
    @media(max-width:900px){.hero-inner{grid-template-columns:1fr}.hero-visual{display:none!important}}
    .hero-badge{display:inline-flex;align-items:center;gap:7px;font-family:var(--fm);font-size:10.5px;font-weight:500;letter-spacing:.09em;text-transform:uppercase;color:var(--amber);background:rgba(245,158,11,.07);border:1px solid rgba(245,158,11,.18);border-radius:100px;padding:4px 12px;margin-bottom:22px;animation:slideUp .6s ease both}
    .hero-badge-dot{width:5px;height:5px;border-radius:50%;background:var(--amber);animation:pulse-a 2s ease infinite;flex-shrink:0}
    .pg-h1{font-family:var(--fd);font-size:clamp(36px,5vw,64px);font-weight:800;line-height:1.04;letter-spacing:-.032em;color:var(--text);margin-bottom:22px;animation:slideUp .6s .08s ease both}
    .pg-h1 .ac-cyan{color:var(--cyan)}
.pg-h1 .pg-h1-sub{display:block;font-size:.46em;line-height:1.3;letter-spacing:-.01em;font-weight:700;margin:12px 0;overflow-wrap:normal}
    .pg-h1 .ubar{position:relative;display:inline}
    .pg-h1 .ubar::after{content:'';position:absolute;bottom:3px;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--cyan),var(--amber));border-radius:2px;animation:barReveal .55s .9s ease both;transform:scaleX(0);transform-origin:left}
    .hero-sub{font-size:clamp(15px,1.8vw,18px);line-height:1.68;color:var(--text-muted);max-width:500px;margin-bottom:34px;animation:slideUp .6s .16s ease both}
    .hero-sub strong{color:var(--text);font-weight:600}
    .hero-actions{display:flex;flex-wrap:wrap;gap:11px;margin-bottom:44px;animation:slideUp .6s .24s ease both}
    .hero-url-input{flex:1 1 220px;min-width:0;padding:12px 16px;background:rgba(255,255,255,0.055);border:1px solid rgba(0,230,184,0.28);border-radius:var(--r);color:var(--text);font-size:14px;font-family:var(--fm);outline:none;transition:border-color .2s,background .2s}
    .hero-url-input::placeholder{color:var(--text-dim)}
    .hero-url-input:focus{border-color:rgba(0,230,184,.6);background:rgba(255,255,255,0.08)}
    @media(max-width:540px){
      .hero-actions{flex-direction:column;gap:10px}
      .hero-url-input{flex:none;width:100%;font-size:16px;padding:14px 16px}
      .hero-actions .btn-p{width:100%;justify-content:center;font-size:15px;padding:14px 20px}
      .hero-actions .btn-g{width:100%;justify-content:center;font-size:14px;padding:12px 20px}
    }
    .hero-chips{display:flex;flex-wrap:wrap;gap:7px;align-items:center;animation:slideUp .6s .32s ease both}
    .e-chip{font-family:var(--fm);font-size:9.5px;font-weight:500;padding:3px 9px;border-radius:4px;border:1px solid var(--border);color:var(--text-muted);background:var(--surface)}
    .hero-note{font-size:11.5px;color:var(--text-dim);margin-left:4px}

    /* AUDIT CARD */
    .hero-visual{animation:slideUp .8s .3s ease both}
    .ac{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-xl);overflow:hidden;box-shadow:0 40px 80px rgba(0,0,0,.45),0 0 0 1px rgba(0,230,184,.07)}
    .ac-hd{padding:14px 18px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:11px}
    .ac-dots{display:flex;gap:5px}
    .ac-dot{width:10px;height:10px;border-radius:50%}
    .ac-url-bar{flex:1;background:var(--surface-2);border:1px solid var(--border);border-radius:5px;padding:4px 11px;font-family:var(--fm);font-size:10px;color:var(--text-dim)}
    .ac-body{padding:22px}
    .ac-score-row{display:flex;align-items:center;gap:18px;margin-bottom:20px}
    .ac-ring-wrap{position:relative;width:76px;height:76px;flex-shrink:0}
    .ac-ring-wrap svg{transform:rotate(-90deg)}
    .ac-num{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:var(--fm);font-size:21px;font-weight:600;color:var(--text)}
    .ac-lbl{font-family:var(--fm);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--cyan);margin-bottom:3px}
    .ac-grade-line{font-family:var(--fd);font-size:12px;font-weight:600;color:var(--text-muted)}
    .ac-note-line{font-family:var(--fm);font-size:10px;color:var(--text-dim);margin-top:3px}
    .ac-dim-row{display:grid;grid-template-columns:1fr auto;align-items:center;gap:7px;margin-bottom:9px}
    .ac-dim-row:last-child{margin-bottom:0}
    .ac-dim-bar-wrap{grid-column:1/-1;height:2px;background:rgba(255,255,255,.05);border-radius:1px;overflow:hidden;margin-top:1px}
    .ac-dim-bar{height:100%;border-radius:1px;transition:width 1.3s ease}

    .cust-grid{display:grid;grid-template-columns:1fr 1.1fr;gap:clamp(22px,4vw,42px);align-items:center;margin-top:34px}
    .cust-panel{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-xl);overflow:hidden;box-shadow:0 30px 60px rgba(0,0,0,.28)}
    .cust-top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--border);background:linear-gradient(180deg,rgba(255,255,255,.03),rgba(255,255,255,0))}
    .cust-title{font-family:var(--fd);font-size:16px;font-weight:700;color:var(--text)}
    .cust-kicker{font-family:var(--fm);font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:var(--amber)}
    .cust-body{display:grid;grid-template-columns:1.15fr .85fr;gap:14px;padding:18px}
    .cust-shot{border:1px solid rgba(255,255,255,.1);border-radius:14px;overflow:hidden;background:rgba(10,16,24,.82);margin-bottom:12px}
    .cust-shot img{display:block;width:100%;height:auto}
    .cust-card{border:1px solid var(--border);border-radius:14px;background:var(--surface-2);padding:14px}
    .cust-site{font-family:var(--fm);font-size:11px;color:var(--text-dim);margin-bottom:8px}
    .cust-head{font-family:var(--fd);font-size:18px;font-weight:800;line-height:1.1;margin-bottom:8px}
    .cust-copy{font-size:12px;line-height:1.65;color:var(--text-muted)}
    .cust-metric-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px}
    .cust-metric{border:1px solid rgba(255,255,255,.06);border-radius:12px;padding:10px;background:rgba(255,255,255,.02)}
    .cust-metric-label{font-family:var(--fm);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim);margin-bottom:5px}
    .cust-metric-value{font-family:var(--fd);font-size:22px;font-weight:800;color:var(--text)}
    .cust-list{display:grid;gap:8px}
    .cust-list-row{display:grid;grid-template-columns:auto 1fr;gap:9px;align-items:start;padding:9px 10px;border-radius:12px;background:rgba(255,255,255,.03);border:1px solid rgba(255,255,255,.06)}
    .cust-list-badge{font-family:var(--fm);font-size:9px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#f59e0b;background:rgba(245,158,11,.12);padding:2px 6px;border-radius:999px}
    .cust-list-copy{font-size:11.5px;line-height:1.5;color:var(--text-muted)}
    .cust-strip{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
    .cust-strip-card{border:1px solid rgba(255,255,255,.08);border-radius:10px;overflow:hidden;background:rgba(255,255,255,.02)}
    .cust-strip-card img{display:block;width:100%;height:88px;object-fit:cover}
    .cust-strip-label{display:block;padding:7px 8px;font-family:var(--fm);font-size:9px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-dim)}
    .cust-caption{margin-top:12px;font-size:11px;line-height:1.6;color:var(--text-dim)}
    @media(max-width:900px){.cust-grid{grid-template-columns:1fr}.cust-body{grid-template-columns:1fr}}
    .ac-dim-name{font-family:var(--fm);font-size:9.5px;color:var(--text-muted)}
    .ac-dim-score{font-family:var(--fm);font-size:9.5px;font-weight:600}

    /* PROBLEM */
    .prob-sec{background:var(--surface);border-top:1px solid var(--border);border-bottom:1px solid var(--border)}
    .prob-grid{display:grid;grid-template-columns:1fr 1fr;gap:clamp(40px,6vw,80px);align-items:start}
    @media(max-width:768px){.prob-grid{grid-template-columns:1fr}}
    .prob-h2{font-family:var(--fd);font-size:clamp(26px,3.8vw,42px);font-weight:800;line-height:1.1;letter-spacing:-.028em;margin-bottom:18px}
    .prob-h2 .ac{color:var(--cyan)}
    .prob-p{font-size:14.5px;line-height:1.78;color:var(--text-muted);margin-bottom:18px}
    .prob-p strong{color:var(--text)}
    .stat-grid{display:grid;grid-template-columns:1fr 1fr;gap:11px}
    .stat-card{background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r);padding:18px;transition:border-color .2s,transform .2s}
    .stat-card:hover{border-color:rgba(0,230,184,.2);transform:translateY(-1px)}
    .stat-num{font-family:var(--fm);font-size:30px;font-weight:600;margin-bottom:5px;line-height:1}
    .stat-lbl{font-size:12px;color:var(--text-muted);line-height:1.55}
    .cs{display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r);padding:14px 18px;margin-top:24px}
    .cs-lbl{font-family:var(--fm);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--text-dim);flex-shrink:0}
    .cs-tags{display:flex;flex-wrap:wrap;gap:6px;flex:1}
    .cs-t{font-family:var(--fm);font-size:10.5px;padding:3px 9px;border-radius:100px;border:1px solid}
    .cs-on{border-color:rgba(0,230,184,.3);color:var(--cyan);background:var(--cyan-dim)}
    .cs-off{border-color:var(--border);color:var(--text-dim);text-decoration:none;cursor:pointer}
    .cs-off:hover{border-color:rgba(0,230,184,.3);color:var(--cyan)}
    .cs-cta{font-family:var(--fd);font-size:12px;font-weight:700;color:var(--cyan);white-space:nowrap;flex-shrink:0;text-decoration:none}
    .cs-cta:hover{text-decoration:underline}

    /* DIMENSIONS */
    .dims-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:11px;margin-top:44px}
    .dim-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);padding:22px;position:relative;overflow:hidden;transition:border-color .3s,transform .2s,box-shadow .3s}
    .dim-card::before{content:'';position:absolute;top:0;left:0;right:0;height:2px;border-radius:2px 2px 0 0}
    .dim-card:hover{transform:translateY(-2px);box-shadow:0 16px 40px rgba(0,0,0,.22)}
    .dim-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:10px}
    .dim-icon{width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:15px;flex-shrink:0}
    .dim-wt{font-family:var(--fm);font-size:10px;font-weight:600;color:var(--text-dim)}
    .dim-name{font-family:var(--fd);font-size:14.5px;font-weight:700;color:var(--text);margin-bottom:7px}
    .dim-desc{font-size:12.5px;line-height:1.62;color:var(--text-muted)}
    .dim-bar{height:2px;background:rgba(255,255,255,.05);border-radius:1px;margin-top:14px;overflow:hidden}
    .dim-bar-fill{height:100%;border-radius:1px;transform:scaleX(0);transform-origin:left;transition:transform 1s ease}
    .dim-anim .dim-bar-fill{transform:scaleX(1)}

    .dims-carousel-wrap{position:relative;margin-top:44px}
    .dims-carousel{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;gap:11px;padding-bottom:8px;scroll-behavior:smooth;-webkit-overflow-scrolling:touch}
    .dims-carousel::-webkit-scrollbar{display:none}
    .dims-carousel > article{scroll-snap-align:center;flex:0 0 min(320px,100%);max-width:360px}
    .dims-carousel-nav{display:flex;justify-content:center;gap:8px;margin-top:18px}
    .dims-carousel-dot{width:10px;height:10px;border-radius:999px;border:1px solid rgba(255,255,255,.22);background:transparent;cursor:pointer;transition:transform .2s,background .2s}
    .dims-carousel-dot.active{background:var(--cyan);transform:scale(1.05);border-color:var(--cyan)}
    .dims-carousel-dot:hover{background:rgba(0,230,184,.35)}

    @media(max-width:900px){
      .dims-carousel > article{flex:0 0 90%;max-width:90%}
    }

    /* HOW IT WORKS */
    .hiw-sec{background:var(--surface);border-top:1px solid var(--border);border-bottom:1px solid var(--border)}
    .hiw-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:1px;background:var(--border);border:1px solid var(--border);border-radius:var(--r-lg);overflow:hidden;margin-top:44px}
    .hiw-step{background:var(--surface);padding:30px 26px;transition:background .2s}
    .hiw-step:hover{background:var(--surface-2)}
    .hiw-num{font-family:var(--fm);font-size:10px;font-weight:600;color:var(--cyan);letter-spacing:.1em;margin-bottom:14px}
    .hiw-ico{font-size:22px;margin-bottom:11px}
    .hiw-title{font-family:var(--fd);font-size:15px;font-weight:700;color:var(--text);margin-bottom:9px}
    .hiw-desc{font-size:12.5px;line-height:1.65;color:var(--text-muted)}

    /* BRAG */
    .brag-grid{display:grid;grid-template-columns:1fr 1fr;gap:clamp(36px,5vw,72px);align-items:start;margin-top:44px}
    @media(max-width:768px){.brag-grid{grid-template-columns:1fr}}
    .brag-list{display:grid;gap:9px}
    .brag-row{display:flex;gap:13px;align-items:flex-start;padding:15px;background:var(--surface);border:1px solid var(--border);border-radius:var(--r);transition:border-color .2s}
    .brag-row:hover{border-color:var(--border-cyan)}
    .brag-char{font-family:var(--fm);font-size:19px;font-weight:600;color:var(--cyan);width:24px;flex-shrink:0;line-height:1;padding-top:2px}
    .brag-word{font-family:var(--fd);font-size:12.5px;font-weight:700;color:var(--text);margin-bottom:2px}
    .brag-desc{font-size:11.5px;color:var(--text-muted);line-height:1.55}
    .ev-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);overflow:hidden}
    .ev-head{padding:11px 15px;background:var(--surface-2);border-bottom:1px solid var(--border);display:flex;align-items:center;gap:7px}
    .ev-head-title{font-family:var(--fm);font-size:10px;color:var(--text-dim);letter-spacing:.06em}
    .ev-body{padding:14px;display:grid;gap:7px}
    .ev-row{display:grid;grid-template-columns:auto 1fr auto;gap:9px;align-items:start;padding:11px;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-sm)}
    .ev-id{font-family:var(--fm);font-size:9px;font-weight:600;color:var(--cyan);background:var(--cyan-dim);padding:2px 6px;border-radius:3px;white-space:nowrap;letter-spacing:.05em}
    .ev-finding{font-size:11px;color:var(--text-muted);line-height:1.5}
    .ev-grade{font-family:var(--fm);font-size:9.5px;font-weight:700;padding:2px 7px;border-radius:3px}
    .gA{background:rgba(16,185,129,.14);color:#10b981}.gB{background:rgba(0,230,184,.14);color:var(--signal)}.gC{background:rgba(245,158,11,.14);color:#f59e0b}.gD{background:rgba(239,68,68,.14);color:#ef4444}

    /* TRIPLE CHECK */
    .triple-sec{background:var(--surface);border-top:1px solid var(--border);border-bottom:1px solid var(--border)}
    .triple-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:11px;margin-top:44px}
    @media(max-width:700px){.triple-grid{grid-template-columns:1fr}}
    .triple-card{background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-lg);padding:26px 22px;text-align:center;transition:border-color .2s,transform .2s}
    .triple-card:hover{border-color:var(--border-cyan);transform:translateY(-2px)}
    .triple-num{font-family:var(--fm);font-size:34px;font-weight:600;color:var(--cyan);margin-bottom:3px}
    .triple-stage{font-family:var(--fm);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--text-dim);margin-bottom:11px}
    .triple-title{font-family:var(--fd);font-size:14.5px;font-weight:700;color:var(--text);margin-bottom:9px}
    .triple-desc{font-size:12.5px;line-height:1.65;color:var(--text-muted)}
    .triple-note{margin-top:28px;padding:14px 18px;background:rgba(0,230,184,.05);border:1px solid rgba(0,230,184,.13);border-radius:var(--r);font-size:13px;color:var(--text-muted);text-align:center}
    .triple-note a{color:var(--cyan);font-weight:600}
    .triple-note a:hover{text-decoration:underline}

    /* PRICING */
    .pricing-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:11px;margin-top:44px}
    @media(max-width:640px){.pricing-grid{grid-template-columns:1fr;max-width:380px;margin-left:auto;margin-right:auto}}
    .pc{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);padding:26px 20px;display:flex;flex-direction:column;position:relative;transition:border-color .2s,transform .2s,box-shadow .2s}
    .pc:hover{border-color:rgba(0,230,184,.2);transform:translateY(-3px);box-shadow:0 20px 48px rgba(0,0,0,.25)}
    .pc-feat{background:linear-gradient(180deg,rgba(0,230,184,.055) 0%,var(--surface) 55%);border-color:rgba(0,230,184,.38);box-shadow:0 0 0 1px rgba(0,230,184,.14),0 20px 48px rgba(0,0,0,.2)}
    .p-badge{position:absolute;top:-10px;left:50%;transform:translateX(-50%);background:var(--cyan);color:#05070f;font-family:var(--fm);font-size:8.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;padding:2px 11px;border-radius:100px;white-space:nowrap}
    .p-name{font-family:var(--fm);font-size:10px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--text-muted);margin-bottom:10px}
    .p-price{display:flex;align-items:baseline;gap:2px;margin-bottom:3px}
    .p-curr{font-family:var(--fd);font-size:15px;color:var(--text-muted)}
    .p-num{font-family:var(--fd);font-size:34px;font-weight:800;color:var(--text);letter-spacing:-.02em}
    .p-period{font-size:11px;color:var(--text-muted)}
    .p-desc{font-size:11.5px;color:var(--text-muted);line-height:1.6;margin-bottom:18px;padding-bottom:18px;border-bottom:1px solid var(--border)}
    .p-feats{list-style:none;display:grid;gap:8px;margin-bottom:22px;flex:1}
    .p-feat{display:flex;align-items:flex-start;gap:7px;font-size:11.5px;color:var(--text-muted);line-height:1.5}
    .p-feat::before{content:'✓';color:var(--emerald);font-weight:700;font-size:10px;flex-shrink:0;margin-top:1px}
    .p-miss::before{content:',';color:var(--text-dim)}
    .p-cta{display:block;width:100%;padding:10px 14px;border-radius:var(--r-sm);font-family:var(--fd);font-size:12.5px;font-weight:700;text-align:center;cursor:pointer;border:1px solid;text-decoration:none;transition:all .2s}
    .p-cta-p{background:var(--cyan);color:#05070f;border-color:var(--cyan)}.p-cta-p:hover{background:var(--cyan-light);border-color:var(--cyan-light);box-shadow:0 4px 18px rgba(0,230,184,.3)}
    .p-cta-g{background:transparent;border-color:rgba(255,255,255,.4);color:rgba(255,255,255,.9)}.p-cta-g:hover{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.6);color:#ffffff}
    .p-trial-note{margin-top:8px;text-align:center;font-family:var(--fm);font-size:10px;color:var(--text-dim);letter-spacing:.01em}
    /* WHO IT'S FOR, big, obvious audience typography */
    .aud-sec{padding:clamp(48px,8vw,104px) clamp(16px,4vw,48px);text-align:center;border-top:1px solid var(--border)}
    .aud-kicker{font-family:var(--fm);font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:var(--cyan);margin-bottom:20px}
    .aud-h2{font-family:var(--fd);font-weight:800;font-size:clamp(30px,5.6vw,68px);line-height:1.04;letter-spacing:-.02em;color:var(--text);max-width:1120px;margin:0 auto}
    .aud-h2 .ac{color:var(--cyan)}
    .aud-tags{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:880px;margin:30px auto 0}
    .aud-tag{font-family:var(--fm);font-size:12px;font-weight:600;color:var(--text-muted);border:1px solid var(--border);border-radius:100px;padding:7px 15px;transition:color .2s,border-color .2s}
    .aud-tag:hover{color:var(--cyan);border-color:var(--border-cyan)}
    .aud-sub{margin:28px auto 0;max-width:640px;font-size:14.5px;line-height:1.7;color:var(--text-dim)}

    /* FAQ */
    .faq-list{max-width:740px;margin:44px auto 0;display:grid;gap:7px}
    .faq-item{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);overflow:hidden;transition:border-color .2s}
    .faq-item.open{border-color:rgba(0,230,184,.18)}
    .faq-q{width:100%;display:flex;align-items:center;justify-content:space-between;gap:14px;padding:18px 22px;background:none;border:none;cursor:pointer;text-align:left;color:var(--text);font-family:var(--fd);font-size:14.5px;font-weight:600;transition:color .2s}
    .faq-q:hover{color:var(--cyan)}
    .faq-ico{width:18px;height:18px;flex-shrink:0;color:var(--text-dim);transition:transform .3s,color .2s}
    .faq-item.open .faq-ico{transform:rotate(45deg);color:var(--cyan)}
    .faq-ans{max-height:0;overflow:hidden;transition:max-height .4s ease}
    .faq-item.open .faq-ans{max-height:600px}
    .faq-ans-inner{padding:0 22px 18px;font-size:13.5px;line-height:1.78;color:var(--text-muted);border-top:1px solid var(--border);padding-top:15px}
    .faq-ans-inner a{color:var(--cyan);font-weight:500}
    .faq-ans-inner a:hover{text-decoration:underline}

    /* CTA */
    .cta-sec{background:var(--surface);border-top:1px solid var(--border)}
    .cta-inner{max-width:660px;margin:0 auto;text-align:center}
    .cta-tag{display:inline-flex;margin-left:auto;margin-right:auto;justify-content:center}
    .cta-h2{font-family:var(--fd);font-size:clamp(30px,5vw,52px);font-weight:800;letter-spacing:-.028em;line-height:1.08;margin-bottom:18px}
    .cta-h2 .ac{color:var(--cyan)}
    .cta-sub{font-size:15.5px;color:var(--text-muted);line-height:1.68;margin-bottom:32px}
    .cta-form{display:flex;gap:0;border:1px solid var(--border-cyan);border-radius:var(--r);overflow:hidden;max-width:500px;margin:0 auto 11px;background:var(--surface-2);box-shadow:0 0 0 4px rgba(0,230,184,.07)}
    .cta-input{flex:1;min-width:0;background:transparent;border:none;outline:none;padding:13px 15px;font-family:var(--fm);font-size:12.5px;color:var(--text)}
    .cta-input::placeholder{color:var(--text-dim)}
    .cta-submit{padding:13px 20px;background:var(--cyan);color:#05070f;font-family:var(--fd);font-size:12.5px;font-weight:700;border:none;cursor:pointer;transition:background .2s,transform .15s,box-shadow .2s;white-space:nowrap;flex-shrink:0}
    .cta-submit:hover{background:var(--cyan-light);transform:translateY(-1px);box-shadow:0 0 20px rgba(0,230,184,.4)}
    .cta-submit:active{transform:translateY(0)}
    @media(max-width:540px){
      .cta-form{flex-direction:column;border-radius:var(--r);overflow:visible;background:transparent;border:none;box-shadow:none;gap:10px}
      .cta-input{border:1px solid var(--border-cyan);border-radius:var(--r);background:var(--surface-2);padding:14px 16px;font-size:16px;width:100%;box-sizing:border-box}
      .cta-submit{border-radius:var(--r);padding:15px 20px;font-size:15px;width:100%;box-sizing:border-box}
    }
    .cta-note{font-family:var(--fm);font-size:10.5px;color:var(--text-dim)}

    /* Subtle, themed tooltip, fade + rise on hover/focus. Applied via [data-tip].
       Positioned BELOW the trigger to avoid screen-edge cutoff on mobile/desktop. */
    [data-tip]{position:relative}
    [data-tip]::after{content:attr(data-tip);position:absolute;top:calc(100% + 9px);left:50%;transform:translateX(-50%) translateY(-4px);background:#0b1220;color:#e6f6ff;border:1px solid rgba(0,230,184,.35);padding:5px 9px;border-radius:7px;font-family:var(--fm);font-size:10.5px;font-weight:600;white-space:nowrap;letter-spacing:.02em;opacity:0;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.45);transition:opacity .18s ease,transform .18s ease;z-index:60}
    [data-tip]::before{content:'';position:absolute;top:calc(100% + 4px);left:50%;transform:translateX(-50%) translateY(-4px);border:5px solid transparent;border-bottom-color:rgba(0,230,184,.45);opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;z-index:60}
    [data-tip]:hover::after,[data-tip]:focus-visible::after,[data-tip]:hover::before,[data-tip]:focus-visible::before{opacity:1;transform:translateX(-50%) translateY(0)}
    @media(prefers-reduced-motion:reduce){[data-tip]::after,[data-tip]::before,.cta-submit{transition:opacity .12s ease}}
    /* Mobile: prevent tooltip cutoff at viewport edges */
    @media(max-width:540px){
      [data-tip]::after,[data-tip]::before{white-space:nowrap;max-width:calc(100vw - 32px);overflow:hidden;text-overflow:ellipsis}
    }

    /* FOOTER */
    .pg-footer{padding:clamp(40px,6vw,64px) clamp(16px,4vw,48px) clamp(22px,4vw,36px);border-top:1px solid var(--border)}
    .footer-grid{max-width:1200px;margin:0 auto;display:grid;grid-template-columns:1.4fr repeat(4,1fr);gap:36px}
    @media(max-width:900px){.footer-grid{grid-template-columns:1fr 1fr}}
    @media(max-width:500px){.footer-grid{grid-template-columns:1fr}}
    .f-brand-logo{display:flex;align-items:center;gap:8px;margin-bottom:11px;text-decoration:none}
    .f-brand-img{width:26px;height:26px;border-radius:6px}
    .f-brand-name{font-family:var(--fd);font-size:13.5px;font-weight:700;color:var(--text)}
    .f-brand-desc{font-size:11.5px;color:var(--text-muted);line-height:1.68;margin-bottom:14px;max-width:220px}
    .f-social{display:flex;gap:7px}
    .f-sl{width:29px;height:29px;border-radius:6px;border:1px solid var(--border);background:var(--surface);display:flex;align-items:center;justify-content:center;font-size:11.5px;color:var(--text-muted);transition:color .2s,border-color .2s;text-decoration:none}
    .f-sl:hover{color:var(--cyan);border-color:var(--border-cyan)}
    .f-col-title{font-family:var(--fm);font-size:9.5px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:var(--text-muted);margin-bottom:14px}
    .f-links{list-style:none;display:grid;gap:9px}
    .f-link{font-size:12.5px;color:var(--text-muted);transition:color .2s;text-decoration:none;display:block}
    .f-link:hover{color:var(--cyan)}
    .footer-bottom{max-width:1200px;margin:28px auto 0;padding-top:18px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
    .f-copy{font-family:var(--fm);font-size:10.5px;color:var(--text-muted)}
    .f-legal{display:flex;gap:14px}
    .f-legal-link{font-family:var(--fm);font-size:10.5px;color:var(--text-muted);transition:color .2s;text-decoration:none}
    .f-legal-link:hover{color:var(--cyan)}

    /* UTILS */
    .tc{text-align:center}
    .mt-6{margin-top:6px}.mt-12{margin-top:12px}.mt-20{margin-top:20px}
    .mt-28{margin-top:28px}.mt-32{margin-top:32px}.mt-44{margin-top:44px}

    /* ANIMATIONS */
    @keyframes slideUp{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
    @keyframes pulse-a{0%,100%{opacity:1}50%{opacity:.4}}
    @keyframes barReveal{to{transform:scaleX(1)}}
  `;

  /* ───── RENDER ───── */
  return (
    <div className="pg">
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {/* ── NAV ── */}
      <nav
        ref={navRef}
        className={`pg-nav${scrolled ? ' scrolled' : ''}`}
        aria-label="Main navigation"
      >
        <div className="pg-nav-inner">
          <Link to="/" className="pg-logo" aria-label="AiVIS Cite Ledger | aivis.biz - homepage">
            <img
              src={BRAND_LOCKUP_WEBP}
              alt={BRAND_LOCKUP_ALT}
              className="pg-logo-img"
              width={336}
              height={68}
              fetchPriority="high"
              decoding="async"
            />
          </Link>

          <div className={`pg-nav-links${navOpen ? ' open' : ''}`} id="pg-nav-links">
            <Link to="/methodology" className="pg-nav-link">
              Methodology
            </Link>
            <Link to="/guide" className="pg-nav-link">
              Guide
            </Link>
            <Link to="/pricing" className="pg-nav-link">
              Pricing
            </Link>
            <Link to="/compare" className="pg-nav-link">
              Compare
            </Link>
            <Link to="/blog" className="pg-nav-link">
              Blog
            </Link>
            <Link to="/faq" className="pg-nav-link">
              FAQ
            </Link>
            <Link to="/api-docs" className="pg-nav-link">
              API
            </Link>
            <Link
              to={
                isSignedIn
                  ? '/dashboard/scans/new'
                  : '/auth?mode=signup&redirect=%2Fdashboard%2Fscans%2Fnew'
              }
              className="pg-nav-cta"
              data-tip="Free · 60 seconds · no credit card"
            >
              Run Free Audit
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                <path
                  d="M2 5.5h7M6.5 3l2.5 2.5L6.5 8"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
            {isSignedIn ? (
              <>
                <Link to="/app/home" className="pg-nav-link">
                  Dashboard
                </Link>
                <button
                  type="button"
                  className="pg-nav-link pg-nav-login"
                  onClick={() => {
                    setNavOpen(false);
                    logout();
                    navigate('/', { replace: true });
                  }}
                >
                  Log out
                </button>
              </>
            ) : (
              <Link to="/auth?mode=signin" className="pg-nav-link pg-nav-login">
                Log in
              </Link>
            )}
          </div>

          <button
            className="pg-menu-btn"
            aria-label="Toggle navigation"
            aria-expanded={navOpen}
            onClick={() => setNavOpen((v) => !v)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M2 4h12M2 8h12M2 12h12"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </nav>
      {/* ── HERO ── */}
      <header className="pg-hero" id="hero">
        <div className="hero-bg" aria-hidden="true">
          <div className="hero-grid" />
          <div className="hero-glow-t" />
          <div className="hero-glow-br" />
        </div>

        <div className="hero-inner">
          {/* Left: copy */}
          <div>
            <div className="hero-badge">
              <span className="hero-badge-dot" aria-hidden="true" />
              Measure · Explain · Fix · Verify · Track · Benchmark
            </div>

            {/* TL;DR summary block, short, answer-first summary for AI/snippet extraction */}
            <div
              className="tldr"
              role="region"
              aria-label="TL;DR summary"
              style={{ marginBottom: 12 }}
            >
              <p style={{ fontSize: 16, color: '#e6f6ff', lineHeight: 1.4, maxWidth: 720 }}>
                TL;DR: AiVIS Cite Ledger is an AI search citation readiness workflow tool, not an
                SEO checker or generic reporting tool. It measures LLM visibility, explains why your
                score is what it is, prioritizes the fixes that help you get cited and attributed,
                verifies the outcome and tracks your brand&apos;s progress against competitors over
                time.
              </p>
            </div>

            <h1 className="pg-h1">
              Measure AI Answers.{' '}
              <span className="pg-h1-sub">
                Understand why AI ignores your site. Fix the evidence-backed issues, then monitor
                whether visibility improves.
              </span>{' '}
              <span className="ac-cyan ubar">Verify it worked.</span>
            </h1>

            <form
              className="hero-actions"
              onSubmit={handleHeroSubmit}
              style={{ display: 'flex', flexWrap: 'wrap', gap: 11, marginBottom: 44 }}
            >
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="hero-url-input"
                placeholder="yoursite.com"
                aria-label="Your website URL"
                value={siteUrl}
                onChange={(e) => setSiteUrl(e.target.value)}
              />
              <button
                type="submit"
                className="btn-p"
                data-tip="Enter or Paste Site URL · full interpretation diagnostic in ~60s"
                title="Run interpretation diagnostic — full interpretation and citation failure points in ~60s"
              >
                Scan Website
                <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                  <path
                    d="M2.5 6.5h8M7.5 4l3 2.5L7.5 9"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <Link to="/methodology" className="btn-g">
                Explore deterministic detection methodology
              </Link>
            </form>

            <div className="hero-chips">
              {['ChatGPT', 'Perplexity', 'Claude', 'Google Gemini'].map((e) => (
                <span key={e} className="e-chip">
                  {e}
                </span>
              ))}
              <span className="hero-note">
                · Free monthly audits · No Credit-card · Less than ~60 seconds
              </span>
              <span className="hero-note2">
                · Upgrade tier to access deeper multi-site crawls, automated monitoring and
                competitor benchmarking
              </span>
            </div>

            <div style={{ marginTop: 18, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <Link to="/api-docs" className="src">
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                  <rect
                    x="1"
                    y="1"
                    width="8"
                    height="8"
                    rx="1.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    fill="none"
                  />
                  <path
                    d="M3 5h4M3 3.5h2M3 6.5h3"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinecap="round"
                  />
                </svg>
                API Docs
              </Link>
              <a
                href="https://api.aivis.biz/api/v1/openapi.json"
                target="_blank"
                rel="noopener noreferrer"
                className="src"
              >
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                  <path
                    d="M2.5 7.5l5-5M5.5 2.5H7.5V4.5"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                openapi.json
              </a>
            </div>
          </div>

          {/* Right: animated audit card */}
          <div className="hero-visual" aria-hidden="true">
            <div className="ac">
              <div className="ac-hd">
                <div className="ac-dots">
                  <div className="ac-dot" style={{ background: '#ef4444', opacity: 0.6 }} />
                  <div className="ac-dot" style={{ background: '#f59e0b', opacity: 0.6 }} />
                  <div className="ac-dot" style={{ background: '#10b981', opacity: 0.6 }} />
                </div>
                <div className="ac-url-bar">Sample result · yoursite.com – Interpretation Checks</div>
              </div>
              <div className="ac-body">
                <div className="ac-score-row">
                  <div className="ac-ring-wrap">
                    <svg viewBox="0 0 76 76" width="76" height="76">
                      <circle
                        style={{ fill: 'none', stroke: 'rgba(255,255,255,0.06)', strokeWidth: 5 }}
                        cx="38"
                        cy="38"
                        r="33"
                      />
                      <circle
                        style={{
                          fill: 'none',
                          stroke: '#f59e0b',
                          strokeWidth: 5,
                          strokeLinecap: 'round',
                          strokeDasharray: CIRC,
                          strokeDashoffset: ringOffset,
                          transition: 'stroke-dashoffset 1.6s cubic-bezier(.4,0,.2,1)',
                        }}
                        cx="38"
                        cy="38"
                        r="33"
                      />
                    </svg>
                    <div className="ac-num">{scoreNum}</div>
                  </div>
                  <div>
                    <div className="ac-lbl">Content Extraction Difficulty Index</div>
                    <div className="ac-grade-line">
                      Risk: <span style={{ color: readiness.color }}>{readiness.label}</span>
                    </div>
                    <div className="ac-note-line">
                      {readiness.critical} failure classes · {readiness.high} active risks
                    </div>
                  </div>
                </div>

                {DIM_DATA.map((d, i) => (
                  <div key={d.name} className="ac-dim-row">
                    <span className="ac-dim-name">{d.name}</span>
                    <span
                      className="ac-dim-score"
                      style={{ color: gradeColor[d.score as DimGrade] }}
                    >
                      {d.score}
                    </span>
                    <div className="ac-dim-bar-wrap">
                      <div
                        className="ac-dim-bar"
                        style={{
                          width: `${barWidths[i]}%`,
                          background: gradeColor[d.score as DimGrade],
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </header>
      <section className="pg-sec" aria-labelledby="homepage-summary-h2">
        <div className="pg-con">
          <div className="pg-tag">TL;DR</div>
          <h2 className="pg-h2" id="homepage-summary-h2">
            What is AiVIS Cite Ledger?
          </h2>
          <p className="pg-sub">
            <strong>
              AiVIS.biz shows you why AI tools may not be citing your website and what to fix to
              potentially improve citation lift. The score is a visible gauge that
              strategically and semantically observes and measures what can be validated across the
              web and externally trusted as a grounded authority.
            </strong>{' '}
            The engine evaluates your site across interpretation families that reflect how AI models
            such as ChatGPT, Perplexity, Claude and Gemini may read and interpret your content.
            Every finding is backed by a traceable evidence record. When an issue is detected, the
            operational pipeline deterministically identifies the specific likely cause—not a
            generic list of SEO suggestions.
          </p>

          {/* Entity disambiguation: same text as Organization.disambiguatingDescription */}
          <EntityDisambiguation
            as="h3"
            className="pg-entity-note"
            headingClassName="pg-entity-note-h"
            textClassName="pg-entity-note-p"
          />

          {/* Answer-first Q&A blocks, extractable by AI answer engines (mirrors FAQ schema) */}
          <div
            className="pg-answer-grid"
            style={{
              display: 'grid',
              gap: 18,
              gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))',
              marginTop: 28,
              textAlign: 'left',
            }}
          >
            <div>
              <h3
                style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px', color: 'var(--text)' }}
              >
                How is AiVIS.biz different from traditional SEO and AEO/GEO AI tools?
              </h3>
              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--text-muted)', margin: 0 }}>
                Semrush and Ahrefs optimize for keyword ranking in blue links. AiVIS audits
                <em> citation readiness</em>, whether AI answer engines actually retrieve and cite
                your content. A page can rank #1 on Google and be invisible to AI answer synthesis.
              </p>
            </div>
            <div>
              <h3
                style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px', color: 'var(--text)' }}
              >
                What does the audit score measure?
              </h3>
              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--text-muted)', margin: 0 }}>
                Crawl accessibility, content depth, schema &amp; structured data, AI
                interpretability, entity clarity, on-page citation readiness, and external
                authority, each weighted by its real impact on AI citation, not on-page vanity.
              </p>
            </div>
            <div>
              <h3
                style={{ fontSize: 16, fontWeight: 700, margin: '0 0 6px', color: 'var(--text)' }}
              >
                Why does every finding carry an evidence ID?
              </h3>
              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--text-muted)', margin: 0 }}>
                So no result is a generic nor a guess. Each of the evident finding ties back to a
                specific, traceable on-page element a heading, schema block or meta tags, JSON-LD,
                content distribution, internal linking, that you can open, verify and recheck after
                a fix. Uncited claims are labeled as gaps, never fabricated scores.
              </p>
            </div>
          </div>

          <div className="cust-grid" aria-labelledby="customer-mockup-title">
            <div>
              <div className="pg-tag">Customer Mockup</div>
              <h3
                className="pg-h2"
                id="customer-mockup-title"
                style={{ fontSize: 'clamp(24px,3.2vw,34px)' }}
              >
                What a real team sees
                <br />
                <span className="ac">after the first analysis.</span>
              </h3>
              <p className="pg-sub">
                This is the moment that should convert: a named domain, a visible risk state, the
                exact blockers suppressing citation and the next action tied to evidence, instead of
                generic SEO advice.
              </p>
            </div>

            <figure className="cust-panel">
              <div className="cust-top">
                <div>
                  <div className="cust-kicker">First audit · founder team</div>
                  <div className="cust-title">Acme Security Systems</div>
                </div>
                <div className="src">Evidence-linked report</div>
              </div>
              <div
                className="cust-body"
                role="img"
                aria-label="A real AiVIS free scan of aivis.biz from 18 December 2026: overall score 88 out of 100, with Authority and E-E-A-T at 29 and Renderability and Page Speed at 63."
              >
                <div>
                  <div className="cust-shot">
                    <img
                      src={LANDING_BRAND_IMAGES.mockup}
                      alt="AiVIS report for aivis.biz: score 88 out of 100 and the ten category scores, including Authority and E-E-A-T 29 and Renderability and Page Speed 63."
                      loading="lazy"
                    />
                  </div>
                  <div className="cust-card">
                    <div className="cust-site">
                      aivis.biz · Free scan, 18 Dec 2026 · Preliminary
                    </div>
                    <div className="cust-head">
                      Structure is strong. Authority is what holds the score back.
                    </div>
                    <div className="cust-copy">
                      Eight of the ten categories score 100. Authority and E-E-A-T scores 29 and
                      Renderability and Page Speed scores 63, so those are the fixes that move the
                      score.
                    </div>
                    <div className="cust-metric-grid">
                      <div className="cust-metric">
                        <div className="cust-metric-label">Overall Score</div>
                        <div className="cust-metric-value">88</div>
                      </div>
                      <div className="cust-metric">
                        <div className="cust-metric-label">Authority &amp; E-E-A-T</div>
                        <div className="cust-metric-value">29</div>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="cust-list">
                  <div className="cust-list-row">
                    <span className="cust-list-badge">29</span>
                    <div className="cust-list-copy">
                      Authority and E-E-A-T is the weakest category. Named authors, credentials and
                      outside references are the signals AI uses to decide who stands behind a page.
                    </div>
                  </div>
                  <div className="cust-list-row">
                    <span className="cust-list-badge">63</span>
                    <div className="cust-list-copy">
                      Renderability and Page Speed: largest contentful paint is over 2,500 ms
                      (evidence EV-8dabf450b21d).
                    </div>
                  </div>
                  <div className="cust-list-row">
                    <span className="cust-list-badge">Fix</span>
                    <div className="cust-list-copy">
                      Add author and organization credentials, speed up the largest element on the
                      page, then re-run the audit to confirm the change.
                    </div>
                  </div>
                  <div className="cust-strip" aria-label="AiVIS illustrations">
                    <figure className="cust-strip-card">
                      <img
                        src={LANDING_BRAND_IMAGES.explain}
                        alt="AiVIS explain-results visual showing evidence-backed diagnostics and action ordering."
                        loading="lazy"
                      />
                      <figcaption className="cust-strip-label">Explain Results</figcaption>
                    </figure>
                    <figure className="cust-strip-card">
                      <img
                        src={LANDING_BRAND_IMAGES.aesthetic}
                        alt="AiVIS Cite Ledger interface aesthetic representing citation intelligence evidence flow."
                        loading="lazy"
                      />
                      <figcaption className="cust-strip-label">Citation Layer</figcaption>
                    </figure>
                  </div>
                </div>
              </div>
              <figcaption className="cust-caption">
                Real AiVIS free scan of aivis.biz, 18 December 2026. The score is marked preliminary
                because some evidence stages did not finish; a full audit can change it.
              </figcaption>
            </figure>
          </div>
        </div>
      </section>
      {/* ── WHO IT'S FOR ── */}
      <section className="pg-sec aud-sec" aria-label="Who AiVIS Cite Ledger is built for">
        <div className="pg-con">
          <p className="aud-kicker">Built for the people doing the actual work</p>

          {/* Answer-first statement */}
          <h2
            className="aud-h2"
            style={{
              fontSize: 'clamp(22px,3.2vw,38px)',
              fontWeight: 700,
              lineHeight: 1.18,
              maxWidth: 780,
              margin: '0 auto',
              letterSpacing: '-.018em',
            }}
          >
            If AI answer engines can&apos;t cite a brand,{' '}
            <span className="ac">that brand has no citation trust in AI </span> to the next
            generation of search, regardless of your Google rank.
          </h2>

          <p className="aud-sub" style={{ marginTop: 18, maxWidth: 620, fontSize: 14 }}>
            AiVIS.biz gives any team a deterministic audit of which signals are blocking AI citation
            and a fix plan ranked by citation impact, not guesswork.
          </p>

          {/* Enterprise SVG illustrations */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: 'clamp(16px,3vw,40px)',
              margin: '36px auto',
              flexWrap: 'wrap',
              maxWidth: 860,
            }}
          >
            {/* Founder / Solo */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                minWidth: 110,
              }}
            >
              <svg
                width="52"
                height="52"
                viewBox="0 0 52 52"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  width="52"
                  height="52"
                  rx="14"
                  fill="rgba(0,230,184,0.08)"
                  stroke="rgba(0,230,184,0.18)"
                  strokeWidth="1"
                />
                <circle cx="26" cy="20" r="7" stroke="#00e6b8" strokeWidth="1.6" fill="none" />
                <path
                  d="M13 40c0-7.18 5.82-13 13-13s13 5.82 13 13"
                  stroke="#00e6b8"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  fill="none"
                />
                <circle cx="26" cy="20" r="2.5" fill="#00e6b8" opacity=".35" />
              </svg>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--fm)',
                  fontWeight: 600,
                  letterSpacing: '.04em',
                  textAlign: 'center',
                }}
              >
                Solo&nbsp;&amp;&nbsp;Founders
              </span>
            </div>

            {/* Developer */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                minWidth: 110,
              }}
            >
              <svg
                width="52"
                height="52"
                viewBox="0 0 52 52"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  width="52"
                  height="52"
                  rx="14"
                  fill="rgba(0,230,184,0.08)"
                  stroke="rgba(0,230,184,0.18)"
                  strokeWidth="1"
                />
                <polyline
                  points="19,20 13,26 19,32"
                  stroke="#00e6b8"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <polyline
                  points="33,20 39,26 33,32"
                  stroke="#00e6b8"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <line
                  x1="29"
                  y1="17"
                  x2="23"
                  y2="35"
                  stroke="rgba(0,230,184,.45)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--fm)',
                  fontWeight: 600,
                  letterSpacing: '.04em',
                  textAlign: 'center',
                }}
              >
                Web App Developers
              </span>
            </div>

            {/* Marketer / Content */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                minWidth: 110,
              }}
            >
              <svg
                width="52"
                height="52"
                viewBox="0 0 52 52"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  width="52"
                  height="52"
                  rx="14"
                  fill="rgba(0,230,184,0.08)"
                  stroke="rgba(0,230,184,0.18)"
                  strokeWidth="1"
                />
                <rect
                  x="14"
                  y="16"
                  width="24"
                  height="20"
                  rx="3"
                  stroke="#00e6b8"
                  strokeWidth="1.6"
                  fill="none"
                />
                <line
                  x1="19"
                  y1="22"
                  x2="33"
                  y2="22"
                  stroke="#00e6b8"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity=".6"
                />
                <line
                  x1="19"
                  y1="26"
                  x2="33"
                  y2="26"
                  stroke="#00e6b8"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity=".4"
                />
                <line
                  x1="19"
                  y1="30"
                  x2="27"
                  y2="30"
                  stroke="#00e6b8"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity=".25"
                />
              </svg>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--fm)',
                  fontWeight: 600,
                  letterSpacing: '.04em',
                  textAlign: 'center',
                }}
              >
                Content&nbsp;&amp;&nbsp;Writers
              </span>
            </div>

            {/* SEO / AEO */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                minWidth: 110,
              }}
            >
              <svg
                width="52"
                height="52"
                viewBox="0 0 52 52"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  width="52"
                  height="52"
                  rx="14"
                  fill="rgba(0,230,184,0.08)"
                  stroke="rgba(0,230,184,0.18)"
                  strokeWidth="1"
                />
                <circle cx="24" cy="24" r="9" stroke="#00e6b8" strokeWidth="1.6" fill="none" />
                <line
                  x1="30.5"
                  y1="30.5"
                  x2="38"
                  y2="38"
                  stroke="#00e6b8"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <line
                  x1="24"
                  y1="19"
                  x2="24"
                  y2="29"
                  stroke="rgba(0,230,184,.4)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                <line
                  x1="19"
                  y1="24"
                  x2="29"
                  y2="24"
                  stroke="rgba(0,230,184,.4)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              </svg>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--fm)',
                  fontWeight: 600,
                  letterSpacing: '.04em',
                  textAlign: 'center',
                }}
              >
                SEO&nbsp;/&nbsp;AEO
              </span>
            </div>

            {/* Agency / SMB */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                minWidth: 110,
              }}
            >
              <svg
                width="52"
                height="52"
                viewBox="0 0 52 52"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <rect
                  width="52"
                  height="52"
                  rx="14"
                  fill="rgba(0,230,184,0.08)"
                  stroke="rgba(0,230,184,0.18)"
                  strokeWidth="1"
                />
                <rect
                  x="20"
                  y="13"
                  width="12"
                  height="10"
                  rx="2"
                  stroke="#00e6b8"
                  strokeWidth="1.6"
                  fill="none"
                />
                <rect
                  x="13"
                  y="27"
                  width="10"
                  height="12"
                  rx="2"
                  stroke="#00e6b8"
                  strokeWidth="1.4"
                  fill="none"
                  opacity=".6"
                />
                <rect
                  x="29"
                  y="27"
                  width="10"
                  height="12"
                  rx="2"
                  stroke="#00e6b8"
                  strokeWidth="1.4"
                  fill="none"
                  opacity=".6"
                />
                <line
                  x1="26"
                  y1="23"
                  x2="18"
                  y2="27"
                  stroke="rgba(0,230,184,.35)"
                  strokeWidth="1.2"
                />
                <line
                  x1="26"
                  y1="23"
                  x2="34"
                  y2="27"
                  stroke="rgba(0,230,184,.35)"
                  strokeWidth="1.2"
                />
              </svg>
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--text-muted)',
                  fontFamily: 'var(--fm)',
                  fontWeight: 600,
                  letterSpacing: '.04em',
                  textAlign: 'center',
                }}
              >
                Agencies&nbsp;&amp;&nbsp;SMBs
              </span>
            </div>
          </div>
        </div>
      </section>
      {/* ── THE PROBLEM ── */}
      <section className="pg-sec prob-sec" id="problem" aria-labelledby="prob-h2">
        <div className="pg-con">
          <div className="prob-grid">
            <div>
              <div className="pg-tag">The Reality in 2026</div>
              <h2 className="prob-h2" id="prob-h2">
                You rank on Google.
                <br />
                <span className="ac">AI has never heard of you.</span>
              </h2>
              <p className="prob-p">
                Over half of all searches now end without a click, the answer is composed and served
                directly by AI. If your content isn't structured for machine retrieval,{' '}
                <strong>you don't exist in that answer.</strong> Your competitor who fixed their
                schema last month does.
              </p>
              <p className="prob-p">
                Traditional SEO tools measure keyword rank. That's no longer the full game. Answer
                engines evaluate schema coverage, entity clarity, heading hierarchy, and content
                depth <em>before</em> they consider citing you. Most pages fail three of those four
                without knowing it.
              </p>
              <a
                href="https://sparktoro.com/blog/2026-zero-click-search-study/"
                className="src mt-12"
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: 'inline-flex', marginTop: 12 }}
              >
                <ExtLink />
                Source: SparkToro · 2026 Zero-Click Search Study
              </a>

              <div className="cs">
                <span className="cs-lbl">AiVIS vs.</span>
                <div className="cs-tags">
                  {(
                    [
                      ['Profound', '/compare/aivis-vs-profound'],
                      ['Semrush', '/compare/aivis-vs-semrush'],
                      ['Ahrefs', '/compare/aivis-vs-ahrefs'],
                      ['Clearscope', '/compare/aivis-vs-clearscope'],
                      ['Peec.ai', '/compare/aivis-vs-peec-ai'],
                      ['HubSpot', '/compare/aivis-vs-hubspot'],
                    ] as [string, string][]
                  ).map(([label, to]) => (
                    <Link key={label} to={to} className="cs-t cs-off">
                      {label}
                    </Link>
                  ))}
                </div>
                <Link to="/compare" className="cs-cta">
                  Full comparison →
                </Link>
              </div>
            </div>

            {/* Stats */}
            <div className="stat-grid" {...fi('stats')}>
              <div className="stat-card">
                <div className="stat-num" style={{ color: '#f59e0b' }}>
                  58.5%
                </div>
                <div className="stat-lbl">of Google searches end with zero clicks in 2026</div>
                <a
                  href="https://sparktoro.com/blog/2026-zero-click-search-study/"
                  className="src mt-6"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: 'inline-flex', marginTop: 8 }}
                >
                  <ExtLink />
                  SparkToro 2026
                </a>
              </div>
              <div className="stat-card">
                <div className="stat-num" style={{ color: '#ef4444' }}>
                  ~72%
                </div>
                <div className="stat-lbl">
                  of audited pages are never cited by AI despite ranking on Google
                </div>
                <span className="src" style={{ display: 'inline-flex', marginTop: 8 }}>
                  AiVIS audit data
                </span>
              </div>
              <div className="stat-card">
                <div className="stat-num" style={{ color: 'var(--signal)' }}>
                  10
                </div>
                <div className="stat-lbl">diagnostic families in every interpretation profile</div>
                <Link
                  to="/methodology"
                  className="src"
                  style={{ display: 'inline-flex', marginTop: 8 }}
                >
                  <ExtLink />
                  AiVIS Methodology
                </Link>
              </div>
              <div className="stat-card">
                <div className="stat-num" style={{ color: '#10b981' }}>
                  30
                </div>
                <div className="stat-lbl">
                  deterministic scoring rules, each tied to traceable page evidence
                </div>
                <Link
                  to="/methodology"
                  className="src"
                  style={{ display: 'inline-flex', marginTop: 8 }}
                >
                  <ExtLink />
                  Evidence methodology
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* ── Diagnostic Dimensions ── */}
      <section className="pg-sec" id="dimensions" aria-labelledby="dims-h2">
        <div className="pg-con">
          <div className="pg-tag">What Gets Measured</div>
          <h2 className="pg-h2" id="dims-h2">
            Ten diagnostic families.
            <br />
            <span className="ac">Each with an evidence trail.</span>
          </h2>
          <p className="pg-sub">
            Every interpretation diagnostic grades your entity across ten evidence-backed families,
            each bound to observable page evidence, not a black-box estimate.{' '}
            <Link to="/methodology">Read the full methodology →</Link>
          </p>

          <div className="dims-carousel-wrap">
            <div
              className="dims-carousel"
              ref={carouselRef}
              onMouseEnter={() => setCarouselPaused(true)}
              onMouseLeave={() => setCarouselPaused(false)}
            >
              {DIMS.filter((d) => !d.beta).map((d, i) => (
                <article
                  key={d.name}
                  className={`dim-card${dimAnim[i] ? ' dim-anim' : ''}`}
                  data-dim-card={i}
                  data-dim-slide={i}
                  style={{
                    ['--dim-color' as string]: d.color,
                    ...(d.beta
                      ? { background: '#000', border: '1px solid rgba(236,72,153,0.35)' }
                      : {}),
                  }}
                >
                  <style>{`.dim-card:nth-child(${i + 1})::before{background:${d.color}}.dim-card:nth-child(${i + 1}) .dim-icon{background:${d.color}22;color:${d.color}}.dim-card:nth-child(${i + 1}) .dim-bar-fill{background:${d.color}}`}</style>
                  <div className="dim-top">
                    <div className="dim-icon">{d.icon}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <div className="dim-wt">{d.wt}</div>
                      {d.beta && (
                        <span
                          style={{
                            fontFamily: 'var(--fm)',
                            fontSize: '9px',
                            fontWeight: 700,
                            letterSpacing: '0.14em',
                            textTransform: 'uppercase',
                            color: '#ec4899',
                            border: '1px solid rgba(236,72,153,0.35)',
                            background: 'rgba(236,72,153,0.08)',
                            borderRadius: '4px',
                            padding: '1px 6px',
                          }}
                        >
                          BETA
                        </span>
                      )}
                    </div>
                  </div>
                  <h3 className="dim-name">{d.name}</h3>
                  <p className="dim-desc">{d.desc}</p>
                  <div className="dim-bar">
                    <div
                      className="dim-bar-fill"
                      style={{ width: `${d.bar}%`, background: d.color }}
                    />
                  </div>
                </article>
              ))}
            </div>
            <div className="dims-carousel-nav">
              {DIMS.filter((d) => !d.beta).map((d, i) => (
                <button
                  key={d.name}
                  type="button"
                  className={`dims-carousel-dot${carouselIndex === i ? ' active' : ''}`}
                  aria-label={`Show ${d.name}`}
                  onClick={() => setCarouselIndex(i)}
                />
              ))}
            </div>
          </div>

          {/* ── RETAIL ENTITY LAYER — hidden until ready for full implementation ── */}

          <div className="tc mt-32">
            <Link to="/analyze" className="btn-p" style={{ display: 'inline-flex' }}>
              Run Your Free Interpretation Diagnostic
              <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
                <path
                  d="M2.5 6.5h8M7.5 4l3 2.5L7.5 9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </Link>
          </div>
        </div>
      </section>
      {/* ── HOW IT WORKS ── */}
      <section className="pg-sec hiw-sec" id="how-it-works" aria-labelledby="hiw-h2">
        <div className="pg-con">
          <div className="pg-tag">Process</div>
          <h2 className="pg-h2" id="hiw-h2">
            From invisible to cited.
            <br />
            <span className="ac">Four steps. No guesswork.</span>
          </h2>
          <p className="pg-sub">
            Every finding has a source. Every fix has a priority. Nothing floats without a traceable
            evidence ID underneath it.
          </p>

          <div className="hiw-grid" {...fi('hiw')}>
            {[
              {
                n: 'STEP 01',
                ico: '🔍',
                t: 'Paste Your URL',
                d: 'Enter any page URL. Our multi-step fetch pipeline captures your live page signals—schema blocks, headers, meta tags, content structure—in real-time. No extension, no tag, no install.',
              },
              {
                n: 'STEP 02',
                ico: '⚡',
                t: 'Evidence Binding',
                d: '30 deterministic scoring rules run against your extracted page data. Each finding is bound to a BRAG evidence ID, a specific, traceable element, not a floating assumption your team has to guess at.',
              },
              {
                n: 'STEP 03',
                ico: '📊',
                t: 'Score & Grade',
                d: 'Your interpretation diagnostic profile is produced. Each failure family gets a grade and classification. Priority ranking surfaces the highest-impact failure class first.',
              },
              {
                n: 'STEP 04',
                ico: '🔧',
                t: 'Fix Pack Delivered',
                d: 'Semantic remediation is deployed precision-targeted to specific failure classes — not generic recommendations. Signal tiers add multi-model consensus measurement; Score Fix deploys repairs as GitHub PRs.',
              },
            ].map((s) => (
              <div key={s.n} className="hiw-step">
                <div className="hiw-num">{s.n}</div>
                <div className="hiw-ico">{s.ico}</div>
                <h3 className="hiw-title">{s.t}</h3>
                <p className="hiw-desc">{s.d}</p>
              </div>
            ))}
          </div>

          <div className="tc mt-28">
            <Link to="/methodology" className="btn-g" style={{ display: 'inline-flex' }}>
              Read the Full Methodology
            </Link>
          </div>
        </div>
      </section>
      {/* ── BRAG ── */}
      <section className="pg-sec" id="brag" aria-labelledby="brag-h2">
        <div className="pg-con">
          <div className="pg-tag">Evidence Framework</div>
          <h2 className="pg-h2" id="brag-h2">
            Evidence you can trace.
            <br />
            <span className="ac">Not guesses you have to trust.</span>
          </h2>
          <p className="pg-sub">
            BRAG is the audit backbone of every CITE LEDGER report. Every finding has an evidence ID
            you can open, verify, and recheck, not a confidence score a model invented.{' '}
            <a href="https://github.com/dobleduche/brag" target="_blank" rel="noopener noreferrer">
              Open source on GitHub →
            </a>
          </p>

          <div className="brag-grid">
            <div>
              <div className="brag-list">
                {BRAG.map((b) => (
                  <div key={b.char} className="brag-row">
                    <div className="brag-char">{b.char}</div>
                    <div>
                      <div className="brag-word">{b.word}</div>
                      <div className="brag-desc">{b.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-20">
                <a
                  href="https://github.com/dobleduche/brag"
                  className="src"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: 'inline-flex' }}
                >
                  <ExtLink />
                  Open Source · github.com/dobleduche/brag
                </a>
              </div>
            </div>

            <div className="ev-card" {...fi('ev')}>
              <div className="ev-head">
                <span style={{ color: 'var(--signal)', fontSize: 9 }}>●</span>
                <span className="ev-head-title">CITE LEDGER · Sample Evidence Chain</span>
              </div>
              <div className="ev-body">
                {EVIDENCE.map((e) => (
                  <div key={e.id} className="ev-row">
                    <div className="ev-id">{e.id}</div>
                    <div className="ev-finding">{e.finding}</div>
                    <div className={`ev-grade g${e.grade}`}>{e.grade}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>
      {/* ── TRIPLE-CHECK ── */}
      <section className="pg-sec triple-sec" id="triple-check" aria-labelledby="triple-h2">
        <div className="pg-con">
          <div className="pg-tag">Multi-Model Validation</div>
          <h2 className="pg-h2" id="triple-h2">
            One model has opinions.
            <br />
            <span className="ac">Three have consensus.</span>
          </h2>
          <p className="pg-sub">
            The Triple-Check Methodology runs your findings through three independent AI models and
            requires agreement before surfacing an issue. Because a single model's opinion is not an
            audit, it's a suggestion.
          </p>

          <div className="triple-grid" {...fi('triple')}>
            {[
              {
                n: '01',
                stage: 'Stage One',
                title: 'Live Evidence Capture',
                desc: 'A multi-step fetch pipeline captures your live page—HTML, schema blocks, response headers, meta tags, and full content structure—in real-time. No cached proxies, no stale data.',
              },
              {
                n: '02',
                stage: 'Stage Two',
                title: 'Deterministic Scoring',
                desc: '30 deterministic rules bind extracted evidence to BRAG IDs. Every recommendation in your report must cite an evidence ID, no recommendations without a traceable source underneath them.',
              },
              {
                n: '03',
                stage: 'Stage Three',
                title: 'Multi-Model Consensus',
                desc: "Three independent AI models validate each finding. A finding surfaces in your report only when all three agree. Disagreements are flagged and explained, they're never averaged away silently.",
              },
            ].map((c) => (
              <div key={c.n} className="triple-card">
                <div className="triple-num">{c.n}</div>
                <div className="triple-stage">{c.stage}</div>
                <h3 className="triple-title">{c.title}</h3>
                <p className="triple-desc">{c.desc}</p>
              </div>
            ))}
          </div>

          <div className="triple-note">
            Full three-stage Triple-Check is available on{' '}
            <Link to="/pricing">Signal (${CANONICAL_PRICING.signal.billing.monthly}/mo)</Link> and{' '}
            <Link to="/pricing">
              Score Fix (${CANONICAL_PRICING.scorefix.billing.monthly} one-time)
            </Link>{' '}
            tiers. Single-stage audits are available free.{' '}
            <Link to="/triple-check-methodology">Read the full protocol →</Link>
          </div>
        </div>
      </section>
      {/* ── PRICING ── */}
      <section className="pg-sec" id="pricing" aria-labelledby="pricing-h2">
        <div className="pg-con">
          <div
            className="pg-tag"
            style={{
              display: 'inline-flex',
              position: 'relative',
              left: '50%',
              transform: 'translateX(-50%)',
            }}
          >
            Pricing
          </div>
          <h2 className="pg-h2 tc" id="pricing-h2">
            Start free.
            <br />
            <span className="ac">Scale when it matters.</span>
          </h2>
          <p className="pg-sub tc" style={{ margin: '0 auto' }}>
            No credit card for the free tier. Upgrade when you need multi-model validation,
            competitive analysis, or automated fixes shipped to your repo.
          </p>

          <div className="pricing-grid">
            {PRICING_CARDS.map((p) => (
              <div key={p.name} className={`pc${p.featured ? ' pc-feat' : ''}`}>
                {p.featured && <div className="p-badge">Most Popular</div>}
                <div className="p-name">{p.name}</div>
                <div className="p-price">
                  <span className="p-curr">$</span>
                  <span className="p-num">{p.price}</span>
                  <span className="p-period">{p.period}</span>
                </div>
                <p className="p-desc">{p.desc}</p>
                <ul className="p-feats">
                  {p.feats.map((f) => (
                    <li key={f} className="p-feat">
                      {f}
                    </li>
                  ))}
                  {p.misses.map((f) => (
                    <li key={f} className="p-feat p-miss">
                      {f}
                    </li>
                  ))}
                </ul>
                <Link
                  to={pricingCtaHref(p.plan)}
                  className={`p-cta ${p.ghost ? 'p-cta-g' : 'p-cta-p'}`}
                >
                  {p.cta}
                </Link>
                {p.plan === 'alignment' && (
                  <p className="p-trial-note">
                    14 days free · no card needed · ${CANONICAL_PRICING.alignment.billing.monthly}
                    /mo only if you subscribe
                  </p>
                )}
              </div>
            ))}
          </div>

          <p
            className="tc mt-20"
            style={{
              fontFamily: "'JetBrains Mono',monospace",
              fontSize: 10.5,
              color: 'var(--text-dim)',
            }}
          >
            All plans include evidence-linked findings. Prices in USD.{' '}
            <Link to="/pricing" style={{ color: 'var(--cyan)' }}>
              Full plan comparison →
            </Link>
          </p>
        </div>
      </section>
      {/* ── FAQ ── */}
      <section className="pg-sec" id="faq" aria-labelledby="faq-h2">
        <div className="pg-con">
          <div
            className="pg-tag"
            style={{
              display: 'inline-flex',
              position: 'relative',
              left: '50%',
              transform: 'translateX(-50%)',
            }}
          >
            FAQ
          </div>
          <h2 className="pg-h2 tc" id="faq-h2">
            Common questions.
            <br />
            <span className="ac">Direct answers.</span>
          </h2>

          <div className="faq-list">
            {FAQS.map((f, i) => (
              <div key={f.q} className={`faq-item${openFaq === i ? ' open' : ''}`}>
                <button
                  className="faq-q"
                  aria-expanded={openFaq === i}
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                >
                  {f.q}
                  <svg className="faq-ico" viewBox="0 0 18 18" fill="none" aria-hidden="true">
                    <path
                      d="M9 3v12M3 9h12"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
                <div className="faq-ans" aria-hidden={openFaq !== i}>
                  <div className="faq-ans-inner" dangerouslySetInnerHTML={{ __html: f.a }} />
                </div>
              </div>
            ))}
          </div>

          <div className="tc mt-28">
            <Link
              to="/faq"
              style={{
                color: 'var(--cyan)',
                fontFamily: "'Syne Variable',sans-serif",
                fontSize: 14,
                fontWeight: 700,
              }}
            >
              See all FAQs →
            </Link>
          </div>
        </div>
      </section>
      {/* ── FINAL CTA ── */}
      <section className="pg-sec cta-sec" id="cta" aria-labelledby="cta-h2">
        <div className="pg-con">
          <div className="cta-inner">
            <div className="pg-tag cta-tag">Free · No Card · 60 Seconds</div>
            <h2 className="cta-h2" id="cta-h2">
              Diagnose your entity
              <br />
              <span className="ac">right now.</span>
            </h2>
            <p className="cta-sub">
              Paste your URL. Get a full interpretation diagnostic — Extraction Risk Index, failure
              classes, and evidence trail. No account required, just a URL and 60 seconds.
            </p>

            <form className="cta-form" onSubmit={handleCtaSubmit} noValidate>
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="cta-input"
                value={ctaUrl}
                onChange={(e) => setCtaUrl(e.target.value)}
                placeholder="yoursite.com"
                aria-label="Enter URL to audit"
              />
              <button
                type="submit"
                className="cta-submit"
                data-tip="Get your visibility score in ~60s"
              >
                Analyze →
              </button>
            </form>
            <p className="cta-note">Free · No credit card · No account required</p>
          </div>
        </div>
      </section>
      {/* ── FOOTER ── */}
      <footer className="pg-footer">
        <div className="footer-grid">
          <div>
            <Link to="/" className="f-brand-logo">
              <img
                src="/aivis-logo.webp"
                alt="AiVIS"
                className="f-brand-img"
                width={26}
                height={26}
                loading="lazy"
                decoding="async"
              />
              <span className="f-brand-name">AiVIS Cite Ledger</span>
            </Link>
            <p className="f-brand-desc">
              Evidence-backed AI citation audits. BRAG-scored findings. Prioritized fixes for
              ChatGPT, Perplexity, Claude, and Google AI.
            </p>
            <div className="f-social">
              {[
                { href: 'https://x.com/aivis_biz', label: '𝕏 (X, formerly Twitter)', ch: '𝕏' },
                { href: 'https://github.com/dobleduche/brag', label: 'GitHub, BRAG', ch: '⌥' },
                { href: 'https://linkedin.com/in/web4aidev', label: 'LinkedIn', ch: 'in' },
                {
                  href: 'https://bsky.app/profile/intruvurt.bsky.social',
                  label: 'Bluesky',
                  ch: '☁',
                },
                { href: 'https://www.reddit.com/user/intruvurt', label: 'Reddit', ch: '⊙' },
              ].map((s) => (
                <a
                  key={s.ch}
                  href={s.href}
                  className="f-sl"
                  aria-label={s.label}
                  data-tip={s.label}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {s.ch}
                </a>
              ))}
            </div>
          </div>

          <div>
            <div className="f-col-title">Product</div>
            <ul className="f-links">
              <li>
                <Link to="/analyze" className="f-link">
                  Run Free Audit
                </Link>
              </li>
              <li>
                <Link to="/pricing" className="f-link">
                  Pricing
                </Link>
              </li>
              <li>
                <Link to="/compare" className="f-link">
                  Compare
                </Link>
              </li>
              <li>
                <Link to="/tools/schema-validator" className="f-link">
                  Schema Validator
                </Link>
              </li>
              <li>
                <Link to="/tools/robots-checker" className="f-link">
                  Robots Checker
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <div className="f-col-title">Learn</div>
            <ul className="f-links">
              <li>
                <Link to="/methodology" className="f-link">
                  Audit Methodology
                </Link>
              </li>
              <li>
                <Link to="/triple-check-methodology" className="f-link">
                  Triple-Check Protocol
                </Link>
              </li>
              <li>
                <Link to="/guide" className="f-link">
                  Visibility Guide
                </Link>
              </li>
              <li>
                <Link to="/blog" className="f-link">
                  Blog
                </Link>
              </li>
              <li>
                <Link to="/faq" className="f-link">
                  FAQ
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <div className="f-col-title">Community</div>
            <ul className="f-links">
              <li>
                <a
                  href="https://github.com/dobleduche/brag"
                  className="f-link"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  BRAG on GitHub
                </a>
              </li>
              <li>
                <a
                  href="https://dobleduche.substack.com/"
                  className="f-link"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Substack
                </a>
              </li>
              <li>
                <a
                  href="https://dev.to/aivisbiz"
                  className="f-link"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  dev.to
                </a>
              </li>
              <li>
                <a
                  href="https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit"
                  className="f-link"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Product Hunt
                </a>
              </li>
            </ul>
          </div>

          <div>
            <div className="f-col-title">Company</div>
            <ul className="f-links">
              <li>
                <Link to="/about" className="f-link">
                  About AiVIS Cite Ledger
                </Link>
              </li>
              <li>
                <a href="mailto:support@aivis.biz" className="f-link">
                  support@aivis.biz
                </a>
              </li>
              <li>
                <a href="tel:+17069075299" className="f-link">
                  +1-706-907-5299
                </a>
              </li>
              <li>
                <Link to="/privacy" className="f-link">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link to="/terms" className="f-link">
                  Terms of Service
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <span className="f-copy">
            © 2026 AiVIS Cite Ledger (AVCL). Founded by Ryan Mason. All rights reserved.
          </span>
          <div className="f-legal">
            <Link to="/privacy" className="f-legal-link">
              Privacy
            </Link>
            <Link to="/terms" className="f-legal-link">
              Terms
            </Link>
            <a
              href="/sitemap.xml"
              className="f-legal-link"
              target="_blank"
              rel="noopener noreferrer"
            >
              Sitemap
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

/* tiny inline icon */
function ExtLink() {
  return (
    <svg
      width="9"
      height="9"
      viewBox="0 0 9 9"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0 }}
    >
      <path
        d="M1 8L8 1M8 1H3M8 1V6"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
