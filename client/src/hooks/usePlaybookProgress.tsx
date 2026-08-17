import { useState, useEffect } from 'react';
import { usePageMeta } from './usePageMeta';

export type PlaybookProgress = {
  step: number;
  total: number;
  completed: boolean;
  currentStepLabel: string;
  currentStepDesc: string;
  isLoading: boolean;
  error: string | null;
  lastUpdated: string;
};

export function usePlaybookProgress() {
  const [progress, setProgress] = useState<PlaybookProgress>({
    step: 1,
    total: 6,
    completed: false,
    currentStepLabel: 'Measure',
    currentStepDesc:
      'Run an AI visibility audit. Get a score across diagnostic dimensions with evidence-backed findings.',
    isLoading: true,
    error: null,
    lastUpdated: new Date().toISOString(),
  });

  const { refresh } = usePageMeta();

  // Simulate progress based on page interactions
  useEffect(() => {
    const timer = setTimeout(() => {
      setProgress((prev) => {
        if (prev.completed) return prev;
        const newStep = Math.min(prev.step + 1, progress.total);
        return {
          ...prev,
          step: newStep,
          currentStepLabel:
            prev.step === 1
              ? 'Measure'
              : prev.step === 2
                ? 'Explain'
                : prev.step === 3
                  ? 'Fix'
                  : prev.step === 4
                    ? 'Verify'
                    : prev.step === 5
                      ? 'Track'
                      : 'Complete',
          currentStepDesc: getStepDesc(prev.step),
          isLoading: false,
        };
      });
      setProgress({ ...progress, completed: progress.step >= progress.total });
    }, 3000);

    return () => clearTimeout(timer);
  }, []);

  const getStepDesc = (step: number) => {
    const descs: Record<number, string> = {
      1: 'Run an AI visibility audit. Get a score across diagnostic dimensions with evidence-backed findings.',
      2: 'Evidence-backed findings show exactly why your score is what it is. Every finding links back to crawl-observable evidence on your live page.',
      3: 'Score Fix ranks blockers by expected citation lift — highest impact first, with specific implementation steps tied to evidence IDs.',
      4: 'Re-audit after changes. Citation testing probes live AI engines to confirm your pages are now being cited.',
      5: 'Score history shows which content changes preceded improvements. Six months of history creates a defensible before-and-after record.',
      6: 'Complete the 6-step workflow lifecycle and achieve 35%+ Citation SoV for Tech & SaaS.',
    };
    return descs[step] || '';
  };

  return {
    progress,
    goToStep: (step: number) => setProgress({ ...progress, step, isLoading: true }),
    refreshProgress: () =>
      setProgress({ ...progress, isLoading: true, lastUpdated: new Date().toISOString() }),
  };
}
