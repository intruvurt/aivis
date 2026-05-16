import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Brain,
  Database,
  Eye,
  Globe,
  Layers,
  LineChart,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Workflow,
} from 'lucide-react';

type Tick = {
  id: number;
  query: string;
  status: 'CITED' | 'PARAPHRASED' | 'IGNORED';
  score: number;
  model: string;
  latency: number;
};

type Agent = {
  id: number;
  name: string;
  group: string;
  health: number;
  active: boolean;
};

const initialTicks: Tick[] = [
  {
    id: 1,
    query: 'best ai citation monitoring tools',
    status: 'CITED',
    score: 91,
    model: 'GPT-5.5',
    latency: 441,
  },
  {
    id: 2,
    query: 'how ai answers choose sources',
    status: 'PARAPHRASED',
    score: 68,
    model: 'Claude',
    latency: 512,
  },
  {
    id: 3,
    query: 'entity optimization for llms',
    status: 'IGNORED',
    score: 39,
    model: 'Gemini',
    latency: 621,
  },
];

const agents: Agent[] = [
  { id: 1, name: 'CrawlAgent', group: 'Ingest', health: 97, active: true },
  { id: 2, name: 'SchemaAgent', group: 'Ingest', health: 94, active: true },
  { id: 3, name: 'ChunkingAgent', group: 'Semantic', health: 98, active: true },
  { id: 4, name: 'EmbeddingAgent', group: 'Semantic', health: 95, active: true },
  { id: 5, name: 'EntityGraphAgent', group: 'Semantic', health: 93, active: true },
  { id: 6, name: 'FreshnessAgent', group: 'Trust', health: 88, active: true },
  { id: 7, name: 'CiteScoreAgent', group: 'Trust', health: 99, active: true },
  { id: 8, name: 'RerankerAgent', group: 'Retrieval', health: 91, active: true },
  { id: 9, name: 'LLMSimulationAgent', group: 'Simulation', health: 96, active: true },
  { id: 10, name: 'OptimizationAgent', group: 'Feedback', health: 97, active: true },
];

const liveQueries = [
  'how does aeo work in 2026',
  'best llm citation infrastructure',
  'can ai crawl javascript sites',
  'why ai ignores blog content',
  'semantic retrieval scoring model',
  'entity graph visibility engine',
  'ai answer optimization platform',
];

type StageItem = {
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
};

const pipelineStages: StageItem[] = [
  { label: 'Ingest', Icon: Globe },
  { label: 'Semantic', Icon: Layers },
  { label: 'Trust', Icon: ShieldCheck },
  { label: 'Retrieval', Icon: Search },
  { label: 'Simulation', Icon: Radar },
  { label: 'Feedback', Icon: Workflow },
];

const pulseBars = [40, 72, 66, 90, 52, 84, 97, 74, 88];

export default function AiVIS Cite LedgerTerminalPage() {
  const [ticks, setTicks] = useState<Tick[]>(initialTicks);
  const [pulse, setPulse] = useState(0);

  useEffect(() => {
    const interval = window.setInterval(() => {
      const statuses: Tick['status'][] = ['CITED', 'PARAPHRASED', 'IGNORED'];
      const randomStatus = statuses[Math.floor(Math.random() * statuses.length)];

      const newTick: Tick = {
        id: Date.now(),
        query: liveQueries[Math.floor(Math.random() * liveQueries.length)],
        status: randomStatus,
        score:
          randomStatus === 'CITED'
            ? Math.floor(Math.random() * 20) + 80
            : randomStatus === 'PARAPHRASED'
              ? Math.floor(Math.random() * 25) + 50
              : Math.floor(Math.random() * 45) + 10,
        model: ['GPT-5.5', 'Claude', 'Gemini', 'Perplexity'][Math.floor(Math.random() * 4)],
        latency: Math.floor(Math.random() * 400) + 250,
      };

      setTicks((prev) => [newTick, ...prev.slice(0, 9)]);
      setPulse((prev) => prev + 1);
    }, 2200);

    return () => window.clearInterval(interval);
  }, []);

  const stats = useMemo(() => {
    const cited = ticks.filter((tick) => tick.status === 'CITED').length;
    const ignored = ticks.filter((tick) => tick.status === 'IGNORED').length;

    return {
      visibility: 84,
      citeRate: Math.round((cited / ticks.length) * 100),
      ignoredRate: Math.round((ignored / ticks.length) * 100),
    };
  }, [ticks]);

  const badgeColor = (status: Tick['status']) => {
    if (status === 'CITED') {
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    }

    if (status === 'PARAPHRASED') {
      return 'bg-yellow-500/15 text-yellow-300 border-yellow-500/30';
    }

    return 'bg-red-500/15 text-red-300 border-red-500/30';
  };

  return (
    <div className="min-h-screen bg-[#06070A] text-white p-5 font-mono">
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-2 space-y-4">
          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center gap-2 mb-4">
              <Brain className="w-5 h-5 text-cyan-400" />
              <div>
                <div className="text-sm text-white/50">AiVIS Cite Ledger</div>
                <div className="font-semibold tracking-wide">Cite Ledger</div>
              </div>
            </div>

            <div className="space-y-2 text-sm">
              {pipelineStages.map(({ label, Icon }) => (
                <div
                  key={label}
                  className="flex items-center justify-between rounded-xl border border-white/5 bg-black/30 px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-cyan-400" />
                    <span>{label}</span>
                  </div>

                  <div className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <div className="text-sm text-white/50 mb-2">Global Visibility</div>

            <div className="text-4xl font-bold tracking-tight">
              {stats.visibility}
              <span className="text-cyan-400">%</span>
            </div>

            <div className="mt-4 text-xs text-white/50">
              Retrieval trust rising across semantic clusters.
            </div>
            <div className="mt-2 text-xs text-white/40">Ignored rate: {stats.ignoredRate}%</div>
          </div>
        </div>

        <div className="col-span-12 lg:col-span-7 space-y-4">
          <div className="rounded-3xl border border-cyan-500/20 bg-gradient-to-b from-cyan-500/10 to-transparent p-5 overflow-hidden relative">
            <div className="absolute inset-0 opacity-20 pointer-events-none">
              <div className="h-full w-full bg-[radial-gradient(circle_at_center,rgba(34,211,238,0.3),transparent_60%)]" />
            </div>

            <div className="relative z-10 flex items-center justify-between">
              <div>
                <div className="text-white/50 text-sm">LIVE CITATION SIMULATION</div>

                <div className="text-3xl font-bold mt-1 flex items-center gap-2">
                  AI Retrieval Terminal
                  <Sparkles className="w-6 h-6 text-cyan-400" />
                </div>
              </div>

              <div className="rounded-2xl border border-cyan-500/30 bg-black/40 px-4 py-3 text-right">
                <div className="text-xs text-white/50">Cite Rate</div>
                <div className="text-2xl font-bold text-cyan-300">{stats.citeRate}%</div>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-white/10 bg-black/40 overflow-hidden">
              <div className="grid grid-cols-12 px-4 py-3 text-xs text-white/40 border-b border-white/10">
                <div className="col-span-4">QUERY</div>
                <div className="col-span-2">MODEL</div>
                <div className="col-span-2">STATUS</div>
                <div className="col-span-2">SCORE</div>
                <div className="col-span-2">LATENCY</div>
              </div>

              {ticks.map((tick) => (
                <div
                  key={tick.id}
                  className="grid grid-cols-12 px-4 py-3 text-sm border-b border-white/5 hover:bg-white/[0.03] transition"
                >
                  <div className="col-span-4 text-white/80 truncate">{tick.query}</div>

                  <div className="col-span-2 text-cyan-300">{tick.model}</div>

                  <div className="col-span-2">
                    <span
                      className={`px-2 py-1 rounded-lg border text-xs ${badgeColor(tick.status)}`}
                    >
                      {tick.status}
                    </span>
                  </div>

                  <div className="col-span-2 font-semibold">{tick.score}</div>

                  <div className="col-span-2 text-white/50">{tick.latency}ms</div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {[
              {
                title: 'Entity Integrity',
                value: '93%',
                icon: Database,
              },
              {
                title: 'Semantic Stability',
                value: '88%',
                icon: Activity,
              },
              {
                title: 'Answer Injection',
                value: '76%',
                icon: Eye,
              },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-3xl border border-white/10 bg-white/[0.03] p-5"
              >
                <div className="flex items-center justify-between">
                  <card.icon className="w-5 h-5 text-cyan-400" />
                  <div className="text-xs text-white/40 uppercase">live</div>
                </div>

                <div className="mt-5 text-sm text-white/50">{card.title}</div>

                <div className="text-3xl font-bold mt-1">{card.value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="col-span-12 lg:col-span-3 space-y-4">
          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center gap-2 mb-4">
              <Terminal className="w-5 h-5 text-cyan-400" />
              <div className="font-semibold">Agent Network</div>
            </div>

            <div className="space-y-3">
              {agents.map((agent) => (
                <div
                  key={agent.id}
                  className="rounded-2xl border border-white/5 bg-black/30 p-3"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-sm">{agent.name}</div>
                      <div className="text-xs text-white/40">{agent.group}</div>
                    </div>

                    <div className="text-sm font-semibold text-cyan-300">
                      {agent.health}%
                    </div>
                  </div>

                  <div className="mt-3 h-2 rounded-full bg-white/5 overflow-hidden">
                    <div
                      className="h-full bg-cyan-400 rounded-full"
                      style={{ width: `${agent.health}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-red-500/20 bg-red-500/5 p-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-red-400" />
              <div className="font-semibold">Citation Failure Signals</div>
            </div>

            <div className="mt-4 space-y-3 text-sm">
              {[
                'Low entity consistency detected',
                'Redundant semantic clusters found',
                'Header hierarchy weak on /blog/aeo-guide',
                'LLM retrieval confidence dropped 8%',
              ].map((item) => (
                <div
                  key={item}
                  className="rounded-xl border border-red-500/10 bg-black/30 p-3 text-white/70"
                >
                  {item}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center gap-2 mb-3">
              <LineChart className="w-5 h-5 text-cyan-400" />
              <div className="font-semibold">Retrieval Pressure</div>
            </div>

            <div className="h-40 rounded-2xl border border-white/5 bg-black/30 flex items-end gap-2 p-3">
              {pulseBars.map((height, index) => (
                <div
                  key={`${index}-${pulse % 3}`}
                  className="flex-1 rounded-t-xl bg-cyan-400/70 animate-pulse"
                  style={{
                    height: `${height}%`,
                    animationDelay: `${index * 120}ms`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

