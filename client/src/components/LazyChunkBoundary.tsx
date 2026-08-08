import React, { Component, type ReactNode } from 'react';
import { isRecoverableChunkError, recoverFromChunkError } from '../lib/chunkRecovery.js';

interface LazyChunkBoundaryState {
  failed: boolean;
  message: string;
}

/**
 * Error boundary for React.lazy() route chunks.
 *
 * When a deploy ships new hashed chunks, a client holding a stale index.html
 * (cached by an older service worker, or served from the browser's bfcache)
 * fails to fetch the removed chunk — "Failed to fetch dynamically imported
 * module". React.lazy rejects during render; without a boundary at the route
 * level this bubbles to the root boundary, which can race the auto-reload and
 * leave a blank/error screen on mobile.
 *
 * This boundary catches the failure at the point of impact, runs the same
 * cache-purge + reload recovery, and shows a targeted "tap to retry" UI that
 * does not require sessionStorage state to already be set.
 */
class LazyChunkBoundary extends Component<{ children: ReactNode }, LazyChunkBoundaryState> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { failed: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): LazyChunkBoundaryState {
    return { failed: true, message: error?.message || 'Unknown error' };
  }

  componentDidCatch(error: Error): void {
    console.error('[LazyChunkBoundary]', error?.message || error);

    if (isRecoverableChunkError(error)) {
      // Purge SW caches and reload with a cache-busting param. recoverFromChunkError
      // guards against loops via sessionStorage, so this is safe to call once here.
      if (recoverFromChunkError()) {
        return;
      }
    }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;

    return (
      <div className="min-h-screen bg-charcoal-solid flex items-center justify-center p-8">
        <div className="max-w-md w-full text-center">
          <div className="w-16 h-16 rounded-2xl card-charcoal flex items-center justify-center mx-auto mb-6">
            <span className="text-2xl">📡</span>
          </div>
          <h2 className="text-xl font-bold text-white mb-2">This page could not be loaded</h2>
          <p className="text-white/55 text-sm mb-6">
            A newer version of the app is available. Your browser cached an older copy that
            references removed files. Reload to fetch the latest version.
          </p>
          <div className="flex flex-col items-center gap-3">
            <button
              onClick={() => {
                this.setState({ failed: false, message: '' });
                if (isRecoverableChunkError(new Error(this.state.message))) {
                  recoverFromChunkError();
                } else {
                  window.location.reload();
                }
              }}
              className="px-6 py-2.5 rounded-xl bg-charcoal hover:bg-charcoal text-white text-sm font-semibold transition-colors"
              type="button"
            >
              Reload page
            </button>
            <a href="/" className="text-xs text-white/45 hover:text-white/70 transition-colors">
              Back to home
            </a>
          </div>
        </div>
      </div>
    );
  }
}

export default LazyChunkBoundary;
