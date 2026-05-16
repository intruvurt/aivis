import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import PageHeader from './PageHeader';
import DocsPolicyTooltipRail from './DocsPolicyTooltipRail';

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
}: PublicPageFrameProps) {
  const location = useLocation();
  const canonical = `https://aivis.biz${location.pathname || '/'}`;
  const defaultSources = [
    'https://aivis.biz/methodology',
    'https://aivis.biz/faq',
    'https://schema.org',
  ];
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

        <section
          id="public-start-here"
          data-ui-block="first-visit-explainer"
          className="mb-6 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6"
        >
          <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
            Start Here
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-white/75">
            If this is your first visit, begin with the summary first, then open methodology for
            definitions, and only then move into deeper operator tools.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-white/70">
            <span
              title="High-level plain-language route intent"
              className="rounded-full border border-white/15 px-2.5 py-1"
            >
              Step 1: Understand this page
            </span>
            <span
              title="Definitions and scoring logic"
              className="rounded-full border border-white/15 px-2.5 py-1"
            >
              Step 2: Review methodology
            </span>
            <span
              title="Run the workflow with your own data"
              className="rounded-full border border-white/15 px-2.5 py-1"
            >
              Step 3: Execute with real inputs
            </span>
          </div>
        </section>

        {showStandardBlocks && (
          <section className="mb-8 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6">
            <h2 className="text-sm font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
              Page Summary
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/75">
              {routeSummary ||
                subtitle ||
                `${title} defines this page's purpose and expected audit outcome.`}
            </p>
            <p className="mt-2 text-xs text-white/45">Canonical reference: {canonical}</p>
          </section>
        )}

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
