/**
 * InfoTooltip, lightweight, dependency-free hover/focus tooltip.
 *
 * Wraps any trigger element and shows a positioned bubble on hover or
 * keyboard focus. Pure CSS group-hover/focus, no portal, no state, no deps.
 * Theme-aware (dark glass surface, amber-tinted border).
 *
 *   <InfoTooltip label="What this metric means">
 *     <span className="underline decoration-dotted">Queries tested</span>
 *   </InfoTooltip>
 */

import React from 'react';
import { HelpCircle } from 'lucide-react';

type Placement = 'top' | 'bottom';

interface Props {
  label: React.ReactNode;
  children?: React.ReactNode;
  /** Show a small (?) icon as the trigger when no children are passed. */
  icon?: boolean;
  placement?: Placement;
  className?: string;
  /** Max width of the bubble in rem. */
  widthRem?: number;
}

export default function InfoTooltip({
  label,
  children,
  icon = false,
  placement = 'bottom',
  className = '',
  widthRem = 15,
}: Props) {
  const bubblePos =
    placement === 'top'
      ? 'bottom-full mb-2'
      : 'top-full mt-2';
  const arrowPos =
    placement === 'top'
      ? 'top-full border-t-[rgba(12,16,14,0.97)]'
      : 'bottom-full border-b-[rgba(12,16,14,0.97)]';

  return (
    <span
      className={`group/tt relative inline-flex items-center ${className}`}
      tabIndex={0}
      role="note"
    >
      {children}
      {icon && (
        <HelpCircle className="ml-1 h-3 w-3 cursor-help text-white/30 transition-colors group-hover/tt:text-white/60" />
      )}
      <span
        role="tooltip"
        className={`pointer-events-none absolute left-1/2 z-[200] -translate-x-1/2 whitespace-normal rounded-lg border border-[#f4b860]/25 bg-[rgba(12,16,14,0.97)] px-2.5 py-1.5 text-left text-[11px] font-normal normal-case leading-snug tracking-normal text-white/80 opacity-0 shadow-[0_12px_28px_rgba(0,0,0,0.5)] backdrop-blur transition-opacity duration-150 group-hover/tt:opacity-100 group-focus/tt:opacity-100 ${bubblePos}`}
        style={{ width: 'max-content', maxWidth: `${widthRem}rem` }}
      >
        {label}
        <span
          className={`absolute left-1/2 -translate-x-1/2 border-4 border-transparent ${arrowPos}`}
          aria-hidden="true"
        />
      </span>
    </span>
  );
}
