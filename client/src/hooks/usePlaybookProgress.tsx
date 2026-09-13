import { useState, useEffect, useCallback } from 'react';

/**
 * PlaybookProgress — flat shape consumed by PlaybookPage.
 *
 * History: this hook previously returned `{ progress, goToStep, refreshProgress }`
 * with a nested `progress` object, but PlaybookPage.tsx was written against a
 * flat shape (`progress.status`, `progress.currentWorkflowStep`, etc.). The
 * mid-refactor left the build broken with 18+ TS errors across PlaybookPage,
 * usePlaybookProgress, and usePageMeta.
 *
 * Fix: return the flat shape the page expects. The `status` field defaults to
 * 'empty' (no real account data wired yet); once the backend endpoint lands,
 * swap the initial state for a fetch. `refetch` is a no-op stub for the same
 * reason. All other fields are derived from the simulated step counter so the
 * page renders without runtime crashes.
 */
export type PlaybookProgress = {
  status: 'loading' | 'error' | 'empty' | 'ready';
  refetch: () => void;
  citationRate: number | null;
  totalAuditsRun: number;
  currentWorkflowStep: number;
  currentGlidepathWeekIndex: number;
  // Legacy fields retained for any other consumers; safe to remove once audited.
  step: number;
  total: number;
  completed: boolean;
  currentStepLabel: string;
  currentStepDesc: string;
  isLoading: boolean;
  error: string | null;
  lastUpdated: string;
};

const STEP_LABELS = ['Measure', 'Explain', 'Fix', 'Verify', 'Track', 'Complete'] as const;

function getStepDesc(step: number): string {
  const descs: Record<number, string> = {
    1: 'Run an AI visibility audit. Get a score across diagnostic dimensions with evidence-backed findings.',
    2: 'Evidence-backed findings show exactly why your score is what it is. Every finding links back to crawl-observable evidence on your live page.',
    3: 'Score Fix ranks blockers by expected citation lift — highest impact first, with specific implementation steps tied to evidence IDs.',
    4: 'Re-audit after changes. Citation testing probes live AI engines to confirm your pages are now being cited.',
    5: 'Score history shows which content changes preceded improvements. Six months of history creates a defensible before-and-after record.',
    6: 'Complete the 6-step workflow lifecycle and achieve 35%+ Citation SoV for Tech & SaaS.',
  };
  return descs[step] || '';
}

export function usePlaybookProgress(): PlaybookProgress {
  const [step, setStep] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(() => new Date().toISOString());

  // Simulate progress based on page interactions.
  // TODO: replace with real account-data fetch once /api/playbook/progress lands.
  useEffect(() => {
    const timer = setTimeout(() => {
      setStep((prev) => Math.min(prev + 1, 6));
      setIsLoading(false);
      setLastUpdated(new Date().toISOString());
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  const refetch = useCallback(() => {
    setIsLoading(true);
    setLastUpdated(new Date().toISOString());
    // No-op stub: real implementation will hit /api/playbook/progress.
  }, []);

  const completed = step >= 6;
  const currentStepLabel = STEP_LABELS[Math.min(step, 6) - 1] ?? 'Complete';
  const currentStepDesc = getStepDesc(step);

  return {
    // Flat shape consumed by PlaybookPage
    status: 'empty', // No real account data wired yet; page renders the empty-state CTA.
    refetch,
    citationRate: null,
    totalAuditsRun: 0,
    currentWorkflowStep: Math.max(0, step - 1),
    currentGlidepathWeekIndex: Math.max(0, step - 1),
    // Legacy fields
    step,
    total: 6,
    completed,
    currentStepLabel,
    currentStepDesc,
    isLoading,
    error: null,
    lastUpdated,
  };
}
