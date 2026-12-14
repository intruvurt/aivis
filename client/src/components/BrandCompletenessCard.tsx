import { Link } from 'react-router-dom';
import { Palette, ChevronRight, CheckCircle2 } from 'lucide-react';
import type { FeatureStatusData } from '../hooks/useFeatureStatus.js';

const FIELD_LABELS: Record<string, string> = {
  company_name: 'Company name',
  logo: 'Logo',
  primary_color: 'Primary color',
  accent_color: 'Accent color',
  website_url: 'Website URL',
  contact_email: 'Contact email',
  tagline: 'Tagline',
};

interface BrandCompletenessCardProps {
  branding: FeatureStatusData['branding'];
  accentClass?: string;
  borderClass?: string;
  /** Link target for editing brand details. */
  editTo?: string;
}

/**
 * Guides the user to complete their brand/org profile. Brand details power
 * white-label exports and a personalized, brand-specific UX for agency/SMB
 * results. Only fully hidden once the profile is complete.
 */
export default function BrandCompletenessCard({
  branding,
  accentClass = 'text-violet-400',
  borderClass = 'border-violet-500/25',
  editTo = '/app/settings?section=profile',
}: BrandCompletenessCardProps) {
  if (!branding) return null;

  const completeness = Math.max(0, Math.min(100, branding.completeness ?? 0));
  const missing = branding.missing ?? [];
  const complete = completeness >= 100;

  // Fully complete → compact confirmation; otherwise → guidance.
  if (complete) {
    return (
      <div className={`rounded-2xl border ${borderClass} bg-charcoal-deep/50 p-4`}>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <p className="text-sm text-white/75">
            Brand profile complete, {branding.companyName || 'your brand'} is applied to exports &
            reports.
          </p>
          <Link
            to={editTo}
            className={`ml-auto text-xs ${accentClass} hover:underline inline-flex items-center gap-0.5`}
          >
            Edit <ChevronRight className="h-3 w-3" />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-2xl border ${borderClass} bg-gradient-to-br from-violet-500/10 to-transparent p-5`}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <Palette className={`h-4 w-4 ${accentClass}`} />
          <h2 className="text-sm font-semibold text-white/85">Complete your brand profile</h2>
        </div>
        <span className="text-xs text-white/50">{completeness}%</span>
      </div>

      <p className="text-xs text-white/55 leading-relaxed mb-3">
        Add your brand details to personalize your dashboard and apply
        {branding.available
          ? ' white-label branding to exports and client reports.'
          : ' your brand across reports, white-label exports unlock on Signal and above.'}
      </p>

      <div className="relative h-2 rounded-full bg-white/8 overflow-hidden mb-3">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-violet-500/70 to-fuchsia-500/60 transition-all duration-500"
          style={{ width: `${completeness}%` }}
        />
      </div>

      {missing.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {missing.slice(0, 6).map((field) => (
            <span
              key={field}
              className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-white/55"
            >
              {FIELD_LABELS[field] || field}
            </span>
          ))}
        </div>
      )}

      <Link
        to={editTo}
        className={`inline-flex items-center gap-1 rounded-lg border ${borderClass} bg-violet-500/15 px-3 py-1.5 text-xs font-medium ${accentClass} hover:bg-violet-500/25 transition`}
      >
        Add brand details <ChevronRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
