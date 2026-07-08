import React, { useState, useEffect, useCallback } from 'react';
import { useAuthStore } from '../stores/authStore.js';
import { API_URL } from '../config.js';
import ModalPanel from './ModalPanel.js';
import {
  Fingerprint,
  Shield,
  Plus,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ChevronDown,
  ChevronUp,
  Globe,
  User,
  Hash,
  Link2,
  Search,
  X,
  BookOpen,
  KeyRound,
} from 'lucide-react';
import type { EntityFingerprint, BlocklistEntry, CollisionCluster } from '@aivis/shared-types';

type KgKeyStatusResponse = {
  success: boolean;
  configured: boolean;
  key_hint?: string | null;
  updated_at?: string | null;
};

type KgWorkbenchIntent = 'edit' | 'remove' | 'clarify';

type KgWorkbenchEntity = {
  kg_id: string;
  name: string;
  types: string[];
  description: string;
  detailed_description: string;
  url?: string;
  image_url?: string;
  result_score: number;
};

type KgWorkbenchResponse = {
  success: boolean;
  key_source: 'user' | 'environment';
  workspace: {
    brand_name: string;
    canonical_domain: string;
  };
  entity_match: KgWorkbenchEntity | null;
  candidates: KgWorkbenchEntity[];
  plan: {
    summary: string;
    disclaimer: string;
    evidenceActions: string[];
    offsiteActions: string[];
    submissionNotes: string[];
    riskFlags: string[];
  };
};

/* ── API helpers ──────────────────────────────────────────────────────────── */

function authHeaders(): HeadersInit {
  const token = useAuthStore.getState().token;
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function apiFetchJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { ...authHeaders(), ...(init.headers || {}) },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any).error || `Request failed (${res.status})`);
  }
  return res.json();
}

/* ── Social platform list ─────────────────────────────────────────────────── */
const SOCIAL_PLATFORMS = [
  'twitter',
  'linkedin',
  'github',
  'youtube',
  'facebook',
  'instagram',
  'tiktok',
  'mastodon',
] as const;

const KG_SIGNAL_GAINS = [
  'recognizable',
  'resolvable',
  'clusterable',
  'retrievable by AI systems and search engines',
] as const;

const KG_RESOLUTION_SOURCES = [
  'Google KG Search API',
  'Wikidata',
  'OpenAlex',
  'Diffbot',
  'Clearbit',
  'Crunchbase',
  'custom vector graph',
] as const;

const KG_INJECTION_TARGETS = [
  'JSON-LD',
  'sitemap metadata',
  'semantic chunks',
  'embeddings',
  'citation graph',
  'vector DB',
  'agent memory',
  'retrieval pipelines',
] as const;

const KG_CONSISTENCY_SURFACES = [
  'title tags',
  'H1',
  'OpenGraph',
  'Twitter cards',
  'GitHub org',
  'docs',
  'blog',
  'schema',
  'social bios',
] as const;

const KG_CITABLE_ASSETS = [
  'original datasets',
  'benchmarks',
  'experiments',
  'tools',
  'audits',
  'statistics',
  'technical explanations',
] as const;

/* ── Anchor score ring ────────────────────────────────────────────────────── */
function AnchorScoreRing({ score }: { score: number }) {
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = score >= 60 ? '#10b981' : score >= 30 ? '#f59e0b' : '#ef4444';
  return (
    <div className="relative flex items-center justify-center">
      <svg width={80} height={80} className="-rotate-90">
        <circle
          cx={40}
          cy={40}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={5}
        />
        <circle
          cx={40}
          cy={40}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={5}
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-all duration-700"
        />
      </svg>
      <span className="absolute text-lg font-bold text-white">{score}</span>
    </div>
  );
}

/* ── Main component ───────────────────────────────────────────────────────── */
export default function EntityFingerprintPanel() {
  const [fingerprint, setFingerprint] = useState<EntityFingerprint | null>(null);
  const [blocklist, setBlocklist] = useState<BlocklistEntry[]>([]);
  const [anchorScore, setAnchorScore] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Form state
  const [brandName, setBrandName] = useState('');
  const [canonicalDomain, setCanonicalDomain] = useState('');
  const [founderName, setFounderName] = useState('');
  const [socialHandles, setSocialHandles] = useState<Record<string, string>>({});
  const [wikidataId, setWikidataId] = useState('');
  const [googleKgId, setGoogleKgId] = useState('');
  const [schemaOrgId, setSchemaOrgId] = useState('');
  const [productCategory, setProductCategory] = useState('');
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState('');

  // Blocklist form
  const [blPattern, setBlPattern] = useState('');
  const [blType, setBlType] = useState<'name' | 'domain' | 'keyword' | 'entity_type'>('name');
  const [blReason, setBlReason] = useState('');

  // Collision detection
  const [scanning, setScanning] = useState(false);
  const [collisions, setCollisions] = useState<CollisionCluster[]>([]);
  const [showCollisions, setShowCollisions] = useState(false);

  // Section toggles
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showBlocklist, setShowBlocklist] = useState(false);
  const [kgKeyConfigured, setKgKeyConfigured] = useState(false);
  const [kgKeyHint, setKgKeyHint] = useState('');
  const [kgApiKeyInput, setKgApiKeyInput] = useState('');
  const [kgSaving, setKgSaving] = useState(false);
  const [kgDeleting, setKgDeleting] = useState(false);
  const [kgWizardOpen, setKgWizardOpen] = useState(false);
  const [kgBriefLoading, setKgBriefLoading] = useState(false);
  const [kgDesiredAction, setKgDesiredAction] = useState<KgWorkbenchIntent>('clarify');
  const [kgTargetField, setKgTargetField] = useState('description');
  const [kgCurrentClaim, setKgCurrentClaim] = useState('');
  const [kgDesiredClaim, setKgDesiredClaim] = useState('');
  const [kgSupportUrlsText, setKgSupportUrlsText] = useState('');
  const [kgNotes, setKgNotes] = useState('');
  const [kgBrief, setKgBrief] = useState<KgWorkbenchResponse | null>(null);

  /* ── Load fingerprint + blocklist ───────────────────────────────────── */
  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [fpRes, blRes, kgRes] = await Promise.all([
        apiFetchJson<{
          success: boolean;
          fingerprint: EntityFingerprint | null;
          anchor_score: number;
        }>('/api/entity/fingerprint'),
        apiFetchJson<{ success: boolean; blocklist: BlocklistEntry[] }>('/api/entity/blocklist'),
        apiFetchJson<KgKeyStatusResponse>('/api/entity/kg-key'),
      ]);
      if (fpRes.fingerprint) {
        setFingerprint(fpRes.fingerprint);
        setBrandName(fpRes.fingerprint.brand_name);
        setCanonicalDomain(fpRes.fingerprint.canonical_domain);
        setFounderName(fpRes.fingerprint.founder_name || '');
        setSocialHandles(fpRes.fingerprint.social_handles || {});
        setWikidataId(fpRes.fingerprint.wikidata_id || '');
        setGoogleKgId(fpRes.fingerprint.google_kg_id || '');
        setSchemaOrgId(fpRes.fingerprint.schema_org_id || '');
        setProductCategory(fpRes.fingerprint.product_category || '');
        setKeywords(fpRes.fingerprint.description_keywords || []);
      }
      setAnchorScore(fpRes.anchor_score || 0);
      setBlocklist(blRes.blocklist || []);
      setKgKeyConfigured(Boolean(kgRes.configured));
      setKgKeyHint(kgRes.key_hint || '');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  /* ── Save fingerprint ───────────────────────────────────────────────── */
  const handleSave = async () => {
    if (!brandName.trim() || !canonicalDomain.trim()) {
      setError('Brand name and canonical domain are required.');
      return;
    }
    setSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await apiFetchJson<{
        success: boolean;
        fingerprint: EntityFingerprint;
        anchor_score: number;
      }>('/api/entity/fingerprint', {
        method: 'PUT',
        body: JSON.stringify({
          brand_name: brandName.trim(),
          canonical_domain: canonicalDomain.trim(),
          founder_name: founderName.trim(),
          social_handles: socialHandles,
          wikidata_id: wikidataId.trim(),
          google_kg_id: googleKgId.trim(),
          schema_org_id: schemaOrgId.trim(),
          product_category: productCategory.trim(),
          description_keywords: keywords,
        }),
      });
      setFingerprint(res.fingerprint);
      setAnchorScore(res.anchor_score);
      setSuccessMsg('Entity fingerprint saved');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveKgKey = async () => {
    if (kgApiKeyInput.trim().length < 20) {
      setError('Enter a valid Google Knowledge Graph API key.');
      return;
    }
    setKgSaving(true);
    setError('');
    setSuccessMsg('');
    try {
      const res = await apiFetchJson<KgKeyStatusResponse>('/api/entity/kg-key', {
        method: 'PUT',
        body: JSON.stringify({ api_key: kgApiKeyInput.trim() }),
      });
      setKgKeyConfigured(Boolean(res.configured));
      setKgKeyHint(res.key_hint || '');
      setKgApiKeyInput('');
      setSuccessMsg('Google KG key saved for this workspace.');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setKgSaving(false);
    }
  };

  const handleDeleteKgKey = async () => {
    setKgDeleting(true);
    setError('');
    setSuccessMsg('');
    try {
      await apiFetchJson<KgKeyStatusResponse>('/api/entity/kg-key', { method: 'DELETE' });
      setKgKeyConfigured(false);
      setKgKeyHint('');
      setKgApiKeyInput('');
      setSuccessMsg('Google KG key deleted.');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setKgDeleting(false);
    }
  };

  const handleGenerateKgBrief = async () => {
    if (!brandName.trim() || !canonicalDomain.trim()) {
      setError('Save a brand name and canonical domain before generating a KG brief.');
      return;
    }

    setKgBriefLoading(true);
    setError('');
    setSuccessMsg('');

    try {
      const supportUrls = kgSupportUrlsText
        .split(/[\n,]+/)
        .map((entry) => entry.trim())
        .filter(Boolean);

      const response = await apiFetchJson<KgWorkbenchResponse>('/api/entity/kg-workbench/brief', {
        method: 'POST',
        body: JSON.stringify({
          brand_name: brandName.trim(),
          canonical_domain: canonicalDomain.trim(),
          desired_action: kgDesiredAction,
          target_field: kgTargetField.trim(),
          current_claim: kgCurrentClaim.trim(),
          desired_claim: kgDesiredClaim.trim(),
          support_urls: supportUrls,
          notes: kgNotes.trim(),
        }),
      });

      setKgBrief(response);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setKgBriefLoading(false);
    }
  };

  /* ── Add keyword ────────────────────────────────────────────────────── */
  const addKeyword = () => {
    const kw = keywordInput.trim();
    if (kw.length >= 2 && !keywords.includes(kw) && keywords.length < 20) {
      setKeywords([...keywords, kw]);
      setKeywordInput('');
    }
  };

  /* ── Social handle update ───────────────────────────────────────────── */
  const updateSocial = (platform: string, value: string) => {
    setSocialHandles((prev) => ({ ...prev, [platform]: value }));
  };

  /* ── Blocklist add ──────────────────────────────────────────────────── */
  const addBlocklistEntry = async () => {
    if (!blPattern.trim()) return;
    setError('');
    try {
      await apiFetchJson('/api/entity/blocklist', {
        method: 'POST',
        body: JSON.stringify({ pattern: blPattern.trim(), type: blType, reason: blReason.trim() }),
      });
      setBlPattern('');
      setBlReason('');
      await loadData();
    } catch (err: any) {
      setError(err.message);
    }
  };

  /* ── Blocklist remove ───────────────────────────────────────────────── */
  const removeBlockEntry = async (id: string) => {
    try {
      await apiFetchJson(`/api/entity/blocklist/${id}`, { method: 'DELETE' });
      setBlocklist((prev) => prev.filter((e) => e.id !== id));
    } catch (err: any) {
      setError(err.message);
    }
  };

  /* ── Collision detection ────────────────────────────────────────────── */
  const runCollisionScan = async () => {
    if (!brandName.trim()) return;
    setScanning(true);
    setError('');
    try {
      const res = await apiFetchJson<{
        success: boolean;
        result: {
          collisions: CollisionCluster[];
          anchor_score: number;
          suggested_blocklist: any[];
        };
      }>('/api/entity/detect-collisions', {
        method: 'POST',
        body: JSON.stringify({
          brand_name: brandName.trim(),
          canonical_domain: canonicalDomain.trim(),
        }),
      });
      setCollisions(res.result.collisions || []);
      setAnchorScore(res.result.anchor_score);
      setShowCollisions(true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setScanning(false);
    }
  };

  /* ── Accept collision blocklist suggestions ─────────────────────────── */
  const acceptSuggestions = async (
    entries: Array<{ pattern: string; type: string; reason: string }>
  ) => {
    try {
      await apiFetchJson('/api/entity/accept-blocklist', {
        method: 'POST',
        body: JSON.stringify({ entries }),
      });
      await loadData();
      setShowCollisions(false);
      setSuccessMsg('Blocklist entries added from collision scan');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
        <span className="ml-2 text-sm text-white/40">Loading entity fingerprint…</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ── Header with anchor score ─────────────────────────────────── */}
      <section className="rounded-2xl border border-white/10 bg-charcoal p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Fingerprint className="h-5 w-5 text-cyan-400" />
              <h3 className="text-base font-semibold text-white">Entity Fingerprint</h3>
            </div>
            <p className="text-xs text-white/50 max-w-lg">
              Canonicalize your machine identity before you optimize for citations. This panel
              strengthens entity resolution so audits, authority checks, and competitor tracking
              attach to <em>your</em> entity instead of similarly named entities.
            </p>
          </div>
          <div className="text-center shrink-0">
            <AnchorScoreRing score={anchorScore} />
            <p className="mt-1 text-[10px] uppercase tracking-wider text-white/40">Anchor score</p>
          </div>
        </div>

        {/* Status messages */}
        {error && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-400">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" /> {error}
          </div>
        )}
        {successMsg && (
          <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-xs text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> {successMsg}
          </div>
        )}
      </section>

      {/* ── Core identity fields ─────────────────────────────────────── */}
      <section className="rounded-2xl border border-white/10 bg-charcoal p-5 space-y-4">
        <h4 className="flex items-center gap-2 text-sm font-medium text-white">
          <Globe className="h-4 w-4 text-white/60" /> Core identity
        </h4>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-xs text-white/50 mb-1">Brand name *</label>
            <input
              type="text"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="AiVIS Cite Ledger"
              maxLength={200}
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-white/50 mb-1">Canonical domain *</label>
            <input
              type="text"
              value={canonicalDomain}
              onChange={(e) => setCanonicalDomain(e.target.value)}
              placeholder="aivis.biz"
              maxLength={255}
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-white/50 mb-1">Founder / key person</label>
            <input
              type="text"
              value={founderName}
              onChange={(e) => setFounderName(e.target.value)}
              placeholder="Mase"
              maxLength={200}
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs text-white/50 mb-1">Product category</label>
            <input
              type="text"
              value={productCategory}
              onChange={(e) => setProductCategory(e.target.value)}
              placeholder="AI Visibility Audit"
              maxLength={200}
              className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Social handles */}
        <div>
          <label className="block text-xs text-white/50 mb-2">Social handles</label>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {SOCIAL_PLATFORMS.map((platform) => (
              <div key={platform} className="flex items-center gap-1.5">
                <span className="text-[10px] text-white/40 w-16 shrink-0 capitalize">
                  {platform}
                </span>
                <input
                  type="text"
                  value={socialHandles[platform] || ''}
                  onChange={(e) => updateSocial(platform, e.target.value)}
                  placeholder={`@handle`}
                  className="w-full rounded border border-white/8 bg-white/[0.03] px-2 py-1 text-xs text-white placeholder-white/20 focus:border-cyan-400/40 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Description keywords */}
        <div>
          <label className="block text-xs text-white/50 mb-1">
            Description keywords <span className="text-white/30">({keywords.length}/20)</span>
          </label>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {keywords.map((kw) => (
              <span
                key={kw}
                className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-xs text-white/70"
              >
                {kw}
                <button
                  type="button"
                  onClick={() => setKeywords(keywords.filter((k) => k !== kw))}
                  className="text-white/30 hover:text-red-400"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), addKeyword())}
              placeholder="e.g. AI visibility, citation testing, AEO"
              className="flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
            />
            <button
              type="button"
              onClick={addKeyword}
              className="rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-white/60 hover:text-white hover:bg-white/10 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.04] p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h5 className="text-sm font-medium text-cyan-100">Google Knowledge Graph API Key</h5>
              <p className="mt-1 text-xs text-cyan-50/70">
                Optional but recommended. A KG key improves disambiguation coverage; it does not
                directly create citations or change rankings. Your key is encrypted and isolated to
                this workspace context.
              </p>
            </div>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide ${kgKeyConfigured ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300' : 'border-amber-400/30 bg-amber-500/10 text-amber-300'}`}
            >
              {kgKeyConfigured ? 'Configured' : 'Not configured'}
            </span>
          </div>

          {kgKeyConfigured && kgKeyHint && (
            <p className="text-xs text-white/65">
              Active key: <span className="font-mono text-cyan-200">{kgKeyHint}</span>
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="password"
              value={kgApiKeyInput}
              onChange={(e) => setKgApiKeyInput(e.target.value)}
              placeholder="Paste Google KG API key"
              className="flex-1 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
              name="aivis-google-kg-api-key"
              autoComplete="off"
              data-1p-ignore
              data-lpignore="true"
            />
            <button
              type="button"
              onClick={handleSaveKgKey}
              disabled={kgSaving || kgApiKeyInput.trim().length < 20}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 px-3 py-2 text-xs text-cyan-100 hover:bg-cyan-500/30 transition-colors disabled:opacity-50"
            >
              {kgSaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
              Save key
            </button>
            <button
              type="button"
              onClick={handleDeleteKgKey}
              disabled={kgDeleting || !kgKeyConfigured}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 text-xs text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors disabled:opacity-50"
            >
              {kgDeleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Remove key
            </button>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-white/10 bg-white/[0.03] p-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-medium text-white/80">Knowledge panel correction wizard</p>
              <p className="mt-1 text-[11px] text-white/55">
                Build evidence-backed edit, remove, or clarify briefs from observed entity
                conflicts. Use this when identity resolution fails across external knowledge
                surfaces.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setKgWizardOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs text-cyan-100 hover:bg-cyan-500/25 transition-colors"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Launch KG wizard
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <a
              href="https://console.cloud.google.com/apis/library/kgsearch.googleapis.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/75 hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <Link2 className="h-3 w-3" /> Enable KG API
            </a>
            <a
              href="https://developers.google.com/knowledge-graph"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/75 hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <Link2 className="h-3 w-3" /> Official docs
            </a>
            <a
              href="/blogs/how-to-get-a-google-knowledge-graph-api-key-for-entity-disambiguation"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] text-white/75 hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <BookOpen className="h-3 w-3" /> 3-minute setup guide
            </a>
          </div>

          <div className="rounded-lg border border-cyan-400/20 bg-cyan-500/[0.04] p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-200/90">
              Retrieval confidence path
            </p>
            <p className="mt-1 text-xs text-cyan-50/75">
              Entity -&gt; identity resolution -&gt; semantic consistency -&gt; retrieval confidence
              -&gt; citation inclusion. The moat comes from deterministic identity and repeated
              cross-platform consistency.
            </p>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                What the key improves
              </p>
              <p className="mt-1 text-xs text-white/70">
                A KG key alone does not get you cited. It improves the probability that your
                entities become:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {KG_SIGNAL_GAINS.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-cyan-400/20 bg-cyan-500/[0.06] px-2 py-1 text-[11px] text-cyan-100/90"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                What changes downstream
              </p>
              <p className="mt-1 text-xs text-white/70">
                Stronger entity enrichment changes how Google AI Overviews, ChatGPT retrieval,
                Perplexity, Gemini, Claude web grounding, and Bing Copilot interpret your existence.
              </p>
              <p className="mt-2 text-[11px] text-white/45">
                The citation advantage comes from deterministic identity, repeated semantic
                consistency, cross-platform entity agreement, and machine-readable trust.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
              Ingestion and enrichment architecture
            </p>
            <div className="mt-2 space-y-1.5 text-xs text-white/72">
              <p>Content</p>
              <p className="text-white/35">↓</p>
              <p>Entity Extraction</p>
              <p className="text-white/35">↓</p>
              <p>KG Resolution</p>
              <p className="text-white/35">↓</p>
              <p>Canonical Entity Fingerprint</p>
              <p className="text-white/35">↓</p>
              <p>JSON-LD / Embeddings / Citation Graph</p>
              <p className="text-white/35">↓</p>
              <p>LLM Retrieval + AI Search Inclusion</p>
            </div>
            <p className="mt-3 text-[11px] text-white/45">
              This belongs in the AiVIS Cite Ledger ingestion and enrichment layer, not as a
              frontend gimmick.
            </p>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                Resolution stack
              </p>
              <p className="mt-1 text-xs text-white/70">
                Example lookup flow for a raw entity like{' '}
                <span className="font-mono">AiVIS Cite Ledger</span>,{' '}
                <span className="font-mono">SoftwareApplication</span>,
                <span className="font-mono"> https://aivis.biz</span>:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {KG_RESOLUTION_SOURCES.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] text-white/75"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                Injection targets
              </p>
              <p className="mt-1 text-xs text-white/70">
                After normalization, the canonical fingerprint should be injected into these
                machine-readable surfaces:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {KG_INJECTION_TARGETS.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-1 text-[11px] text-white/75"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                Entity consistency rule
              </p>
              <p className="mt-1 text-xs text-white/70">
                Small wording drift fragments retrieval identity. Your canonical name should match
                across:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {KG_CONSISTENCY_SURFACES.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-amber-400/20 bg-amber-500/[0.06] px-2 py-1 text-[11px] text-amber-100/90"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-white/10 bg-black/20 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
                Citation-worthy assets
              </p>
              <p className="mt-1 text-xs text-white/70">
                AI systems cite verifiable assets, not landing-page hype. High-signal classes
                include:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {KG_CITABLE_ASSETS.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-emerald-400/20 bg-emerald-500/[0.06] px-2 py-1 text-[11px] text-emerald-100/90"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-white/50">
              Machine-readable evidence example
            </p>
            <pre className="mt-2 overflow-x-auto rounded-lg border border-white/8 bg-[#05070b] p-3 text-[11px] leading-5 text-white/72">
              {`{
  "claim": "Page visibility improved 38%",
  "evidence": [
    "crawl snapshot",
    "embedding diff",
    "SERP capture",
    "answer inclusion logs"
  ],
  "timestamp": "2026-05-10"
}`}
            </pre>
            <p className="mt-2 text-[11px] text-white/45">
              Retrieval systems trust verifiable structure. Evidence-linked publishing and repeated
              co-occurrence across blogs, docs, APIs, changelogs, discussions, and datasets are what
              build semantic reinforcement over time.
            </p>
          </div>
        </div>

        {/* ── Advanced identifiers ────────────────────────────────────── */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className="flex items-center gap-1.5 text-xs text-white/40 hover:text-white/60 transition-colors"
          >
            {showAdvanced ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            Advanced identifiers (Wikidata, Knowledge Graph, Schema.org)
          </button>
          {showAdvanced && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs text-white/40 mb-1">Wikidata ID</label>
                <input
                  type="text"
                  value={wikidataId}
                  onChange={(e) => setWikidataId(e.target.value)}
                  placeholder="Q12345678"
                  maxLength={50}
                  className="w-full rounded-lg border border-white/8 bg-white/[0.03] px-3 py-1.5 text-xs text-white placeholder-white/20 focus:border-cyan-400/40 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-white/40 mb-1">Google KG ID</label>
                <input
                  type="text"
                  value={googleKgId}
                  onChange={(e) => setGoogleKgId(e.target.value)}
                  placeholder="/g/..."
                  maxLength={100}
                  className="w-full rounded-lg border border-white/8 bg-white/[0.03] px-3 py-1.5 text-xs text-white placeholder-white/20 focus:border-cyan-400/40 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-white/40 mb-1">Schema.org ID</label>
                <input
                  type="text"
                  value={schemaOrgId}
                  onChange={(e) => setSchemaOrgId(e.target.value)}
                  placeholder="https://schema.org/..."
                  maxLength={300}
                  className="w-full rounded-lg border border-white/8 bg-white/[0.03] px-3 py-1.5 text-xs text-white placeholder-white/20 focus:border-cyan-400/40 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Save + scan buttons */}
        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-2 text-sm font-medium text-white shadow-lg shadow-cyan-500/20 hover:shadow-cyan-500/30 transition-all disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Save fingerprint
          </button>
          <button
            type="button"
            onClick={runCollisionScan}
            disabled={scanning || !brandName.trim()}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-sm text-white/70 hover:text-white hover:bg-white/[0.08] transition-all disabled:opacity-40"
          >
            {scanning ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Scan for collisions
          </button>
        </div>
      </section>

      <ModalPanel
        isOpen={kgWizardOpen}
        onClose={() => setKgWizardOpen(false)}
        title="Google KG Correction Wizard"
        subtitle="Turn a KG lookup into a deterministic correction brief tied to your canonical entity, not a vague panel-edit request."
        icon={<KeyRound className="h-5 w-5" />}
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-5">
          <section className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <h4 className="text-sm font-medium text-amber-100">Important constraint</h4>
                <p className="mt-1 text-xs leading-6 text-amber-50/80">
                  A Google Knowledge Graph API key improves entity lookup and collision detection.
                  It does not directly edit, remove, or create a Google knowledge panel, and it does
                  not guarantee citations by itself.
                </p>
              </div>
            </div>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
              <h4 className="text-sm font-medium text-white">1. Workspace key</h4>
              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-white/70">
                Status:{' '}
                {kgKeyConfigured ? `configured (${kgKeyHint || 'saved'})` : 'not configured'}
              </div>
              <input
                type="password"
                value={kgApiKeyInput}
                onChange={(e) => setKgApiKeyInput(e.target.value)}
                placeholder="Paste Google KG API key"
                className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                name="aivis-google-kg-api-key-settings"
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSaveKgKey}
                  disabled={kgSaving || kgApiKeyInput.trim().length < 20}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500/20 border border-cyan-400/30 px-3 py-2 text-xs text-cyan-100 hover:bg-cyan-500/30 transition-colors disabled:opacity-50"
                >
                  {kgSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <KeyRound className="h-3.5 w-3.5" />
                  )}
                  Save key
                </button>
                <button
                  type="button"
                  onClick={handleDeleteKgKey}
                  disabled={kgDeleting || !kgKeyConfigured}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.05] px-3 py-2 text-xs text-white/70 hover:text-white hover:bg-white/[0.08] transition-colors disabled:opacity-50"
                >
                  {kgDeleting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  Remove key
                </button>
              </div>
              <p className="text-[11px] leading-5 text-white/45">
                AiVIS Cite Ledger will use your saved workspace key when present. Operator
                environments may also provide a server-side key for internal diagnostics.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
              <h4 className="text-sm font-medium text-white">2. Entity target</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs text-white/50 mb-1">Brand name</label>
                  <input
                    type="text"
                    value={brandName}
                    onChange={(e) => setBrandName(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-white/50 mb-1">Canonical domain</label>
                  <input
                    type="text"
                    value={canonicalDomain}
                    onChange={(e) => setCanonicalDomain(e.target.value)}
                    className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                  />
                </div>
              </div>
              <p className="text-[11px] leading-5 text-white/45">
                The brief is built against your saved entity fingerprint so the lookup can be judged
                against the domain you actually control.
              </p>
            </div>
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
            <h4 className="text-sm font-medium text-white">3. Correction objective</h4>
            <div className="grid gap-3 lg:grid-cols-3">
              <div>
                <label className="block text-xs text-white/50 mb-1">Intent</label>
                <select
                  value={kgDesiredAction}
                  onChange={(e) => setKgDesiredAction(e.target.value as KgWorkbenchIntent)}
                  className="w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-400/50 focus:outline-none"
                >
                  <option value="clarify">Clarify</option>
                  <option value="edit">Edit</option>
                  <option value="remove">Remove</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-white/50 mb-1">Target field</label>
                <input
                  type="text"
                  value={kgTargetField}
                  onChange={(e) => setKgTargetField(e.target.value)}
                  placeholder="description, website, founder, category"
                  className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleGenerateKgBrief}
                  disabled={kgBriefLoading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-100 hover:bg-cyan-500/25 transition-colors disabled:opacity-50"
                >
                  {kgBriefLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  Generate brief
                </button>
              </div>
            </div>

            <div className="grid gap-3 lg:grid-cols-2">
              <div>
                <label className="block text-xs text-white/50 mb-1">Current claim or problem</label>
                <textarea
                  value={kgCurrentClaim}
                  onChange={(e) => setKgCurrentClaim(e.target.value)}
                  rows={3}
                  placeholder="What does Google or the competing entity currently show?"
                  className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-white/50 mb-1">Desired claim</label>
                <textarea
                  value={kgDesiredClaim}
                  onChange={(e) => setKgDesiredClaim(e.target.value)}
                  rows={3}
                  placeholder="What should the authoritative fact say instead?"
                  className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-white/50 mb-1">Supporting URLs</label>
                <textarea
                  value={kgSupportUrlsText}
                  onChange={(e) => setKgSupportUrlsText(e.target.value)}
                  rows={4}
                  placeholder="One per line: homepage, about page, press page, GitHub org, LinkedIn page"
                  className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-white/50 mb-1">Operator notes</label>
                <textarea
                  value={kgNotes}
                  onChange={(e) => setKgNotes(e.target.value)}
                  rows={4}
                  placeholder="Optional context for the correction packet"
                  className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/30 focus:border-cyan-400/50 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {kgBrief ? (
            <section className="rounded-xl border border-cyan-400/20 bg-cyan-500/[0.05] p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h4 className="text-sm font-medium text-cyan-100">Generated correction brief</h4>
                  <p className="mt-1 text-xs text-cyan-50/75">{kgBrief.plan.summary}</p>
                </div>
                <span className="rounded-full border border-white/10 bg-white/[0.05] px-2 py-1 text-[10px] uppercase tracking-wide text-white/65">
                  Key source: {kgBrief.key_source}
                </span>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/20 p-3 text-xs text-white/70">
                {kgBrief.plan.disclaimer}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-xs font-medium text-white/85">Resolved entity</div>
                  {kgBrief.entity_match ? (
                    <div className="mt-2 space-y-1 text-xs text-white/65">
                      <div className="text-white/90">{kgBrief.entity_match.name}</div>
                      <div>{kgBrief.entity_match.kg_id}</div>
                      <div>{kgBrief.entity_match.url || 'No official URL returned'}</div>
                      <div>
                        {kgBrief.entity_match.types.join(', ') || 'No schema types returned'}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 text-xs text-amber-200/80">
                      No direct Google KG entity resolved.
                    </div>
                  )}
                </div>
                <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
                  <div className="text-xs font-medium text-white/85">Candidate pressure</div>
                  <div className="mt-2 text-xs text-white/65">
                    {kgBrief.candidates.length} KG candidate
                    {kgBrief.candidates.length === 1 ? '' : 's'} returned for this name.
                  </div>
                  {kgBrief.candidates.slice(0, 3).map((candidate) => (
                    <div
                      key={candidate.kg_id}
                      className="mt-2 rounded-md border border-white/10 bg-black/20 px-2 py-2 text-[11px] text-white/60"
                    >
                      <div className="text-white/85">{candidate.name}</div>
                      <div>{candidate.url || 'No URL'}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <h5 className="text-xs font-medium uppercase tracking-wide text-white/55">
                    Evidence actions
                  </h5>
                  <div className="mt-2 space-y-2">
                    {kgBrief.plan.evidenceActions.map((item) => (
                      <div
                        key={item}
                        className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70"
                      >
                        {item}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h5 className="text-xs font-medium uppercase tracking-wide text-white/55">
                    Off-site actions
                  </h5>
                  <div className="mt-2 space-y-2">
                    {kgBrief.plan.offsiteActions.map((item) => (
                      <div
                        key={item}
                        className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70"
                      >
                        {item}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <h5 className="text-xs font-medium uppercase tracking-wide text-white/55">
                    Submission notes
                  </h5>
                  <div className="mt-2 space-y-2">
                    {kgBrief.plan.submissionNotes.map((item) => (
                      <div
                        key={item}
                        className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/70"
                      >
                        {item}
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <h5 className="text-xs font-medium uppercase tracking-wide text-white/55">
                    Risk flags
                  </h5>
                  <div className="mt-2 space-y-2">
                    {kgBrief.plan.riskFlags.length > 0 ? (
                      kgBrief.plan.riskFlags.map((item) => (
                        <div
                          key={item}
                          className="rounded-lg border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-100/85"
                        >
                          {item}
                        </div>
                      ))
                    ) : (
                      <div className="rounded-lg border border-emerald-400/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100/85">
                        No immediate KG conflict flags were returned for this brief.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      </ModalPanel>

      {/* ── Collision detection results ───────────────────────────────── */}
      {showCollisions && collisions.length > 0 && (
        <section className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            <h4 className="text-sm font-medium text-amber-300">
              {collisions.length} entity collision{collisions.length !== 1 ? 's' : ''} detected
            </h4>
          </div>
          <p className="text-xs text-white/50">
            These entities share your brand name but are different organizations. Add them to your
            blocklist to prevent false positives.
          </p>
          <div className="space-y-2">
            {collisions.map((c, i) => (
              <div key={i} className="rounded-xl border border-white/8 bg-charcoal-deep p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-medium text-white/80">{c.name}</span>
                    <span className="ml-2 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/40">
                      {c.entity_type}
                    </span>
                  </div>
                </div>
                <p className="mt-1 text-xs text-white/40 line-clamp-2">{c.description}</p>
                {c.suggested_blocks.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      acceptSuggestions(
                        c.suggested_blocks.map((b) => ({
                          pattern: b.pattern,
                          type: b.type,
                          reason: b.reason,
                        }))
                      )
                    }
                    className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-500/10 border border-amber-500/20 px-3 py-1 text-[11px] text-amber-300 hover:bg-amber-500/20 transition-colors"
                  >
                    <Shield className="h-3 w-3" /> Block {c.suggested_blocks.length} pattern
                    {c.suggested_blocks.length !== 1 ? 's' : ''}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ── Blocklist management ──────────────────────────────────────── */}
      <section className="rounded-2xl border border-white/10 bg-charcoal p-5">
        <button
          type="button"
          onClick={() => setShowBlocklist(!showBlocklist)}
          className="flex items-center gap-2 w-full text-left"
        >
          <Shield className="h-4 w-4 text-white/60" />
          <h4 className="text-sm font-medium text-white flex-1">
            Blocklist{' '}
            <span className="text-white/30 font-normal">({blocklist.length} entries)</span>
          </h4>
          {showBlocklist ? (
            <ChevronUp className="h-4 w-4 text-white/30" />
          ) : (
            <ChevronDown className="h-4 w-4 text-white/30" />
          )}
        </button>

        {showBlocklist && (
          <div className="mt-4 space-y-3">
            {/* Add new entry */}
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={blPattern}
                onChange={(e) => setBlPattern(e.target.value)}
                placeholder="Pattern (e.g. AivisSpeech)"
                className="flex-1 min-w-[160px] rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
              />
              <select
                value={blType}
                onChange={(e) => setBlType(e.target.value as any)}
                className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1.5 text-xs text-white focus:border-cyan-400/50 focus:outline-none"
              >
                <option value="name">Name</option>
                <option value="domain">Domain</option>
                <option value="keyword">Keyword</option>
                <option value="entity_type">Entity type</option>
              </select>
              <input
                type="text"
                value={blReason}
                onChange={(e) => setBlReason(e.target.value)}
                placeholder="Reason (optional)"
                className="flex-1 min-w-[120px] rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder-white/25 focus:border-cyan-400/50 focus:outline-none"
              />
              <button
                type="button"
                onClick={addBlocklistEntry}
                disabled={!blPattern.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-white/[0.06] px-3 py-1.5 text-xs text-white/60 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>

            {/* Existing entries */}
            {blocklist.length === 0 ? (
              <p className="text-xs text-white/30 text-center py-3">
                No blocklist entries yet. Run a collision scan or add patterns manually.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {blocklist.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/6 bg-white/[0.02] px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-white/40 shrink-0">
                        {entry.type}
                      </span>
                      <span className="text-xs text-white/70 truncate">{entry.pattern}</span>
                      {entry.auto_detected && (
                        <span className="text-[9px] text-amber-400/60">auto</span>
                      )}
                      {entry.reason && (
                        <span className="text-[10px] text-white/25 truncate hidden sm:block">
                          , {entry.reason}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeBlockEntry(entry.id)}
                      className="text-white/20 hover:text-red-400 transition-colors shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
