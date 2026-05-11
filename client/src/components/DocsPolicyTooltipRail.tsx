import React from 'react';
import { ExternalLink, FileText, ShieldCheck } from 'lucide-react';

type DocsPolicyTooltipRailProps = {
  compact?: boolean;
};

const DOC_ITEMS = [
  {
    id: 'methodology',
    label: 'Methodology',
    href: '/methodology',
    tooltip: 'How scoring and evidence are derived from the citation engine.',
  },
  {
    id: 'api-docs',
    label: 'API Docs',
    href: '/api-docs',
    tooltip: 'Programmatic routes, payload contracts, and integration patterns.',
  },
  {
    id: 'privacy',
    label: 'Privacy',
    href: '/privacy',
    tooltip: 'Data handling, retention, and user rights policies.',
  },
  {
    id: 'terms',
    label: 'Terms',
    href: '/terms',
    tooltip: 'Service conditions, legal boundaries, and usage obligations.',
  },
] as const;

export default function DocsPolicyTooltipRail({ compact = false }: DocsPolicyTooltipRailProps) {
  return (
    <section id="docs-policy-tooltip-rail" className="rounded-xl border border-white/10 bg-[#141417] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-white/70">
        <span className="inline-flex items-center gap-1 text-[#c8a96e]">
          <ShieldCheck className="h-3.5 w-3.5" />
          Docs and Policy
        </span>

        <span className="rounded-full border border-white/15 px-2 py-1 text-[11px] text-white/60" title="Use these links to understand definitions and constraints before deep tooling.">
          New here: open Methodology first
        </span>

        {DOC_ITEMS.map((item) => (
          <a
            key={item.id}
            id={`docs-link-${item.id}`}
            href={item.href}
            title={item.tooltip}
            aria-label={`${item.label} - ${item.tooltip}`}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-white/80 transition hover:bg-white/[0.08] hover:text-white"
          >
            {compact ? <FileText className="h-3 w-3" /> : null}
            {item.label}
            <ExternalLink className="h-3 w-3 text-white/45" />
          </a>
        ))}
      </div>
    </section>
  );
}