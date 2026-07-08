import React from 'react';
import { useLocation } from 'react-router-dom';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import DocsPolicyTooltipRail from './DocsPolicyTooltipRail.js';
import ALOEStageNav from './ALOEStageNav.js';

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
  const isAloeRoute = pathname === '/app/home' || pathname.startsWith('/app/aloe');
  const renderedIcon = React.isValidElement(icon)
    ? icon
    : typeof icon === 'function' || typeof icon === 'object'
      ? React.createElement(icon as React.ElementType)
      : null;

  return (
    <div
      className={`app-page-frame theme-scope ${isLightTheme ? 'theme-scope--light app-page-frame--light' : 'theme-scope--dark app-page-frame--dark'} mx-auto w-full ${maxWidthClass} space-y-5 text-white animate-fade-up`}
    >
      {/* Page header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          {renderedIcon ? (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                color: 'var(--signal)',
              }}
            >
              {renderedIcon}
            </div>
          ) : null}
          <div className="min-w-0">
            <h1
              className="text-xl font-semibold tracking-tight truncate sm:text-2xl"
              style={{ color: 'var(--text)' }}
            >
              {title}
            </h1>
            {subtitle ? (
              <p
                className="mt-0.5 text-sm leading-relaxed truncate"
                style={{ color: 'var(--text-dim)' }}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <DocsPolicyTooltipRail compact />
          {actions ? (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
      </div>

      {isAloeRoute && <ALOEStageNav />}
      {children}
    </div>
  );
}
