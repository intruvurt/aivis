/**
 * ExecutionViewport.tsx
 *
 * The core system surface. Switches between phase views, no overlap, no mixing.
 * Each phase renders exactly one component. Nothing else.
 */

import { useScan } from '../../context/ScanContext.js';
import { DiscoveryView } from './DiscoveryView.js';
import { ScanningView } from './ScanningView.js';
import { ResultView } from './ResultView.js';

export function ExecutionViewport() {
  const { state, reset } = useScan();

  switch (state.phase) {
    case 'IDLE':
    case 'INPUT_FOCUSED':
      // Input state: the viewport is empty, TopInputBar is the surface
      return null;

    case 'DISCOVERY':
      return <DiscoveryView url={state.url} />;

    case 'SCANNING':
      return <ScanningView stage={state.stage} url={state.url} />;

    case 'RESULT':
      return <ResultView result={state.result} />;

    case 'ERROR':
      return (
        <div className="mt-4 p-4 rounded-xl border border-red-400/25 bg-red-500/10 text-red-300 text-sm max-w-md mx-auto text-center">
          <p>{state.error}</p>
          <button
            type="button"
            onClick={reset}
            className="mt-3 inline-flex items-center justify-center rounded-lg border border-red-300/40 px-3 py-1.5 text-xs font-medium text-red-100 hover:bg-red-400/10"
          >
            Try another URL
          </button>
        </div>
      );
  }
}
