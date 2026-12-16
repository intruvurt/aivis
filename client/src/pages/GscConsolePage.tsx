import React, { useState, useCallback, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Globe,
  ChevronDown,
  Play,
  Search,
  BarChart3,
  TrendingDown,
  TrendingUp,
  Shuffle,
  Layers,
  Grid3X3,
  AlertTriangle,
  Unplug,
  ExternalLink,
  Bookmark,
  Download,
  Copy,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { useAuthStore } from '../stores/authStore.js';
import { type CanonicalTier } from '@aivis/shared-types';
import UpgradeWall from '../components/UpgradeWall.js';
import FeatureInstruction from '../components/FeatureInstruction.js';
import apiFetch from '../utils/api.js';
import Spinner from '../components/Spinner.js';
import PageQASection from '../components/PageQASection.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import { hasPlanAccess } from '../utils/planAccess.js';

/* ─────────────────────────────────────────────── */

const GSC_FAQ = [
  {
    question:
      'What is Search Console Intelligence and how is it different from Google Search Console?',
    answer:
      'Google Search Console shows raw performance data. AiVIS layers AI visibility analysis on top, identifying CTR decay, AI Overview interception, and citation gaps.',
  },
  {
    question: 'What does declining CTR mean?',
    answer:
      'It means impressions stay stable while clicks drop — often due to AI Overviews or featured snippets capturing intent.',
  },
];

/* ─────────────────────────────────────────────── */

interface GscProperty {
  id: string;
  site_url: string;
  permission_level: string;
  is_selected: boolean;
}

interface GscConnectionStatus {
  connected: boolean;
  email?: string;
  properties_count?: number;
}

interface ToolResult {
  tool: string;
  output: unknown;
  duration_ms?: number;
  error?: string;
}

interface PlanResult {
  toolName: string;
  confidence: number;
  args: Record<string, unknown>;
}

type GscToolName =
  | 'declining_pages'
  | 'low_ctr_opportunities'
  | 'winners_losers_summary'
  | 'query_gap_finder'
  | 'page_decay_detector'
  | 'cannibalization_detector'
  | 'page_query_matrix'
  | 'audit_joined_recommendations';

/* ─────────────────────────────────────────────── */

const GSC_TOOLS = [
  { name: 'declining_pages', label: 'Declining Pages', icon: TrendingDown },
  { name: 'low_ctr_opportunities', label: 'Low CTR Opportunities', icon: TrendingUp },
  { name: 'winners_losers_summary', label: 'Winners & Losers', icon: Shuffle },
  { name: 'query_gap_finder', label: 'Query Gaps', icon: Search },
  { name: 'page_decay_detector', label: 'Page Decay', icon: AlertTriangle },
  { name: 'cannibalization_detector', label: 'Cannibalization', icon: Layers },
  { name: 'page_query_matrix', label: 'Page Matrix', icon: Grid3X3 },
  { name: 'audit_joined_recommendations', label: 'AI Recs', icon: Bookmark },
] as const;

/* ─────────────────────────────────────────────── */

export default function GscConsolePage() {
  usePageMeta({
    title: 'Search Console Intelligence | AiVIS Cite Ledger',
    description: 'Connect Google Search Console and analyze AI visibility signals.',
    path: '/app/gsc',
    structuredData: [
      buildWebPageSchema({
        path: '/app/gsc',
        name: 'Search Console Intelligence',
        description: 'AI visibility + GSC fusion layer',
      }),
      buildFaqSchema(GSC_FAQ, { path: '/app/gsc' }),
    ],
  });

  const user = useAuthStore((s) => s.user);
  const tier = (user?.tier || 'observer') as CanonicalTier;
  const hasAccess = hasPlanAccess(tier, 'alignment');

  const [searchParams, setSearchParams] = useSearchParams();

  const [connectionStatus, setConnectionStatus] = useState<GscConnectionStatus | null>(null);
  const [properties, setProperties] = useState<GscProperty[]>([]);
  const [selectedProperty, setSelectedProperty] = useState<GscProperty | null>(null);

  const [toolLoading, setToolLoading] = useState(false);
  const [toolResult, setToolResult] = useState<ToolResult | null>(null);

  const [planResult, setPlanResult] = useState<PlanResult | null>(null);
  const [prompt, setPrompt] = useState('');

  /* ─────────────────────────────────────────────── */
  /* USER-FACING API (NO API_URL) */
  /* ─────────────────────────────────────────────── */

  const checkConnection = useCallback(async () => {
    try {
      const res = await apiFetch('/api/integrations/gsc/properties');
      // 404 NOT_CONNECTED (or any error) means no Google account is linked yet.
      // apiFetch does not throw on HTTP errors, so check before reading the body.
      if (!res.ok) {
        setProperties([]);
        setSelectedProperty(null);
        setConnectionStatus({ connected: false });
        return;
      }
      const data = await res.json();

      const props = Array.isArray(data?.properties) ? data.properties : [];

      setProperties(props);
      setSelectedProperty(props.find((p: GscProperty) => p.is_selected) || null);

      setConnectionStatus({
        connected: true,
        email: data.email,
        properties_count: props.length,
      });
    } catch {
      setConnectionStatus({ connected: false });
    }
  }, []);

  useEffect(() => {
    if (hasAccess) checkConnection();
  }, [hasAccess, checkConnection]);

  /* ─────────────────────────────────────────────── */

  const handleConnect = useCallback(async () => {
    const res = await apiFetch('/api/integrations/gsc/oauth/start');
    const data = await res.json();
    if (data.url) window.location.href = data.url;
  }, []);

  const handleSync = useCallback(async () => {
    await apiFetch('/api/integrations/gsc/properties/sync', { method: 'POST' });
    await checkConnection();
    toast.success('Synced');
  }, [checkConnection]);

  const handleSelectProperty = useCallback(async (prop: GscProperty) => {
    await apiFetch(`/api/integrations/gsc/properties/${prop.id}/select`, {
      method: 'POST',
    });

    setSelectedProperty(prop);
    setProperties((prev) => prev.map((p) => ({ ...p, is_selected: p.id === prop.id })));

    toast.success(`Selected ${prop.site_url}`);
  }, []);

  const handleRunTool = useCallback(
    async (toolName: string) => {
      if (!selectedProperty) return;

      setToolLoading(true);
      setToolResult(null);

      try {
        const res = await apiFetch('/api/integrations/gsc/execute', {
          method: 'POST',
          body: JSON.stringify({
            toolName,
            args: { propertyId: selectedProperty.id },
          }),
        });

        const data = await res.json();

        setToolResult({
          tool: toolName,
          output: data,
        });
      } catch {
        setToolResult({
          tool: toolName,
          output: null,
          error: 'Failed',
        });
      } finally {
        setToolLoading(false);
      }
    },
    [selectedProperty]
  );

  /* ─────────────────────────────────────────────── */

  const handlePlan = useCallback(async () => {
    const res = await apiFetch('/api/integrations/gsc/plan', {
      method: 'POST',
      body: JSON.stringify({ prompt }),
    });

    const data = await res.json();

    setPlanResult(data.plan);
  }, [prompt]);

  /* ─────────────────────────────────────────────── */

  if (!hasAccess) {
    return (
      <UpgradeWall
        feature="Search Console Intelligence"
        description="Connect Google Search Console to analyze CTR decay, declining pages and AI visibility opportunities."
        requiredTier="alignment"
      />
    );
  }

  return (
    <div className="text-white p-6">
      <h1 className="text-2xl font-bold mb-4">Search Console Intelligence</h1>

      {!connectionStatus?.connected ? (
        <button onClick={handleConnect} className="bg-green-500 px-4 py-2 rounded">
          Connect GSC
        </button>
      ) : (
        <>
          <button onClick={handleSync} className="mb-4 bg-blue-500 px-3 py-2 rounded">
            Sync Properties
          </button>

          <div className="mb-4">
            {properties.map((p) => (
              <button
                key={p.id}
                onClick={() => handleSelectProperty(p)}
                className="block text-left mb-1"
              >
                {p.site_url}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {GSC_TOOLS.map((t) => (
              <button
                key={t.name}
                onClick={() => handleRunTool(t.name)}
                className="border p-2 rounded"
              >
                {t.label}
              </button>
            ))}
          </div>

          {toolResult && (
            <pre className="mt-4 bg-black p-3 text-xs overflow-auto">
              {JSON.stringify(toolResult, null, 2)}
            </pre>
          )}
        </>
      )}
    </div>
  );
}
