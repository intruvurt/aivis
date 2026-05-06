export type OnboardingStep = 'analyze' | 'results' | 'scorefix' | 'done';

const ONBOARDING_STORAGE_KEY = 'aivis.onboarding.command-center.v1';

export function getOnboardingStep(): OnboardingStep {
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (raw === 'analyze' || raw === 'results' || raw === 'scorefix' || raw === 'done') {
      return raw;
    }
  } catch {
    // Ignore storage failures and use the default step.
  }
  return 'analyze';
}

export function setOnboardingStep(step: OnboardingStep): void {
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, step);
  } catch {
    // Ignore storage failures to keep UI responsive.
  }
}

export function dismissOnboarding(): void {
  setOnboardingStep('done');
}
