import React from 'react';
import { CANONICAL_DIMENSIONS } from '@aivis/shared-types';
import { Link } from 'react-router-dom';
import {
  Brain,
  BarChart2,
  FileSearch,
  FileText,
  ShieldOff,
  SearchX,
  Sparkles,
  ArrowRight,
  ScanLine,
  Layers,
} from 'lucide-react';

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export interface EmptyStateAction {
  label: string;
  /** Internal React Router link */
  to?: string;
  /** External link */
  href?: string;
  /** Click handler */
  onClick?: () => void;
  /** Defaults to primary for first action, secondary for rest */
  variant?: 'primary' | 'secondary';
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  actions?: EmptyStateAction[];
  /** Small badge label above title */
  badge?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

// ─────────────────────────────────────────────
// Base EmptyState component
// ─────────────────────────────────────────────

export default function EmptyState({
  icon,
  title,
  description,
  actions = [],
  badge,
  size = 'md',
  className = '',
}: EmptyStateProps) {
  const SCORING_FAMILY_COUNT = Array.isArray(CANONICAL_DIMENSIONS)
    ? CANONICAL_DIMENSIONS.length
    : undefined;

  const padding = size === 'sm' ? 'px-5 py-8' : size === 'lg' ? 'px-8 py-16' : 'px-6 py-12';
  const iconBox = size === 'sm' ? 'w-14 h-14' : size === 'lg' ? 'w-20 h-20' : 'w-16 h-16';
  const iconSize = size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-9 h-9';
  const headSize = size === 'sm' ? 'text-base' : size === 'lg' ? 'text-xl' : 'text-lg';
  const bodySize = size === 'sm' ? 'text-xs' : 'text-sm';

  return (
    <div
      className={`flex flex-col items-center justify-center text-center rounded-2xl border border-dashed border-white/10 bg-white/[0.02] ${padding} ${className}`}
    >
      {/* Icon ring */}
      <div
        className={`${iconBox} rounded-2xl bg-[#00e6b8]/8 border border-[#00e6b8]/15 flex items-center justify-center mb-5 shrink-0`}
      >
        {icon ?? <Sparkles className={`${iconSize} text-[#00e6b8]/60`} />}
      </div>

      {/* Badge */}
      {badge && (
        <span className="inline-block mb-3 px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-semibold uppercase tracking-widest text-white/40">
          {badge}
        </span>
      )}

      {/* Copy */}
      <h3 className={`font-bold text-white mb-2 ${headSize}`}>{title}</h3>
      <p className={`text-white/50 leading-relaxed max-w-sm mb-6 ${bodySize}`}>{description}</p>

      {/* Actions */}
      {actions.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center gap-3">
          {actions.map((action, i) => {
            const isPrimary = (action.variant ?? (i === 0 ? 'primary' : 'secondary')) === 'primary';
            const cls = isPrimary
              ? 'inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#00e6b8] text-[#05070f] text-sm font-bold hover:bg-[#22d3ee] transition-colors'
              : 'inline-flex items-center gap-1 text-sm text-white/40 hover:text-white/65 transition-colors underline-offset-2 hover:underline';

            const inner = (
              <>
                {action.label}
                {isPrimary && <ArrowRight className="w-3.5 h-3.5" />}
              </>
            );

            if (action.to)
              return (
                <Link key={i} to={action.to} className={cls}>
                  {inner}
                </Link>
              );
            if (action.href)
              return (
                <a
                  key={i}
                  href={action.href}
                  className={cls}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {inner}
                </a>
              );
            return (
              <button key={i} onClick={action.onClick} className={cls}>
                {inner}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────
// Pre-configured page variants
// ─────────────────────────────────────────────

/** First run — user has never scanned anything */
export function EmptyStateFirstRun({
  className,
  onRunScan,
}: {
  className?: string;
  onRunScan?: () => void;
}) {
  return (
    <EmptyState
      size="lg"
      className={className}
      icon={<ScanLine className="w-10 h-10 text-[#00e6b8]/70" />}
      badge="Welcome to AiVIS Cite Ledger"
      title="Run your first AI visibility audit"
      description="Paste your URL and AiVIS Cite Ledger will show you exactly which AI models cite your content, which ignore it, and the specific structural reasons why — with a traceable evidence record behind every finding."
      actions={[
        onRunScan
          ? { label: 'Run your first audit', onClick: onRunScan }
          : { label: 'Run your first audit', to: '/app/scan' },
        { label: 'See a sample report', to: '/sample-report', variant: 'secondary' },
      ]}
    />
  );
}

/** Prompt Intelligence — no analysis run yet */
export function EmptyStatePromptIntelligence({ className }: { className?: string }) {
  return (
    <EmptyState
      className={className}
      icon={<Brain className="w-9 h-9 text-violet-400/70" />}
      badge="No prompt data yet"
      title="Map how AI models interpret queries about your brand"
      description="Prompt Intelligence shows which query phrasings trigger citation inclusion, which get skipped, and which hand the answer to a competitor. Paste your URL above to generate your first prompt coverage map."
      actions={[
        { label: 'Analyze a URL now', to: '/app/scan' },
        { label: 'How Prompt Intelligence works', to: '/methodology', variant: 'secondary' },
      ]}
    />
  );
}

/** Dashboard — no audit history */
export function EmptyStateDashboard({ className }: { className?: string }) {
  return (
    <EmptyState
      size="lg"
      className={className}
      icon={<BarChart2 className="w-10 h-10 text-amber-400/70" />}
      badge="Your workspace is ready"
      title="Your AI visibility dashboard starts here"
      description={`Once you run an audit, this dashboard shows your CITE LEDGER score, which AI models cite you, your ${SCORING_FAMILY_COUNT || 'ten'}-family scoring breakdown, and trajectory over time. Every number is tied to traceable evidence — no guesswork.`}
      actions={[
        { label: 'Run your first audit', to: '/app/scan' },
        { label: 'Explore the methodology', to: '/methodology', variant: 'secondary' },
      ]}
    />
  );
}

/** Scan History — empty */
export function EmptyStateScanHistory({ className }: { className?: string }) {
  return (
    <EmptyState
      className={className}
      icon={<FileSearch className="w-9 h-9 text-[#00e6b8]/70" />}
      badge="No scans yet"
      title="Your scan history will appear here"
      description="Every audit you run is stored here with its CITE LEDGER score, evidence trail, and timestamp so you can track how your AI visibility changes as you make improvements."
      actions={[{ label: 'Run your first scan', to: '/app/scan' }]}
    />
  );
}

/** Reports — none generated */
export function EmptyStateReports({ className }: { className?: string }) {
  return (
    <EmptyState
      className={className}
      icon={<FileText className="w-9 h-9 text-emerald-400/70" />}
      badge="No reports yet"
      title="Shareable reports are generated after each audit"
      description="After running an audit, AiVIS Cite Ledger generates a report with your CITE LEDGER score, BRAG evidence items, failure classes, and remediation steps — with a permanent link to share with clients or your team."
      actions={[
        { label: 'Generate your first report', to: '/app/scan' },
        { label: 'View a sample report', to: '/sample-report', variant: 'secondary' },
      ]}
    />
  );
}

/** Competitors — none tracked */
export function EmptyStateCompetitors({ className }: { className?: string }) {
  return (
    <EmptyState
      className={className}
      icon={<Layers className="w-9 h-9 text-rose-400/70" />}
      badge="No competitors tracked"
      title="See who's displacing you in AI answers"
      description="Add your direct competitors to compare CITE LEDGER scores, find which prompt types they own, and identify citation gaps where you can take share back."
      actions={[{ label: 'Add your first competitor', to: '/app/competitors' }]}
    />
  );
}

/** Search / filter — no matching results */
export function EmptyStateNoResults({
  query,
  className,
  onClear,
}: {
  query?: string;
  className?: string;
  onClear?: () => void;
}) {
  return (
    <EmptyState
      size="sm"
      className={className}
      icon={<SearchX className="w-7 h-7 text-white/30" />}
      title={query ? `No results for "${query}"` : 'No results found'}
      description="Try a different search term, adjust your filters, or clear all filters to see everything."
      actions={onClear ? [{ label: 'Clear filters', onClick: onClear, variant: 'secondary' }] : []}
    />
  );
}

/** Tier gate — feature requires upgrade */
export function EmptyStatePermission({
  feature = 'this feature',
  requiredTier = 'Alignment',
  className,
}: {
  feature?: string;
  requiredTier?: string;
  className?: string;
}) {
  return (
    <EmptyState
      className={className}
      icon={<ShieldOff className="w-9 h-9 text-amber-400/70" />}
      badge={`${requiredTier} plan required`}
      title={`Unlock ${feature}`}
      description={`${feature} is available on the ${requiredTier} plan and above. Upgrade to access full prompt coverage mapping, competitor displacement analysis, and evidence-linked remediation.`}
      actions={[
        { label: `Upgrade to ${requiredTier}`, to: '/pricing' },
        { label: 'Compare plans', to: '/pricing', variant: 'secondary' },
      ]}
    />
  );
}
