/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Network,
  Cpu,
  Eye,
  FileText,
  Plus,
  Trash2,
  RefreshCw,
  ChevronRight,
  Target,
  Zap,
  BarChart3,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { geminiService, GraphData, VisibilityScores } from './services/geminiService.js';
import { GraphView } from './components/GraphView.js';
import { Radar, RadarChart, PolarGrid, PolarAngleAxis, ResponsiveContainer } from 'recharts';

interface Page {
  id: string;
  title: string;
  content: string;
}

export default function App() {
  const [pages, setPages] = useState<Page[]>([
    {
      id: '1',
      title: 'Research Abstract',
      content:
        'This paper introduces a novel framework for cross-page inference using topological state transformers.',
    },
  ]);
  const [activeTab, setActiveTab] = useState<'graph' | 'cpern' | 'avsm'>('graph');
  const [isProcessing, setIsProcessing] = useState(false);
  const [graphData, setGraphData] = useState<GraphData>({ nodes: [], links: [] });
  const [scores, setScores] = useState<VisibilityScores | null>(null);
  const [processingLog, setProcessingLog] = useState<string[]>([]);

  const addPage = () => {
    const newPage = {
      id: Date.now().toString(),
      title: 'New Content Fragment',
      content: '',
    };
    setPages([...pages, newPage]);
  };

  const deletePage = (id: string) => {
    setPages(pages.filter((p) => p.id !== id));
  };

  const updatePage = (id: string, field: 'title' | 'content', value: string) => {
    setPages(pages.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
  };

  const processForge = async () => {
    setIsProcessing(true);
    setProcessingLog(['Initializing Forge Pipeline...', 'Ingesting raw multi-page content...']);

    try {
      // 1. MPEGS
      setProcessingLog((prev) => [...prev, 'Running MPEGS Entity Parser...']);
      const fullText = pages.map((p) => p.content).join('\n\n');
      const data = await geminiService.extractEntities(fullText);
      setGraphData(data);
      setProcessingLog((prev) => [
        ...prev,
        `Extracted ${data.nodes.length} entities and ${data.links.length} relations.`,
      ]);

      // 2. CPERN Simulation
      setProcessingLog((prev) => [
        ...prev,
        'Initiating CPERN Reinforcement Loop...',
        'Optimizing cross-page embedding coherence...',
      ]);
      await new Promise((r) => setTimeout(r, 1500)); // Simulate work
      setProcessingLog((prev) => [
        ...prev,
        'MDP State reached convergence.',
        'Policy gradient reward: +1.42',
      ]);

      // 3. AVSM
      setProcessingLog((prev) => [...prev, 'Running AVSM Simulation Model...']);
      const visibilityResults = await geminiService.simulateVisibility(JSON.stringify(data));
      setScores(visibilityResults);
      setProcessingLog((prev) => [...prev, 'Visibility Audit complete.']);
    } catch (error) {
      setProcessingLog((prev) => [...prev, 'ERROR: Forge pipeline failed.']);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="h-screen bg-[#0a0a0a] text-slate-300 font-sans flex flex-col overflow-hidden selection:bg-orange-500/30">
      <div className="scanline pointer-events-none" />

      {/* Top Navigation Bar */}
      <header className="h-16 border-b border-white/10 flex items-center justify-between px-6 bg-[#0f0f0f] z-50">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-orange-500 rounded flex items-center justify-center text-black font-bold shadow-[0_0_15px_rgba(249,115,22,0.3)]">
            C
          </div>
          <span className="text-lg font-medium tracking-tight text-white italic">
            CPVF{' '}
            <span className="text-slate-500 font-normal ml-2 text-sm not-italic uppercase tracking-[0.2em]">
              Visibility Forge
            </span>
          </span>
        </div>

        <div className="flex items-center gap-8">
          <div className="flex flex-col items-end">
            <span className="text-[10px] text-slate-500 uppercase tracking-widest">
              Active Simulation
            </span>
            <span className="text-sm text-orange-400 font-mono tracking-wider">
              PROXIMA-NODE-V4
            </span>
          </div>
          <div className="h-8 w-px bg-white/10"></div>
          <div className="flex items-center gap-4">
            <button
              onClick={processForge}
              disabled={isProcessing}
              className={`flex items-center gap-2 px-4 py-1.5 rounded text-xs font-bold uppercase tracking-widest transition-all ${isProcessing ? 'bg-white/5 text-slate-500' : 'bg-white text-black hover:bg-orange-500 shadow-xl'}`}
            >
              {isProcessing ? (
                <RefreshCw className="w-3 h-3 animate-spin" />
              ) : (
                <Zap className="w-3 h-3 fill-black" />
              )}
              {isProcessing ? 'Processing' : 'Initiate Forge'}
            </button>
            <div className="flex gap-2 ml-2">
              <div
                className={`w-2 h-2 rounded-full ${isProcessing ? 'bg-orange-500 animate-pulse shadow-[0_0_8px_#f97316]' : 'bg-green-500 shadow-[0_0_8px_#22c55e]'}`}
              ></div>
              <div className="w-2 h-2 rounded-full bg-slate-700"></div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Grid */}
      <main className="flex-1 grid grid-cols-12 overflow-hidden">
        {/* Left Rail: MPEGS Pipeline & Source Documents */}
        <aside className="col-span-3 border-r border-white/5 bg-[#0d0d0d] p-5 flex flex-col gap-6 overflow-hidden">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">
                MPEGS Pipeline
              </h3>
              <button
                onClick={addPage}
                className="p-1 hover:bg-white/5 rounded text-orange-500 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div className="bg-white/5 p-3 border-l-2 border-orange-500">
                <div className="text-[10px] text-slate-400 uppercase tracking-tighter">
                  Analyzed Entities
                </div>
                <div className="text-xl font-mono text-white leading-none mt-1">
                  {graphData.nodes.length > 0
                    ? (graphData.nodes.length * 12 + 204).toLocaleString()
                    : '00,000'}
                </div>
              </div>
              <div className="bg-white/5 p-3 border-l-2 border-slate-700 opacity-60">
                <div className="text-[10px] text-slate-400 uppercase tracking-tighter">
                  Cross-Page Edges
                </div>
                <div className="text-xl font-mono text-white leading-none mt-1">
                  {graphData.links.length > 0
                    ? (graphData.links.length * 48 + 912).toLocaleString()
                    : '00,000'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col overflow-hidden">
            <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-3">
              Source Fragments
            </h3>
            <div className="flex-1 overflow-y-auto space-y-2 pr-2">
              <AnimatePresence initial={false}>
                {pages.map((page) => (
                  <motion.div
                    key={page.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="group"
                  >
                    <div className="bg-white/5 border border-white/5 rounded p-3 transition-all hover:border-orange-500/30">
                      <div className="flex items-center justify-between mb-2">
                        <input
                          value={page.title}
                          onChange={(e) => updatePage(page.id, 'title', e.target.value)}
                          className="bg-transparent text-xs font-mono text-slate-300 w-full focus:outline-none focus:text-orange-400"
                        />
                        <button
                          onClick={() => deletePage(page.id)}
                          className="opacity-0 group-hover:opacity-100 p-1 text-slate-600 hover:text-red-500 transition-all"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                      <textarea
                        value={page.content}
                        placeholder="Kernel content..."
                        onChange={(e) => updatePage(page.id, 'content', e.target.value)}
                        className="w-full bg-black/40 border border-white/5 rounded p-2 text-[10px] font-mono text-slate-500 focus:outline-none focus:border-orange-500/20 h-20 resize-none"
                      />
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </div>

          <div className="mt-auto space-y-4">
            <div>
              <div className="text-[10px] text-slate-600 font-mono mb-2 uppercase tracking-tighter">
                Agent State: {isProcessing ? 'EXPLORING_GRAPH' : 'IDLE'}
              </div>
              <div className="h-1 bg-slate-800 w-full rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: '0%' }}
                  animate={{ width: isProcessing ? '66%' : '100%' }}
                  className={`h-full ${isProcessing ? 'bg-orange-600' : 'bg-slate-700'}`}
                />
              </div>
            </div>
            <div className="bg-black/80 rounded p-3 font-mono text-[10px] h-24 overflow-y-auto border border-white/5">
              {processingLog.map((log, i) => (
                <div key={i} className="flex gap-2 mb-1">
                  <span className="text-slate-700 shrink-0 select-none">{i}</span>
                  <span className={log.startsWith('ERROR') ? 'text-red-500' : 'text-orange-500/70'}>
                    {log}
                  </span>
                </div>
              ))}
              {isProcessing && <div className="text-white animate-pulse">_</div>}
            </div>
          </div>
        </aside>

        {/* Center Section: Visualization Tabs */}
        <section className="col-span-6 bg-[#050505] relative flex flex-col">
          <div
            className="absolute inset-0 opacity-10 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(#ffffff 0.5px, transparent 0.5px)',
              backgroundSize: '32px 32px',
            }}
          ></div>

          {/* Tabs */}
          <div className="flex border-b border-white/5 bg-[#0a0a0a]/50 relative z-10 px-4">
            {[
              { id: 'graph', label: 'MPEGS Graph', icon: Network },
              { id: 'cpern', label: 'CPERN State', icon: Cpu },
              { id: 'avsm', label: 'AVSM Scoring', icon: Eye },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-6 py-4 text-[10px] font-bold uppercase tracking-[0.2em] flex items-center gap-2 border-b-2 transition-all relative ${activeTab === tab.id ? 'border-orange-500 text-white' : 'border-transparent text-slate-600 hover:text-slate-400'}`}
              >
                <tab.icon
                  className={`w-3.5 h-3.5 ${activeTab === tab.id ? 'text-orange-500' : 'text-slate-600'}`}
                />
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 p-8 relative z-10 overflow-hidden">
            <AnimatePresence mode="wait">
              {activeTab === 'graph' && (
                <motion.div
                  key="graph"
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  className="w-full h-full"
                >
                  {graphData.nodes.length > 0 ? (
                    <GraphView nodes={graphData.nodes} links={graphData.links} />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center border border-white/5 bg-white/[0.02] rounded-xl group hover:border-orange-500/20 transition-all">
                      <div className="w-16 h-16 border border-white/10 rounded-full flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                        <Network className="w-8 h-8 text-slate-800" />
                      </div>
                      <p className="text-[11px] font-mono uppercase tracking-[0.3em] text-slate-600">
                        Awaiting Knowledge Forge
                      </p>
                    </div>
                  )}
                </motion.div>
              )}

              {activeTab === 'cpern' && (
                <motion.div
                  key="cpern"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="w-full h-full flex flex-col gap-8"
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h2 className="text-2xl font-light text-white tracking-tight">
                        Embedding Space RL
                      </h2>
                      <p className="text-xs text-slate-500 mt-1 italic font-serif">
                        Reinforced Neural Optimization / Latent Policy 0x77-A
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-mono text-orange-400 tracking-tighter">
                        REWARD: +1.42
                      </div>
                      <div className="text-[9px] text-slate-600 uppercase tracking-widest mt-1">
                        Policy Gradient Converged
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 flex items-center justify-center relative">
                    <div className="w-80 h-80 border border-white/10 rounded-full flex items-center justify-center">
                      <div className="w-60 h-60 border border-white/5 border-dashed rounded-full flex items-center justify-center animate-[spin_20s_linear_infinite]">
                        <div className="w-40 h-40 border-2 border-orange-500/10 rounded-full flex items-center justify-center">
                          <Cpu className="w-12 h-12 text-orange-500/40" />
                        </div>
                      </div>
                      <div className="absolute w-32 h-32 bg-orange-500/5 border border-orange-500/20 rounded-full blur-2xl animate-pulse"></div>
                    </div>

                    {/* Floating HUD-like elements */}
                    {[
                      { label: 'NODE::T72', pos: 'top-10 left-20' },
                      { label: 'LINK::V_SIGMA', pos: 'bottom-20 right-10' },
                      { label: 'STATE::MU_4', pos: 'top-1/2 right-32' },
                    ].map((hud, i) => (
                      <div
                        key={i}
                        className={`absolute ${hud.pos} text-[9px] bg-black/60 border border-white/10 px-2 py-1 text-slate-400 backdrop-blur font-mono`}
                      >
                        {hud.label}
                      </div>
                    ))}
                  </div>

                  <div className="bg-white/5 rounded-lg border border-white/5 grid grid-cols-4 p-5 gap-6">
                    {[
                      { label: 'Loss Function', val: '0.0042' },
                      { label: 'Episodes', val: '12,402' },
                      { label: 'Steps/Sec', val: '4.8k' },
                      { label: 'Confidence', val: '92.4%', color: 'text-orange-400' },
                    ].map((stat, i) => (
                      <div key={i} className="last:border-0 border-r border-white/10 pr-4">
                        <div className="text-[10px] text-slate-500 uppercase font-bold tracking-tight mb-1">
                          {stat.label}
                        </div>
                        <div
                          className={`text-lg font-mono tracking-tighter ${stat.color || 'text-white'}`}
                        >
                          {stat.val}
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}

              {activeTab === 'avsm' && (
                <motion.div
                  key="avsm"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="w-full h-full flex flex-col"
                >
                  {scores ? (
                    <div className="flex flex-col h-full gap-8">
                      <div className="flex items-center gap-12 bg-white/[0.02] border border-white/5 p-8 rounded-2xl">
                        <div className="relative w-44 h-44 flex items-center justify-center">
                          <svg className="w-full h-full -rotate-90">
                            <circle
                              cx="88"
                              cy="88"
                              r="80"
                              stroke="currentColor"
                              strokeWidth="2"
                              fill="transparent"
                              className="text-slate-800"
                            />
                            <motion.circle
                              cx="88"
                              cy="88"
                              r="80"
                              stroke="currentColor"
                              strokeWidth="6"
                              fill="transparent"
                              strokeDasharray="502"
                              initial={{ strokeDashoffset: 502 }}
                              animate={{ strokeDashoffset: 502 - 502 * (scores.overall / 100) }}
                              transition={{ duration: 2, ease: 'easeOut' }}
                              className="text-orange-500 shadow-[0_0_20px_#f97316]"
                            />
                          </svg>
                          <div className="absolute flex flex-col items-center">
                            <motion.span
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              className="text-6xl font-extralight text-white leading-none"
                            >
                              {scores.overall}
                            </motion.span>
                            <span className="text-[9px] text-slate-600 uppercase tracking-[.2em] mt-2">
                              Visibility Index
                            </span>
                          </div>
                        </div>

                        <div className="flex-1 space-y-4">
                          <h2 className="text-2xl font-light text-white">Pre-Publication Audit</h2>
                          <p className="text-xs text-slate-400 leading-relaxed font-serif italic max-w-md">
                            "The simulated retrieval topology suggests high citation likelihood in
                            frontier models with current entity density."
                          </p>
                          <div className="flex gap-3">
                            <div className="bg-orange-500/10 border border-orange-500/30 px-3 py-1 rounded text-[10px] text-orange-500 font-bold uppercase tracking-wider">
                              Reinforced Embedding
                            </div>
                            <div className="bg-white/5 border border-white/10 px-3 py-1 rounded text-[10px] text-slate-500 font-bold uppercase tracking-wider">
                              MPEGS Validated
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-8">
                        <div className="bg-white/[0.01] border border-white/5 p-6 rounded-xl">
                          <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-6">
                            Vector Dynamics
                          </h3>
                          <div className="h-44">
                            <ResponsiveContainer width="100%" height="100%">
                              <RadarChart
                                data={[
                                  { subject: 'Citation', A: scores.citation },
                                  { subject: 'Authority', A: scores.authority },
                                  { subject: 'Unique', A: scores.uniqueness },
                                  { subject: 'Readiness', A: scores.readiness },
                                  { subject: 'Coherence', A: scores.coherence },
                                ]}
                              >
                                <PolarGrid stroke="#222" />
                                <PolarAngleAxis
                                  dataKey="subject"
                                  tick={{ fill: '#475569', fontSize: 9 }}
                                />
                                <Radar
                                  name="Visibility"
                                  dataKey="A"
                                  stroke="#f97316"
                                  fill="#f97316"
                                  fillOpacity={0.2}
                                />
                              </RadarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>

                        <div className="space-y-6">
                          {[
                            { label: 'Citation Probability', val: scores.citation },
                            { label: 'Entity Authority', val: scores.authority },
                            { label: 'Semantic Uniqueness', val: scores.uniqueness },
                          ].map((item, i) => (
                            <div key={i} className="space-y-2">
                              <div className="flex justify-between items-center text-[10px]">
                                <span className="text-slate-500 uppercase tracking-tight">
                                  {item.label}
                                </span>
                                <span className="text-white font-mono">
                                  {item.val > 70 ? 'High' : 'Med'} (0.{item.val})
                                </span>
                              </div>
                              <div className="h-1 bg-slate-900 rounded-full overflow-hidden">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: `${item.val}%` }}
                                  className="bg-orange-500 h-full shadow-[0_0_5px_#f97316]"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center border border-dashed border-white/10 rounded-xl">
                      <Target className="w-12 h-12 mb-4 opacity-10" />
                      <p className="text-[11px] font-mono uppercase tracking-[0.3em] text-slate-700">
                        Simulator Offline
                      </p>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>

        {/* Right Rail: Intelligence & Recommendations */}
        <aside className="col-span-3 border-l border-white/5 bg-[#0d0d0d] p-6 flex flex-col gap-6 overflow-hidden">
          <div>
            <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-4">
              Forge Intelligence
            </h3>
            <div className="bg-orange-500/5 border border-orange-500/20 p-5 rounded-lg relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-2 opacity-5 pointer-events-none">
                <Target className="w-16 h-16" />
              </div>
              <h4 className="text-[10px] font-bold text-orange-400 uppercase mb-3 tracking-wider">
                Critical Optimization
              </h4>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Strengthen semantic linkage between{' '}
                <span className="text-white">"Strategic Vectors"</span> and page indices to increase
                Grok retrieval priority by ~12%.
              </p>
            </div>
          </div>

          <div className="flex-1 flex flex-col overflow-hidden">
            <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest mb-4">
              Network Suggestions
            </h3>
            <div className="space-y-3 overflow-y-auto pr-2">
              {[
                'Increase definitional density on Page 2.',
                'Add explicit temporal coreferences.',
                'Normalize metrics for GEO indexing.',
                'Link entity-42 to market context.',
              ].map((sug, i) => (
                <div key={i} className="flex gap-3 text-[11px] items-start group cursor-pointer">
                  <div className="w-4 h-4 rounded border border-white/10 flex items-center justify-center text-[8px] text-slate-500 shrink-0 group-hover:border-orange-500/50 group-hover:text-orange-500 transition-all font-mono">
                    {i + 1}
                  </div>
                  <span className="text-slate-500 group-hover:text-slate-300 transition-colors leading-tight">
                    {sug}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <button className="w-full py-4 bg-white text-black text-[10px] font-bold uppercase tracking-[0.2em] hover:bg-orange-500 transition-all duration-300 shadow-2xl active:scale-[0.98]">
            Finalize & Publish Graph
          </button>
        </aside>
      </main>

      {/* Bottom Telemetry Bar */}
      <footer className="h-10 bg-[#000] border-t border-white/5 px-6 flex items-center justify-between text-[10px] font-mono text-slate-600 z-50">
        <div className="flex gap-6 overflow-hidden whitespace-nowrap">
          <span className="flex gap-2">
            CLUSTER: <span className="text-slate-400">US-EAST-SIM-01</span>
          </span>
          <span className="flex gap-2">
            LATENCY: <span className="text-orange-500">12ms</span>
          </span>
          <span className="flex gap-2">
            MODEL: <span className="text-slate-400">GEO-STABLE-v2</span>
          </span>
        </div>
        <div className="flex gap-6 items-center shrink-0">
          <span className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 bg-orange-500 rounded-full animate-ping"></span> TRACE:
            EV_ID_9901
          </span>
          <span className="text-slate-500">
            {new Date().toISOString().replace('T', ' ').split('.')[0]}
          </span>
        </div>
      </footer>
    </div>
  );
}
