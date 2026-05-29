/**
 * View Transitions Manager
 *
 * Integrates WHATWG View Transitions API with navigation orchestration
 *
 * Provides:
 * - Native-feeling SPA transitions
 * - Smoother PWA UX
 * - Reduced layout flashing
 * - Better perceived performance
 */

// Transition state
let currentTransition: {
  path: string;
  startTime: number;
  transition?: any;
} | null = null;

// Browser support detection
export const supportsViewTransitions = (): boolean => {
  if (typeof document === 'undefined') return false;

  try {
    return 'startViewTransition' in document;
  } catch {
    return false;
  }
};

/**
 * Start a view transition for navigation
 */
export function startTransition(path: string): void {
  currentTransition = {
    path,
    startTime: Date.now(),
  };

  // Emit custom event for UI loading states
  window.dispatchEvent(
    new CustomEvent('aivis-navigation-start', {
      detail: { path, timestamp: Date.now() },
    })
  );
}

/**
 * Complete the current transition with View Transition API
 */
export async function completeTransition(): Promise<void> {
  if (!currentTransition) return;

  const duration = Date.now() - currentTransition.startTime;

  // Emit completion event
  window.dispatchEvent(
    new CustomEvent('aivis-navigation-complete', {
      detail: {
        path: currentTransition.path,
        duration,
        timestamp: Date.now(),
      },
    })
  );

  currentTransition = null;
}

/**
 * Fail the current transition
 */
export function failTransition(error: Error): void {
  if (!currentTransition) return;

  const duration = Date.now() - currentTransition.startTime;

  // Emit failure event
  window.dispatchEvent(
    new CustomEvent('aivis-navigation-error', {
      detail: {
        path: currentTransition.path,
        error: error.message,
        duration,
        timestamp: Date.now(),
      },
    })
  );

  currentTransition = null;
}

/**
 * Wrap a render function with View Transition
 */
export async function withViewTransition(
  renderFn: () => void | Promise<void>
): Promise<void> {
  if (!supportsViewTransitions()) {
    await Promise.resolve(renderFn());
    return;
  }

  try {
    const doc = document as any;
    const transition = doc.startViewTransition(renderFn);
    await transition.finished;
  } catch (error) {
    console.warn('[Transitions] View transition failed:', error);
    // Fallback to regular render
    await Promise.resolve(renderFn());
  }
}

/**
 * Create a navigation-aware render wrapper
 * Use this to wrap your route component rendering
 */
export function createTransitionRenderer<T>(
  renderFn: (props: T) => void | Promise<void>
) {
  return async (props: T): Promise<void> => {
    if (currentTransition && supportsViewTransitions()) {
      await withViewTransition(() => renderFn(props));
    } else {
      await Promise.resolve(renderFn(props));
    }
  };
}

/**
 * Get current transition state
 */
export function getCurrentTransition(): {
  path: string;
  startTime: number;
} | null {
  return currentTransition;
}

/**
 * Cancel current transition
 */
export function cancelTransition(): void {
  if (currentTransition) {
    window.dispatchEvent(
      new CustomEvent('aivis-navigation-cancel', {
        detail: {
          path: currentTransition.path,
          timestamp: Date.now(),
        },
      })
    );
  }

  currentTransition = null;
}
