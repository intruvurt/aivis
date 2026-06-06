import React from 'react';
import { Link, useLocation } from 'react-router-dom';

/**
 * Reciprocal navigation across the ALOE (Auto-Optimization Engine) surface.
 * Renders on every ALOE page so each stage links back to the Overview and to its
 * sibling stages , the engine reads as one connected, internally-linked product.
 */
const STAGES = [
  { to: '/app/home', label: 'ALOE Overview' },
  { to: '/app/aloe/gaps', label: 'Citation Gaps' },
  { to: '/app/aloe/auto-optimize', label: 'Auto-Optimize' },
  { to: '/app/aloe/pages', label: 'Page Readability' },
  { to: '/app/aloe/edge', label: 'Edge Schema Injection' },
];

export default function ALOEStageNav() {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="ALOE stages"
      className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-[#0f0f0f]/50 p-2"
    >
      <span className="px-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#ffe5c1]/40">
        ALOE
      </span>
      {STAGES.map((s) => {
        const active = pathname === s.to;
        return (
          <Link
            key={s.to}
            to={s.to}
            aria-current={active ? 'page' : undefined}
            className={
              active
                ? 'rounded-lg bg-[#f4b860]/15 px-3 py-1.5 text-xs font-semibold text-[#f4b860]'
                : 'rounded-lg px-3 py-1.5 text-xs text-[#ffe5c1]/65 transition-colors hover:bg-white/5 hover:text-[#fff3df]'
            }
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}
