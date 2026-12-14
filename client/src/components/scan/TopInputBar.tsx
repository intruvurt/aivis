/**
 * TopInputBar.tsx
 *
 * Visible only in IDLE / INPUT_FOCUSED phases.
 * Single responsibility: capture a URL and fire START_SCAN.
 * No marketing artifacts. No layout variation.
 */

import { useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { useScan } from '../../context/ScanContext.js';

export function TopInputBar() {
  const { state, dispatch, beginDiscovery } = useScan();
  const [value, setValue] = useState('');

  // Strict visibility gate, unmount outside these two phases
  if (state.phase !== 'IDLE' && state.phase !== 'INPUT_FOCUSED') return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    beginDiscovery(trimmed);
  };

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setValue(text.trim());
    } catch {
      // clipboard not available
    }
  };

  return (
    <div className="w-full">
      <form onSubmit={handleSubmit} className="w-full flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="relative min-w-0 flex-1">
          <input
            id="scan-url-input"
            name="scanUrl"
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onFocus={() => dispatch({ type: 'FOCUS_INPUT' })}
            onBlur={() => dispatch({ type: 'BLUR_INPUT' })}
            placeholder="https://yoursite.com"
            autoComplete="url"
            inputMode="url"
            aria-label="Website URL to analyze"
            spellCheck={false}
            className="w-full px-4 py-3.5 pr-10 rounded-xl bg-[#111827]/80 border border-white/15 text-white placeholder-white/30 text-base focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500/50 transition-all"
          />
          <button
            type="button"
            onClick={handlePaste}
            title="Paste from clipboard"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-white/25 hover:text-white/60 transition-colors"
          >
            <ClipboardPaste className="w-4 h-4" />
          </button>
        </div>
        <button
          type="submit"
          disabled={!value.trim()}
          className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-cyan-500 to-violet-600 text-white px-5 py-3.5 rounded-xl text-sm font-semibold hover:from-cyan-400 hover:to-violet-500 transition-all shadow-lg shadow-violet-500/20 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap self-start sm:self-auto sm:px-6 sm:text-base"
        >
          <span className="cta-text-full">Verify My Citations</span>
          <span className="cta-text-mobile">Verify</span>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M14 5l7 7m0 0l-7 7m7-7H3"
            />
          </svg>
        </button>
      </form>

      {/* Expectation framing — assumption test, not marketing */}
      <p className="mt-3 text-left text-[11.5px] leading-relaxed text-white/30">
        Most sites have one of three problems: AI can't find them, AI finds them but doesn't cite
        them, or AI cites competitors instead. This scan determines which applies to you — from
        observable evidence on your live page, not estimates.
      </p>
    </div>
  );
}
