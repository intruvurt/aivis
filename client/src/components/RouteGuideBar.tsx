import React from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatTierGateLabel, type RouteGuide } from '../config/routeIntelligence.js';
import '../styles/RouteGuideBar.css';

interface RouteGuideBarProps {
  guide: RouteGuide;
}

export default function RouteGuideBar({ guide }: RouteGuideBarProps) {
  const whatThisDoes = guide.whatThisDoes || guide.summary;
  const whyItMatters =
    guide.whyItMatters ||
    `This page controls a critical step in the evidence-to-action workflow. If skipped, outcomes become harder to verify and compare.`;
  const whatToDoNext = guide.whatToDoNext || guide.nextStep;

  return (
    <section
      id="route-guide-bar"
      data-ui-block="route-intelligence"
      className="route-guide-shell"
      aria-label="Page context and next step"
    >
      <div className="route-guide-topline">
        <span className="route-guide-chip">{guide.section}</span>
        {guide.minTier ? (
          <span className="route-guide-tier">{formatTierGateLabel(guide.minTier)}</span>
        ) : null}
      </div>

      <div className="route-guide-main">
        <div className="route-guide-copy">
          {/* Not a heading element: this bar renders before <main>, so a real
              <h2> here would precede the page's <h1> and break heading order. */}
          <p className="route-guide-title" role="presentation">
            {guide.title}
          </p>
          <p className="route-guide-summary" title="Concise purpose of this page in the workflow.">
            <span className="font-semibold text-white/85">What this does:</span> {whatThisDoes}
          </p>
          <p className="route-guide-summary" title="Operational impact if this page is ignored.">
            <span className="font-semibold text-white/85">Why it matters:</span> {whyItMatters}
          </p>
          <p className="route-guide-next">
            <Sparkles className="h-3.5 w-3.5 text-[#22ff6e]" aria-hidden="true" />
            <span>
              <span className="font-semibold text-white/90">What to do next:</span> {whatToDoNext}
            </span>
          </p>
          {guide.instructions?.length ? (
            <ul className="mt-2 space-y-1 text-[12px] leading-relaxed text-white/65">
              {guide.instructions.slice(0, 3).map((step) => (
                <li key={step} className="flex items-start gap-2">
                  <span
                    className="mt-1 h-1.5 w-1.5 rounded-full bg-[#22ff6e]/70"
                    aria-hidden="true"
                  />
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        {guide.primaryActionPath && guide.primaryActionLabel ? (
          <Link to={guide.primaryActionPath} className="route-guide-action">
            <span>{guide.primaryActionLabel}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        ) : null}
      </div>
    </section>
  );
}
