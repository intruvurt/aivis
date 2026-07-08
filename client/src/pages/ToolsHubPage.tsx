import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Binary,
  FileCode2,
  FileSearch,
  Globe,
  Languages,
  Network,
  Shield,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';
import { useWorkspaceStore } from '../stores/workspaceStore.js';

type ToolCard = {
  title: string;
  description: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  access: 'Public' | 'Workspace';
};

const PUBLIC_TOOLS: ToolCard[] = [
  {
    title: 'Schema Validator',
    description:
      'Check if your website data is structured correctly so AI systems can identify who you are and what you do.',
    to: '/tools/schema-validator',
    icon: Binary,
    access: 'Public',
  },
  {
    title: 'Robots Checker',
    description:
      'Make sure you are not accidentally blocking AI systems from reading your content.',
    to: '/tools/robots-checker',
    icon: Shield,
    access: 'Public',
  },
  {
    title: 'Content Extractability',
    description:
      'Verify that your pages can be read and quoted by AI answer systems like ChatGPT and Perplexity.',
    to: '/tools/content-extractability',
    icon: FileSearch,
    access: 'Public',
  },
  {
    title: 'Server Headers',
    description: 'Review signals that affect how AI systems crawl and understand your website.',
    to: '/tools/server-headers',
    icon: Network,
    access: 'Public',
  },
  {
    title: 'Language Checker',
    description:
      'Find clarity and language issues that might make AI systems less confident citing you.',
    to: '/tools/language-checker',
    icon: Languages,
    access: 'Public',
  },
  {
    title: 'AI Files Generator',
    description:
      'Generate foundational AI files for a public domain, including robots.txt, llms.txt, and AGENTS.md.',
    to: '/tools/ai-files-generator',
    icon: FileCode2,
    access: 'Public',
  },
];

const WORKSPACE_FEATURES: ToolCard[] = [
  {
    title: 'Visibility Audit',
    description:
      'Scan your website to find exactly why AI systems are or are not citing you, then get specific steps to fix it.',
    to: '/app/scan',
    icon: Globe,
    access: 'Workspace',
  },
  {
    title: 'Citation Tracker',
    description:
      'Monitor which AI systems cite you for different questions, and see what competitors are winning instead.',
    to: '/app/citations',
    icon: Sparkles,
    access: 'Workspace',
  },
  {
    title: 'Score Fix',
    description:
      'Turn identified problems into concrete code changes, deploy them, and verify they actually improve AI citations.',
    to: '/app/score-fix',
    icon: Wrench,
    access: 'Workspace',
  },
];

export default function ToolsHubPage() {
  const hasSession = useAuthStore((s) => s.isAuthenticated || Boolean(s.token));
  const activeWorkspace = useWorkspaceStore((s) => s.activeWorkspace());
  const workspaceName = activeWorkspace?.workspaceName || 'your workspace';

  return (
    <section className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      <header className="rounded-3xl border border-white/12 bg-[linear-gradient(135deg,rgba(34,255,110,0.12),rgba(255,184,48,0.08))] p-6 sm:p-8">
        <p className="text-[11px] uppercase tracking-[0.18em] text-white/55">Your Toolkit</p>
        <h1 className="mt-2 text-2xl font-black text-white sm:text-3xl">
          Diagnose AI Visibility + Improve Your Citations
        </h1>
        <p className="mt-3 max-w-3xl text-sm text-white/75">
          Use free diagnostics to spot problems right now. Then use workspace features to track
          citations, fix issues, and measure improvement.
        </p>
      </header>

      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PUBLIC_TOOLS.map((tool) => {
          const Icon = tool.icon;
          return (
            <Link
              key={tool.to}
              to={tool.to}
              className="group rounded-2xl border border-white/12 bg-[#0b0f12] p-5 transition hover:border-[#22ff6e]/35 hover:bg-[#10161a]"
            >
              <div className="flex items-start justify-between gap-3">
                <Icon className="h-5 w-5 text-[#22ff6e]" />
                <span className="rounded-full border border-[#22ff6e]/30 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#dfffe9]">
                  {tool.access}
                </span>
              </div>
              <h2 className="mt-3 text-base font-semibold text-white">{tool.title}</h2>
              <p className="mt-1 text-sm text-white/65">{tool.description}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#22ff6e]">
                Open tool <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          );
        })}
      </div>

      <div className="mt-10 rounded-3xl border border-white/12 bg-[#0a0d10] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-black text-white">Workspace-only features</h2>
          <span className="rounded-full border border-white/15 px-2.5 py-1 text-[10px] uppercase tracking-[0.08em] text-white/60">
            {hasSession ? `Connected to ${workspaceName}` : 'Sign in required'}
          </span>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {WORKSPACE_FEATURES.map((feature) => {
            const Icon = feature.icon;
            const destination = hasSession ? feature.to : '/auth?mode=signin';
            return (
              <Link
                key={feature.to}
                to={destination}
                className="group rounded-2xl border border-white/10 bg-[#0f1418] p-4 transition hover:border-[#ffb830]/35 hover:bg-[#151b20]"
              >
                <Icon className="h-5 w-5 text-[#ffb830]" />
                <h3 className="mt-3 text-sm font-semibold text-white">{feature.title}</h3>
                <p className="mt-1 text-xs text-white/65">{feature.description}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#ffcf74]">
                  {hasSession ? 'Open feature' : 'Sign in to access'}{' '}
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
