import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import PageHeader from './PageHeader.js';
import DocsPolicyTooltipRail from './DocsPolicyTooltipRail.js';

interface PublicPageFrameProps {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  backTo?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
  routeSummary?: string;
  citationSources?: string[];
  showStandardBlocks?: boolean;
  /**
   * Answer-first, page-specific explainer. When omitted it is derived from the
   * page's own title + summary so it is never identical across pages.
   */
  startHere?: { heading?: string; answer?: string };
}

export function derivePublicLeadHeading(title: string): string {
  const normalizedTitle = title.trim();
  if (!normalizedTitle) return 'What this page covers';

  if (/^(what|how|why|when|where|who|which|can|does|is|are)\b/i.test(normalizedTitle)) {
    return `Overview: ${normalizedTitle}`;
  }

  return `What ${normalizedTitle} covers`;
}

export default function PublicPageFrame({
  icon: Icon,
  title,
  subtitle,
  backTo = '/',
  children,
  maxWidthClass = 'max-w-6xl',
  routeSummary,
  citationSources,
  showStandardBlocks = true,
  startHere,
}: PublicPageFrameProps) {
  const location = useLocation();
  const canonical = `https://aivis.biz${location.pathname || '/'}`;
  const defaultSources = [
    'https://aivis.biz/methodology',
    'https://aivis.biz/faq',
    'https://schema.org',
  ];

  const normalizeSummary = (value: string | undefined) =>
    String(value || '')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[.?!]+$/u, '')
      .toLowerCase();
  const sources = (citationSources && citationSources.length > 0 ? citationSources : defaultSources)
    .filter(Boolean)
    .slice(0, 4);

  return (
    <div className="text-white">
      <PageHeader
        icon={<Icon className="h-5 w-5 text-orange-400" />}
        title={title}
        subtitle={subtitle}
        backTo={backTo}
      />
      <main className={`mx-auto w-full ${maxWidthClass} px-4 py-12 sm:px-6 lg:px-8 lg:py-14`}>
        <div className="mb-6">
          <DocsPolicyTooltipRail compact />
        </div>

        {/* Answer-first, page-specific lead. Derived from this page's own title +
            summary so it is unique per page (no shared "Start Here" boilerplate). */}
        {(() => {
          const leadHeading = startHere?.heading || derivePublicLeadHeading(title);
          const leadText =
            startHere?.answer ||
            routeSummary ||
            subtitle ||
            `${title} shows what AI answer engines extract, trust, and cite for this topic, and the exact gaps to fix.`;

          return (
            <section
              id="public-page-lead"
              data-ui-block="answer-first-explainer"
              className="mb-6 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6"
            >
              <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
                {leadHeading}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-white/75">{leadText}</p>
            </section>
          );
        })()}

        {showStandardBlocks &&
          (() => {
            const pageSummaryText =
              routeSummary ||
              subtitle ||
              `${title} defines this page's purpose and expected audit outcome.`;
            const leadText =
              startHere?.answer ||
              routeSummary ||
              subtitle ||
              `${title} shows what AI answer engines extract, trust, and cite for this topic, and the exact gaps to fix.`;
            const isDuplicateSummary =
              normalizeSummary(pageSummaryText) === normalizeSummary(leadText);
            if (isDuplicateSummary) {
              return null;
            }

            return (
              <section className="mb-8 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6">
                <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
                  Page Summary
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-white/75">{pageSummaryText}</p>
                <p className="mt-2 text-xs text-white/45">Canonical reference: {canonical}</p>
              </section>
            );
          })()}

        {children}

        {showStandardBlocks && sources.length > 0 && (
          <section className="mt-8 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6">
            <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
              Citation Sources
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-white/75">
              {sources.map((source) => (
                <li key={source}>
                  <a
                    href={source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-white/75 underline decoration-white/20 underline-offset-2 transition hover:text-white"
                  >
                    {source}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </div>
  );
}
