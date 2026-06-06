import React from 'react';
import { useLocation } from 'react-router-dom';
import { useEffectiveTheme } from '../stores/settingsStore';
import DocsPolicyTooltipRail from './DocsPolicyTooltipRail';
import ALOEStageNav from './ALOEStageNav';

interface AppPageFrameProps {
  icon?: React.ReactNode | React.ElementType;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export default function AppPageFrame({
  icon,
  title,
  subtitle,
  actions,
  children,
  maxWidthClass = 'max-w-7xl',
}: AppPageFrameProps) {
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const { pathname } = useLocation();
  // ALOE surface: show reciprocal stage navigation on the Overview + all stages.
  const isAloeRoute = pathname === '/app/home' || pathname.startsWith('/app/aloe');
  const renderedIcon = React.isValidElement(icon)
    ? icon
    : typeof icon === 'function' || typeof icon === 'object'
      ? React.createElement(icon as React.ElementType)
      : null;

  return (
    <div
      className={`app-page-frame theme-scope ${isLightTheme ? 'theme-scope--light app-page-frame--light' : 'theme-scope--dark app-page-frame--dark'} mx-auto w-full ${maxWidthClass} space-y-6 text-white animate-fade-up`}
    >
      <section className="relative overflow-hidden rounded-[30px] border border-[#f4b860]/15 bg-[linear-gradient(145deg,rgba(28,22,18,0.95),rgba(13,11,10,0.98))] p-5 shadow-[0_24px_70px_rgba(0,0,0,0.32)] sm:p-7">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,138,61,0.14),transparent_28%),radial-gradient(circle_at_85%_0%,rgba(86,195,182,0.1),transparent_24%)]" />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              {renderedIcon ? (
                <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-[#f4b860]/20 bg-[linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.03))] text-[#ffe5c1] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                  {renderedIcon}
                </div>
              ) : null}
              <div className="min-w-0">
                <div className="text-[10px] font-semibold uppercase tracking-[0.28em] text-[#f4b860]/70">
                  Operator workspace
                </div>
                <h1 className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-[#fff4e6] sm:text-3xl">
                  {title}
                </h1>
                {subtitle ? (
                  <p className="mt-2 max-w-3xl text-sm leading-relaxed text-white/68 sm:text-[15px]">
                    {subtitle}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {actions ? (
            <div className="relative z-[1] flex flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
      </section>

      <DocsPolicyTooltipRail compact />

      <section
        id="app-start-here"
        data-ui-block="operator-explainer"
        className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5"
      >
        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-[#f4b860]/78">
          Operator Guidance
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-white/72">
          This view is designed for real audit workflows. Start with the summary signal on this
          page, confirm evidence references, and then execute corrective actions.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs text-white/65">
          <span
            title="Primary route purpose"
            className="rounded-full border border-white/15 px-2.5 py-1"
          >
            Understand the signal
          </span>
          <span
            title="Source-backed details and explainers"
            className="rounded-full border border-white/15 px-2.5 py-1"
          >
            Verify evidence
          </span>
          <span
            title="Run non-mock, live workflow actions"
            className="rounded-full border border-white/15 px-2.5 py-1"
          >
            Act on live data
          </span>
        </div>
      </section>

      {isAloeRoute && <ALOEStageNav />}
      {children}
    </div>
  );
}
