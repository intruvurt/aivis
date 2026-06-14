import React from 'react';
import { Link, useLocation } from 'react-router-dom';

const STAGES = [
  { to: '/app/home', label: 'ALOE Overview' },
  { to: '/app/aloe/gaps', label: 'Citation Gaps' },
  { to: '/app/aloe/pages', label: 'Page Readability' },
  { to: '/app/aloe/edge', label: 'Edge Schema Injection' },
];

export default function ALOEStageNav() {
  const { pathname } = useLocation();
  return (
    <nav
      aria-label="ALOE stages"
      className="mb-4 flex flex-wrap items-center gap-1.5 rounded-xl p-1.5"
      style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}
    >
      <span
        className="px-2 text-[10px] font-semibold uppercase tracking-[0.22em]"
        style={{ color: 'var(--text-muted)' }}
      >
        ALOE
      </span>
      {STAGES.map((s) => {
        const active = pathname === s.to;
        return (
          <Link
            key={s.to}
            to={s.to}
            aria-current={active ? 'page' : undefined}
            className="rounded-lg px-3 py-1.5 text-xs font-medium transition-colors"
            style={
              active
                ? {
                    background: 'var(--signal-glow)',
                    color: 'var(--signal)',
                  }
                : { color: 'var(--text-dim)' }
            }
          >
            {s.label}
          </Link>
        );
      })}
    </nav>
  );
}
