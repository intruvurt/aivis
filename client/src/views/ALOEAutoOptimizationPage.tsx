import React, { useState, useEffect } from 'react';
import { Zap, Bell, RefreshCw, Shield, Loader2, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import AppPageFrame from '../components/AppPageFrame.js';
import { apiFetch } from '../utils/api.js';

// ── Types ─────────────────────────────────────────────────────────────────────

interface AloeSettings {
  auto_generate_answerpacks: boolean;
  auto_deploy_edge: boolean;
  weekly_retest: boolean;
  deployment_mode: 'safe' | 'assisted' | 'autonomous';
  // Flat keys, matching GET/PUT /api/aloe/settings on the server.
  notify_citation_loss: boolean;
  notify_competitor_overtake: boolean;
  notify_new_opportunity: boolean;
}

type AloeNotificationKey =
  'notify_citation_loss' | 'notify_competitor_overtake' | 'notify_new_opportunity';

const DEPLOYMENT_MODES: {
  id: AloeSettings['deployment_mode'];
  label: string;
  desc: string;
  badge: string;
  badgeColor: string;
}[] = [
  {
    id: 'safe',
    label: 'Safe',
    desc: 'Generate fix recommendations, no automatic deployment. You approve every change.',
    badge: 'Review required',
    badgeColor: 'text-emerald-400 border-emerald-400/25 bg-emerald-400/10',
  },
  {
    id: 'assisted',
    label: 'Assisted',
    desc: 'Auto-generate AnswerPacks and schema drafts. Edge injection requires your approval.',
    badge: 'Semi-automatic',
    badgeColor: 'text-amber-400 border-amber-400/25 bg-amber-400/10',
  },
  {
    id: 'autonomous',
    label: 'Autonomous',
    desc: 'Full closed-loop operation. AiVIS Cite Ledger discovers, fixes, deploys, and re-tests without manual steps.',
    badge: 'Fully autonomous',
    badgeColor: 'text-rose-400 border-rose-400/25 bg-rose-400/10',
  },
];

// ── Toggle ────────────────────────────────────────────────────────────────────

function Toggle({
  value,
  onChange,
  disabled,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      role="switch"
      aria-checked={value}
      disabled={disabled}
      onClick={() => onChange(!value)}
      className={`relative w-11 h-6 rounded-full transition-colors duration-200 ${
        value ? 'bg-[#f4b860]' : 'bg-[#2a2a2a]'
      } disabled:opacity-50`}
    >
      <span
        className={`absolute top-1 w-4 h-4 rounded-full bg-[#0f0f0f] shadow transition-transform duration-200 ${
          value ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function ToggleRow({
  label,
  desc,
  value,
  onChange,
  saving,
}: {
  label: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
  saving?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-4 border-b border-[#f4b860]/08 last:border-0">
      <div>
        <p className="text-sm font-medium text-[#ffe5c1]">{label}</p>
        <p className="text-xs text-[#ffe5c1]/40 mt-0.5">{desc}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {saving && <Loader2 className="w-3 h-3 animate-spin text-[#f4b860]/60" />}
        <Toggle value={value} onChange={onChange} disabled={saving} />
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

const DEFAULT_SETTINGS: AloeSettings = {
  auto_generate_answerpacks: false,
  auto_deploy_edge: false,
  weekly_retest: true,
  deployment_mode: 'safe',
  notify_citation_loss: true,
  notify_competitor_overtake: true,
  notify_new_opportunity: true,
};

export default function ALOEAutoOptimizationPage() {
  const [settings, setSettings] = useState<AloeSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/aloe/settings')
      .then((r) => r.json())
      .then((res) => {
        // Merge over defaults so a partial or older payload can never leave a
        // field undefined (that crashed the page with "Page failed to load").
        if (!cancelled) setSettings({ ...DEFAULT_SETTINGS, ...(res?.settings ?? {}) });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const save = async (updated: AloeSettings) => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await apiFetch('/api/aloe/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch {
      setError('Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const update = (patch: Partial<AloeSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    save(next);
  };

  const updateNotif = (key: AloeNotificationKey, value: boolean) => update({ [key]: value });

  return (
    <AppPageFrame
      icon={Zap}
      title="Auto-Optimize"
      subtitle="Choose how automatic you want fixes to be, from manual approval to full autonomous remediation."
      maxWidthClass="max-w-3xl"
    >
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-[#ffe5c1]/40 py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading settings…
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <section className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
            <p className="text-[10px] uppercase tracking-[0.22em] text-[#ffe5c1]/45">
              How to use this page
            </p>
            <div className="mt-2 space-y-1.5 text-xs text-[#ffe5c1]/72">
              <p>1. Pick a deployment mode that matches your risk tolerance.</p>
              <p>2. Turn on only the automations you want this week.</p>
              <p>3. Keep Weekly Re-Test enabled so gains do not silently regress.</p>
            </div>
            <p className="mt-3 text-[11px] text-[#ffe5c1]/55">
              Write and autonomous ALOE operations require Alignment+ access.{' '}
              <Link to="/pricing#alignment" className="text-[#f4b860] hover:text-[#ffe5c1]">
                View plans
              </Link>
              .
            </p>
          </section>

          {/* Save feedback */}
          {saved && (
            <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl px-4 py-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span className="text-sm text-emerald-300">Settings saved.</span>
            </div>
          )}
          {error && (
            <div className="flex items-center gap-2 bg-rose-500/10 border border-rose-500/20 rounded-2xl px-4 py-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400" />
              <span className="text-sm text-rose-300">{error}</span>
            </div>
          )}

          {/* Deployment mode */}
          <section className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
            <div className="flex items-center gap-2 mb-4">
              <Shield className="w-4 h-4 text-[#f4b860]" />
              <span className="text-sm font-semibold text-[#ffe5c1]">Deployment Mode</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {DEPLOYMENT_MODES.map((mode) => {
                const selected = settings.deployment_mode === mode.id;
                return (
                  <button
                    key={mode.id}
                    onClick={() => update({ deployment_mode: mode.id })}
                    className={`text-left p-4 rounded-[16px] border transition-all ${
                      selected
                        ? 'border-[#f4b860]/40 bg-[#f4b860]/08'
                        : 'border-[#f4b860]/10 bg-transparent hover:border-[#f4b860]/25'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span
                        className={`text-sm font-bold ${selected ? 'text-[#f4b860]' : 'text-[#ffe5c1]'}`}
                      >
                        {mode.label}
                      </span>
                      {selected && <CheckCircle2 className="w-4 h-4 text-[#f4b860]" />}
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full border ${mode.badgeColor} font-semibold mb-2 inline-block`}
                    >
                      {mode.badge}
                    </span>
                    <p className="text-xs text-[#ffe5c1]/40 leading-relaxed mt-1">{mode.desc}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Core toggles */}
          <section className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] px-5 pt-3 pb-1">
            <div className="flex items-center gap-2 py-3 mb-1">
              <RefreshCw className="w-4 h-4 text-[#f4b860]" />
              <span className="text-sm font-semibold text-[#ffe5c1]">Engine Controls</span>
            </div>
            <ToggleRow
              label="Auto-Generate AnswerPacks"
              desc="Automatically create structured answer blocks for detected gaps."
              value={settings.auto_generate_answerpacks}
              onChange={(v) => update({ auto_generate_answerpacks: v })}
              saving={saving}
            />
            <ToggleRow
              label="Auto-Deploy via Edge"
              desc="Push approved AnswerPacks to the edge injection layer automatically."
              value={settings.auto_deploy_edge}
              onChange={(v) => update({ auto_deploy_edge: v })}
              saving={saving}
            />
            <ToggleRow
              label="Weekly Re-Test"
              desc="Re-run all tracked prompts every 7 days to detect regression or improvement."
              value={settings.weekly_retest}
              onChange={(v) => update({ weekly_retest: v })}
              saving={saving}
            />
          </section>

          {/* Notifications */}
          <section className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] px-5 pt-3 pb-1">
            <div className="flex items-center gap-2 py-3 mb-1">
              <Bell className="w-4 h-4 text-[#f4b860]" />
              <span className="text-sm font-semibold text-[#ffe5c1]">Notifications</span>
            </div>
            <ToggleRow
              label="Citation lost"
              desc="Alert me when a page stops being cited for a tracked query."
              value={settings.notify_citation_loss}
              onChange={(v) => updateNotif('notify_citation_loss', v)}
              saving={saving}
            />
            <ToggleRow
              label="Competitor overtakes me"
              desc="Alert me when a competitor is cited where I used to be."
              value={settings.notify_competitor_overtake}
              onChange={(v) => updateNotif('notify_competitor_overtake', v)}
              saving={saving}
            />
            <ToggleRow
              label="New opportunity"
              desc="Alert me when a new citation gap I can fix is found."
              value={settings.notify_new_opportunity}
              onChange={(v) => updateNotif('notify_new_opportunity', v)}
              saving={saving}
            />
          </section>
        </div>
      )}
    </AppPageFrame>
  );
}
