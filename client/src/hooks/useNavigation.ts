/**
 * useNavigation Hook
 *
 * React hook for navigation orchestration
 * Provides access to Navigation API with abort signals
 */

import { useEffect, useState, useCallback } from 'react';
import {
  navigate as navigateOrchestrator,
  back,
  forward,
  getCurrentNavigationState,
  updateNavigationState,
  supportsNavigationAPI,
} from '../navigation/navigationOrchestrator.js';

export interface NavigationState {
  url: string;
  state: Record<string, any>;
  canGoBack: boolean;
  canGoForward: boolean;
  isNavigating: boolean;
}

export function useNavigation() {
  const [navigationState, setNavigationState] = useState<NavigationState>({
    url: typeof window !== 'undefined' ? window.location.href : '',
    state: getCurrentNavigationState(),
    canGoBack: false,
    canGoForward: false,
    isNavigating: false,
  });

  // Update navigation state on changes
  useEffect(() => {
    if (!supportsNavigationAPI()) {
      return;
    }

    const updateState = () => {
      try {
        const nav = (window.navigation as any);

        setNavigationState({
          url: window.location.href,
          state: getCurrentNavigationState(),
          canGoBack: nav.canGoBack ?? false,
          canGoForward: nav.canGoForward ?? false,
          isNavigating: false,
        });
      } catch {
        // Ignore errors
      }
    };

    // Listen to navigation events
    const handleNavigateStart = () => {
      setNavigationState((prev) => ({ ...prev, isNavigating: true }));
    };

    const handleNavigateComplete = () => {
      updateState();
    };

    window.addEventListener('aivis-navigation-start', handleNavigateStart);
    window.addEventListener('aivis-navigation-complete', handleNavigateComplete);
    window.addEventListener('aivis-navigation-error', handleNavigateComplete);

    // Initial state
    updateState();

    return () => {
      window.removeEventListener('aivis-navigation-start', handleNavigateStart);
      window.removeEventListener('aivis-navigation-complete', handleNavigateComplete);
      window.removeEventListener('aivis-navigation-error', handleNavigateComplete);
    };
  }, []);

  // Navigation functions
  const navigate = useCallback(
    (url: string | URL, options?: { state?: any; replace?: boolean }) => {
      navigateOrchestrator(url, options);
    },
    []
  );

  const goBack = useCallback(() => {
    back();
  }, []);

  const goForward = useCallback(() => {
    forward();
  }, []);

  const setState = useCallback((state: Record<string, any>) => {
    updateNavigationState(state);
  }, []);

  return {
    ...navigationState,
    navigate,
    back: goBack,
    forward: goForward,
    setState,
  };
}
