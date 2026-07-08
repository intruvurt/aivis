/**
 * SiteProfileForm
 * Per-workspace query generation config — simplified for non-technical users.
 * Controls brand identity, site category, and which query families to generate.
 */
import React, { useState, useEffect, useCallback } from 'react';
import {
  Globe,
  Tag,
  Settings2,
  Loader2,
  CheckCircle,
  AlertCircle,
  ChevronDown,
  X,
  Plus,
} from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { useAuthStore } from '../stores/authStore.js';
import toast from 'react-hot-toast';
import type { SiteProfile, SiteType, QueryFamily } from '@aivis/shared-types';

const SITE_TYPE_OPTIONS: Array<{ value: SiteType; label: string; description: string }> = [
  {
    value: 'ai_citation_monitor',
    label: 'AI Citation Monitor',
    description: 'Tracks whether AI models cite your brand',
  },
  {
    value: 'ai_visibility_platform',
    label: 'AI Visibility Platform',
    description: 'Measures and improves AI answer presence',
  },
  {
    value: 'paid_ai_placement',
    label: 'Paid AI Placement',
    description: 'Advertising or sponsored answers inside AI',
  },
  {
    value: 'seo_audit_tool',
    label: 'SEO Audit Tool',
    description: 'Technical SEO analysis and site auditing',
  },
  {
    value: 'backlink_tool',
    label: 'Backlink Tool',
    description: 'Link analysis and link building software',
  },
  {
    value: 'content_analytics',
    label: 'Content Analytics',
    description: 'Content performance and intelligence platform',
  },
  {
    value: 'rank_tracker',
    label: 'Rank Tracker',
    description: 'Keyword ranking and SERP monitoring',
  },
  {
    value: 'agency_tool',
    label: 'Agency Tool',
    description: 'White-label or client reporting platform',
  },
  {
    value: 'ecommerce',
    label: 'Ecommerce Platform',
    description: 'Online store, marketplace, or product site',
  },
  {
    value: 'media_publisher',
    label: 'Publisher / Media Site',
    description: 'News, content, or editorial brand',
  },
  {
    value: 'general_saas',
    label: 'SaaS Product',
    description: 'General-purpose software as a service',
  },
];

const QUERY_FAMILY_OPTIONS: Array<{ value: QueryFamily; label: string; description: string }> = [
  {
    value: 'definition',
    label: 'Definition',
    description: '"What is X?" — brand awareness queries',
  },
  {
    value: 'how_it_works',
    label: 'How it works',
    description: '"How does X work?" — product education',
  },
  { value: 'features', label: 'Features', description: '"X features" — capability queries' },
  { value: 'pricing', label: 'Pricing', description: '"X pricing / plans" — buyer intent' },
  {
    value: 'comparison',
    label: 'Comparison',
    description: '"X vs competitors" — decision queries',
  },
  {
    value: 'alternatives',
    label: 'Alternatives',
    description: '"Alternatives to X" — competitive queries',
  },
  {
    value: 'reviews',
    label: 'Reviews',
    description: '"X reviews / is X worth it?" — trust queries',
  },
  { value: 'use_case', label: 'Use cases', description: '"X for agencies" — audience queries' },
  {
    value: 'problem_pain',
    label: 'Problem / pain',
    description: '"How to improve / fix / track" queries',
  },
  {
    value: 'category_leader',
    label: 'Category leader',
    description: '"Best X tools" — category comparison',
  },
];

const DEFAULT_PROFILE: SiteProfile = {
  site_name: '',
  brand_name: '',
  product_name: '',
  site_type: 'general_saas',
  aliases: [],
  include_branded_queries: true,
  use_brandless_queries: true,
  query_families: [
    'definition',
    'features',
    'pricing',
    'comparison',
    'alternatives',
    'reviews',
    'how_it_works',
    'use_case',
  ],
  exclude_terms: [],
  only_use_page_evidence: true,
  max_queries: 10,
  min_queries: 6,
  confidence_threshold: 0.7,
};

// ── Sub-components ────────────────────────────────────────────────────────────

const Toggle: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}> = ({ checked, onChange, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/35 disabled:opacity-40 disabled:cursor-not-allowed ${checked ? 'bg-gradient-to-r from-white/28 to-white/15' : 'bg-white/10'}`}
  >
    <span
      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white/80 shadow ring-0 transition duration-200 ${checked ? 'translate-x-5' : 'translate-x-0'}`}
    />
  </button>
);

const FieldRow: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({
  label,
  hint,
  children,
}) => (
  <div className="flex items-start justify-between gap-4 py-4 border-b border-white/[0.06] last:border-0">
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium text-white/85">{label}</p>
      {hint && <p className="text-xs text-white/40 mt-0.5 leading-relaxed">{hint}</p>}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const TextInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
}> = ({ value, onChange, placeholder, disabled }) => (
  <input
    type="text"
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    disabled={disabled}
    className="w-64 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/25 focus:outline-none focus:ring-1 focus:ring-white/20 disabled:opacity-40"
  />
);

const TagInput: React.FC<{
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}> = ({ values, onChange, placeholder }) => {
  const [draft, setDraft] = useState('');

  const add = () => {
    const trimmed = draft.trim();
    if (trimmed && !values.includes(trimmed)) {
      onChange([...values, trimmed]);
    }
    setDraft('');
  };

  return (
    <div className="w-64">
      <div className="flex flex-wrap gap-1.5 mb-2">
        {values.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-xs text-white/70"
          >
            {v}
            <button
              type="button"
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="text-white/40 hover:text-white/80"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add();
            }
          }}
          placeholder={placeholder ?? 'Add and press Enter'}
          className="flex-1 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2 text-sm text-white placeholder:text-white/25 focus:outline-none focus:ring-1 focus:ring-white/20"
        />
        <button
          type="button"
          onClick={add}
          className="rounded-xl bg-white/[0.06] border border-white/10 px-2.5 hover:bg-white/10 transition-colors"
        >
          <Plus className="h-4 w-4 text-white/60" />
        </button>
      </div>
    </div>
  );
};

// ── Main component ────────────────────────────────────────────────────────────

interface Props {
  workspaceId: string;
}

const SiteProfileForm: React.FC<Props> = ({ workspaceId }) => {
  const { token } = useAuthStore();
  const [profile, setProfile] = useState<SiteProfile>(DEFAULT_PROFILE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const patch = useCallback(<K extends keyof SiteProfile>(key: K, value: SiteProfile[K]) => {
    setProfile((prev) => ({ ...prev, [key]: value }));
    setDirty(true);
  }, []);

  useEffect(() => {
    if (!workspaceId || !token) return;
    apiFetch(`/api/v1/workspaces/${workspaceId}/site-profile`, { method: 'GET' })
      .then((r) => r.json())
      .then((res) => {
        if (res.success && res.data) {
          setProfile({ ...DEFAULT_PROFILE, ...res.data });
        }
      })
      .catch(() => {
        /* use defaults */
      })
      .finally(() => setLoading(false));
  }, [workspaceId, token]);

  const handleSave = async () => {
    if (!token) return;
    setSaving(true);
    try {
      const res = await apiFetch(`/api/v1/workspaces/${workspaceId}/site-profile`, {
        method: 'PUT',
        body: JSON.stringify(profile),
        headers: { 'Content-Type': 'application/json' },
      });
      const data = await res.json();
      if (data.success) {
        setDirty(false);
        toast.success('Site profile saved');
      } else {
        toast.error('Failed to save site profile');
      }
    } catch {
      toast.error('Failed to save site profile');
    } finally {
      setSaving(false);
    }
  };

  const toggleQueryFamily = (family: QueryFamily) => {
    const current = profile.query_families;
    const next = current.includes(family)
      ? current.filter((f) => f !== family)
      : [...current, family];
    patch('query_families', next);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 text-white/30 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Identity */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-9 w-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center">
            <Globe className="h-4 w-4 text-white/50" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white/90">Brand identity</h3>
            <p className="text-xs text-white/40">
              How the pipeline identifies your brand in AI answers
            </p>
          </div>
        </div>

        <FieldRow label="Site name" hint="The public name of your website or workspace.">
          <TextInput
            value={profile.site_name}
            onChange={(v) => patch('site_name', v)}
            placeholder="e.g. AiVIS"
          />
        </FieldRow>
        <FieldRow
          label="Brand name"
          hint="The primary brand token used in queries and display. Keep it short."
        >
          <TextInput
            value={profile.brand_name}
            onChange={(v) => patch('brand_name', v)}
            placeholder="e.g. AiVIS"
          />
        </FieldRow>
        <FieldRow
          label="Product name"
          hint="Full product or service name for pricing and review queries (optional)."
        >
          <TextInput
            value={profile.product_name ?? ''}
            onChange={(v) => patch('product_name', v)}
            placeholder="e.g. AiVIS Cite Ledger"
          />
        </FieldRow>
        <FieldRow
          label="Brand aliases"
          hint="Other names or spellings the pipeline should recognize. Press Enter after each."
        >
          <TagInput
            values={profile.aliases}
            onChange={(v) => patch('aliases', v)}
            placeholder="Add alias"
          />
        </FieldRow>
      </div>

      {/* Site type */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-9 w-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center">
            <Tag className="h-4 w-4 text-white/50" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white/90">Site type</h3>
            <p className="text-xs text-white/40">
              Controls which query categories the pipeline generates
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SITE_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => patch('site_type', opt.value)}
              className={`text-left rounded-xl px-4 py-3 border transition-all ${
                profile.site_type === opt.value
                  ? 'border-white/30 bg-white/[0.08]'
                  : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]'
              }`}
            >
              <p
                className={`text-sm font-medium ${profile.site_type === opt.value ? 'text-white' : 'text-white/70'}`}
              >
                {opt.label}
              </p>
              <p className="text-[11px] text-white/35 mt-0.5 leading-relaxed">{opt.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Query families */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-9 w-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center">
            <Settings2 className="h-4 w-4 text-white/50" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white/90">Query families</h3>
            <p className="text-xs text-white/40">
              Which kinds of questions the pipeline generates. Uncheck any that don't apply to your
              site.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {QUERY_FAMILY_OPTIONS.map((opt) => {
            const active = profile.query_families.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => toggleQueryFamily(opt.value)}
                className={`text-left flex items-start gap-3 rounded-xl px-4 py-3 border transition-all ${
                  active
                    ? 'border-white/20 bg-white/[0.05]'
                    : 'border-white/[0.04] bg-transparent hover:bg-white/[0.03]'
                }`}
              >
                <div
                  className={`mt-0.5 h-4 w-4 shrink-0 rounded-md border flex items-center justify-center transition-all ${active ? 'border-white/40 bg-white/20' : 'border-white/15'}`}
                >
                  {active && <div className="h-2 w-2 rounded-sm bg-white/80" />}
                </div>
                <div>
                  <p
                    className={`text-sm font-medium ${active ? 'text-white/90' : 'text-white/45'}`}
                  >
                    {opt.label}
                  </p>
                  <p className="text-[11px] text-white/30 mt-0.5">{opt.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Query options */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3 mb-5">
          <div className="h-9 w-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center">
            <Settings2 className="h-4 w-4 text-white/50" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white/90">Query options</h3>
            <p className="text-xs text-white/40">Fine-tune how queries are generated</p>
          </div>
        </div>

        <FieldRow
          label="Include branded queries"
          hint="Queries that mention your brand by name (pricing, reviews, comparison)."
        >
          <Toggle
            checked={profile.include_branded_queries}
            onChange={(v) => patch('include_branded_queries', v)}
          />
        </FieldRow>
        <FieldRow
          label="Include category queries"
          hint="General category queries that don't mention your brand (best X tools, X alternatives)."
        >
          <Toggle
            checked={profile.use_brandless_queries}
            onChange={(v) => patch('use_brandless_queries', v)}
          />
        </FieldRow>
        <FieldRow
          label="Use page evidence only"
          hint="Keep the classifier grounded in what's on your page. Recommended on."
        >
          <Toggle
            checked={profile.only_use_page_evidence}
            onChange={(v) => patch('only_use_page_evidence', v)}
          />
        </FieldRow>
        <FieldRow
          label="Exclude terms"
          hint="Words or phrases that must never appear in generated queries."
        >
          <TagInput
            values={profile.exclude_terms}
            onChange={(v) => patch('exclude_terms', v)}
            placeholder="Add term"
          />
        </FieldRow>
        <FieldRow label="Max queries" hint="Upper limit on queries generated per audit (4–20).">
          <input
            type="number"
            min={4}
            max={20}
            value={profile.max_queries}
            onChange={(e) => patch('max_queries', Number(e.target.value))}
            className="w-20 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2 text-sm text-white text-center focus:outline-none focus:ring-1 focus:ring-white/20"
          />
        </FieldRow>
      </div>

      {/* Save bar */}
      <div
        className={`sticky bottom-4 flex items-center justify-between rounded-2xl border px-6 py-4 backdrop-blur-sm transition-all ${dirty ? 'border-white/20 bg-black/60' : 'border-transparent bg-transparent'}`}
      >
        {dirty ? <p className="text-xs text-white/50">Unsaved changes</p> : <span />}
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || !dirty}
          className="flex items-center gap-2 rounded-xl bg-white text-black px-5 py-2.5 text-sm font-semibold hover:bg-white/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle className="h-4 w-4" />
          )}
          {saving ? 'Saving…' : 'Save profile'}
        </button>
      </div>
    </div>
  );
};

export default SiteProfileForm;
