import React from 'react';
import { ExternalLink } from 'lucide-react';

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
    label: 'API',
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
    <div id="docs-policy-tooltip-rail" className="flex items-center gap-1">
      {DOC_ITEMS.map((item) => (
        <a
          key={item.id}
          id={`docs-link-${item.id}`}
          href={item.href}
          title={item.tooltip}
          aria-label={`${item.label} — ${item.tooltip}`}
          className="inline-flex items-center gap-0.5 rounded-md px-2 py-1 text-[11px] transition-colors"
          style={{ color: 'var(--text-muted)' }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLAnchorElement).style.color = 'var(--text-dim)';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLAnchorElement).style.color = 'var(--text-muted)';
          }}
        >
          {item.label}
          <ExternalLink className="h-2.5 w-2.5 opacity-50" />
        </a>
      ))}
    </div>
  );
}
