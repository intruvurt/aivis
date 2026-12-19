import React from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useEffect, useState } from 'react';

import { useInitializeSettings } from './hooks/useInitializeSettings.js';
import { useAuthStore } from './stores/authStore.js';
import { useWorkspaceStore } from './stores/workspaceStore.js';
import AppBootLoader from './components/AppBootLoader.js';
import { AUDIT_DIMENSION_SLUGS, AUDIT_USE_CASE_SLUGS } from './data/sitemapSlugs.js';
import { assertGeneratedRouteManifestFloor } from './config/generatedRouteManifest.js';
import { API_URL } from './config.js';

import PublicLayout from './components/PublicLayout.js';
// AppLayout (= AppShell) is only used for authenticated /app/* routes — lazy-load
// it so AppSidebar + routeIntelligence stay out of the main bundle.
const AppLayout = React.lazy(() => import('./components/AppLayout.js'));
import GoldPageShell from './components/GoldPageShell.js';
import PageLoadingSpinner from './components/PageLoadingSpinner.js';
import ProtectedRoute from './components/ProtectedRoute.js';
import LazyChunkBoundary from './components/LazyChunkBoundary.js';
import { ConsentBanner } from './components/ConsentBanner.js';

const Landing = React.lazy(() => import('./pages/Landing.js'));
const PwaInstallPrompt = React.lazy(() => import('./components/PwaInstallPrompt.js'));
const EvidenceWidgetsHub = React.lazy(() => import('./components/EvidenceWidgetsHub.js'));

assertGeneratedRouteManifestFloor();

/* ── Lazy-loaded pages (code-split for fast initial load) ── */
const PromptBindingPage = React.lazy(() => import('./pages/PromptBindingPage.js'));
const Dashboard = React.lazy(() => import('./views/Dashboard.js'));
const AnalyzePage = React.lazy(() => import('./views/AnalyzePage.js'));
const InstantAuditFlow = React.lazy(() => import('./views/InstantAuditFlow.js'));
const PricingPage = React.lazy(() => import('./views/PricingPage.js'));
const PartnershipPaymentPage = React.lazy(() => import('./pages/PartnershipPaymentPage.js'));
const ReferralRedirect = React.lazy(() => import('./pages/ReferralRedirect.js'));
const AuthPage = React.lazy(() => import('./views/AuthPage.js'));
const AnalyticsPage = React.lazy(() => import('./views/VisibilityIntelligencePage.js'));
const EvidenceRegistryPage = React.lazy(() => import('./views/EvidenceRegistryPage.js'));
const KeywordsPage = React.lazy(() => import('./views/KeywordsPage.js'));
const CompetitorsPage = React.lazy(() => import('./views/CompetitorsPage.js'));
const NicheDiscoveryPage = React.lazy(() => import('./views/NicheDiscoveryPage.js'));
const CitationsPage = React.lazy(() => import('./views/CitationsPage.js'));
const ReportsPage = React.lazy(() => import('./views/ReportsPage.js'));
const GraphProvenancePage = React.lazy(() => import('./pages/GraphProvenancePage.js'));
const InterpretationLedgerPage = React.lazy(() => import('./pages/InterpretationLedgerPage.js'));
const PublicScanPage = React.lazy(() => import('./pages/PublicScanPage.js'));
const GuidePage = React.lazy(() => import('./views/GuidePage.js'));
const ReverseEngineerPage = React.lazy(() => import('./views/ReverseEngineerPage.js'));
const PromptIntelligencePage = React.lazy(() => import('./views/PromptIntelligencePage.js'));
const AnswerPresencePage = React.lazy(() => import('./views/AnswerPresencePage.js'));
const LlmTrackerPage = React.lazy(() => import('./views/LlmTrackerPage.js'));
const SemanticQueryLibraryPage = React.lazy(() => import('./views/SemanticQueryLibraryPage.js'));
const BrandIntegrityPage = React.lazy(() => import('./views/BrandIntegrityPage.js'));
const ScoreFixPage = React.lazy(() => import('./views/ScoreFixPage.js'));
const PlaybookPage = React.lazy(() => import('./views/PlaybookPage.js'));
const AgentToolsDashboard = React.lazy(() => import('./views/AgentToolsDashboard.js'));
const AnswerSdkPage = React.lazy(() => import('./views/AnswerSdkPage.js'));
const AiSiteCrawlPage = React.lazy(() => import('./views/AiSiteCrawlPage.js'));
const PipelinePage = React.lazy(() => import('./views/PipelinePage.js'));
const DatasetStudioPage = React.lazy(() => import('./views/DatasetStudioPage.js'));
const DomainAuditPage = React.lazy(() => import('./views/DomainAuditPage.js'));
const ForensicWorkbenchPage = React.lazy(() => import('./views/ForensicWorkbenchPage.js'));
// Stripe returns buyers to /billing?checkout=success&session_id=...; a plain
// <Navigate> would drop that query and the billing page could not confirm the unlock.
function NavigateKeepQuery({ to }: { to: string }) {
  const location = useLocation();
  return <Navigate to={`${to}${location.search}${location.hash}`} replace />;
}

const ALOEDashboardPage = React.lazy(() => import('./views/ALOEDashboardPage.js'));
const ALOEGapIntelligencePage = React.lazy(() => import('./views/ALOEGapIntelligencePage.js'));
const ALOEAutoOptimizationPage = React.lazy(() => import('./views/ALOEAutoOptimizationPage.js'));
const ALOEPageLevelPage = React.lazy(() => import('./views/ALOEPageLevelPage.js'));
const ALOEEdgeInjectionPage = React.lazy(() => import('./views/ALOEEdgeInjectionPage.js'));
const SEOAuditPage = React.lazy(() => import('./views/SEOAuditPage.js'));
const CrossPageVisibilityForgePage = React.lazy(
  () => import('./views/CrossPageVisibilityForgePage.js')
);
const BenchmarksLivePage = React.lazy(() => import('./views/BenchmarksPage.js'));
const CohortsPage = React.lazy(() => import('./views/CohortsPage.js'));

const NotFound = React.lazy(() => import('./pages/NotFound.js'));
const Profile = React.lazy(() => import('./pages/Profile.js'));
const ReferralsPage = React.lazy(() => import('./pages/ReferralsPage.js'));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage.js'));
const BillingPage = React.lazy(() => import('./pages/BillingPage.js'));
const ComplianceDashboardPage = React.lazy(() => import('./views/ComplianceDashboardPage.js'));
const AboutPage = React.lazy(() => import('./pages/AboutPage.js'));
const FAQ = React.lazy(() => import('./pages/FAQ.js'));
const KidsDictionary = React.lazy(() => import('./pages/KidsDictionary.js'));
const PrivacyPage = React.lazy(() => import('./pages/PrivacyPage.js'));
const TermsPage = React.lazy(() => import('./pages/TermsPage.js'));
const WebMcpPolicyPage = React.lazy(() => import('./pages/WebMcpPolicyPage.js'));
const DisclosuresPage = React.lazy(() => import('./pages/DisclosuresPage.js'));
const StatusPage = React.lazy(() => import('./pages/StatusPage.js'));
const VerifyEmailPage = React.lazy(() => import('./pages/VerifyEmailPage.js'));
const VerifyLicensePage = React.lazy(() => import('./pages/VerifyLicensePage.js'));
const PaymentSuccessPage = React.lazy(() => import('./pages/PaymentSuccessPage.js'));
const PaymentCanceledPage = React.lazy(() => import('./pages/PaymentCanceledPage.js'));
const TierWelcomePage = React.lazy(() => import('./pages/TierWelcomePage.js'));
const ResetAuth = React.lazy(() => import('./pages/ResetAuth.js'));
const ApiDocsPage = React.lazy(() => import('./pages/ApiDocsPage.js'));
const ServerHeadersPage = React.lazy(() => import('./pages/ServerHeadersPage.js'));
const SchemaValidatorPage = React.lazy(() => import('./pages/SchemaValidatorPage.js'));
const RobotsCheckerPage = React.lazy(() => import('./pages/RobotsCheckerPage.js'));
const ContentExtractabilityPage = React.lazy(() => import('./pages/ContentExtractabilityPage.js'));
const LanguageCheckerPage = React.lazy(() => import('./pages/LanguageCheckerPage.js'));
const ToolsHubPage = React.lazy(() => import('./pages/ToolsHubPage.js'));
const AIFilesGeneratorPage = React.lazy(() => import('./pages/AIFilesGeneratorPage.js'));
const DomainRatingPage = React.lazy(() => import('./pages/DomainRatingPage.js'));
const ComparisonPage = React.lazy(() => import('./pages/ComparisonPage.js'));
const PlatformWorkflowPage = React.lazy(() => import('./pages/PlatformWorkflowPage.js'));
const MethodologyPage = React.lazy(() => import('./pages/MethodologyPage.js'));
const DeterminismExplainerPage = React.lazy(() => import('./pages/DeterminismExplainerPage.js'));
const WhitePaperPage = React.lazy(() => import('./pages/WhitePaperPage.js'));
const IntegrationsHubPage = React.lazy(() => import('./pages/IntegrationsHubPage.js'));
const McpConsolePage = React.lazy(() => import('./pages/McpConsolePage.js'));
const GscConsolePage = React.lazy(() => import('./pages/GscConsolePage.js'));
const CompetitiveLandscapePage = React.lazy(() => import('./pages/CompetitiveLandscapePage.js'));
const CompareOtterlyPage = React.lazy(() => import('./pages/CompareOtterlyPage.js'));
const CompareReauditPage = React.lazy(() => import('./pages/CompareReauditPage.js'));
const CompareProfoundPage = React.lazy(() => import('./pages/CompareProfoundPage.js'));
const CompareSemrushPage = React.lazy(() => import('./pages/CompareSemrushPage.js'));
const CompareAhrefsPage = React.lazy(() => import('./pages/CompareAhrefsPage.js'));
const CompareRankScalePage = React.lazy(() => import('./pages/CompareRankScalePage.js'));
const CompareClearscopePage = React.lazy(() => import('./pages/CompareClearscopePage.js'));
const ComparePeecAiPage = React.lazy(() => import('./pages/ComparePeecAiPage.js'));
const CompareHubSpotPage = React.lazy(() => import('./pages/CompareHubSpotPage.js'));
const CompareSaasHubPage = React.lazy(() => import('./pages/CompareSaasHubPage.js'));
const CompareOmniaPage = React.lazy(() => import('./pages/CompareOmniaPage.js'));
const CompareAthenaHQPage = React.lazy(() => import('./pages/CompareAthenaHQPage.js'));
const CompareAnalyzeAiPage = React.lazy(() => import('./pages/CompareAnalyzeAiPage.js'));
const CompareXSeekPage = React.lazy(() => import('./pages/CompareXSeekPage.js'));
const CompareElmoPage = React.lazy(() => import('./pages/CompareElmoPage.js'));
const CompareMarketMusePage = React.lazy(() => import('./pages/CompareMarketMusePage.js'));
const CompareSpyFuPage = React.lazy(() => import('./pages/CompareSpyFuPage.js'));
const AiVisibilityPlatformBenchmark2026Page = React.lazy(
  () => import('./pages/AiVisibilityPlatformBenchmark2026Page.js')
);
const MethodologyBenchmark2026Page = React.lazy(
  () => import('./pages/MethodologyBenchmark2026Page.js')
);
const OriginalResearchCitationPatterns2026Page = React.lazy(
  () => import('./pages/OriginalResearchCitationPatterns2026Page.js')
);
const AnswersIndexPage = React.lazy(() => import('./pages/AnswersIndexPage.js'));
const AnswerLandingPage = React.lazy(() => import('./pages/AnswerLandingPage.js'));
const SampleReportsGalleryPage = React.lazy(() => import('./pages/SampleReportsGalleryPage.js'));
const GlossaryPage = React.lazy(() => import('./pages/GlossaryPage.js'));
const AiVisibilityBenchmark = React.lazy(() => import('./pages/AiVisibilityBenchmark.js'));
const NotificationsPage = React.lazy(() => import('./pages/NotificationsPage.js'));
const MonitorsPage = React.lazy(() => import('./pages/MonitorsPage.js'));
const Admin = React.lazy(() => import('./pages/Admin.js'));
const TeamPage = React.lazy(() => import('./pages/TeamPage.js'));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword.js'));
const HelpCenter = React.lazy(() => import('./pages/HelpCenter.js'));
const ContactPage = React.lazy(() => import('./pages/ContactPage.js'));
const RagInternalsPage = React.lazy(() => import('./pages/RagInternalsPage.js'));
const CommunityPage = React.lazy(() => import('./pages/CommunityPage.js'));
const AiVISTerminalPage = React.lazy(() => import('./views/AiVISTerminalPage.js'));
const SampleReport = React.lazy(() => import('./pages/SampleReport.js'));
const WhyAIVisibility = React.lazy(() => import('./pages/WhyAIVisibility.js'));
const AISearchVisibility2026 = React.lazy(() => import('./pages/AISearchVisibility2026.js'));
const InsightsPage = React.lazy(() => import('./pages/InsightsPage.js'));
const DebuggerPage = React.lazy(() => import('./views/DebuggerPage.js'));
const BlogsPage = React.lazy(() => import('./pages/BlogsPage.js'));
const BlogPostPage = React.lazy(() => import('./pages/BlogPostPage.js'));
const AuditDetails = React.lazy(() => import('./pages/AuditDetails.js'));
const AEOPlaybook2026 = React.lazy(() => import('./pages/AEOPlaybook2026.js'));
const AeoGuidePage = React.lazy(() => import('./pages/AeoGuidePage.js'));
const AeoSaasPlaybookPage = React.lazy(() => import('./pages/AeoSaasPlaybookPage.js'));
const GeoAIRanking2026 = React.lazy(() => import('./pages/GeoAIRanking2026.js'));
const AICitationStandards2026 = React.lazy(() => import('./pages/AICitationStandards2026.js'));
const ConversationalQueryPlaybook2026 = React.lazy(
  () => import('./pages/ConversationalQueryPlaybook2026.js')
);
const VoiceSearchAIAnswerOptimization2026 = React.lazy(
  () => import('./pages/VoiceSearchAIAnswerOptimization2026.js')
);
const PublicReportPage = React.lazy(() => import('./pages/PublicReportPage.js'));
const PublicAuditShareFeedPage = React.lazy(() => import('./pages/PublicAuditShareFeedPage.js'));
const CiteLedgerShareFeedPage = React.lazy(() => import('./pages/CiteLedgerShareFeedPage.js'));
const FindingSharePage = React.lazy(() => import('./pages/FindingSharePage.js'));
const EntityNodePage = React.lazy(() => import('./pages/EntityNodePage.js'));
const CompliancePage = React.lazy(() => import('./pages/CompliancePage.js'));
const ChangelogPage = React.lazy(() => import('./pages/ChangelogPage.js'));
const PressPage = React.lazy(() => import('./pages/PressPage.js'));
const MediaKitPage = React.lazy(() => import('./pages/MediaKitPage.js'));
const BrandingLinkedDataPage = React.lazy(() => import('./pages/BrandingLinkedDataPage.js'));
const TripleCheckMethodologyPage = React.lazy(
  () => import('./pages/TripleCheckMethodologyPage.js')
);
const InviteAcceptPage = React.lazy(() => import('./pages/InviteAcceptPage.js'));
const AgencyPage = React.lazy(() => import('./pages/AgencyPage.js'));
const SnapshotPage = React.lazy(() => import('./pages/SnapshotPage.js'));
const KeywordPageTemplate = React.lazy(() => import('./pages/KeywordPageTemplate.js'));
const KeywordClusterIndex = React.lazy(() => import('./pages/KeywordClusterIndex.js'));
const EvidencePageTemplate = React.lazy(() => import('./pages/EvidencePageTemplate.js'));
const EvidenceClusterIndex = React.lazy(() => import('./pages/EvidenceClusterIndex.js'));
const BadgeEmbedPage = React.lazy(() => import('./pages/BadgeEmbedPage.js'));
const SecurityPage = React.lazy(() => import('./pages/SecurityPage.js'));
const TrustPage = React.lazy(() => import('./pages/TrustPage.js'));
const AcknowledgementsPage = React.lazy(() => import('./pages/AcknowledgementsPage.js'));
const LegacyBlogPostRedirectPage = React.lazy(
  () => import('./pages/LegacyBlogPostRedirectPage.js')
);

/* ── AEO / routes.json expanded pages ── */
const AuditDimensionPage = React.lazy(() => import('./pages/AuditDimensionPage.js'));
const TierPage = React.lazy(() => import('./pages/TierPage.js'));
const WhatIsTermPage = React.lazy(() => import('./pages/WhatIsTermPage.js'));
const ForUseCasePage = React.lazy(() => import('./pages/ForUseCasePage.js'));
const WhyAIPage = React.lazy(() => import('./pages/WhyAIPage.js'));
const HowToAiPage = React.lazy(() => import('./pages/HowToAiPage.js'));
const AuditForPage = React.lazy(() => import('./pages/AuditForPage.js'));
const DatasetPublicPage = React.lazy(() => import('./pages/DatasetPublicPage.js'));
const FixpackCorrelationPage = React.lazy(() => import('./views/FixpackCorrelationPage.js'));
const SonarBenchmarkPage = React.lazy(() => import('./views/SonarBenchmarkPage.js'));
const VisibilityLedgerInsightsPage = React.lazy(
  () => import('./pages/VisibilityLedgerInsightsPage.js')
);
const ExtractableAnswerUnitsPage = React.lazy(
  () => import('./pages/ExtractableAnswerUnitsPage.js')
);
const SystemStatusPipelinePage = React.lazy(() => import('./pages/SystemStatusPipelinePage.js'));
const QueryHub = React.lazy(() => import('./pages/QueryHub.js'));
const QueryPage = React.lazy(() => import('./pages/QueryPage.js'));
const M3MobileMechanicCaseStudyPage = React.lazy(
  () => import('./pages/M3MobileMechanicCaseStudyPage.js')
);

/* ── Taxonomy pages (About → Methodology → Evidence) ── */
const AboutAivisPage = React.lazy(() => import('./pages/taxonomy/AboutAivisPage.js'));
const WhatIsAivisPage = React.lazy(() => import('./pages/taxonomy/WhatIsAivisPage.js'));
const WhyAivisExistsPage = React.lazy(() => import('./pages/taxonomy/WhyAivisExistsPage.js'));
const CiteLedgerPage = React.lazy(() => import('./pages/taxonomy/CiteLedgerPage.js'));
const CitationQualityMetricsPage = React.lazy(
  () => import('./pages/taxonomy/CitationQualityMetricsPage.js')
);
const WhatIsCiteLedgerPage = React.lazy(() => import('./pages/taxonomy/WhatIsCiteLedgerPage.js'));
const TripleCheckProtocolPage = React.lazy(
  () => import('./pages/taxonomy/TripleCheckProtocolPage.js')
);
const BragEvidenceTrailsPage = React.lazy(
  () => import('./pages/taxonomy/BragEvidenceTrailsPage.js')
);
const EntityResolutionModelPage = React.lazy(
  () => import('./pages/taxonomy/EntityResolutionModelPage.js')
);
const LedgerIndexPage = React.lazy(() => import('./pages/taxonomy/LedgerIndexPage.js'));
const CitationReportsPage = React.lazy(() => import('./pages/taxonomy/CitationReportsPage.js'));
const DriftAnalysisPage = React.lazy(() => import('./pages/taxonomy/DriftAnalysisPage.js'));
const QueryResultsLogPage = React.lazy(() => import('./pages/taxonomy/QueryResultsLogPage.js'));

/* ── Scroll to top on route change ─────────────────────── */
function ScrollToTop() {
  const { pathname, hash, search } = useLocation();
  useEffect(() => {
    const sectionParam = new URLSearchParams(search).get('section');
    const targetId = hash ? decodeURIComponent(hash.replace(/^#/, '')) : sectionParam;

    if (targetId) {
      const tryScroll = () => {
        const target = document.getElementById(targetId);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        }
      };
      window.setTimeout(tryScroll, 0);
      return;
    }

    window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    // Move focus to main content for screen readers (WCAG 2.4.3)
    const main = document.getElementById('main-content');
    if (main) {
      main.setAttribute('tabindex', '-1');
      main.focus({ preventScroll: true });
    }
  }, [pathname, hash, search]);
  return null;
}

/** Strip trailing slashes client-side so Google indexes the canonical (no-slash) version */

function hasValidAuthToken(token: string | null | undefined): boolean {
  if (!token) return false;
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload.exp) return true;
    return payload.exp * 1000 >= Date.now() - 30_000;
  } catch {
    return false;
  }
}

function PostHogRouteSync() {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    void import('./lib/posthog.js').then(({ syncPostHogForRouteChange }) => {
      syncPostHogForRouteChange();
    });
  }, [pathname, search, hash]);

  return null;
}

function AdminGuardedRoute() {
  const role = useAuthStore((s) => s.user?.role);
  return role === 'admin' ? <Admin /> : <Navigate to="/app" replace />;
}

function TrailingSlashRedirect() {
  const { pathname, search, hash } = useLocation();
  const normalized = pathname === '/' ? '/' : `/${pathname.replace(/^\/|\/+$/g, '')}`;
  if (pathname !== normalized) {
    return <Navigate to={`${normalized}${search}${hash}`} replace />;
  }
  return null;
}

function AuthRouteGate() {
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const tokenFromStore = useAuthStore((s) => s.token);
  const refreshUser = useAuthStore((s) => s.refreshUser);
  const location = useLocation();
  const [timedOut, setTimedOut] = useState(false);
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);

  // Read token from all three sources: localStorage, window direct-inject (test harness),
  // and Zustand store (which is authoritative once hydrated).  This triple-read
  // handles the SPA hydration window where the store has token:null but localStorage
  // already holds a valid token — preventing AuthRouteGate from redirecting away
  // before ProtectedRoute can use the fallback.
  const localStorageToken =
    typeof window !== 'undefined' ? localStorage.getItem('aivis_auth_session_token') : null;
  const windowDirectToken =
    typeof window !== 'undefined'
      ? (window as unknown as Record<string, string>).__AIVIS_INJECTED_TOKEN__
      : null;
  const hasValidToken =
    hasValidAuthToken(localStorageToken) ||
    hasValidAuthToken(windowDirectToken) ||
    hasValidAuthToken(tokenFromStore);

  // /auth is a product gate, not discovery content. Ensure crawlers never
  // associate the global homepage metadata with the login page.
  useEffect(() => {
    const meta = document.querySelector('meta[name="robots"]') || document.createElement('meta');
    meta.setAttribute('name', 'robots');
    meta.setAttribute('content', 'noindex,nofollow,noarchive');
    document.head.appendChild(meta);
    return () => {
      meta.remove();
    };
  }, []);

  // Preflight gate: probe API reachability before showing the login form so a
  // backend outage surfaces as a clear, self-healing status instead of a
  // confusing "login failed". Uses a short timeout and is purely informational.
  useEffect(() => {
    if (hasValidToken) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 6000);
    const base = API_URL.replace(/\/+$/, '');
    fetch(`${base}/api/health`, { signal: ctrl.signal })
      .then((r) => setApiHealthy(r.ok))
      .catch(() => setApiHealthy(false));
    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [hasValidToken]);

  useEffect(() => {
    if (isHydrated || timedOut) return;
    const timer = window.setTimeout(() => setTimedOut(true), 8000);
    void refreshUser({ force: true }).catch(() => undefined);
    return () => window.clearTimeout(timer);
  }, [isHydrated, timedOut, refreshUser]);

  if (!isHydrated && !timedOut && !hasValidToken) {
    return <AppBootLoader />;
  }

  // Show a clear, non-blocking status banner when the backend is unreachable.
  // The form still renders (health can be a transient blip), but the user sees
  // honest diagnostics instead of a generic failure.
  const showApiWarning = apiHealthy === false;

  if (hasValidToken) {
    const params = new URLSearchParams(location.search);
    let redirect = params.get('redirect') || '/app/home';
    // Prevent open redirect: validate same-origin (blocks javascript:, data:, //evil.org, etc.)
    try {
      const parsed = new URL(redirect, window.location.origin);
      if (parsed.origin !== window.location.origin) redirect = '/app/home';
    } catch {
      redirect = '/app/home';
    }
    return <Navigate to={redirect} replace />;
  }

  return (
    <div className={showApiWarning ? '' : undefined}>
      {showApiWarning && (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-[60] border-b border-amber-500/30 bg-amber-950/90 px-4 py-2 text-center text-xs text-amber-200"
        >
          AiVIS connection check: website ✓ · API connection unavailable — retrying automatically…
        </div>
      )}
      <AuthPage />
    </div>
  );
}

function LegacyAuditRedirect() {
  const { id } = useParams();
  return <Navigate to={`/app/audits/${id}`} replace />;
}

function LegacyAnalyzeRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`/app/scan${search}${hash}`} replace />;
}

function LegacyDashboardScanNewRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`/analyze${search}${hash}`} replace />;
}

function LegacyDashboardScanDetailsRedirect() {
  const { id } = useParams();
  return <Navigate to={`/app/audits/${id}`} replace />;
}

function AnalyzeEntryRedirect() {
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const tokenFromStore = useAuthStore((s) => s.token);
  const location = useLocation();

  const localStorageToken =
    typeof window !== 'undefined' ? localStorage.getItem('aivis_auth_session_token') : null;
  const windowDirectToken =
    typeof window !== 'undefined'
      ? (window as unknown as Record<string, string>).__AIVIS_INJECTED_TOKEN__
      : null;
  const hasValidToken =
    hasValidAuthToken(localStorageToken) ||
    hasValidAuthToken(windowDirectToken) ||
    hasValidAuthToken(tokenFromStore);

  if (!isHydrated && !hasValidToken) {
    return <AppBootLoader />;
  }

  const scanTarget = `/app/scan${location.search}${location.hash}`;

  if (hasValidToken) {
    return <Navigate to={scanTarget} replace />;
  }

  // Open gate: anonymous visitors get the public scan, not a signup wall.
  // The CTA promises "Free · no card" — the route has to keep that promise.
  return <Navigate to={`/scan${location.search}${location.hash}`} replace />;
}

function ReferralLegacyRedirect() {
  const { code } = useParams<{ code: string }>();
  return <Navigate to={`/ref/${code ?? ''}`} replace />;
}

export default function App() {
  useInitializeSettings();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);

  useEffect(() => {
    const globalWindow = window as any;
    if (!globalWindow.__AIVIS_BOOTSTRAP_EVENT_EMITTED) {
      globalWindow.__AIVIS_BOOTSTRAPPED = true;
      globalWindow.__AIVIS_BOOTSTRAP_EVENT_EMITTED = true;
      window.dispatchEvent(new Event('aivis:bootstrapped'));
    }
  }, []);

  useEffect(() => {
    if (isHydrated && isAuthenticated) fetchWorkspaces();
  }, [isHydrated, isAuthenticated, fetchWorkspaces]);

  useEffect(() => {
    const updateRecaptchaClass = () => {
      const compact = window.scrollY > 220;
      document.body.classList.toggle('aivis-scroll-compact-recaptcha', compact);
    };

    updateRecaptchaClass();
    window.addEventListener('scroll', updateRecaptchaClass, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateRecaptchaClass);
      document.body.classList.remove('aivis-scroll-compact-recaptcha');
    };
  }, []);

  // Public routes render immediately; ProtectedRoute handles the boot gate for /app/* routes.
  return (
    <div className="brand-vivid-ui">
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3000,
          style: {
            background: 'rgba(15,18,28,0.92)',
            color: '#ffffff',
            border: '1px solid rgba(255,255,255,0.22)',
            borderRadius: '12px',
            fontSize: '14px',
          },
          success: {
            iconTheme: { primary: 'rgba(255,255,255,0.9)', secondary: 'rgba(15,18,28,0.92)' },
          },
          error: {
            iconTheme: { primary: '#fecaca', secondary: 'rgba(15,18,28,0.92)' },
            duration: 4000,
          },
        }}
      />
      <ConsentBanner />
      {/* ── NEW WIRING ADDED (Safe) ──
          Original route/auth flow untouched. Install prompt only shows when browser emits install event. */}
      <React.Suspense fallback={null}>
        <PwaInstallPrompt />
      </React.Suspense>
      <ScrollToTop />
      <PostHogRouteSync />
      <TrailingSlashRedirect />

      {/* App only renders after boot is complete */}
      <React.Suspense fallback={<PageLoadingSpinner />}>
        <LazyChunkBoundary>
          <Routes>
            {/* ═══ Gold Page Shell, static reference pages ═══ */}
            <Route element={<GoldPageShell />}>
              <Route path="/white-paper" element={<WhitePaperPage />} />
            </Route>

            {/* ═══ Public Marketing Shell ═══ */}
            <Route element={<PublicLayout />}>
              <Route path="/" element={<Landing />} />
              <Route path="/landing" element={<Landing />} />
              <Route path="/scan" element={<PublicScanPage />} />
              <Route path="/pricing" element={<PricingPage />} />
              <Route path="/auth" element={<AuthRouteGate />} />
              <Route path="/reset-auth" element={<ResetAuth />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/verify-license" element={<VerifyLicensePage />} />
              <Route path="/invite/:token" element={<InviteAcceptPage />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/sample-report" element={<SampleReport />} />
              <Route path="/app/sample-report" element={<Navigate to="/sample-report" replace />} />
              <Route path="/press" element={<PressPage />} />
              <Route path="/faq" element={<FAQ />} />
              <Route path="/kids-dictionary" element={<KidsDictionary />} />
              <Route path="/guide" element={<GuidePage />} />
              <Route
                path="/case-studies/m3-mobile-mechanic-gainesville"
                element={<M3MobileMechanicCaseStudyPage />}
              />
              <Route path="/score-fix" element={<ScoreFixPage />} />
              <Route path="/api-docs" element={<ApiDocsPage />} />
              <Route path="/docs" element={<Navigate to="/api-docs" replace />} />
              <Route path="/help" element={<HelpCenter />} />
              <Route path="/contact" element={<ContactPage />} />
              <Route path="/rag-internals" element={<RagInternalsPage />} />
              <Route path="/support" element={<Navigate to="/contact" replace />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/webmcp-policy" element={<WebMcpPolicyPage />} />
              <Route path="/compliance" element={<CompliancePage />} />
              <Route path="/disclosures" element={<DisclosuresPage />} />
              <Route path="/status" element={<StatusPage />} />
              <Route path="/trust" element={<TrustPage />} />
              <Route path="/security" element={<SecurityPage />} />
              <Route path="/acknowledgements" element={<AcknowledgementsPage />} />
              <Route path="/share/audits" element={<PublicAuditShareFeedPage />} />

              {/* ── Cite Ledger /r/ permanent share links ── */}
              {/* /r                       → all-reports feed */}
              {/* /r/:domain/:findingSlug  → individual finding permalink */}
              <Route path="/r" element={<CiteLedgerShareFeedPage />} />
              <Route path="/r/:domain/:findingSlug" element={<FindingSharePage />} />

              <Route path="/methodology" element={<MethodologyPage />} />
              <Route path="/determinism" element={<DeterminismExplainerPage />} />
              <Route path="/audit-methodology" element={<Navigate to="/methodology" replace />} />
              <Route path="/triple-check-methodology" element={<TripleCheckMethodologyPage />} />

              {/* ── Audit dimension pages (8) ── */}
              <Route
                path="/entity-resolution-audit"
                element={<AuditDimensionPage slug="entity-resolution" />}
              />
              <Route path="/indexation-audit" element={<AuditDimensionPage slug="indexation" />} />
              <Route
                path="/semantic-consistency-audit"
                element={<AuditDimensionPage slug="semantic-consistency" />}
              />
              <Route
                path="/citation-likelihood-audit"
                element={<AuditDimensionPage slug="citation-likelihood" />}
              />
              <Route
                path="/structured-data-audit"
                element={<AuditDimensionPage slug="structured-data" />}
              />
              <Route
                path="/distributed-signals-audit"
                element={<AuditDimensionPage slug="distributed-signals" />}
              />
              <Route
                path="/ai-parsability-audit"
                element={<AuditDimensionPage slug="ai-parsability" />}
              />
              <Route
                path="/trust-vectors-audit"
                element={<AuditDimensionPage slug="trust-vectors" />}
              />

              {/* ── Tier pages (5) ── */}
              <Route path="/observer-tier" element={<TierPage slug="observer" />} />
              <Route path="/starter-tier" element={<TierPage slug="starter" />} />
              <Route path="/alignment-tier" element={<TierPage slug="alignment" />} />
              <Route path="/signal-tier" element={<TierPage slug="signal" />} />
              <Route path="/scorefix-tier" element={<TierPage slug="scorefix" />} />

              {/* ── What-is-* ontology pages (11, /what-is-cite-ledger handled by taxonomy above) ── */}
              <Route
                path="/what-is-entity-resolution"
                element={<WhatIsTermPage slug="entity-resolution" />}
              />
              <Route path="/what-is-indexation" element={<WhatIsTermPage slug="indexation" />} />
              <Route
                path="/what-is-semantic-consistency"
                element={<WhatIsTermPage slug="semantic-consistency" />}
              />
              <Route
                path="/what-is-citation-likelihood"
                element={<WhatIsTermPage slug="citation-likelihood" />}
              />
              <Route
                path="/what-is-structured-data"
                element={<WhatIsTermPage slug="structured-data" />}
              />
              <Route
                path="/what-is-distributed-signals"
                element={<WhatIsTermPage slug="distributed-signals" />}
              />
              <Route
                path="/what-is-ai-parsability"
                element={<WhatIsTermPage slug="ai-parsability" />}
              />
              <Route
                path="/what-is-trust-vectors"
                element={<WhatIsTermPage slug="trust-vectors" />}
              />
              <Route
                path="/what-is-ai-visibility"
                element={<WhatIsTermPage slug="ai-visibility" />}
              />
              <Route path="/what-is-aeo" element={<WhatIsTermPage slug="aeo" />} />
              <Route
                path="/what-is-brag-evidence"
                element={<WhatIsTermPage slug="brag-evidence" />}
              />

              {/* ── For-* use case pages (6) ── */}
              <Route path="/for-agencies" element={<ForUseCasePage slug="agencies" />} />
              <Route
                path="/for-seo-professionals"
                element={<ForUseCasePage slug="seo-professionals" />}
              />
              <Route path="/for-content-teams" element={<ForUseCasePage slug="content-teams" />} />
              <Route path="/for-brands" element={<ForUseCasePage slug="brands" />} />
              <Route
                path="/for-saas-companies"
                element={<ForUseCasePage slug="saas-companies" />}
              />
              <Route path="/for-publishers" element={<ForUseCasePage slug="publishers" />} />

              {/* ── Why-ai-* pages (4 new, /why-ai-visibility already registered above) ── */}
              <Route
                path="/why-ai-citation-tracking"
                element={<WhyAIPage slug="citation-tracking" />}
              />
              <Route
                path="/why-ai-answer-engine-optimization"
                element={<WhyAIPage slug="answer-engine-optimization" />}
              />
              <Route
                path="/why-ai-structured-data"
                element={<WhyAIPage slug="structured-data" />}
              />
              <Route
                path="/why-ai-parsability-matters"
                element={<WhyAIPage slug="parsability-matters" />}
              />

              {/* ── How-* guide pages (4) ── */}
              <Route
                path="/how-ai-answer-engines-cite-sources"
                element={<HowToAiPage slug="ai-answer-engines-cite-sources" />}
              />
              <Route
                path="/how-improve-ai-visibility"
                element={<HowToAiPage slug="improve-ai-visibility" />}
              />
              <Route
                path="/how-optimize-for-answer-engines"
                element={<HowToAiPage slug="optimize-for-answer-engines" />}
              />
              <Route
                path="/how-ai-reads-your-website"
                element={<HowToAiPage slug="ai-reads-your-website" />}
              />

              {/* ── Audit-for-* pages (dimension × use-case, generated) ── */}
              {AUDIT_DIMENSION_SLUGS.flatMap((dimensionSlug) =>
                AUDIT_USE_CASE_SLUGS.map((useCaseSlug) => (
                  <Route
                    key={`${dimensionSlug}:${useCaseSlug}`}
                    path={`/${dimensionSlug}-audit-for-${useCaseSlug}`}
                    element={<AuditForPage dimension={dimensionSlug} useCase={useCaseSlug} />}
                  />
                ))
              )}

              {/* ── Public dataset landing page ── */}
              <Route path="/dataset" element={<DatasetPublicPage />} />

              {/* ── Dataset Intelligence public surfaces ── */}
              <Route path="/sonar-benchmark" element={<SonarBenchmarkPage />} />
              <Route path="/sonar-benchmark/:industry" element={<SonarBenchmarkPage />} />
              <Route path="/visibility-ledger" element={<VisibilityLedgerInsightsPage />} />

              {/* ── Taxonomy: About layer ── */}
              <Route path="/about-aivis" element={<AboutAivisPage />} />
              <Route path="/what-is-aivis" element={<WhatIsAivisPage />} />
              <Route path="/why-aivis-exists" element={<WhyAivisExistsPage />} />

              {/* ── Taxonomy: Methodology layer ── */}
              <Route path="/cite-ledger" element={<CiteLedgerPage />} />
              <Route path="/brag-methodology" element={<BragEvidenceTrailsPage />} />
              <Route path="/methodology/cite-ledger" element={<CiteLedgerPage />} />
              <Route
                path="/methodology/citation-quality-metrics"
                element={<CitationQualityMetricsPage />}
              />
              <Route path="/what-is-cite-ledger" element={<WhatIsCiteLedgerPage />} />
              <Route
                path="/methodology/triple-check-protocol"
                element={<TripleCheckProtocolPage />}
              />
              <Route
                path="/methodology/brag-evidence-trails"
                element={<BragEvidenceTrailsPage />}
              />
              <Route
                path="/methodology/entity-resolution-model"
                element={<EntityResolutionModelPage />}
              />

              {/* ── Taxonomy: Evidence layer ── */}
              <Route path="/evidence/ledger-index" element={<LedgerIndexPage />} />
              <Route path="/evidence/citation-reports" element={<CitationReportsPage />} />
              <Route path="/evidence/drift-analysis" element={<DriftAnalysisPage />} />
              <Route path="/evidence/query-results-log" element={<QueryResultsLogPage />} />

              <Route path="/partnership-payments" element={<PartnershipPaymentPage />} />
              <Route path="/ref/:code" element={<ReferralRedirect />} />
              {/* backward-compat redirect — preserves existing referral links */}
              <Route path="/r/:code" element={<ReferralLegacyRedirect />} />
              <Route path="/changelog" element={<ChangelogPage />} />
              <Route path="/compare" element={<ComparisonPage />} />
              <Route path="/compare/aivis-vs-otterly" element={<CompareOtterlyPage />} />
              <Route path="/compare/aivis-vs-reaudit" element={<CompareReauditPage />} />
              <Route path="/compare/aivis-vs-profound" element={<CompareProfoundPage />} />
              <Route path="/compare/aivis-vs-semrush" element={<CompareSemrushPage />} />
              <Route path="/compare/aivis-vs-ahrefs" element={<CompareAhrefsPage />} />
              <Route path="/compare/aivis-vs-rankscale" element={<CompareRankScalePage />} />
              <Route path="/compare/aivis-vs-clearscope" element={<CompareClearscopePage />} />
              <Route path="/compare/aivis-vs-peec-ai" element={<ComparePeecAiPage />} />
              <Route path="/compare/aivis-vs-hubspot" element={<CompareHubSpotPage />} />
              <Route path="/compare/aivis-vs-saashub" element={<CompareSaasHubPage />} />
              <Route path="/compare/aivis-vs-omnia" element={<CompareOmniaPage />} />
              <Route path="/compare/aivis-vs-athenahq" element={<CompareAthenaHQPage />} />
              <Route path="/compare/aivis-vs-analyze-ai" element={<CompareAnalyzeAiPage />} />
              <Route path="/compare/aivis-vs-xseek" element={<CompareXSeekPage />} />
              <Route path="/compare/aivis-vs-elmo" element={<CompareElmoPage />} />
              <Route path="/compare/aivis-vs-marketmuse" element={<CompareMarketMusePage />} />
              <Route path="/compare/aivis-vs-spyfu" element={<CompareSpyFuPage />} />
              <Route
                path="/compare/ai-visibility-platform-benchmark-2026"
                element={<AiVisibilityPlatformBenchmark2026Page />}
              />
              <Route
                path="/compare/methodology-benchmark-2026"
                element={<MethodologyBenchmark2026Page />}
              />
              <Route path="/competitive-landscape" element={<CompetitiveLandscapePage />} />
              <Route
                path="/research/ai-citation-patterns-2026"
                element={<OriginalResearchCitationPatterns2026Page />}
              />
              <Route path="/answers" element={<AnswersIndexPage />} />
              <Route path="/answers/:slug" element={<AnswerLandingPage />} />
              <Route path="/sample-reports" element={<SampleReportsGalleryPage />} />
              <Route path="/glossary" element={<GlossaryPage />} />
              <Route path="/integrations" element={<IntegrationsHubPage />} />
              <Route path="/system-status-pipeline" element={<SystemStatusPipelinePage />} />
              <Route path="/why-ai-visibility" element={<WhyAIVisibility />} />
              <Route path="/ai-search-visibility-2026" element={<AISearchVisibility2026 />} />
              <Route path="/insights" element={<InsightsPage />} />
              <Route path="/blog" element={<BlogsPage />} />
              <Route path="/blogs" element={<Navigate to="/blog" replace />} />
              <Route
                path="/blogs/answer-engine-optimization-is-not-the-new-seoits-the-big-brother"
                element={
                  <Navigate
                    to="/blog/strategy/answer-engine-optimization-is-not-the-new-seo-its-the-big-brother"
                    replace
                  />
                }
              />
              <Route path="/blog/:category/:slug" element={<BlogPostPage />} />
              <Route path="/blog/:slug" element={<LegacyBlogPostRedirectPage />} />
              <Route path="/blogs/:slug" element={<LegacyBlogPostRedirectPage />} />
              <Route path="/media-kit" element={<MediaKitPage />} />
              <Route path="/branding/linked-data" element={<BrandingLinkedDataPage />} />
              <Route path="/aeo-playbook-2026" element={<AEOPlaybook2026 />} />
              <Route path="/aeo" element={<AeoGuidePage />} />
              <Route path="/aeo-saas" element={<AeoSaasPlaybookPage />} />
              <Route path="/geo-ai-ranking-2026" element={<GeoAIRanking2026 />} />
              <Route
                path="/ai-citation-standards-2026-cite-ledger-optimization"
                element={<AICitationStandards2026 />}
              />

              {/* Extractable answer-unit pages */}
              <Route
                path="/why-ai-doesnt-cite-your-site"
                element={<ExtractableAnswerUnitsPage />}
              />
              <Route path="/how-llms-choose-sources" element={<ExtractableAnswerUnitsPage />} />
              <Route
                path="/ai-citation-readiness-explained"
                element={<ExtractableAnswerUnitsPage />}
              />
              <Route
                path="/how-to-optimize-for-ai-answers"
                element={<ExtractableAnswerUnitsPage />}
              />
              <Route path="/ai-visibility-score" element={<ExtractableAnswerUnitsPage />} />
              <Route path="/llm-seo-vs-traditional-seo" element={<ExtractableAnswerUnitsPage />} />
              <Route path="/why-structured-content-wins" element={<ExtractableAnswerUnitsPage />} />
              <Route path="/how-to-get-cited-by-ai" element={<ExtractableAnswerUnitsPage />} />
              <Route
                path="/ai-content-structure-checklist"
                element={<ExtractableAnswerUnitsPage />}
              />
              <Route
                path="/does-google-indexing-affect-ai-visibility"
                element={<ExtractableAnswerUnitsPage />}
              />
              <Route
                path="/conversational-query-playbook-2026"
                element={<ConversationalQueryPlaybook2026 />}
              />
              <Route
                path="/voice-search-ai-answer-optimization-2026"
                element={<VoiceSearchAIAnswerOptimization2026 />}
              />
              <Route path="/entity/:entitySlug" element={<EntityNodePage />} />
              <Route path="/entity/:entitySlug/audit/:shareId" element={<PublicReportPage />} />
              <Route path="/reports/public/:shareId" element={<PublicReportPage />} />
              <Route path="/report/public/:shareId" element={<PublicReportPage />} />
              <Route path="/s/:mode/:shareId" element={<PublicReportPage />} />
              {/* Direct audit share link, unauthenticated public view by audit UUID */}
              <Route path="/audits/:shareId/*" element={<PublicReportPage />} />
              <Route path="/payment-success" element={<PaymentSuccessPage />} />
              <Route path="/payment-canceled" element={<PaymentCanceledPage />} />

              {/* ── Keyword pages (100-page SEO system) ── */}
              <Route path="/platforms" element={<KeywordClusterIndex />} />
              <Route path="/platforms/:slug" element={<KeywordPageTemplate />} />
              <Route path="/query" element={<QueryHub />} />
              <Route path="/query/:slug" element={<QueryPage />} />
              <Route path="/problems" element={<KeywordClusterIndex />} />
              <Route path="/problems/:slug" element={<KeywordPageTemplate />} />
              <Route path="/signals" element={<KeywordClusterIndex />} />
              <Route path="/signals/:slug" element={<KeywordPageTemplate />} />
              <Route path="/industries" element={<KeywordClusterIndex />} />
              <Route path="/industries/:slug" element={<KeywordPageTemplate />} />

              {/* ── Evidence Clusters (three-pillar visibility engineering system) ── */}
              <Route path="/citation-readiness" element={<EvidenceClusterIndex />} />
              <Route path="/citation-readiness/:slug" element={<EvidencePageTemplate />} />
              <Route path="/authority-signals" element={<EvidenceClusterIndex />} />
              <Route path="/authority-signals/:slug" element={<EvidencePageTemplate />} />
              <Route path="/ai-visibility-engineering" element={<EvidenceClusterIndex />} />
              <Route path="/ai-visibility-engineering/:slug" element={<EvidencePageTemplate />} />

              <Route path="/badge" element={<BadgeEmbedPage />} />
              <Route path="/ai-site-crawl" element={<AiSiteCrawlPage />} />
              <Route path="/login" element={<Navigate to="/auth?mode=signin" replace />} />
              <Route path="/register" element={<Navigate to="/auth?mode=signup" replace />} />
            </Route>

            {/* ═══ Free Tools (no auth required, server rate-limits) ═══ */}
            <Route path="/tools" element={<AppLayout />}>
              <Route index element={<ToolsHubPage />} />
              <Route path="schema-validator" element={<SchemaValidatorPage />} />
              <Route path="robots-checker" element={<RobotsCheckerPage />} />
              <Route path="content-extractability" element={<ContentExtractabilityPage />} />
              <Route path="server-headers" element={<ServerHeadersPage />} />
              <Route path="language-checker" element={<LanguageCheckerPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>

            {/* ═══ Authenticated App Shell ═══ */}
            <Route
              path="/app"
              element={
                <ProtectedRoute>
                  <AppLayout />
                </ProtectedRoute>
              }
            >
              {/* /app → command center home */}
              <Route index element={<Navigate to="/app/home" replace />} />
              <Route path="home" element={<ALOEDashboardPage />} />
              <Route path="scan" element={<AnalyzePage />} />
              <Route path="instant-audit" element={<InstantAuditFlow />} />
              <Route path="audits/:id" element={<AuditDetails />} />
              {/* Legacy analyze path, redirect to canonical scan route */}
              <Route path="analyze" element={<LegacyAnalyzeRedirect />} />
              {/* Legacy overview, Dashboard preserved for users with audit history */}
              <Route path="overview" element={<Dashboard />} />
              <Route path="snapshot" element={<SnapshotPage />} />
              <Route path="analytics" element={<AnalyticsPage />} />
              <Route path="evidence" element={<EvidenceRegistryPage />} />
              <Route path="keywords" element={<KeywordsPage />} />
              <Route path="competitors" element={<CompetitorsPage />} />
              <Route path="niche-discovery" element={<NicheDiscoveryPage />} />
              <Route path="citations" element={<CitationsPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="graph/:auditId" element={<GraphProvenancePage />} />
              <Route path="interpretation-ledger/:auditId" element={<InterpretationLedgerPage />} />
              <Route path="reverse-engineer" element={<ReverseEngineerPage />} />
              <Route path="prompt-intelligence" element={<PromptIntelligencePage />} />
              <Route path="answer-presence" element={<AnswerPresencePage />} />
              <Route path="llm-tracker" element={<LlmTrackerPage />} />
              <Route path="semantic-queries" element={<SemanticQueryLibraryPage />} />
              <Route path="brand-integrity" element={<BrandIntegrityPage />} />
              <Route path="score-fix" element={<ScoreFixPage />} />
              <Route path="site-crawl" element={<Navigate to="/app/ai-site-crawl" replace />} />
              <Route path="ai-site-crawl" element={<AiSiteCrawlPage />} />
              <Route path="pipeline" element={<PipelinePage />} />
              <Route path="dataset" element={<DatasetStudioPage />} />
              <Route path="domain-audit" element={<DomainAuditPage />} />
              <Route path="forensic-workbench" element={<ForensicWorkbenchPage />} />
              <Route path="fixpack-correlation" element={<FixpackCorrelationPage />} />
              <Route path="benchmarks" element={<AiVisibilityBenchmark />} />
              <Route path="workflow" element={<PlatformWorkflowPage />} />
              <Route path="mcp" element={<McpConsolePage />} />
              <Route path="gsc" element={<GscConsolePage />} />
              <Route path="schema-validator" element={<SchemaValidatorPage />} />
              <Route path="server-headers" element={<ServerHeadersPage />} />
              <Route path="robots-checker" element={<RobotsCheckerPage />} />
              <Route path="content-extractability" element={<ContentExtractabilityPage />} />
              <Route path="language-checker" element={<LanguageCheckerPage />} />
              <Route path="domain-rating" element={<DomainRatingPage />} />
              <Route path="aloe" element={<ALOEDashboardPage />} />
              <Route path="aloe/gaps" element={<ALOEGapIntelligencePage />} />
              <Route path="aloe/auto-optimize" element={<ALOEAutoOptimizationPage />} />
              <Route path="aloe/pages" element={<ALOEPageLevelPage />} />
              <Route path="aloe/edge" element={<ALOEEdgeInjectionPage />} />
              <Route path="seo-audit" element={<SEOAuditPage />} />
              <Route path="crosspage-visibility-forge" element={<CrossPageVisibilityForgePage />} />
              <Route path="profile" element={<Profile />} />
              <Route path="referrals" element={<ReferralsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="welcome" element={<TierWelcomePage />} />
              <Route path="compliance-dashboard" element={<ComplianceDashboardPage />} />
              <Route path="notifications" element={<NotificationsPage />} />
              <Route path="monitors" element={<MonitorsPage />} />
              <Route path="admin" element={<AdminGuardedRoute />} />
              <Route path="team" element={<TeamPage />} />
              <Route path="agency" element={<AgencyPage />} />
              <Route path="badge" element={<BadgeEmbedPage />} />
              <Route path="api-docs" element={<ApiDocsPage />} />
              <Route path="docs" element={<Navigate to="/api-docs" replace />} />
              <Route path="integrations" element={<IntegrationsHubPage />} />
              <Route path="help" element={<HelpCenter />} />
              <Route path="playbook" element={<PlaybookPage />} />
              <Route path="agent-tools" element={<AgentToolsDashboard />} />
              <Route path="answer-sdk" element={<AnswerSdkPage />} />
              <Route path="community" element={<CommunityPage />} />
              <Route path="prompt-binding" element={<PromptBindingPage />} />
              <Route path="prompt-binding/:scanId" element={<PromptBindingPage />} />
              <Route path="agent-crew" element={<Navigate to="/app/community" replace />} />
              <Route path="ai-terminal" element={<AiVISTerminalPage />} />
              <Route path="debugger" element={<DebuggerPage />} />
              <Route path="benchmarks-live" element={<BenchmarksLivePage />} />
              <Route path="cohorts" element={<CohortsPage />} />{' '}
              {/* In-shell 404: unknown /app/* paths keep the workspace sidebar shell
                instead of flipping the user out to the public layout. */}
              <Route path="*" element={<NotFound />} />
            </Route>

            <Route path="/audit/:id" element={<LegacyAuditRedirect />} />

            {/* ═══ Legacy redirects: old paths → /app/* ═══ */}
            <Route path="/analyze" element={<AnalyzeEntryRedirect />} />
            <Route path="/dashboard/scans/new" element={<LegacyDashboardScanNewRedirect />} />
            <Route path="/dashboard/scans/:id" element={<LegacyDashboardScanDetailsRedirect />} />
            <Route
              path="/dashboard"
              element={
                isAuthenticated ? (
                  <Navigate to="/app/scan" replace />
                ) : (
                  <Navigate to="/auth?mode=signin" replace />
                )
              }
            />
            <Route path="/analytics" element={<Navigate to="/app/analytics" replace />} />
            <Route path="/evidence" element={<Navigate to="/app/evidence" replace />} />
            <Route path="/keywords" element={<Navigate to="/app/keywords" replace />} />
            <Route path="/competitors" element={<Navigate to="/app/competitors" replace />} />
            <Route path="/citations" element={<Navigate to="/app/citations" replace />} />
            <Route path="/reports" element={<Navigate to="/app/reports" replace />} />
            <Route
              path="/reverse-engineer"
              element={<Navigate to="/app/reverse-engineer" replace />}
            />
            <Route
              path="/prompt-intelligence"
              element={<Navigate to="/app/prompt-intelligence" replace />}
            />
            <Route
              path="/answer-presence"
              element={<Navigate to="/app/answer-presence" replace />}
            />
            <Route
              path="/brand-integrity"
              element={<Navigate to="/app/brand-integrity" replace />}
            />
            <Route path="/site-crawl" element={<Navigate to="/ai-site-crawl" replace />} />
            <Route path="/pipeline" element={<Navigate to="/app/pipeline" replace />} />
            <Route
              path="/forensic-workbench"
              element={<Navigate to="/app/forensic-workbench" replace />}
            />
            <Route path="/benchmarks" element={<Navigate to="/app/benchmarks" replace />} />
            <Route path="/mcp" element={<Navigate to="/app/mcp" replace />} />
            <Route path="/gsc" element={<Navigate to="/app/gsc" replace />} />
            <Route
              path="/server-headers"
              element={<Navigate to="/tools/server-headers" replace />}
            />
            <Route
              path="/schema-validator"
              element={<Navigate to="/tools/schema-validator" replace />}
            />
            <Route
              path="/robots-checker"
              element={<Navigate to="/tools/robots-checker" replace />}
            />
            <Route
              path="/content-extractability"
              element={<Navigate to="/tools/content-extractability" replace />}
            />
            <Route
              path="/language-checker"
              element={<Navigate to="/tools/language-checker" replace />}
            />

            <Route path="/domain-rating" element={<Navigate to="/app/domain-rating" replace />} />
            <Route path="/profile" element={<Navigate to="/app/profile" replace />} />
            <Route path="/settings" element={<Navigate to="/app/settings" replace />} />
            <Route path="/billing" element={<NavigateKeepQuery to="/app/billing" />} />
            <Route path="/notifications" element={<Navigate to="/app/notifications" replace />} />
            <Route path="/admin" element={<Navigate to="/app/admin" replace />} />
            <Route path="/team" element={<Navigate to="/app/team" replace />} />
            <Route
              path="/niche-discovery"
              element={<Navigate to="/app/niche-discovery" replace />}
            />
            <Route path="/workflow" element={<Navigate to="/app/workflow" replace />} />

            {/* Catch-all */}
            <Route path="*" element={<PublicLayout />}>
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </LazyChunkBoundary>
      </React.Suspense>
      <React.Suspense fallback={null}>
        <EvidenceWidgetsHub />
      </React.Suspense>
    </div>
  );
}
