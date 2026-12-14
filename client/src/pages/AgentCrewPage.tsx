import React from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  FileText,
  Target,
  Users,
  Settings2,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';

const helps = [
  'Plain-English audit explanation',
  'Priority fix list',
  'Report summary',
  'Client-ready note',
  'Content improvement brief',
  'Source trust improvement plan',
  'Benchmark interpretation',
];

export default function AgentCrewPage() {
  usePageMeta({
    title: 'AiVIS Visibility Assistant | AiVIS Cite Ledger',
    description:
      'Turn audit evidence into clear next steps for your brand, site, and source authority.',
    path: '/app/agent-crew',
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 text-white">
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-6">
        <div className="flex items-center gap-3">
          <Bot className="h-6 w-6 text-cyan-300" />
          <h1 className="text-2xl font-semibold">AiVIS Visibility Assistant</h1>
          <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-300">
            Closed Beta
          </span>
        </div>
        <p className="mt-2 text-sm text-white/70">
          Turn audit evidence into clear next steps for your brand, site, and source authority.
          Agent Crew automation is in closed beta, request access from your workspace settings.
        </p>
      </section>

      <section className="mt-6 grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <h2 className="text-sm font-semibold text-cyan-200">What the assistant can help with</h2>
          <ul className="mt-3 space-y-2 text-sm text-white/75">
            {helps.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-300" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
          <h2 className="text-sm font-semibold text-cyan-200">Assistant setup</h2>
          <ul className="mt-3 space-y-2 text-sm text-white/75">
            <li className="flex gap-2">
              <FileText className="h-4 w-4 mt-0.5 text-cyan-300" />
              Choose audit/report
            </li>
            <li className="flex gap-2">
              <Target className="h-4 w-4 mt-0.5 text-cyan-300" />
              Choose target URL
            </li>
            <li className="flex gap-2">
              <Target className="h-4 w-4 mt-0.5 text-cyan-300" />
              Choose goal
            </li>
            <li className="flex gap-2">
              <Users className="h-4 w-4 mt-0.5 text-cyan-300" />
              Choose audience
            </li>
            <li className="flex gap-2">
              <FileText className="h-4 w-4 mt-0.5 text-cyan-300" />
              Choose output type
            </li>
            <li className="flex gap-2">
              <Settings2 className="h-4 w-4 mt-0.5 text-cyan-300" />
              Advanced controls
            </li>
          </ul>
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4">
        <div className="flex items-center gap-2 text-amber-200 font-semibold text-sm">
          <ShieldCheck className="h-4 w-4" /> Safety and evidence note
        </div>
        <p className="mt-2 text-sm text-white/75">
          The assistant only uses AiVIS audit/report evidence for recommendations. It does not
          invent source claims. AiVIS report links are internal audit artifacts and are distinct
          from external source evidence links.
        </p>
      </section>

      <section className="mt-6 rounded-xl border border-white/10 bg-white/[0.02] p-4">
        <h2 className="text-sm font-semibold text-cyan-200">Generated output</h2>
        <p className="mt-2 text-sm text-white/70">
          Select an audit and configuration to generate your output. When no audit is selected,
          generation remains disabled to protect evidence integrity.
        </p>
      </section>

      <div className="mt-6 flex gap-3">
        <Link
          to="/app/reports"
          className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2 text-sm"
        >
          Open reports <ArrowRight className="h-4 w-4" />
        </Link>
        <Link
          to="/help"
          className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-4 py-2 text-sm"
        >
          Read assistant help
        </Link>
      </div>
    </div>
  );
}
