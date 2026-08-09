import React, { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';

interface Feature {
  title: string;
  desc: string;
}

const features: Feature[] = [
  {
    title: 'audit like a model',
    desc: 'titles, headings, schema, content clarity, performance signals',
  },
  {
    title: 'turn gaps into proof',
    desc: 'concrete fixes and evidence outputs you can publish immediately',
  },
  {
    title: 'export ai-readable packs',
    desc: 'json-ld and brag-ready bundles that travel with your brand',
  },
];

export const HeroSection: React.FC = () => {
  const headerRef = useRef<HTMLDivElement>(null);
  const featureCardsRef = useRef<(HTMLDivElement | null)[]>([]);
  const rafRef = useRef<number | null>(null);

  const [message, setMessage] = useState('');
  const [showMessage, setShowMessage] = useState(false);
  const [buttonText, setButtonText] = useState('Get Started');

  // Parallax effect (RAF throttled)
  useEffect(() => {
    const onScroll = () => {
      if (rafRef.current) return;

      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;

        if (!headerRef.current) return;

        const scrolled = window.scrollY;
        const translateY = Math.min(scrolled * 0.25, 64);

        headerRef.current.style.transform = `translate3d(0, ${translateY}px, 0)`;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const triggerFeaturePulse = () => {
    featureCardsRef.current.forEach((card) => {
      if (!card) return;

      card.classList.remove('animate-feature-pulse');
      // Force reflow to restart animation
      void card.offsetHeight;
      card.classList.add('animate-feature-pulse');

      setTimeout(() => {
        card.classList.remove('animate-feature-pulse');
      }, 550);
    });
  };

  const handleGetStarted = () => {
    setMessage('Welcome aboard. Your signal starts now.');
    setShowMessage(true);
    setButtonText('Let’s Go');

    triggerFeaturePulse();

    // Reset button text
    setTimeout(() => setButtonText('Get Started'), 2500);

    // Smooth scroll to features
    const featuresEl = document.getElementById('features');
    if (featuresEl) {
      const y = featuresEl.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({ top: y, behavior: 'smooth' });
    }
  };

  return (
    <div className="w-full">
      {/* HERO */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div
          ref={headerRef}
          className="relative pt-8 md:pt-12 pb-10 md:pb-14 transition-transform duration-200 will-change-transform"
        >
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/70 bg-white/60 backdrop-blur px-3 py-1 text-xs font-semibold text-slate-700">
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            Built for AI answer engines, not just search engines
          </div>

          <h1 className="mt-5 text-4xl md:text-6xl font-bold tracking-tight text-slate-900 leading-[1.05]">
            Evidence-backed site analysis for AI answers
            <span className="text-indigo-600"> Platform</span>
          </h1>

          <p className="mt-5 max-w-2xl text-base md:text-lg text-slate-600 leading-relaxed">
            You don’t need louder or more cluttered pages. You need pages that machines can easily
            quote and explain. Audit your site, surface the gaps, export proof in a format AI
            systems can clearly read, cite and attribute repeatedly.
          </p>

          <div className="mt-7 flex flex-col sm:flex-row gap-3 sm:items-center">
            <button
              onClick={handleGetStarted}
              className="inline-flex items-center justify-center rounded-full bg-slate-900 px-6 py-3 text-sm font-semibold text-white hover:bg-indigo-600 hover:shadow-lg hover:shadow-indigo-500/25 transition-all"
            >
              {buttonText}
            </button>

            <button
              onClick={() => {
                const el = document.getElementById('how-it-works');
                if (!el) return;
                const y = el.getBoundingClientRect().top + window.scrollY - 96;
                window.scrollTo({ top: y, behavior: 'smooth' });
              }}
              className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white/60 backdrop-blur px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-white transition-colors"
            >
              how it works
            </button>
          </div>

          {/* Success Message */}
          <div
            className={`mt-5 text-sm font-medium transition-opacity ${
              showMessage
                ? 'text-emerald-700 opacity-100'
                : 'text-transparent select-none opacity-0'
            }`}
            aria-live="polite"
          >
            {message}
          </div>
        </div>
      </section>

      {/* FEATURES */}
      <section id="features" className="scroll-mt-28">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {features.map((feature, index) => (
              <div
                key={feature.title}
                ref={(el) => {
                  featureCardsRef.current[index] = el;
                }}
                className="rounded-2xl border border-slate-200/60 bg-white/60 backdrop-blur p-5 shadow-sm transition-transform"
              >
                <div className="text-sm font-semibold text-slate-900">{feature.title}</div>
                <div className="mt-2 text-sm text-slate-600 leading-relaxed">{feature.desc}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section id="how-it-works" className="scroll-mt-28">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
          <div className="rounded-2xl border border-slate-200/60 bg-white/60 backdrop-blur p-6">
            <div className="text-sm font-semibold text-slate-900">How it works</div>
            <ol className="mt-3 space-y-2 text-sm text-slate-600 leading-relaxed list-decimal list-inside">
              <li>
                Submit a URL or upload files (.html, .js, .ts, .txt, .md, .doc, .json, .csv, .py,
                ...)
              </li>
              <li>
                The platform extracts machine-readable signals, analyzes them and scores your
                content depth and uniqueness for AI answer inclusion.
              </li>
              <li>
                Monitor your competitors over time, map share of voice or mentions, track on-page
                improvements and detect regressions, decay of relevance, with AI-readable reports,
                app notifications, slack, notion, sheets and emails.
              </li>
              <li>
                Get real valuable fixes, quicker wins and evidence you can ship (or generate a
                GitHub PR). Gap analysis and actionable insights are delivered in a format AI
                systems can read, cite and attribute.
              </li>
            </ol>
          </div>
        </div>
      </section>

      {/* PRICING TEASER */}
      <section id="pricing" className="scroll-mt-28">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-20">
          <div className="rounded-3xl border border-slate-200/60 bg-white/70 backdrop-blur-xl p-8 md:p-10">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-6">
              <div>
                <div className="text-sm font-semibold tracking-widest text-indigo-600 uppercase">
                  Simple, usage-based pricing
                </div>
                <h3 className="mt-2 text-2xl md:text-3xl font-semibold text-slate-900 tracking-tight">
                  Start free. Scale when you need to.
                </h3>
                <p className="mt-3 max-w-md text-slate-600">
                  From quick audits to full agency workflows. Every tier includes BRAG-validated
                  reports and AI-readable exports.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  onClick={() => {
                    // You can wire this to open pricing modal or navigate to /pricing
                    const el = document.getElementById('pricing-full');
                    if (el) {
                      const y = el.getBoundingClientRect().top + window.scrollY - 80;
                      window.scrollTo({ top: y, behavior: 'smooth' });
                    }
                  }}
                  className="inline-flex items-center justify-center rounded-full bg-slate-900 px-6 py-3 text-sm font-semibold text-white hover:bg-indigo-600 transition-all"
                >
                  View full pricing
                </button>

                <button
                  onClick={handleGetStarted}
                  className="inline-flex items-center justify-center rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Start free trial
                </button>
              </div>
            </div>

            {/* Tier Teaser */}
            <div className="mt-8 grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { tier: 'Observer', price: 'Free', desc: '3 audits/mo' },
                { tier: 'Starter', price: '$15', desc: '30 audits/mo' },
                { tier: 'Alignment', price: '$49', desc: '100 audits/mo' },
                { tier: 'Signal', price: '$149', desc: '400 audits/mo' },
              ].map((plan) => (
                <div
                  key={plan.tier}
                  className="rounded-2xl border border-slate-200/70 bg-white/80 p-4 text-center"
                >
                  <div className="text-sm font-semibold text-slate-900">{plan.tier}</div>
                  <div className="mt-1 text-xl font-semibold text-slate-900">{plan.price}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{plan.desc}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
