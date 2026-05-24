export const routes = {
  home: '/',
  pricing: '/pricing',
  dashboard: '/app',
  scans: '/app/scan',
  newScan: '/app/scan',
  reports: '/app/reports',
  sampleReport: '/sample-report',
  scoreHistory: '/app/analytics',
  tamAgent: '/agent-crew',
  settings: '/settings',
  publicReport: (slug: string) => `/r/${slug}`,
};

