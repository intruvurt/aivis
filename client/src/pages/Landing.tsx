import { useState, useEffect, useRef, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta';
import { generateHomepageMeta } from '../homepage';
import { useAuthStore } from '../stores/authStore';
import { landingSchema } from '../seo/schemaRegistry';
import { PRICING as CANONICAL_PRICING, type CanonicalTier } from '@shared/types';

/* ─────────────────────────────────────────────
   DATA
───────────────────────────────────────────── */
const DIM_DATA = [
  {
    name: 'Schema & Structured Data',
    score: 'D',
    pct: 18,
    color: '#06b6d4',
    bg: 'rgba(6,182,212,0.14)',
  },
  { name: 'Content Depth', score: 'B', pct: 72, color: '#06b6d4', bg: 'rgba(6,182,212,0.14)' },
  { name: 'Technical Trust', score: 'C', pct: 55, color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
  { name: 'Meta & Open Graph', score: 'A', pct: 88, color: '#10b981', bg: 'rgba(16,185,129,0.14)' },
  { name: 'AI Readability', score: 'D', pct: 22, color: '#ef4444', bg: 'rgba(239,68,68,0.14)' },
  { name: 'Heading Structure', score: 'C', pct: 48, color: '#f59e0b', bg: 'rgba(245,158,11,0.14)' },
  { name: 'Security & Trust', score: 'B', pct: 68, color: '#06b6d4', bg: 'rgba(6,182,212,0.14)' },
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
  if (n >= 80) return { label: 'Strong', color: '#10b981', critical: 0, high: 2 };
  if (n >= 65) return { label: 'Good', color: '#10b981', critical: 1, high: 3 };
  if (n >= 50) return { label: 'Moderate', color: '#f59e0b', critical: 2, high: 5 };
  if (n >= 35) return { label: 'Weak', color: '#f97316', critical: 3, high: 6 };
  return { label: 'Critical', color: '#ef4444', critical: 5, high: 7 };
}

type DimGrade = 'A' | 'B' | 'C' | 'D';
const gradeColor: Record<DimGrade, string> = {
  A: '#10b981',
  B: '#06b6d4',
  C: '#f59e0b',
  D: '#ef4444',
};

const DIMS = [
  {
    color: '#06b6d4',
    icon: '🗂️',
    wt: 'Primary weight',
    name: 'Schema & Structured Data',
    desc: 'Schema & Structured Data (JSON-LD) coverage, schema type accuracy, and entity linkage represent the single highest-impact signal for AI citation—because it tells models what your page is actually about. Missing or malformed schema is reason #1 why AI skips your page entirely.',
    bar: 100,
  },
  {
    color: '#10b981',
    icon: '📝',
    wt: 'Primary weight',
    name: 'Content Depth',
    desc: 'Content Depth measures word count, topical coverage, answer density, and cite-worthiness signals—because AI models synthesize answers from pages that genuinely answer questions, not pages that gesture at them in 200 words.',
    bar: 90,
  },
  {
    color: '#f59e0b',
    icon: '🔒',
    wt: 'High weight',
    name: 'Technical Trust',
    desc: "Technical Trust includes HTTPS enforcement, crawlability, robots.txt integrity, speed signals, and sitemap quality—because if a crawler can't reliably access and parse your page, citation readiness is zero before anything else is checked.",
    bar: 75,
  },
  {
    color: '#3b82f6',
    icon: '🏷️',
    wt: 'High weight',
    name: 'Meta Tags & Open Graph',
    desc: 'Meta Tags & Open Graph metadata (title accuracy, description quality, canonical correctness, OG image) shape how AI models identify and attribute a source—before they ever read the body text.',
    bar: 75,
  },
  {
    color: '#8b5cf6',
    icon: '🤖',
    wt: 'Core weight',
    name: 'AI Readability',
    desc: 'AI Readability measures llms.txt and ai.txt presence, machine-readable formatting, semantic clarity, and extraction surface—the emerging standard for explicitly declaring how AI systems should access your content.',
    bar: 60,
  },
  {
    color: '#f43f5e',
    icon: '📐',
    wt: 'Supporting weight',
    name: 'Heading Structure',
    desc: 'Heading Structure scores H1 uniqueness, H2/H3 hierarchy quality, and semantic outline integrity—because AI models parse headings to map your content. Broken hierarchy means broken retrieval, full stop.',
    bar: 50,
  },
  {
    color: '#14b8a6',
    icon: '🛡️',
    wt: 'Supporting weight',
    name: 'Security & Trust Signals',
    desc: 'Security & Trust signals include security headers (HSTS, CSP), DNSSEC, entity verification, and brand identity signals—because citation engines weight source credibility before deciding whether to cite you at all.',
    bar: 50,
  },
  {
    color: '#ec4899',
    icon: '🛍️',
    wt: 'Core weight',
    name: 'Product Schema & Ecommerce',
    desc: 'Product Schema & Ecommerce Structure (conditional, experimental) measures Schema.org/Product coverage, pricing/offer validity, availability signals, review schema completeness, and catalog coherence—because AI shopping queries require structured product data to retrieve, compare, and recommend your products.',
    bar: 65,
    beta: true,
  },
];

const BRAG = [
  {
    char: 'B',
    word: 'Based',
    desc: 'Every finding is derived from real, crawl-observable evidence from your live page in this run. Nothing is assumed. Nothing is synthesized from training data. We extracted it, you can verify it.',
  },
  {
    char: 'R',
    word: 'Retrieval',
    desc: 'The audit focuses entirely on citation retrieval—the specific signals that determine whether an AI model includes your content in its generated answer. Not traditional search ranking. Not "brandability." Specifically: will ChatGPT, Claude, Perplexity, or Google AI cite this page?',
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
    finding: 'HTTPS enforced, HSTS header confirmed, technical trust baseline passes',
    grade: 'B' as DimGrade,
  },
];

const FAQS = [
  {
    q: 'What exactly is AiVIS Cite Ledger?',
    a: 'AiVIS Cite Ledger is an evidence-backed AI citation audit and remediation system that measures how AI models (ChatGPT, Perplexity, Claude, Google AI) interpret, trust, and cite your web content. The result: a 0–100 CITE LEDGER Score across seven weighted dimensions, with BRAG evidence-linked findings and prioritized fixes. Every finding traces back to a real element on your page.',
  },
  {
    q: 'How is this different from Semrush, Ahrefs, or Clearscope?',
    a: 'Traditional SEO tools optimize for keyword ranking in traditional search results. AiVIS audits citation readiness—the specific signals that determine whether AI answer engines retrieve and cite your content. The gap is real. A page can rank #1 on Google and be completely invisible to AI answer synthesis.',
  },
  {
    q: 'What is BRAG and how does it make findings trustworthy?',
    a: 'BRAG (Based-Retrieval-Auditable-Grading) ties every audit finding to a real, verifiable element on your page—a specific heading, schema block, meta tag, or content section—each carrying a unique evidence ID that you can open and audit immediately. You can open the element, verify the finding, and recheck it after a fix. No black boxes, no waiting.',
  },
  {
    q: 'Is the free tier genuinely useful, or just a teaser?',
    a: 'The Observer (free) plan gives you a full composite CITE LEDGER Score and all seven dimension letter grades—so you can see exactly where you stand and which categories are hurting you. BRAG evidence IDs and prioritized fix packs require a paid plan. Three audits per month, no credit card.',
  },
  {
    q: 'My site ranks #1 for my target keyword. Why would I need citation readiness?',
    a: "Traditional search ranking and AI citation readiness are different surfaces. Ranking #1 doesn't guarantee citation in AI answers because AI models use different signals: schema depth, content specificity, entity verification, temporal consistency, and trustworthiness markers. Citation readiness requires optimizing for how AI discovers and cites sources.",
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
    desc: 'Get the full CITE LEDGER Score and all seven dimension grades with zero friction. No card, no signup wall. Perfect for understanding where you stand.',
    feats: [
      `${CANONICAL_PRICING.observer.limits.scans} audits per month`,
      'All 7 dimension scores',
      'Composite CITE LEDGER score',
      'Public share links',
    ],
    misses: ['BRAG evidence IDs', 'Competitor analysis', 'Prioritized fix packs'],
    cta: 'Start Free, No Card',
    plan: 'observer',
    ghost: true,
  },
  {
    name: 'Starter',
    price: String(CANONICAL_PRICING.starter.billing.monthly),
    period: '/mo',
    featured: false,
    desc: 'For founders and solo operators who need the evidence behind the score. See the BRAG evidence IDs, understand exactly what changed, track improvements over time.',
    feats: [
      `${CANONICAL_PRICING.starter.limits.scans} audits per month`,
      'Full BRAG evidence IDs',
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
    desc: "For teams that need to see what competitors are doing right—and what you're doing wrong. Multi-site audit, historical tracking, direct competitor comparison.",
    feats: [
      `${CANONICAL_PRICING.alignment.limits.scans} audits per month`,
      'Full BRAG evidence IDs',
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
    desc: "For agencies and teams that can't afford single-model opinions. Triple-Check consensus across ChatGPT, Claude, and Perplexity. Know which model will cite you.",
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
    desc: "For when you're serious about fixing this. We audit your top URL deeply, identify root causes, and generate evidence-backed fixes as GitHub PRs. Implementation included.",
    feats: [
      'Single-URL deep audit',
      'Full Triple-Check pipeline',
      `${CANONICAL_PRICING.scorefix.credits} repair credits`,
      'Evidence-linked GitHub PRs',
      'Batch remediation workflows',
      'Continuous ledger repair',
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
      --bg:#05070f;--surface:#0d1321;--surface-2:#141c2e;--surface-3:#1c2640;
      --border:rgba(255,255,255,0.07);--border-cyan:rgba(6,182,212,0.28);
      --cyan:#06b6d4;--cyan-light:#22d3ee;--cyan-dim:rgba(6,182,212,0.12);
      --amber:#f59e0b;--amber-dim:rgba(245,158,11,0.1);
      --emerald:#10b981;--emerald-dim:rgba(16,185,129,0.1);
      --red:#ef4444;--red-dim:rgba(239,68,68,0.1);
      --violet:#8b5cf6;--rose:#f43f5e;--blue:#3b82f6;--teal:#14b8a6;
      --text:#e2e8f0;--text-muted:#94a3b8;--text-dim:#64748b;
      --fd:'Syne Variable',sans-serif;--fm:'JetBrains Mono',monospace;--fb:'DM Sans',sans-serif;
      --r:12px;--r-sm:8px;--r-lg:16px;--r-xl:24px;--nav-h:64px;
    }
    .pg{background:var(--bg);color:var(--text);font-family:var(--fb);min-height:100vh;overflow-x:hidden}
    .pg *{box-sizing:border-box;margin:0;padding:0}
    .pg a{color:inherit;text-decoration:none}

    /* NAV */
    .pg-nav{position:fixed;top:0;left:0;right:0;z-index:100;height:var(--nav-h);display:flex;align-items:center;padding:0 clamp(16px,4vw,48px);transition:background .3s,border-bottom .3s}
    .pg-nav.scrolled{background:rgba(5,7,15,.9);backdrop-filter:blur(18px);border-bottom:1px solid var(--border)}
    .pg-nav-inner{width:100%;max-width:1200px;margin:0 auto;display:flex;align-items:center;gap:28px}
    .pg-logo{display:flex;align-items:center;gap:9px;flex-shrink:0}
    .pg-logo-img{width:30px;height:30px;border-radius:7px}
    .pg-logo-text{font-family:var(--fd);font-size:14.5px;font-weight:700;color:var(--text);letter-spacing:-.01em}
    .pg-logo-text span{color:var(--cyan)}
    .pg-nav-links{display:flex;align-items:center;gap:22px;margin-left:auto}
    .pg-nav-link{font-size:13px;font-weight:500;color:var(--text-muted);transition:color .2s}
    .pg-nav-link:hover{color:var(--text)}
    .pg-nav-cta{display:inline-flex;align-items:center;gap:6px;padding:8px 17px;border-radius:var(--r-sm);background:var(--cyan);color:#05070f;font-family:var(--fd);font-size:12.5px;font-weight:700;transition:background .2s,transform .15s,box-shadow .2s}
    .pg-nav-cta:hover{background:var(--cyan-light);transform:translateY(-1px);box-shadow:0 0 20px rgba(6,182,212,.4)}
    .pg-menu-btn{display:none;background:none;border:1px solid var(--border);border-radius:6px;padding:6px 8px;color:var(--text-muted);cursor:pointer;margin-left:auto}
    @media(max-width:768px){
      .pg-nav-links{display:none}
      .pg-nav-links.open{display:flex;flex-direction:column;position:fixed;top:var(--nav-h);left:0;right:0;background:rgba(5,7,15,.97);backdrop-filter:blur(20px);border-bottom:1px solid var(--border);padding:20px 24px;gap:16px;align-items:flex-start;z-index:99}
      .pg-menu-btn{display:flex}
    }

    /* SECTION */
    .pg-sec{padding:clamp(72px,9vw,128px) clamp(16px,4vw,48px)}
    .pg-con{max-width:1200px;margin:0 auto}

    /* COMMON */
    .pg-tag{display:inline-flex;align-items:center;gap:7px;font-family:var(--fm);font-size:10.5px;font-weight:500;letter-spacing:.1em;text-transform:uppercase;color:var(--cyan);padding:4px 11px;border:1px solid rgba(6,182,212,.22);border-radius:100px;background:var(--cyan-dim);margin-bottom:18px}
    .pg-tag::before{content:'';width:5px;height:5px;border-radius:50%;background:var(--cyan);flex-shrink:0}
    .pg-h2{font-family:var(--fd);font-size:clamp(28px,4vw,44px);font-weight:800;line-height:1.08;letter-spacing:-.028em;margin-bottom:14px}
    .pg-h2 .ac{color:var(--cyan)}
    .pg-sub{font-size:clamp(14px,1.5vw,16px);color:var(--text-muted);line-height:1.72;max-width:600px}
    .pg-sub a{color:var(--cyan);font-weight:500}
    .pg-sub a:hover{text-decoration:underline}

    /* BUTTONS */
    .btn-p{display:inline-flex;align-items:center;gap:8px;padding:13px 26px;background:var(--cyan);color:#05070f;font-family:var(--fd);font-size:14.5px;font-weight:700;border-radius:var(--r);border:none;cursor:pointer;transition:background .2s,transform .15s,box-shadow .2s;text-decoration:none;position:relative;overflow:hidden}
    .btn-p::after{content:'';position:absolute;inset:0;background:linear-gradient(135deg,rgba(255,255,255,.12),transparent);pointer-events:none}
    .btn-p:hover{background:var(--cyan-light);transform:translateY(-2px);box-shadow:0 8px 28px rgba(6,182,212,.4)}
    .btn-g{display:inline-flex;align-items:center;gap:8px;padding:13px 22px;background:transparent;color:var(--text-muted);font-family:var(--fd);font-size:14.5px;font-weight:600;border-radius:var(--r);border:1px solid var(--border);cursor:pointer;transition:color .2s,border-color .2s,background .2s;text-decoration:none}
    .btn-g:hover{color:var(--text);border-color:rgba(255,255,255,.15);background:rgba(255,255,255,.04)}

    /* SOURCE PILL */
    .src{display:inline-flex;align-items:center;gap:5px;font-family:var(--fm);font-size:9.5px;color:var(--text-dim);border:1px solid var(--border);border-radius:100px;padding:3px 9px;background:var(--surface-2);transition:color .2s,border-color .2s;text-decoration:none}
    .src:hover{color:var(--cyan);border-color:var(--border-cyan)}

    /* HERO */
    .pg-hero{position:relative;min-height:100vh;display:flex;align-items:center;padding:calc(var(--nav-h) + 56px) clamp(16px,4vw,48px) clamp(56px,8vw,96px);overflow:hidden}
    .hero-bg{position:absolute;inset:0;pointer-events:none}
    .hero-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(6,182,212,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(6,182,212,.035) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at 50% 0%,black 25%,transparent 78%);-webkit-mask-image:radial-gradient(ellipse at 50% 0%,black 25%,transparent 78%)}
    .hero-glow-t{position:absolute;top:-220px;left:50%;transform:translateX(-50%);width:900px;height:700px;background:radial-gradient(ellipse at center,rgba(6,182,212,.1) 0%,transparent 68%);filter:blur(50px)}
    .hero-glow-br{position:absolute;bottom:-80px;right:-150px;width:600px;height:500px;background:radial-gradient(ellipse at center,rgba(245,158,11,.055) 0%,transparent 70%);filter:blur(60px)}
    .hero-inner{position:relative;z-index:2;max-width:1200px;margin:0 auto;width:100%;display:grid;grid-template-columns:1fr 1fr;gap:clamp(40px,6vw,80px);align-items:center}
    @media(max-width:900px){.hero-inner{grid-template-columns:1fr}.hero-visual{display:none!important}}
    .hero-badge{display:inline-flex;align-items:center;gap:7px;font-family:var(--fm);font-size:10.5px;font-weight:500;letter-spacing:.09em;text-transform:uppercase;color:var(--amber);background:rgba(245,158,11,.07);border:1px solid rgba(245,158,11,.18);border-radius:100px;padding:4px 12px;margin-bottom:22px;animation:slideUp .6s ease both}
    .hero-badge-dot{width:5px;height:5px;border-radius:50%;background:var(--amber);animation:pulse-a 2s ease infinite;flex-shrink:0}
    .pg-h1{font-family:var(--fd);font-size:clamp(36px,5vw,64px);font-weight:800;line-height:1.04;letter-spacing:-.032em;color:var(--text);margin-bottom:22px;animation:slideUp .6s .08s ease both}
    .pg-h1 .ac-cyan{color:var(--cyan)}
    .pg-h1 .ubar{position:relative;display:inline}
    .pg-h1 .ubar::after{content:'';position:absolute;bottom:3px;left:0;right:0;height:3px;background:linear-gradient(90deg,var(--cyan),var(--amber));border-radius:2px;animation:barReveal .55s .9s ease both;transform:scaleX(0);transform-origin:left}
    .hero-sub{font-size:clamp(15px,1.8vw,18px);line-height:1.68;color:var(--text-muted);max-width:500px;margin-bottom:34px;animation:slideUp .6s .16s ease both}
    .hero-sub strong{color:var(--text);font-weight:600}
    .hero-actions{display:flex;flex-wrap:wrap;gap:11px;margin-bottom:44px;animation:slideUp .6s .24s ease both}
    .hero-url-input{flex:1 1 220px;min-width:0;padding:12px 16px;background:rgba(255,255,255,0.055);border:1px solid rgba(6,182,212,0.28);border-radius:var(--r);color:var(--text);font-size:14px;font-family:var(--fm);outline:none;transition:border-color .2s,background .2s}
    .hero-url-input::placeholder{color:var(--text-dim)}
    .hero-url-input:focus{border-color:rgba(6,182,212,.6);background:rgba(255,255,255,0.08)}
    .hero-chips{display:flex;flex-wrap:wrap;gap:7px;align-items:center;animation:slideUp .6s .32s ease both}
    .e-chip{font-family:var(--fm);font-size:9.5px;font-weight:500;padding:3px 9px;border-radius:4px;border:1px solid var(--border);color:var(--text-muted);background:var(--surface)}
    .hero-note{font-size:11.5px;color:var(--text-dim);margin-left:4px}

    /* AUDIT CARD */
    .hero-visual{animation:slideUp .8s .3s ease both}
    .ac{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-xl);overflow:hidden;box-shadow:0 40px 80px rgba(0,0,0,.45),0 0 0 1px rgba(6,182,212,.07)}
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
    .stat-card:hover{border-color:rgba(6,182,212,.2);transform:translateY(-1px)}
    .stat-num{font-family:var(--fm);font-size:30px;font-weight:600;margin-bottom:5px;line-height:1}
    .stat-lbl{font-size:12px;color:var(--text-muted);line-height:1.55}
    .cs{display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r);padding:14px 18px;margin-top:24px}
    .cs-lbl{font-family:var(--fm);font-size:9.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--text-dim);flex-shrink:0}
    .cs-tags{display:flex;flex-wrap:wrap;gap:6px;flex:1}
    .cs-t{font-family:var(--fm);font-size:10.5px;padding:3px 9px;border-radius:100px;border:1px solid}
    .cs-on{border-color:rgba(6,182,212,.3);color:var(--cyan);background:var(--cyan-dim)}
    .cs-off{border-color:var(--border);color:var(--text-dim)}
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
    .gA{background:rgba(16,185,129,.14);color:#10b981}.gB{background:rgba(6,182,212,.14);color:#06b6d4}.gC{background:rgba(245,158,11,.14);color:#f59e0b}.gD{background:rgba(239,68,68,.14);color:#ef4444}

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
    .triple-note{margin-top:28px;padding:14px 18px;background:rgba(6,182,212,.05);border:1px solid rgba(6,182,212,.13);border-radius:var(--r);font-size:13px;color:var(--text-muted);text-align:center}
    .triple-note a{color:var(--cyan);font-weight:600}
    .triple-note a:hover{text-decoration:underline}

    /* PRICING */
    .pricing-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:11px;margin-top:44px}
    @media(max-width:640px){.pricing-grid{grid-template-columns:1fr;max-width:380px;margin-left:auto;margin-right:auto}}
    .pc{background:var(--surface);border:1px solid var(--border);border-radius:var(--r-lg);padding:26px 20px;display:flex;flex-direction:column;position:relative;transition:border-color .2s,transform .2s,box-shadow .2s}
    .pc:hover{border-color:rgba(6,182,212,.2);transform:translateY(-3px);box-shadow:0 20px 48px rgba(0,0,0,.25)}
    .pc-feat{background:linear-gradient(180deg,rgba(6,182,212,.055) 0%,var(--surface) 55%);border-color:rgba(6,182,212,.38);box-shadow:0 0 0 1px rgba(6,182,212,.14),0 20px 48px rgba(0,0,0,.2)}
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
    .p-cta{display:block;width:100%;padding:10px 14px;border-radius:var(--r-sm);font-family:var(--fd);font-size:12.5px;font-weight:700;text-align:center;cursor:pointer;border:none;text-decoration:none;transition:all .2s}
    .p-cta-p{background:var(--cyan);color:#05070f}.p-cta-p:hover{background:var(--cyan-light);box-shadow:0 4px 18px rgba(6,182,212,.3)}
    .p-cta-g{background:transparent;border:1px solid var(--border);color:var(--text-muted)}.p-cta-g:hover{color:var(--text);border-color:rgba(255,255,255,.15);background:rgba(255,255,255,.04)}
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
    .faq-item.open{border-color:rgba(6,182,212,.18)}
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
    .cta-form{display:flex;gap:0;border:1px solid var(--border-cyan);border-radius:var(--r);overflow:hidden;max-width:500px;margin:0 auto 11px;background:var(--surface-2);box-shadow:0 0 0 4px rgba(6,182,212,.07)}
    .cta-input{flex:1;background:transparent;border:none;outline:none;padding:13px 15px;font-family:var(--fm);font-size:12.5px;color:var(--text)}
    .cta-input::placeholder{color:var(--text-dim)}
    .cta-submit{padding:13px 20px;background:var(--cyan);color:#05070f;font-family:var(--fd);font-size:12.5px;font-weight:700;border:none;cursor:pointer;transition:background .2s,transform .15s,box-shadow .2s;white-space:nowrap}
    .cta-submit:hover{background:var(--cyan-light);transform:translateY(-1px);box-shadow:0 0 20px rgba(6,182,212,.4)}
    .cta-submit:active{transform:translateY(0)}
    .cta-note{font-family:var(--fm);font-size:10.5px;color:var(--text-dim)}

    /* Subtle, themed tooltip, fade + rise on hover/focus. Applied via [data-tip]. */
    [data-tip]{position:relative}
    [data-tip]::after{content:attr(data-tip);position:absolute;bottom:calc(100% + 9px);left:50%;transform:translateX(-50%) translateY(4px);background:#0b1220;color:#e6f6ff;border:1px solid rgba(6,182,212,.35);padding:5px 9px;border-radius:7px;font-family:var(--fm);font-size:10.5px;font-weight:600;white-space:nowrap;letter-spacing:.02em;opacity:0;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.45);transition:opacity .18s ease,transform .18s ease;z-index:60}
    [data-tip]::before{content:'';position:absolute;bottom:calc(100% + 4px);left:50%;transform:translateX(-50%) translateY(4px);border:5px solid transparent;border-top-color:rgba(6,182,212,.45);opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease;z-index:60}
    [data-tip]:hover::after,[data-tip]:focus-visible::after,[data-tip]:hover::before,[data-tip]:focus-visible::before{opacity:1;transform:translateX(-50%) translateY(0)}
    @media(prefers-reduced-motion:reduce){[data-tip]::after,[data-tip]::before,.cta-submit{transition:opacity .12s ease}}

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
      <nav className={`pg-nav${scrolled ? ' scrolled' : ''}`} aria-label="Main navigation">
        <div className="pg-nav-inner">
          <Link to="/" className="pg-logo" aria-label="AiVIS Cite Ledger home">
            <img
              src="/aivis-logo.png"
              alt=""
              className="pg-logo-img"
              width={30}
              height={30}
              fetchPriority="high"
              decoding="async"
            />
            <span className="pg-logo-text">
              AiVIS <span>Cite Ledger</span>
            </span>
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
            <Link to="/blogs" className="pg-nav-link">
              Blog
            </Link>
            <Link to="/faq" className="pg-nav-link">
              FAQ
            </Link>
            <Link to="/api-docs" className="pg-nav-link">
              API
            </Link>
            <Link
              to="/dashboard/scans/new"
              className="pg-nav-cta"
              data-tip="Free · 60 seconds · no card"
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
              BRAG Evidence Framework · CITE LEDGER
            </div>

            {/* TL;DR summary block, short, answer-first summary for AI/snippet extraction */}
            <div
              className="tldr"
              role="region"
              aria-label="TL;DR summary"
              style={{ marginBottom: 12 }}
            >
              <p style={{ fontSize: 16, color: '#e6f6ff', lineHeight: 1.4, maxWidth: 720 }}>
                TL;DR: AiVIS Cite Ledger audits whether major AI models can extract and cite your
                website, producing traceable BRAG evidence and prioritized fixes to turn
                invisibility into attribution.
              </p>
            </div>

            <h1 className="pg-h1">
              AiVIS Cite Ledger shows
              <br />
              what AI can understand, cite,
              <br />
              <span className="ac-cyan ubar">and confuse about your brand.</span>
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
                data-tip="Paste a URL · full CITE LEDGER score in ~60s"
                title="Audit my site and get your CITE LEDGER score in ~60s"
              >
                Audit my site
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
                See how AiVIS scores evidence
              </Link>
            </form>

            <div className="hero-chips">
              {['ChatGPT', 'Perplexity', 'Claude', 'Google AI'].map((e) => (
                <span key={e} className="e-chip">
                  {e}
                </span>
              ))}
              <span className="hero-note">· Free · No card · 60 seconds</span>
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
                href="/api/v1/openapi.json"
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
                <div className="ac-url-bar">yoursite.com – CITE LEDGER Audit</div>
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
                    <div className="ac-lbl">CITE LEDGER Score</div>
                    <div className="ac-grade-line">
                      Readiness: <span style={{ color: readiness.color }}>{readiness.label}</span>
                    </div>
                    <div className="ac-note-line">
                      {readiness.critical} critical · {readiness.high} high priority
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
              AiVIS Cite Ledger is an evidence-backed AI citation audit and remediation platform
            </strong>{' '}
            that measures how AI answer engines (ChatGPT, Perplexity, Claude, and Google AI) read,
            trust, and cite a website. It returns a 0–100 CITE LEDGER score across seven weighted
            dimensions, with BRAG (Based-Retrieval-Auditable-Grading) evidence IDs behind every
            finding and prioritized, citation-impact-ranked fixes.
          </p>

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
                How is AiVIS different from traditional SEO tools?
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
                What does the CITE LEDGER score measure?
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
                Why does every finding carry a BRAG evidence ID?
              </h3>
              <p style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--text-muted)', margin: 0 }}>
                So no result is a guess. Each finding ties to a specific, traceable on-page element
                , a heading, schema block, or meta tag, that you can open, verify, and recheck after
                a fix. Uncited claims are labeled as gaps, never fabricated scores.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── WHO IT'S FOR ── */}
      <section className="pg-sec aud-sec" aria-label="Who AiVIS Cite Ledger is built for">
        <div className="pg-con">
          <p className="aud-kicker">Built for the people doing the work</p>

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
            <span className="ac">that brand has no answer-engine proof</span> to the next generation
            of search, regardless of your Google rank.
          </h2>

          <p className="aud-sub" style={{ marginTop: 18, maxWidth: 620, fontSize: 14 }}>
            AiVIS gives any team a deterministic audit of which signals are blocking AI citation,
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
                  fill="rgba(6,182,212,0.08)"
                  stroke="rgba(6,182,212,0.18)"
                  strokeWidth="1"
                />
                <circle cx="26" cy="20" r="7" stroke="#06b6d4" strokeWidth="1.6" fill="none" />
                <path
                  d="M13 40c0-7.18 5.82-13 13-13s13 5.82 13 13"
                  stroke="#06b6d4"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  fill="none"
                />
                <circle cx="26" cy="20" r="2.5" fill="#06b6d4" opacity=".35" />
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
                  fill="rgba(6,182,212,0.08)"
                  stroke="rgba(6,182,212,0.18)"
                  strokeWidth="1"
                />
                <polyline
                  points="19,20 13,26 19,32"
                  stroke="#06b6d4"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <polyline
                  points="33,20 39,26 33,32"
                  stroke="#06b6d4"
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
                  stroke="rgba(6,182,212,.45)"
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
                Developers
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
                  fill="rgba(6,182,212,0.08)"
                  stroke="rgba(6,182,212,0.18)"
                  strokeWidth="1"
                />
                <rect
                  x="14"
                  y="16"
                  width="24"
                  height="20"
                  rx="3"
                  stroke="#06b6d4"
                  strokeWidth="1.6"
                  fill="none"
                />
                <line
                  x1="19"
                  y1="22"
                  x2="33"
                  y2="22"
                  stroke="#06b6d4"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity=".6"
                />
                <line
                  x1="19"
                  y1="26"
                  x2="33"
                  y2="26"
                  stroke="#06b6d4"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity=".4"
                />
                <line
                  x1="19"
                  y1="30"
                  x2="27"
                  y2="30"
                  stroke="#06b6d4"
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
                  fill="rgba(6,182,212,0.08)"
                  stroke="rgba(6,182,212,0.18)"
                  strokeWidth="1"
                />
                <circle cx="24" cy="24" r="9" stroke="#06b6d4" strokeWidth="1.6" fill="none" />
                <line
                  x1="30.5"
                  y1="30.5"
                  x2="38"
                  y2="38"
                  stroke="#06b6d4"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
                <line
                  x1="24"
                  y1="19"
                  x2="24"
                  y2="29"
                  stroke="rgba(6,182,212,.4)"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
                <line
                  x1="19"
                  y1="24"
                  x2="29"
                  y2="24"
                  stroke="rgba(6,182,212,.4)"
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
                  fill="rgba(6,182,212,0.08)"
                  stroke="rgba(6,182,212,0.18)"
                  strokeWidth="1"
                />
                <rect
                  x="20"
                  y="13"
                  width="12"
                  height="10"
                  rx="2"
                  stroke="#06b6d4"
                  strokeWidth="1.6"
                  fill="none"
                />
                <rect
                  x="13"
                  y="27"
                  width="10"
                  height="12"
                  rx="2"
                  stroke="#06b6d4"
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
                  stroke="#06b6d4"
                  strokeWidth="1.4"
                  fill="none"
                  opacity=".6"
                />
                <line
                  x1="26"
                  y1="23"
                  x2="18"
                  y2="27"
                  stroke="rgba(6,182,212,.35)"
                  strokeWidth="1.2"
                />
                <line
                  x1="26"
                  y1="23"
                  x2="34"
                  y2="27"
                  stroke="rgba(6,182,212,.35)"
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
                  <span className="cs-t cs-on">CITE LEDGER</span>
                  {['Semrush', 'Ahrefs', 'Clearscope'].map((t) => (
                    <span key={t} className="cs-t cs-off">
                      {t}
                    </span>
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
                  AiVIS Internal Audit Data
                </span>
              </div>
              <div className="stat-card">
                <div className="stat-num" style={{ color: '#06b6d4' }}>
                  7
                </div>
                <div className="stat-lbl">weighted dimensions scored per CITE LEDGER audit</div>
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
                  BRAG Framework
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── SEVEN DIMENSIONS ── */}
      <section className="pg-sec" id="dimensions" aria-labelledby="dims-h2">
        <div className="pg-con">
          <div className="pg-tag">What Gets Measured</div>
          <h2 className="pg-h2" id="dims-h2">
            Seven dimensions.
            <br />
            <span className="ac">One honest score.</span>
          </h2>
          <p className="pg-sub">
            Every CITE LEDGER audit scores your page across seven weighted dimensions, each bound to
            observable evidence on your live page, not a black-box estimate.{' '}
            <Link to="/methodology">Read the full methodology →</Link>
          </p>

          <div className="dims-grid">
            {DIMS.filter((d) => !d.beta).map((d, i) => (
              <article
                key={d.name}
                className={`dim-card${dimAnim[i] ? ' dim-anim' : ''}`}
                data-dim-card={i}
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

          {/* ── RETAIL ENTITY LAYER — hidden until ready for full implementation ── */}

          <div className="tc mt-32">
            <Link to="/analyze" className="btn-p" style={{ display: 'inline-flex' }}>
              Get Your Free Dimension Scores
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
                d: "Your CITE LEDGER composite score (0–100) and all seven dimension grades are calculated. Letter grades and a priority ranking tell you what matters most, so you don't fix the wrong thing first.",
              },
              {
                n: 'STEP 04',
                ico: '🔧',
                t: 'Fix Pack Delivered',
                d: 'Prioritized corrective actions are generated for your specific findings, schema patches, content recommendations, heading fixes. Signal and Score Fix tiers add multi-model consensus and GitHub PR generation.',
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
                <span style={{ color: '#06b6d4', fontSize: 9 }}>●</span>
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
                    14 days free · then ${CANONICAL_PRICING.alignment.billing.monthly}/mo · cancel
                    anytime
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
            All plans include evidence-linked BRAG findings. Prices in USD.{' '}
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
              Run your free audit
              <br />
              <span className="ac">right now.</span>
            </h2>
            <p className="cta-sub">
              Paste your URL. Get your full CITE LEDGER score and all seven dimension grades. No
              account required for your first audit, just a URL and 60 seconds.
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
                data-tip="Get your CITE LEDGER score in ~60s"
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
                src="/aivis-logo.png"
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
                <Link to="/blogs" className="f-link">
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
            <a href="/sitemap.xml" className="f-legal-link">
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
