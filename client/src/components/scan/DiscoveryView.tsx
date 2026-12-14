/**
 * DiscoveryView.tsx
 *
 * DISCOVERY phase renderer — the pre-scan assumption capture.
 * Two questions max, both skippable; never blocks the scan.
 *
 * Q1: "What are you trying to validate?" — chip select (intent)
 * Q2: "Who do customers compare you against most often?" — free text
 *
 * Answers ride the scan request as query params; the server records them
 * as verification context and feeds the competitor hint into citation
 * probe context for authenticated audits. Nothing here is decorative.
 */

import { useState } from 'react';
import { motion } from 'framer-motion';
import { useScan } from '../../context/ScanContext.js';
import type { DiscoveryIntent } from '../../machines/scanMachine.js';

interface Props {
  url: string;
}

const INTENT_OPTIONS: Array<{ value: DiscoveryIntent; label: string }> = [
  { value: 'cited_at_all', label: 'Are we being cited at all?' },
  { value: 'competitor_gap', label: 'Why competitors appear more often' },
  { value: 'which_systems', label: 'Which AI systems mention us' },
  { value: 'discoverability', label: 'Whether our content is discoverable' },
  { value: 'page_influence', label: 'Which pages influence citations' },
  { value: 'not_sure', label: "I'm not sure yet" },
];

export function DiscoveryView({ url }: Props) {
  const { startScan, reset } = useScan();
  const [intent, setIntent] = useState<DiscoveryIntent | null>(null);
  const [competitor, setCompetitor] = useState('');

  const displayHost = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  })();

  const begin = () => startScan(url, { intent, competitor });
  const skip = () => startScan(url, { intent: null, competitor: '' });

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      className="mt-4 w-full max-w-lg mx-auto"
    >
      <div className="rounded-2xl border border-white/10 bg-[#111827]/60 p-5 text-left shadow-2xl shadow-black/30 sm:p-6">
        {/* Target line */}
        <div className="flex items-center gap-2 mb-5 pb-3 border-b border-white/5">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
          <span className="text-[11px] text-white/40 font-mono truncate">{displayHost}</span>
          <span className="ml-auto text-[9px] font-bold uppercase tracking-widest text-white/20">
            pre-scan context
          </span>
        </div>

        {/* Q1 — intent */}
        <p className="text-sm text-white/85 font-semibold mb-1">What are you trying to validate?</p>
        <p className="text-[11px] text-white/35 mb-3">
          Tell us what you believe — the scan verifies whether it&rsquo;s true.
        </p>
        <div className="flex flex-wrap gap-2 mb-5">
          {INTENT_OPTIONS.map((opt) => {
            const active = intent === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setIntent(active ? null : opt.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                  active
                    ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/12 bg-white/[0.03] text-white/55 hover:border-white/25 hover:text-white/75'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Q2 — competitor (optional) */}
        <p className="text-sm text-white/85 font-semibold mb-1">
          Who do customers compare you against most often?
        </p>
        <p className="text-[11px] text-white/35 mb-2">
          Optional — a name or domain sharpens competitor-gap detection.
        </p>
        <input
          type="text"
          value={competitor}
          onChange={(e) => setCompetitor(e.target.value)}
          placeholder="e.g. competitor.com"
          maxLength={120}
          spellCheck={false}
          aria-label="Most common competitor"
          className="w-full px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/12 text-white/85 placeholder-white/25 text-sm focus:outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/40 transition-all mb-5"
        />

        {/* Actions */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={begin}
            className="inline-flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white px-5 py-2.5 rounded-full text-sm font-semibold hover:from-cyan-400 hover:to-violet-500 transition-all shadow-lg shadow-violet-500/20"
          >
            Begin verification
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M14 5l7 7m0 0l-7 7m7-7H3"
              />
            </svg>
          </button>
          <button
            type="button"
            onClick={skip}
            className="text-xs text-white/30 hover:text-white/55 transition-colors"
          >
            Skip — scan now
          </button>
          <button
            type="button"
            onClick={reset}
            className="ml-auto text-xs text-white/20 hover:text-white/45 transition-colors"
          >
            ← change URL
          </button>
        </div>
      </div>
    </motion.div>
  );
}
