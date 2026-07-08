/**
 * InstantAuditInput.tsx
 *
 * Zero-friction entry point: paste URL → instant value in <12 seconds
 * Smart defaults, optional advanced controls
 */

import React, { useState, useCallback } from 'react';
import { ChevronRight, Sparkles } from 'lucide-react';
import { TextInputWithPaste } from '../ui/TextInputWithPaste.js';

interface InstantAuditInputProps {
  onStart: (url: string) => void;
}

const InstantAuditInput: React.FC<InstantAuditInputProps> = ({ onStart }) => {
  const [url, setUrl] = useState('');
  const [entitySeed, setEntitySeed] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (!url.trim()) return;

      setIsLoading(true);
      onStart(url.trim());
    },
    [url, onStart]
  );

  return (
    <div className="space-y-8">
      {/* Hero section */}
      <div className="text-center mb-12">
        <h2 className="text-3xl font-bold mb-2">Does AI Cite Your Content?</h2>
        <p className="text-lg text-slate-400">
          Paste your URL and we'll instantly reveal exactly why AI models cite or skip you.
        </p>
      </div>

      {/* Main input form */}
      <form onSubmit={handleSubmit} className="space-y-6">
        {/* URL input */}
        <div>
          <label htmlFor="url" className="block text-sm font-medium mb-2">
            Your Page URL
          </label>
          <div className="relative">
            <TextInputWithPaste
              id="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="example.com/your-article"
              className="w-full px-4 py-3 bg-slate-800 border border-slate-600 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/50 transition"
            />
            <span className="absolute right-10 top-1/2 -translate-y-1/2 text-xs text-slate-500 font-mono pointer-events-none">
              https://
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">We respect robots.txt and llms.txt policies</p>
        </div>

        {/* Optional entity seed */}
        <div>
          <label htmlFor="entity" className="block text-sm font-medium mb-2">
            Optional: Your Brand/Product Name
          </label>
          <TextInputWithPaste
            id="entity"
            value={entitySeed}
            onChange={(e) => setEntitySeed(e.target.value)}
            placeholder="e.g., Acme Corp, SuperTool"
            className="w-full px-4 py-3 bg-slate-800 border border-slate-600 rounded-lg focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/50 transition"
          />
          <p className="text-xs text-slate-500 mt-1">
            Helps us detect displaced citations and competitor gaps
          </p>
        </div>

        {/* Advanced options toggle */}
        <button
          type="button"
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="text-sm text-blue-400 hover:text-blue-300 font-medium transition"
        >
          {showAdvanced ? '✕ ' : '+ '}Advanced Options
        </button>

        {/* Advanced options */}
        {showAdvanced && (
          <div className="space-y-4 p-4 bg-slate-800/50 rounded-lg border border-slate-700">
            <div>
              <label className="block text-sm font-medium mb-2">Execution Class</label>
              <select className="w-full px-3 py-2 bg-slate-700 border border-slate-600 rounded text-sm focus:outline-none focus:border-blue-500">
                <option>Fast (6 model probes)</option>
                <option>Standard (12 model probes)</option>
                <option>Deep (24 model probes)</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <input type="checkbox" id="includeCompetitors" className="rounded" />
              <label htmlFor="includeCompetitors" className="text-sm">
                Include top-5 competitor benchmarking
              </label>
            </div>
          </div>
        )}

        {/* Submit button */}
        <button
          type="submit"
          disabled={!url.trim() || isLoading}
          className="w-full px-6 py-4 bg-gradient-to-r from-blue-600 to-blue-500 hover:from-blue-700 hover:to-blue-600 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg font-semibold flex items-center justify-center gap-2 transition"
        >
          <Sparkles className="w-5 h-5" />
          {isLoading ? 'Scanning...' : 'Start Instant Audit'}
          {!isLoading && <ChevronRight className="w-4 h-4" />}
        </button>
      </form>

      {/* Trust signals */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-8 border-t border-slate-700">
        {[
          { label: 'Immutable Ledger', value: 'All results recorded' },
          { label: 'Expected Runtime', value: '<12 seconds' },
          { label: 'Evidence-Linked', value: 'Every finding traceable' },
          { label: 'Zero Fabrication', value: 'No vanity analytics' },
        ].map((item) => (
          <div key={item.label} className="text-center">
            <p className="text-xs text-slate-500 mb-1">{item.label}</p>
            <p className="text-sm font-semibold text-slate-200">{item.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

export default InstantAuditInput;
