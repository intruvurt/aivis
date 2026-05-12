import React from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useEffect } from 'react';

import { useInitializeSettings } from './hooks/useInitializeSettings';
import { useAuthStore } from './stores/authStore';
import { useWorkspaceStore } from './stores/workspaceStore';
import AppBootLoader from './components/AppBootLoader';

import PublicLayout from './components/PublicLayout';
import AppLayout from './components/AppLayout';
import GoldPageShell from './components/GoldPageShell';
import { CookieConsent } from './components/CookieConsent';
import EvidenceWidgetsHub from './components/EvidenceWidgetsHub';
import PageLoadingSpinner from './components/PageLoadingSpinner';
import ProtectedRoute from './components/ProtectedRoute';
import Landing from './pages/Landing';

/* ── Lazy-loaded pages (code-split for fast initial load) ── */
const Dashboard = React.lazy(() => import('./views/Dashboard'));
const AnalyzePage = React.lazy(() => import('./views/AnalyzePage'));
const PricingPage = React.lazy(() => import('./views/PricingPage'));
const PartnershipTermsPage = React.lazy(() => import('./pages/PartnershipAgreementPage'));
const PartnershipPaymentPage = React.lazy(() => import('./pages/PartnershipPaymentPage'));
const ReferralRedirect = React.lazy(() => import('./pages/ReferralRedirect'));
const AuthPage = React.lazy(() => import('./views/AuthPage'));
const AnalyticsPage = React.lazy(() => import('./views/VisibilityIntelligencePage'));
const EvidenceRegistryPage = React.lazy(() => import('./views/EvidenceRegistryPage'));
const KeywordsPage = React.lazy(() => import('./views/KeywordsPage'));
const CompetitorsPage = React.lazy(() => import('./views/CompetitorsPage'));
const NicheDiscoveryPage = React.lazy(() => import('./views/NicheDiscoveryPage'));
const CitationsPage = React.lazy(() => import('./views/CitationsPage'));
const ReportsPage = React.lazy(() => import('./views/ReportsPage'));
const GuidePage = React.lazy(() => import('./views/GuidePage'));
const ReverseEngineerPage = React.lazy(() => import('./views/ReverseEngineerPage'));
const PromptIntelligencePage = React.lazy(() => import('./views/PromptIntelligencePage'));
const AnswerPresencePage = React.lazy(() => import('./views/AnswerPresencePage'));
const BrandIntegrityPage = React.lazy(() => import('./views/BrandIntegrityPage'));
const ScoreFixPage = React.lazy(() => import('./views/ScoreFixPage'));
const SiteCrawlPage = React.lazy(() => import('./views/SiteCrawlPage'));
const AiSiteCrawlPage = React.lazy(() => import('./views/AiSiteCrawlPage'));
const PipelinePage = React.lazy(() => import('./views/PipelinePage'));
const DatasetStudioPage = React.lazy(() => import('./views/DatasetStudioPage'));
const ForensicWorkbenchPage = React.lazy(() => import('./views/ForensicWorkbenchPage'));
const ALOEDashboardPage = React.lazy(() => import('./views/ALOEDashboardPage'));
const ALOEGapIntelligencePage = React.lazy(() => import('./views/ALOEGapIntelligencePage'));
const ALOEAutoOptimizationPage = React.lazy(() => import('./views/ALOEAutoOptimizationPage'));
const ALOEPageLevelPage = React.lazy(() => import('./views/ALOEPageLevelPage'));
const ALOEEdgeInjectionPage = React.lazy(() => import('./views/ALOEEdgeInjectionPage'));
const SEOAuditPage = React.lazy(() => import('./views/SEOAuditPage'));
const CrossPageVisibilityForgePage = React.lazy(
  () => import('./views/CrossPageVisibilityForgePage')
);

const NotFound = React.lazy(() => import('./pages/NotFound'));
const Profile = React.lazy(() => import('./pages/Profile'));
const ReferralsPage = React.lazy(() => import('./pages/ReferralsPage'));
const SettingsPage = React.lazy(() => import('./pages/SettingsPage'));
const BillingPage = React.lazy(() => import('./pages/BillingPage'));
const ComplianceDashboardPage = React.lazy(() => import('./views/ComplianceDashboardPage'));
const AboutPage = React.lazy(() => import('./pages/AboutPage'));
const FAQ = React.lazy(() => import('./pages/FAQ'));
const PrivacyPage = React.lazy(() => import('./pages/PrivacyPage'));
const TermsPage = React.lazy(() => import('./pages/TermsPage'));
const DisclosuresPage = React.lazy(() => import('./pages/DisclosuresPage'));
const VerifyEmailPage = React.lazy(() => import('./pages/VerifyEmailPage'));
const VerifyLicensePage = React.lazy(() => import('./pages/VerifyLicensePage'));
const PaymentSuccessPage = React.lazy(() => import('./pages/PaymentSuccessPage'));
const PaymentCanceledPage = React.lazy(() => import('./pages/PaymentCanceledPage'));
const TierWelcomePage = React.lazy(() => import('./pages/TierWelcomePage'));
const ResetAuth = React.lazy(() => import('./pages/ResetAuth'));
const ApiDocsPage = React.lazy(() => import('./pages/ApiDocsPage'));
const ServerHeadersPage = React.lazy(() => import('./pages/ServerHeadersPage'));
const SchemaValidatorPage = React.lazy(() => import('./pages/SchemaValidatorPage'));
const RobotsCheckerPage = React.lazy(() => import('./pages/RobotsCheckerPage'));
const ContentExtractabilityPage = React.lazy(() => import('./pages/ContentExtractabilityPage'));
const LanguageCheckerPage = React.lazy(() => import('./pages/LanguageCheckerPage'));
const DomainRatingPage = React.lazy(() => import('./pages/DomainRatingPage'));
const ComparisonPage = React.lazy(() => import('./pages/ComparisonPage'));
const PlatformWorkflowPage = React.lazy(() => import('./pages/PlatformWorkflowPage'));
const MethodologyPage = React.lazy(() => import('./pages/MethodologyPage'));
const DeterminismExplainerPage = React.lazy(() => import('./pages/DeterminismExplainerPage'));
const WhitePaperPage = React.lazy(() => import('./pages/WhitePaperPage'));
const IntegrationsHubPage = React.lazy(() => import('./pages/IntegrationsHubPage'));
const McpConsolePage = React.lazy(() => import('./pages/McpConsolePage'));
const GscConsolePage = React.lazy(() => import('./pages/GscConsolePage'));
const CompetitiveLandscapePage = React.lazy(() => import('./pages/CompetitiveLandscapePage'));
const CompareOtterlyPage = React.lazy(() => import('./pages/CompareOtterlyPage'));
const CompareReauditPage = React.lazy(() => import('./pages/CompareReauditPage'));
const CompareProfoundPage = React.lazy(() => import('./pages/CompareProfoundPage'));
const CompareSemrushPage = React.lazy(() => import('./pages/CompareSemrushPage'));
const CompareAhrefsPage = React.lazy(() => import('./pages/CompareAhrefsPage'));
const CompareRankScalePage = React.lazy(() => import('./pages/CompareRankScalePage'));
const AiVisibilityPlatformBenchmark2026Page = React.lazy(
  () => import('./pages/AiVisibilityPlatformBenchmark2026Page')
);
const OriginalResearchCitationPatterns2026Page = React.lazy(
  () => import('./pages/OriginalResearchCitationPatterns2026Page')
);
const GlossaryPage = React.lazy(() => import('./pages/GlossaryPage'));
const AiVisibilityBenchmark = React.lazy(() => import('./pages/AiVisibilityBenchmark'));
const NotificationsPage = React.lazy(() => import('./pages/NotificationsPage'));
const Admin = React.lazy(() => import('./pages/Admin'));
const TeamPage = React.lazy(() => import('./pages/TeamPage'));
const ResetPassword = React.lazy(() => import('./pages/ResetPassword'));
const HelpCenter = React.lazy(() => import('./pages/HelpCenter'));
const AgentCrewPage = React.lazy(() => import('./pages/AgentCrewPage'));
const AiVISTerminalPage = React.lazy(() => import('./views/AiVISTerminalPage'));
const SampleReport = React.lazy(() => import('./pages/SampleReport'));
const WhyAIVisibility = React.lazy(() => import('./pages/WhyAIVisibility'));
const AISearchVisibility2026 = React.lazy(() => import('./pages/AISearchVisibility2026'));
const InsightsPage = React.lazy(() => import('./pages/InsightsPage'));
const DebuggerPage = React.lazy(() => import('./views/DebuggerPage'));
const BlogsPage = React.lazy(() => import('./pages/BlogsPage'));
const BlogPostPage = React.lazy(() => import('./pages/BlogPostPage'));
const AuditDetails = React.lazy(() => import('./pages/AuditDetails'));
const AEOPlaybook2026 = React.lazy(() => import('./pages/AEOPlaybook2026'));
const GeoAIRanking2026 = React.lazy(() => import('./pages/GeoAIRanking2026'));
const ConversationalQueryPlaybook2026 = React.lazy(
  () => import('./pages/ConversationalQueryPlaybook2026')
);
const VoiceSearchAIAnswerOptimization2026 = React.lazy(
  () => import('./pages/VoiceSearchAIAnswerOptimization2026')
);
const PublicReportPage = React.lazy(() => import('./pages/PublicReportPage'));
const PublicAuditShareFeedPage = React.lazy(() => import('./pages/PublicAuditShareFeedPage'));
const EntityNodePage = React.lazy(() => import('./pages/EntityNodePage'));
const CompliancePage = React.lazy(() => import('./pages/CompliancePage'));
const ChangelogPage = React.lazy(() => import('./pages/ChangelogPage'));
const PressPage = React.lazy(() => import('./pages/PressPage'));
const MediaKitPage = React.lazy(() => import('./pages/MediaKitPage'));
const BrandingLinkedDataPage = React.lazy(() => import('./pages/BrandingLinkedDataPage'));
const TripleCheckMethodologyPage = React.lazy(() => import('./pages/TripleCheckMethodologyPage'));
const InviteAcceptPage = React.lazy(() => import('./pages/InviteAcceptPage'));
const AgencyPage = React.lazy(() => import('./pages/AgencyPage'));
const SnapshotPage = React.lazy(() => import('./pages/SnapshotPage'));
const KeywordPageTemplate = React.lazy(() => import('./pages/KeywordPageTemplate'));
const KeywordClusterIndex = React.lazy(() => import('./pages/KeywordClusterIndex'));
const EvidencePageTemplate = React.lazy(() => import('./pages/EvidencePageTemplate'));
const EvidenceClusterIndex = React.lazy(() => import('./pages/EvidenceClusterIndex'));
const BadgeEmbedPage = React.lazy(() => import('./pages/BadgeEmbedPage'));
const SecurityPage = React.lazy(() => import('./pages/SecurityPage'));
const AcknowledgementsPage = React.lazy(() => import('./pages/AcknowledgementsPage'));
const LegacyBlogPostRedirectPage = React.lazy(() => import('./pages/LegacyBlogPostRedirectPage'));

/* ── AEO / routes.json expanded pages ── */
const AuditDimensionPage = React.lazy(() => import('./pages/AuditDimensionPage'));
const TierPage = React.lazy(() => import('./pages/TierPage'));
const WhatIsTermPage = React.lazy(() => import('./pages/WhatIsTermPage'));
const ForUseCasePage = React.lazy(() => import('./pages/ForUseCasePage'));
const WhyAIPage = React.lazy(() => import('./pages/WhyAIPage'));
const HowToAiPage = React.lazy(() => import('./pages/HowToAiPage'));
const AuditForPage = React.lazy(() => import('./pages/AuditForPage'));
const DatasetPublicPage = React.lazy(() => import('./pages/DatasetPublicPage'));
const FixpackCorrelationPage = React.lazy(() => import('./views/FixpackCorrelationPage'));
const SonarBenchmarkPage = React.lazy(() => import('./views/SonarBenchmarkPage'));
const VisibilityLedgerInsightsPage = React.lazy(
  () => import('./pages/VisibilityLedgerInsightsPage')
);
const ExtractableAnswerUnitsPage = React.lazy(() => import('./pages/ExtractableAnswerUnitsPage'));
const SystemStatusPipelinePage = React.lazy(() => import('./pages/SystemStatusPipelinePage'));

/* ── Taxonomy pages (About → Methodology → Evidence) ── */
const AboutAivisPage = React.lazy(() => import('./pages/taxonomy/AboutAivisPage'));
const WhatIsAivisPage = React.lazy(() => import('./pages/taxonomy/WhatIsAivisPage'));
const WhyAivisExistsPage = React.lazy(() => import('./pages/taxonomy/WhyAivisExistsPage'));
const CiteLedgerPage = React.lazy(() => import('./pages/taxonomy/CiteLedgerPage'));
const WhatIsCiteLedgerPage = React.lazy(() => import('./pages/taxonomy/WhatIsCiteLedgerPage'));
const TripleCheckProtocolPage = React.lazy(
  () => import('./pages/taxonomy/TripleCheckProtocolPage')
);
const BragEvidenceTrailsPage = React.lazy(() => import('./pages/taxonomy/BragEvidenceTrailsPage'));
const EntityResolutionModelPage = React.lazy(
  () => import('./pages/taxonomy/EntityResolutionModelPage')
);
const LedgerIndexPage = React.lazy(() => import('./pages/taxonomy/LedgerIndexPage'));
const CitationReportsPage = React.lazy(() => import('./pages/taxonomy/CitationReportsPage'));
const DriftAnalysisPage = React.lazy(() => import('./pages/taxonomy/DriftAnalysisPage'));
const QueryResultsLogPage = React.lazy(() => import('./pages/taxonomy/QueryResultsLogPage'));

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
function TrailingSlashRedirect() {
  const { pathname, search, hash } = useLocation();
  if (pathname !== '/' && pathname.endsWith('/')) {
    return <Navigate to={`${pathname.replace(/\/+$/, '')}${search}${hash}`} replace />;
  }
  return null;
}

function AuthRouteGate() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const location = useLocation();

  if (isAuthenticated) {
    const params = new URLSearchParams(location.search);
    let redirect = params.get('redirect') || '/';
    // Prevent open redirect: only allow relative paths (no protocol or //)
    if (redirect.includes('://') || redirect.startsWith('//')) {
      redirect = '/';
    }
    return <Navigate to={redirect} replace />;
  }

  return <AuthPage />;
}

function LegacyAuditRedirect() {
  const { id } = useParams();
  return <Navigate to={`/app/audits/${id}`} replace />;
}

export default function App() {
  useInitializeSettings();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const fetchWorkspaces = useWorkspaceStore((s) => s.fetchWorkspaces);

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
      <CookieConsent />
      <ScrollToTop />
      <TrailingSlashRedirect />

      {/* App only renders after boot is complete */}
      <React.Suspense fallback={<PageLoadingSpinner />}>
        <Routes>
          {/* ═══ Gold Page Shell — public info/tool pages ═══ */}
          <Route element={<GoldPageShell />}>
            <Route path="/about" element={<AboutPage />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/disclosures" element={<DisclosuresPage />} />
            <Route path="/methodology" element={<MethodologyPage />} />
            <Route path="/determinism" element={<DeterminismExplainerPage />} />
            <Route path="/audit-methodology" element={<Navigate to="/methodology" replace />} />
            <Route path="/white-paper" element={<WhitePaperPage />} />
            <Route path="/reset-auth" element={<ResetAuth />} />
            <Route path="/verify-email" element={<VerifyEmailPage />} />
            <Route path="/verify-license" element={<VerifyLicensePage />} />
            <Route path="/payment-success" element={<PaymentSuccessPage />} />
            <Route path="/payment-canceled" element={<PaymentCanceledPage />} />
            <Route path="/compare" element={<ComparisonPage />} />
            <Route path="/compare/aivis-vs-otterly" element={<CompareOtterlyPage />} />
            <Route path="/compare/aivis-vs-reaudit" element={<CompareReauditPage />} />
            <Route path="/compare/aivis-vs-profound" element={<CompareProfoundPage />} />
            <Route path="/compare/aivis-vs-semrush" element={<CompareSemrushPage />} />
            <Route path="/compare/aivis-vs-ahrefs" element={<CompareAhrefsPage />} />
            <Route path="/compare/aivis-vs-rankscale" element={<CompareRankScalePage />} />
            <Route path="/competitive-landscape" element={<CompetitiveLandscapePage />} />
            <Route path="/integrations" element={<IntegrationsHubPage />} />
            <Route path="/tools/schema-validator" element={<SchemaValidatorPage />} />
            <Route path="/tools/robots-checker" element={<RobotsCheckerPage />} />
            <Route path="/tools/content-extractability" element={<ContentExtractabilityPage />} />
            <Route path="/tools/server-headers" element={<ServerHeadersPage />} />
            <Route path="/tools/language-checker" element={<LanguageCheckerPage />} />
          </Route>

          {/* ═══ Gold Page Shell — authenticated utility pages ═══ */}
          <Route
            element={
              <ProtectedRoute>
                <GoldPageShell />
              </ProtectedRoute>
            }
          >
            <Route path="/app/profile" element={<Profile />} />
            <Route path="/app/referrals" element={<ReferralsPage />} />
            <Route path="/app/settings" element={<SettingsPage />} />
            <Route path="/app/billing" element={<BillingPage />} />
            <Route path="/app/welcome" element={<TierWelcomePage />} />
            <Route path="/app/compliance-dashboard" element={<ComplianceDashboardPage />} />
            <Route path="/app/domain-rating" element={<DomainRatingPage />} />
            <Route path="/app/mcp" element={<McpConsolePage />} />
            <Route path="/app/gsc" element={<GscConsolePage />} />
            <Route path="/app/workflow" element={<PlatformWorkflowPage />} />
            <Route path="/app/api-docs" element={<ApiDocsPage />} />
            <Route path="/app/integrations" element={<IntegrationsHubPage />} />
            <Route path="/app/schema-validator" element={<SchemaValidatorPage />} />
            <Route path="/app/server-headers" element={<ServerHeadersPage />} />
            <Route path="/app/robots-checker" element={<RobotsCheckerPage />} />
            <Route path="/app/content-extractability" element={<ContentExtractabilityPage />} />
            <Route path="/app/language-checker" element={<LanguageCheckerPage />} />
          </Route>

          {/* ═══ Public Marketing Shell ═══ */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/landing" element={<Landing />} />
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
            <Route path="/guide" element={<GuidePage />} />
            <Route path="/score-fix" element={<ScoreFixPage />} />
            <Route path="/api-docs" element={<ApiDocsPage />} />
            <Route path="/docs" element={<Navigate to="/api-docs" replace />} />
            <Route path="/help" element={<HelpCenter />} />
            <Route path="/app/agent-crew" element={<AgentCrewPage />} />
            <Route path="/support" element={<Navigate to="/help" replace />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/compliance" element={<CompliancePage />} />
            <Route path="/disclosures" element={<DisclosuresPage />} />
            <Route path="/security" element={<SecurityPage />} />
            <Route path="/acknowledgements" element={<AcknowledgementsPage />} />
            <Route path="/share/audits" element={<PublicAuditShareFeedPage />} />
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

            {/* ── What-is-* ontology pages (11 — /what-is-cite-ledger handled by taxonomy above) ── */}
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
            <Route path="/for-saas-companies" element={<ForUseCasePage slug="saas-companies" />} />
            <Route path="/for-publishers" element={<ForUseCasePage slug="publishers" />} />

            {/* ── Why-ai-* pages (4 new — /why-ai-visibility already registered above) ── */}
            <Route
              path="/why-ai-citation-tracking"
              element={<WhyAIPage slug="citation-tracking" />}
            />
            <Route
              path="/why-ai-answer-engine-optimization"
              element={<WhyAIPage slug="answer-engine-optimization" />}
            />
            <Route path="/why-ai-structured-data" element={<WhyAIPage slug="structured-data" />} />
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

            {/* ── Audit-for-* pages (8 dimensions × 5 use cases = 40) ── */}
            <Route
              path="/entity-resolution-audit-for-agencies"
              element={<AuditForPage dimension="entity-resolution" useCase="agencies" />}
            />
            <Route
              path="/entity-resolution-audit-for-saas-companies"
              element={<AuditForPage dimension="entity-resolution" useCase="saas-companies" />}
            />
            <Route
              path="/entity-resolution-audit-for-ecommerce"
              element={<AuditForPage dimension="entity-resolution" useCase="ecommerce" />}
            />
            <Route
              path="/entity-resolution-audit-for-content-creators"
              element={<AuditForPage dimension="entity-resolution" useCase="content-creators" />}
            />
            <Route
              path="/entity-resolution-audit-for-brands"
              element={<AuditForPage dimension="entity-resolution" useCase="brands" />}
            />
            <Route
              path="/indexation-audit-for-agencies"
              element={<AuditForPage dimension="indexation" useCase="agencies" />}
            />
            <Route
              path="/indexation-audit-for-saas-companies"
              element={<AuditForPage dimension="indexation" useCase="saas-companies" />}
            />
            <Route
              path="/indexation-audit-for-ecommerce"
              element={<AuditForPage dimension="indexation" useCase="ecommerce" />}
            />
            <Route
              path="/indexation-audit-for-content-creators"
              element={<AuditForPage dimension="indexation" useCase="content-creators" />}
            />
            <Route
              path="/indexation-audit-for-brands"
              element={<AuditForPage dimension="indexation" useCase="brands" />}
            />
            <Route
              path="/semantic-consistency-audit-for-agencies"
              element={<AuditForPage dimension="semantic-consistency" useCase="agencies" />}
            />
            <Route
              path="/semantic-consistency-audit-for-saas-companies"
              element={<AuditForPage dimension="semantic-consistency" useCase="saas-companies" />}
            />
            <Route
              path="/semantic-consistency-audit-for-ecommerce"
              element={<AuditForPage dimension="semantic-consistency" useCase="ecommerce" />}
            />
            <Route
              path="/semantic-consistency-audit-for-content-creators"
              element={<AuditForPage dimension="semantic-consistency" useCase="content-creators" />}
            />
            <Route
              path="/semantic-consistency-audit-for-brands"
              element={<AuditForPage dimension="semantic-consistency" useCase="brands" />}
            />
            <Route
              path="/citation-likelihood-audit-for-agencies"
              element={<AuditForPage dimension="citation-likelihood" useCase="agencies" />}
            />
            <Route
              path="/citation-likelihood-audit-for-saas-companies"
              element={<AuditForPage dimension="citation-likelihood" useCase="saas-companies" />}
            />
            <Route
              path="/citation-likelihood-audit-for-ecommerce"
              element={<AuditForPage dimension="citation-likelihood" useCase="ecommerce" />}
            />
            <Route
              path="/citation-likelihood-audit-for-content-creators"
              element={<AuditForPage dimension="citation-likelihood" useCase="content-creators" />}
            />
            <Route
              path="/citation-likelihood-audit-for-brands"
              element={<AuditForPage dimension="citation-likelihood" useCase="brands" />}
            />
            <Route
              path="/structured-data-audit-for-agencies"
              element={<AuditForPage dimension="structured-data" useCase="agencies" />}
            />
            <Route
              path="/structured-data-audit-for-saas-companies"
              element={<AuditForPage dimension="structured-data" useCase="saas-companies" />}
            />
            <Route
              path="/structured-data-audit-for-ecommerce"
              element={<AuditForPage dimension="structured-data" useCase="ecommerce" />}
            />
            <Route
              path="/structured-data-audit-for-content-creators"
              element={<AuditForPage dimension="structured-data" useCase="content-creators" />}
            />
            <Route
              path="/structured-data-audit-for-brands"
              element={<AuditForPage dimension="structured-data" useCase="brands" />}
            />
            <Route
              path="/distributed-signals-audit-for-agencies"
              element={<AuditForPage dimension="distributed-signals" useCase="agencies" />}
            />
            <Route
              path="/distributed-signals-audit-for-saas-companies"
              element={<AuditForPage dimension="distributed-signals" useCase="saas-companies" />}
            />
            <Route
              path="/distributed-signals-audit-for-ecommerce"
              element={<AuditForPage dimension="distributed-signals" useCase="ecommerce" />}
            />
            <Route
              path="/distributed-signals-audit-for-content-creators"
              element={<AuditForPage dimension="distributed-signals" useCase="content-creators" />}
            />
            <Route
              path="/distributed-signals-audit-for-brands"
              element={<AuditForPage dimension="distributed-signals" useCase="brands" />}
            />
            <Route
              path="/ai-parsability-audit-for-agencies"
              element={<AuditForPage dimension="ai-parsability" useCase="agencies" />}
            />
            <Route
              path="/ai-parsability-audit-for-saas-companies"
              element={<AuditForPage dimension="ai-parsability" useCase="saas-companies" />}
            />
            <Route
              path="/ai-parsability-audit-for-ecommerce"
              element={<AuditForPage dimension="ai-parsability" useCase="ecommerce" />}
            />
            <Route
              path="/ai-parsability-audit-for-content-creators"
              element={<AuditForPage dimension="ai-parsability" useCase="content-creators" />}
            />
            <Route
              path="/ai-parsability-audit-for-brands"
              element={<AuditForPage dimension="ai-parsability" useCase="brands" />}
            />
            <Route
              path="/trust-vectors-audit-for-agencies"
              element={<AuditForPage dimension="trust-vectors" useCase="agencies" />}
            />
            <Route
              path="/trust-vectors-audit-for-saas-companies"
              element={<AuditForPage dimension="trust-vectors" useCase="saas-companies" />}
            />
            <Route
              path="/trust-vectors-audit-for-ecommerce"
              element={<AuditForPage dimension="trust-vectors" useCase="ecommerce" />}
            />
            <Route
              path="/trust-vectors-audit-for-content-creators"
              element={<AuditForPage dimension="trust-vectors" useCase="content-creators" />}
            />
            <Route
              path="/trust-vectors-audit-for-brands"
              element={<AuditForPage dimension="trust-vectors" useCase="brands" />}
            />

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
            <Route path="/what-is-cite-ledger" element={<WhatIsCiteLedgerPage />} />
            <Route
              path="/methodology/triple-check-protocol"
              element={<TripleCheckProtocolPage />}
            />
            <Route path="/methodology/brag-evidence-trails" element={<BragEvidenceTrailsPage />} />
            <Route
              path="/methodology/entity-resolution-model"
              element={<EntityResolutionModelPage />}
            />

            {/* ── Taxonomy: Evidence layer ── */}
            <Route path="/evidence/ledger-index" element={<LedgerIndexPage />} />
            <Route path="/evidence/citation-reports" element={<CitationReportsPage />} />
            <Route path="/evidence/drift-analysis" element={<DriftAnalysisPage />} />
            <Route path="/evidence/query-results-log" element={<QueryResultsLogPage />} />

            <Route path="/partnership-terms" element={<PartnershipTermsPage />} />
            <Route path="/partnership-payments" element={<PartnershipPaymentPage />} />
            <Route path="/r/:code" element={<ReferralRedirect />} />
            <Route path="/changelog" element={<ChangelogPage />} />
            <Route path="/compare" element={<ComparisonPage />} />
            <Route path="/compare/aivis-vs-otterly" element={<CompareOtterlyPage />} />
            <Route path="/compare/aivis-vs-reaudit" element={<CompareReauditPage />} />
            <Route path="/compare/aivis-vs-profound" element={<CompareProfoundPage />} />
            <Route path="/compare/aivis-vs-semrush" element={<CompareSemrushPage />} />
            <Route path="/compare/aivis-vs-ahrefs" element={<CompareAhrefsPage />} />
            <Route path="/compare/aivis-vs-rankscale" element={<CompareRankScalePage />} />
            <Route
              path="/compare/ai-visibility-platform-benchmark-2026"
              element={<AiVisibilityPlatformBenchmark2026Page />}
            />
            <Route path="/competitive-landscape" element={<CompetitiveLandscapePage />} />
            <Route
              path="/research/ai-citation-patterns-2026"
              element={<OriginalResearchCitationPatterns2026Page />}
            />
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
            <Route path="/geo-ai-ranking-2026" element={<GeoAIRanking2026 />} />

            {/* Extractable answer-unit pages */}
            <Route path="/why-ai-doesnt-cite-your-site" element={<ExtractableAnswerUnitsPage />} />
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
            {/* Direct audit share link — unauthenticated public view by audit UUID */}
            <Route path="/audits/:shareId/*" element={<PublicReportPage />} />
            <Route path="/payment-success" element={<PaymentSuccessPage />} />
            <Route path="/payment-canceled" element={<PaymentCanceledPage />} />

            {/* ── Keyword pages (100-page SEO system) ── */}
            <Route path="/platforms" element={<KeywordClusterIndex />} />
            <Route path="/platforms/:slug" element={<KeywordPageTemplate />} />
            <Route path="/problems" element={<KeywordClusterIndex />} />
            <Route path="/problems/:slug" element={<KeywordPageTemplate />} />
            <Route path="/signals" element={<KeywordClusterIndex />} />
            <Route path="/signals/:slug" element={<KeywordPageTemplate />} />
            <Route path="/industries" element={<KeywordClusterIndex />} />
            <Route path="/industries/:slug" element={<KeywordPageTemplate />} />
            <Route path="/compare/:slug" element={<KeywordPageTemplate />} />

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

          {/* ═══ Free Tools (no auth required — server rate-limits) ═══ */}
          <Route path="/tools" element={<AppLayout />}>
            <Route path="schema-validator" element={<SchemaValidatorPage />} />
            <Route path="robots-checker" element={<RobotsCheckerPage />} />
            <Route path="content-extractability" element={<ContentExtractabilityPage />} />
            <Route path="server-headers" element={<ServerHeadersPage />} />
            <Route path="language-checker" element={<LanguageCheckerPage />} />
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
            <Route path="audits/:id" element={<AuditDetails />} />
            {/* Legacy analyze path — redirect to canonical scan route */}
            <Route path="analyze" element={<Navigate to="/app/scan" replace />} />
            {/* Legacy overview — Dashboard preserved for users with audit history */}
            <Route path="overview" element={<Dashboard />} />
            <Route path="snapshot" element={<SnapshotPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="evidence" element={<EvidenceRegistryPage />} />
            <Route path="keywords" element={<KeywordsPage />} />
            <Route path="competitors" element={<CompetitorsPage />} />
            <Route path="niche-discovery" element={<NicheDiscoveryPage />} />
            <Route path="citations" element={<CitationsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="reverse-engineer" element={<ReverseEngineerPage />} />
            <Route path="prompt-intelligence" element={<PromptIntelligencePage />} />
            <Route path="answer-presence" element={<AnswerPresencePage />} />
            <Route path="brand-integrity" element={<BrandIntegrityPage />} />
            <Route path="score-fix" element={<Navigate to="/score-fix" replace />} />
            <Route path="site-crawl" element={<SiteCrawlPage />} />
            <Route path="ai-site-crawl" element={<AiSiteCrawlPage />} />
            <Route path="pipeline" element={<PipelinePage />} />
            <Route path="dataset" element={<DatasetStudioPage />} />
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
            <Route path="admin" element={<Admin />} />
            <Route path="team" element={<TeamPage />} />
            <Route path="agency" element={<AgencyPage />} />
            <Route path="badge" element={<BadgeEmbedPage />} />
            <Route path="api-docs" element={<ApiDocsPage />} />
            <Route path="docs" element={<Navigate to="/api-docs" replace />} />
            <Route path="integrations" element={<IntegrationsHubPage />} />
            <Route path="help" element={<HelpCenter />} />
            <Route path="agent-crew" element={<AgentCrewPage />} />
            <Route path="ai-terminal" element={<AiVISTerminalPage />} />
            <Route path="debugger" element={<DebuggerPage />} />{' '}
          </Route>

          <Route path="/audit/:id" element={<LegacyAuditRedirect />} />

          {/* ═══ Legacy redirects: old paths → /app/* ═══ */}
          <Route path="/analyze" element={<Navigate to="/" replace />} />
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
          <Route path="/answer-presence" element={<Navigate to="/app/answer-presence" replace />} />
          <Route path="/brand-integrity" element={<Navigate to="/app/brand-integrity" replace />} />
          <Route path="/score-fix" element={<Navigate to="/app/score-fix" replace />} />
          <Route path="/site-crawl" element={<Navigate to="/ai-site-crawl" replace />} />
          <Route path="/pipeline" element={<Navigate to="/app/pipeline" replace />} />
          <Route
            path="/forensic-workbench"
            element={<Navigate to="/app/forensic-workbench" replace />}
          />
          <Route path="/benchmarks" element={<Navigate to="/app/benchmarks" replace />} />
          <Route path="/mcp" element={<Navigate to="/app/mcp" replace />} />
          <Route path="/gsc" element={<Navigate to="/app/gsc" replace />} />
          <Route path="/server-headers" element={<Navigate to="/tools/server-headers" replace />} />
          <Route
            path="/schema-validator"
            element={<Navigate to="/tools/schema-validator" replace />}
          />
          <Route path="/robots-checker" element={<Navigate to="/tools/robots-checker" replace />} />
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
          <Route path="/billing" element={<Navigate to="/app/billing" replace />} />
          <Route path="/notifications" element={<Navigate to="/app/notifications" replace />} />
          <Route path="/admin" element={<Navigate to="/app/admin" replace />} />
          <Route path="/team" element={<Navigate to="/app/team" replace />} />
          <Route path="/niche-discovery" element={<Navigate to="/app/niche-discovery" replace />} />
          <Route path="/workflow" element={<Navigate to="/app/workflow" replace />} />

          {/* Catch-all */}
          <Route path="*" element={<PublicLayout />}>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </React.Suspense>
      <EvidenceWidgetsHub />
    </div>
  );
}
