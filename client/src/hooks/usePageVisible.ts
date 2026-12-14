import { useEffect, useSyncExternalStore } from 'react';

/** Lightweight shared visibility tracker - avoids duplicate listeners across hooks. */
let visible = typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
const listeners = new Set<() => void>();
let notifyFrame: number | null = null;
let notifyTimer: number | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function getSnapshot() {
  return visible;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const nextVisible = document.visibilityState === 'visible';
    if (nextVisible === visible) {
      return;
    }

    visible = nextVisible;

    if (notifyFrame !== null) {
      window.cancelAnimationFrame(notifyFrame);
      notifyFrame = null;
    }
    if (notifyTimer !== null) {
      window.clearTimeout(notifyTimer);
      notifyTimer = null;
    }

    // Fan-out in small batches to avoid one long visibilitychange task.
    const queue = Array.from(listeners);
    const notifyChunk = () => {
      let processed = 0;
      while (queue.length > 0 && processed < 6) {
        const cb = queue.shift();
        if (cb) cb();
        processed += 1;
      }
      if (queue.length > 0) {
        notifyTimer = window.setTimeout(notifyChunk, 0);
      } else {
        notifyTimer = null;
      }
    };

    notifyFrame = window.requestAnimationFrame(() => {
      notifyFrame = null;
      notifyChunk();
    });
  });
}

/** Returns `true` when the current tab/document is visible. */
export default function usePageVisible(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => true);
}
