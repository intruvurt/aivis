import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import InfoTooltip from '../components/ui/InfoTooltip.js';
import {
  Database,
  Zap,
  GitBranch,
  RefreshCw,
  Search,
  Layers,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  BookOpen,
} from 'lucide-react';

const SECTIONS = [
  { id: 'why-rag-exists', label: 'Why RAG Exists' },
  { id: 'two-pipelines', label: 'Two Pipelines' },
  { id: 'indexing-deep-dive', label: 'Indexing Pipeline' },
  { id: 'query-deep-dive', label: 'Query Pipeline' },
  { id: 'advanced-patterns', label: 'Advanced Patterns' },
  { id: 'real-world', label: 'Real-World Systems' },
  { id: 'production', label: 'Production & Evaluation' },
  { id: 'aeo-implications', label: 'AEO Implications' },
];

const ADVANCED_PATTERNS = [
  {
    name: 'Naive RAG',
    idea: 'Simple retrieve → generate',
    bestFor: 'Prototypes',
    complexity: 'Low',
    benefit: 'Easy to start',
    color: 'text-white/60',
  },
  {
    name: 'Corrective RAG (CRAG)',
    idea: 'Retrieval evaluator + corrective actions (web search, refine query, etc.)',
    bestFor: 'Noisy retrieval environments',
    complexity: 'Medium',
    benefit: 'Robustness to bad retrieval',
    color: 'text-blue-400',
  },
  {
    name: 'Self-RAG',
    idea: 'LLM reflects on its own retrieval/generation using special tokens',
    bestFor: 'Factuality & self-correction',
    complexity: 'High',
    benefit: 'Reduces hallucinations',
    color: 'text-violet-400',
  },
  {
    name: 'GraphRAG',
    idea: 'Build knowledge graph + community summaries (Microsoft Research)',
    bestFor: 'Multi-hop, relational queries',
    complexity: 'High',
    benefit: 'Excellent for complex relationships',
    color: 'text-emerald-400',
  },
  {
    name: 'Agentic RAG',
    idea: 'LLM agent plans, uses tools (retrieval + web search + calculators), iterates',
    bestFor: 'Complex, multi-step tasks',
    complexity: 'High',
    benefit: 'Most powerful & flexible',
    color: 'text-[#22ff6e]',
  },
  {
    name: 'RAPTOR',
    idea: 'Recursive tree of summaries',
    bestFor: 'Long documents',
    complexity: 'Medium-High',
    benefit: 'Better global understanding',
    color: 'text-amber-400',
  },
  {
    name: 'Modular RAG',
    idea: 'Composable components (query router, multiple retrievers, etc.)',
    bestFor: 'Enterprise deployments',
    complexity: 'Medium',
    benefit: 'Maintainability & optimization',
    color: 'text-cyan-400',
  },
];

function Section({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      {children}
    </section>
  );
}

function H2({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-2xl sm:text-3xl font-bold text-white mb-5 mt-12 first:mt-0">{children}</h2>
  );
}

function H3({ children }: { children: React.ReactNode }) {
  return <h3 className="text-lg font-semibold text-white/90 mb-3 mt-8">{children}</h3>;
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="text-[15px] text-white/60 leading-relaxed mb-4">{children}</p>;
}

function Highlight({ children }: { children: React.ReactNode }) {
  return <span className="font-semibold text-[#22ff6e]">{children}</span>;
}

function CalloutBox({
  title,
  children,
  accent = 'green',
}: {
  title: string;
  children: React.ReactNode;
  accent?: 'green' | 'amber' | 'blue' | 'violet';
}) {
  const colors = {
    green: 'border-[#22ff6e]/20 bg-[#22ff6e]/5',
    amber: 'border-amber-400/20 bg-amber-400/5',
    blue: 'border-blue-400/20 bg-blue-400/5',
    violet: 'border-violet-400/20 bg-violet-400/5',
  };
  const titleColors = {
    green: 'text-[#22ff6e]',
    amber: 'text-amber-400',
    blue: 'text-blue-400',
    violet: 'text-violet-400',
  };
  return (
    <div className={`rounded-xl border ${colors[accent]} px-5 py-4 my-6`}>
      <p className={`text-[11px] font-bold uppercase tracking-widest ${titleColors[accent]} mb-2`}>
        {title}
      </p>
      <div className="text-[14px] text-white/65 leading-relaxed">{children}</div>
    </div>
  );
}

export default function RagInternalsPage() {
  usePageMeta({
    title: 'RAG Internals: How LLMs Retrieve and Cite Web Pages in 2026',
    description:
      'A technical deep dive into Retrieval-Augmented Generation (RAG): indexing pipelines, query fan-out, prompt drift, re-ranking, advanced patterns, and what it means for AI citation readiness.',
    path: '/rag-internals',
  });

  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="min-h-screen bg-[#080c0a] text-white">
      {/* Hero */}
      <div className="relative border-b border-white/[0.06] bg-[linear-gradient(180deg,#0d1611_0%,#080c0a_100%)]">
        <div className="h-px bg-gradient-to-r from-transparent via-[#22ff6e]/30 to-transparent" />
        <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#22ff6e]/20 bg-[#22ff6e]/8 px-4 py-1.5 text-xs font-semibold uppercase tracking-widest text-[#22ff6e] mb-6">
            Technical Guide · 2026
          </div>
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-white mb-5 leading-[1.1]">
            RAG Internals: How LLMs Retrieve
            <br className="hidden sm:block" /> and Cite Web Pages
          </h1>
          <p className="text-[16px] text-white/50 max-w-2xl mx-auto leading-relaxed">
            The core mechanism powering ChatGPT, Perplexity, Gemini, and Claude — how external
            knowledge is retrieved at inference time, why your content gets cited or skipped, and
            what it means for{' '}
            <InfoTooltip label="Answer Engine Optimization: structuring content so AI answer engines can extract, trust, and cite it.">
              <span className="text-white/70 underline decoration-dotted cursor-help">AEO</span>
            </InfoTooltip>
            .
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3 text-[12px]">
            {SECTIONS.map((s) => (
              <a
                key={s.id}
                href={`#${s.id}`}
                className="rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 text-white/50 transition-all hover:border-[#22ff6e]/30 hover:text-[#22ff6e]"
              >
                {s.label}
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6 space-y-2">
        {/* ── 1. Why RAG Exists ── */}
        <Section id="why-rag-exists">
          <H2>1. Why RAG Exists: The Fundamental Limitation</H2>
          <P>
            Pure LLMs suffer from a hard set of constraints: a{' '}
            <Highlight>knowledge cutoff</Highlight> (training data ends at a point in time),
            hallucinations on factual or domain-specific questions, inability to cite sources
            reliably, and staleness on current events, proprietary data, or niche knowledge.
          </P>
          <P>
            RAG solves this by treating the LLM as a{' '}
            <em className="text-white/80 not-italic font-medium">reasoner</em> that receives
            relevant external context at inference time, rather than a static knowledge store. The
            seminal paper was "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks" by
            Lewis et al. (Meta AI, 2020).
          </P>
          <div className="grid sm:grid-cols-2 gap-3 my-6">
            {[
              { label: 'Knowledge cutoff', desc: 'Training data freezes at a point in time' },
              { label: 'Hallucinations', desc: 'Fabricated facts on domain-specific queries' },
              { label: 'No live citations', desc: "Can't reliably cite sources without retrieval" },
              { label: 'Staleness', desc: 'Current events, prices, and data go stale' },
            ].map((item) => (
              <div
                key={item.label}
                className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3"
              >
                <p className="text-[13px] font-semibold text-red-400 mb-1">{item.label}</p>
                <p className="text-[12px] text-white/45">{item.desc}</p>
              </div>
            ))}
          </div>
        </Section>

        {/* ── 2. Two Pipelines ── */}
        <Section id="two-pipelines">
          <H2>2. High-Level Architecture: Two Pipelines</H2>
          <P>Every production RAG system has two distinct pipelines:</P>
          <div className="grid sm:grid-cols-2 gap-4 my-6">
            <div className="rounded-xl border border-blue-400/20 bg-blue-400/5 p-5">
              <div className="flex items-center gap-2 mb-3">
                <Database className="w-4 h-4 text-blue-400" />
                <span className="text-[12px] font-bold uppercase tracking-wider text-blue-400">
                  A. Indexing Pipeline
                </span>
              </div>
              <p className="text-[11px] text-white/40 uppercase font-semibold mb-2">
                Offline / Ingestion
              </p>
              {[
                'Load documents',
                'Chunk them',
                'Embed the chunks',
                'Store in vector DB + metadata',
              ].map((step, i) => (
                <div
                  key={step}
                  className="flex items-center gap-2 text-[13px] text-white/65 mb-1.5"
                >
                  <span className="w-4 h-4 rounded-full bg-blue-400/20 text-blue-400 text-[10px] flex items-center justify-center shrink-0 font-bold">
                    {i + 1}
                  </span>
                  {step}
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-[#22ff6e]/20 bg-[#22ff6e]/5 p-5">
              <div className="flex items-center gap-2 mb-3">
                <Zap className="w-4 h-4 text-[#22ff6e]" />
                <span className="text-[12px] font-bold uppercase tracking-wider text-[#22ff6e]">
                  B. Query Pipeline
                </span>
              </div>
              <p className="text-[11px] text-white/40 uppercase font-semibold mb-2">
                Online / Inference-time
              </p>
              {[
                'Embed / rewrite the query',
                'Retrieve relevant chunks',
                'Re-rank them',
                'Stuff into the LLM prompt',
                'Generate grounded response + citations',
              ].map((step, i) => (
                <div
                  key={step}
                  className="flex items-center gap-2 text-[13px] text-white/65 mb-1.5"
                >
                  <span className="w-4 h-4 rounded-full bg-[#22ff6e]/20 text-[#22ff6e] text-[10px] flex items-center justify-center shrink-0 font-bold">
                    {i + 1}
                  </span>
                  {step}
                </div>
              ))}
            </div>
          </div>
        </Section>

        {/* ── 3. Indexing Deep Dive ── */}
        <Section id="indexing-deep-dive">
          <H2>3. Indexing Pipeline Internals</H2>

          <H3>Document Loading & Preprocessing</H3>
          <P>
            Loaders handle PDFs, HTML, Markdown, Notion, Confluence, databases, and APIs. Parsing
            challenges include tables, images (multimodal RAG), code, and structured data. Modern
            systems use OCR + vision models or layout-aware parsers (Unstructured.io, LlamaParse,
            Docling).
          </P>

          <H3>Chunking Strategies (Critical & Often Underrated)</H3>
          <P>
            Naive fixed-size chunking (e.g., 512 tokens with 50 overlap) is common but suboptimal.
            Chunk size is a key hyperparameter: too small → loss of context; too large → diluted
            relevance + context window waste.
          </P>
          <div className="space-y-2 my-5">
            {[
              {
                name: 'Recursive Character Text Splitter',
                desc: 'LangChain default — respects sentence/paragraph boundaries.',
                tag: 'Common',
              },
              {
                name: 'Semantic Chunking',
                desc: 'Embed sentences, group when embedding similarity drops. Finds natural boundaries.',
                tag: 'Better',
              },
              {
                name: 'LLM-based Chunking',
                desc: 'Use an LLM to decide optimal chunk boundaries based on meaning.',
                tag: 'Advanced',
              },
              {
                name: 'Hierarchical / RAPTOR-style',
                desc: 'Recursive summaries at multiple levels: leaf chunks → parent summaries → grandparent.',
                tag: 'Advanced',
              },
            ].map((item) => (
              <div
                key={item.name}
                className="flex items-start gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-4 py-3"
              >
                <span className="mt-0.5 shrink-0 rounded text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-white/10 text-white/40">
                  {item.tag}
                </span>
                <div>
                  <p className="text-[13px] font-semibold text-white/85">{item.name}</p>
                  <p className="text-[12px] text-white/45 mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <H3>Embedding Generation</H3>
          <P>
            <Highlight>Bi-encoders</Highlight> are most common: separate encoder for query and
            document, fast at scale. Embeddings are high-dimensional vectors (typically 768–3072
            dims) capturing semantic meaning. Popular models in 2026: OpenAI{' '}
            <code className="text-[12px] bg-white/[0.06] px-1 rounded">text-embedding-3-large</code>
            , Cohere <code className="text-[12px] bg-white/[0.06] px-1 rounded">embed-v4</code>,
            Voyage AI, Snowflake Arctic Embed, BGE-M3.
          </P>

          <H3>Vector Storage & ANN Indexing</H3>
          <P>
            Vector databases use <Highlight>Approximate Nearest Neighbor (ANN)</Highlight>{' '}
            algorithms: HNSW (Hierarchical Navigable Small World), IVF + Product Quantization,
            DiskANN, and ScaNN at massive scale. Metadata filtering by date, source, or permissions
            runs before or alongside vector search for precision.
          </P>
          <div className="flex flex-wrap gap-2 my-4">
            {[
              'Pinecone',
              'Weaviate',
              'Qdrant',
              'Milvus',
              'Chroma',
              'PGVector',
              'Azure AI Search',
              'Vespa',
              'FAISS',
            ].map((db) => (
              <span
                key={db}
                className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[12px] text-white/50"
              >
                {db}
              </span>
            ))}
          </div>
        </Section>

        {/* ── 4. Query Pipeline Deep Dive ── */}
        <Section id="query-deep-dive">
          <H2>4. Query Pipeline Internals</H2>

          <H3>Query Transformation / Rewriting</H3>
          <P>
            This is where <Highlight>drift</Highlight> and <Highlight>fan-out</Highlight> originate.
            The LLM rewrites the query for better retrieval — adding context, expanding acronyms,
            generating hypothetical answers (<strong className="text-white/80">HyDE</strong>{' '}
            technique). Multi-query retrieval generates 3–5 variations and retrieves for all.
            Sub-question decomposition breaks complex questions into smaller ones — this is the core
            of query fan-out in ChatGPT, Perplexity, and Gemini.
          </P>

          <CalloutBox title="What is Query Fan-Out?" accent="green">
            Fan-out is when an AI system breaks one user query into multiple parallel sub-queries
            (often 4–20). "Best project management software for agencies" fans out into: top-rated
            tools, pricing comparisons, features for client collaboration, G2/Capterra reviews,
            alternatives to Asana, implementation time. Your content doesn't need to rank #1 for the
            main query — it needs to be retrievable for the{' '}
            <em>sub-queries the model actually searches</em>.
          </CalloutBox>

          <CalloutBox title="What is Prompt / Query Drift?" accent="amber">
            Drift occurs when the LLM rephrases or expands your query before retrieval. Common
            additions: "best", "top", "2026", "guide", "comparison", "for [industry]", "reviews".
            This is intentional — it helps the model deliver intent-aligned answers. But content
            optimised only for the literal query can be missed. optimize for both the core query and
            its common drifted variants.
          </CalloutBox>

          <H3>Retrieval Methods</H3>
          <div className="space-y-2 my-5">
            {[
              {
                num: '1',
                name: 'Dense Retrieval',
                desc: 'Pure vector similarity (cosine, dot product, Euclidean). Fast and semantically aware.',
                tag: 'Common',
              },
              {
                num: '2',
                name: 'Sparse Retrieval',
                desc: 'Keyword-based (BM25, TF-IDF). Excellent for exact terms and rare entities.',
                tag: 'Common',
              },
              {
                num: '3',
                name: 'Hybrid Search',
                desc: 'Dense + sparse combined, fused with Reciprocal Rank Fusion or weighted scoring.',
                tag: 'Production standard',
              },
              {
                num: '4',
                name: 'Metadata + Filter Pre-filtering',
                desc: 'Narrow the candidate set by date, source, user permissions before vector search.',
                tag: 'Precision',
              },
            ].map((item) => (
              <div
                key={item.name}
                className="flex items-start gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-4 py-3"
              >
                <span className="mt-0.5 w-5 h-5 rounded-full bg-[#22ff6e]/15 text-[#22ff6e] text-[10px] flex items-center justify-center shrink-0 font-bold">
                  {item.num}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-[13px] font-semibold text-white/85">{item.name}</p>
                    <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 bg-white/10 text-white/40 rounded">
                      {item.tag}
                    </span>
                  </div>
                  <p className="text-[12px] text-white/45 mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <H3>Re-ranking: The Highest-Impact Upgrade</H3>
          <P>
            Vector search (bi-encoder) is fast but semantically coarse.{' '}
            <Highlight>Cross-encoders</Highlight> (re-rankers) look at the query + document pair
            together and produce a much more accurate relevance score.
          </P>
          <P>
            Typical production flow:{' '}
            <strong className="text-white/80">
              Retrieve top-50 with hybrid search → Re-rank to top-5–10 → Send to LLM.
            </strong>{' '}
            This dramatically improves answer quality.
          </P>
          <div className="flex flex-wrap gap-2 my-4">
            {['Cohere Rerank', 'BGE-Reranker', 'Jina Reranker', 'MixedBread', 'Voyage Rerank'].map(
              (r) => (
                <span
                  key={r}
                  className="rounded-full border border-violet-400/20 bg-violet-400/5 px-3 py-1 text-[12px] text-violet-300"
                >
                  {r}
                </span>
              )
            )}
          </div>

          <H3>Context Construction & Generation</H3>
          <P>
            Select final chunks balancing relevance, diversity, and recency. Prompt engineering:
            "Use only the following context… Cite sources… If unsure, say so." The LLM generates the
            answer, followed by post-processing for citations, formatting, or guardrails.
          </P>
        </Section>

        {/* ── 5. Advanced Patterns ── */}
        <Section id="advanced-patterns">
          <H2>5. Advanced RAG Patterns (2025–2026 State of the Art)</H2>
          <P>
            <Highlight>Agentic RAG</Highlight> is currently the dominant advanced paradigm — the LLM
            decides <em className="text-white/75 not-italic">when</em> and{' '}
            <em className="text-white/75 not-italic">how</em> to retrieve, rather than always
            retrieving on every query.
          </P>
          <div className="overflow-x-auto my-6">
            <table className="w-full text-[12px] border-collapse">
              <thead>
                <tr className="border-b border-white/10">
                  {['Pattern', 'Core Idea', 'Best For', 'Complexity', 'Key Benefit'].map((h) => (
                    <th
                      key={h}
                      className="text-left text-[10px] font-bold uppercase tracking-wider text-white/40 py-2.5 pr-4 whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ADVANCED_PATTERNS.map((p, i) => (
                  <tr
                    key={p.name}
                    className={`border-b border-white/[0.04] ${i % 2 === 0 ? '' : 'bg-white/[0.015]'}`}
                  >
                    <td className={`py-3 pr-4 font-semibold whitespace-nowrap ${p.color}`}>
                      {p.name}
                    </td>
                    <td className="py-3 pr-4 text-white/50">{p.idea}</td>
                    <td className="py-3 pr-4 text-white/50 whitespace-nowrap">{p.bestFor}</td>
                    <td className="py-3 pr-4 text-white/45 whitespace-nowrap">{p.complexity}</td>
                    <td className="py-3 text-white/55">{p.benefit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        {/* ── 6. Real-World ── */}
        <Section id="real-world">
          <H2>6. Connection to Real-World LLM Systems</H2>
          <P>
            Perplexity and ChatGPT Search combine their own vector/indexed corpus with real-time web
            search APIs (Bing, Google), re-ranking, and final synthesis. Google's AI Overviews and
            AI Mode use retrieval + Gemini generation on top of their massive index and Knowledge
            Graph.
          </P>
          <P>
            Studies show strong correlation (~77%) between pages that rank well in Google and those
            cited in ChatGPT/Perplexity. But it's not deterministic: one analysis found only ~12% of
            LLM citations came from Google's top 10. LLMs evaluate content{' '}
            <em className="text-white/75 not-italic">after</em> retrieval for synthesis quality —
            EEAT acts as a second filter.
          </P>
          <div className="grid sm:grid-cols-3 gap-3 my-6">
            {[
              {
                platform: 'Perplexity',
                notes:
                  'Own index + real-time web search. Most transparent about sources and retrieval steps.',
              },
              {
                platform: 'ChatGPT Search',
                notes:
                  'Powered by Bing APIs + internal retrieval. Uses fan-out and synthesis visible via Dev Tools.',
              },
              {
                platform: 'Google AI Overviews / AI Mode',
                notes:
                  'Gemini on top of Google index + Knowledge Graph. Inherits PageRank ancestry most directly.',
              },
            ].map((p) => (
              <div
                key={p.platform}
                className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4"
              >
                <p className="text-[13px] font-bold text-white mb-1.5">{p.platform}</p>
                <p className="text-[12px] text-white/45 leading-relaxed">{p.notes}</p>
              </div>
            ))}
          </div>

          <H3>How to Detect Fan-Out & Drift Yourself</H3>
          <div className="space-y-2 my-4">
            {[
              {
                method: 'Perplexity',
                detail:
                  'Most transparent — look for related searches or multiple sources per answer.',
              },
              {
                method: 'ChatGPT Dev Tools',
                detail: 'Network tab → trigger web search → watch multiple API search calls fire.',
              },
              {
                method: 'Run same prompt multiple times',
                detail: 'Fan-outs are non-deterministic. Note citation variance across runs.',
              },
              {
                method: 'GA4 + GSC correlation',
                detail:
                  'High-impression / low-position queries in GSC often correlate with AI sub-query surfaces.',
              },
            ].map((item) => (
              <div
                key={item.method}
                className="flex gap-3 rounded-lg border border-white/[0.05] bg-white/[0.015] px-4 py-3"
              >
                <Search className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#22ff6e]/60" />
                <div>
                  <span className="text-[13px] font-medium text-white/80">{item.method} — </span>
                  <span className="text-[13px] text-white/45">{item.detail}</span>
                </div>
              </div>
            ))}
          </div>
        </Section>

        {/* ── 7. Production ── */}
        <Section id="production">
          <H2>7. Production Realities & Evaluation</H2>
          <div className="grid sm:grid-cols-2 gap-4 my-6">
            {[
              {
                label: 'Latency',
                icon: RefreshCw,
                desc: 'Re-ranking and multi-stage retrieval add cost and time. Requires careful pipeline optimisation.',
              },
              {
                label: 'Freshness',
                icon: Zap,
                desc: 'Incremental indexing pipelines needed. Stale content loses citation share on time-sensitive queries.',
              },
              {
                label: 'Evaluation',
                icon: Layers,
                desc: 'RAGAS, ARES, DeepEval, TruLens. Metrics: Context Relevance, Answer Faithfulness, Citation Accuracy.',
              },
              {
                label: 'Observability',
                icon: GitBranch,
                desc: 'Log which chunks were retrieved and why. Retrieval quality must be monitored separately from generation.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.label}
                  className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4"
                >
                  <div className="flex items-center gap-2 mb-2">
                    <Icon className="w-4 h-4 text-white/40" />
                    <p className="text-[13px] font-semibold text-white/80">{item.label}</p>
                  </div>
                  <p className="text-[12px] text-white/45 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>

          <CalloutBox title="Current Best Practices (mid-2026)" accent="blue">
            <ul className="space-y-1.5">
              {[
                'Always use hybrid search + re-ranking for production',
                'Implement query routing (different retrievers for different query types)',
                'Add reflection / self-critique loops',
                'Consider GraphRAG for domains with heavy relational structure',
                'Monitor retrieval quality separately from generation quality',
              ].map((bp) => (
                <li key={bp} className="flex items-start gap-2">
                  <span className="text-blue-400 mt-0.5">→</span>
                  {bp}
                </li>
              ))}
            </ul>
          </CalloutBox>
        </Section>

        {/* ── 8. AEO Implications ── */}
        <Section id="aeo-implications">
          <H2>8. What This Means for Your AI Citation Readiness</H2>
          <P>
            RAG has evolved far beyond the simple "embed PDFs → vector DB → chat" pattern that
            dominated 2023–early 2024. Modern systems are multi-stage, reflective, and often agentic
            — which changes what it takes to get cited.
          </P>

          <div className="space-y-3 my-6">
            {[
              {
                title: 'Structure for extraction, not just reading',
                detail:
                  'Chunking algorithms split on headings, paragraph breaks, and sentence boundaries. Clear H2/H3 hierarchy and self-contained paragraphs make your content chunk-cleanly. Dense walls of text get split mid-thought and lose relevance.',
              },
              {
                title: 'Anticipate fan-out sub-queries',
                detail:
                  'Map the sub-questions a model would generate for your target query. Each sub-topic your content covers is an independent retrieval surface. Comprehensive topical depth beats keyword-stuffed brevity.',
              },
              {
                title: 'Beat drift with variant coverage',
                detail:
                  'Your page title is "Project Management Software" — the model searches "best project management software for agencies 2026 comparison." optimize for both the exact term and its common drift variants.',
              },
              {
                title: 'Re-ranking rewards entity clarity',
                detail:
                  'Cross-encoder re-rankers compare your document directly against the rewritten query. Ambiguous entity names, missing author attribution, or conflated product names lose re-ranking battles. Named entities with clear schema annotation score better.',
              },
              {
                title: 'Traditional SEO foundation still matters',
                detail:
                  'Most major LLM interfaces pull candidates from Google/Bing indexes first. Strong domain authority gets your content into the retrieval candidate set before re-ranking even runs. AEO and SEO are not competing — AEO is a second filter layered on top.',
              },
            ].map((item, i) => (
              <div
                key={i}
                className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-5 py-4"
              >
                <p className="text-[14px] font-semibold text-[#22ff6e] mb-1.5">{item.title}</p>
                <p className="text-[13px] text-white/50 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>

          <CalloutBox title="AEO Checklist" accent="green">
            <ul className="space-y-1.5">
              {[
                'Maintain strong traditional SEO foundation (domain authority, backlinks)',
                'Build deep topical authority — cover the full fan-out sub-topic tree',
                'Structure for easy extraction: clear headings, short paragraphs, summary answers',
                'Implement accurate schema markup (Organization, Article, FAQ, Person)',
                'Publish original data and research when possible',
                'Monitor citations and referrals in GA4 and GSC, then iterate',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="text-[#22ff6e] mt-0.5">✓</span>
                  {item}
                </li>
              ))}
            </ul>
          </CalloutBox>
        </Section>

        {/* FAQ */}
        <div className="mt-14">
          <h2 className="text-xl font-bold text-white mb-6">Frequently Asked Questions</h2>
          {[
            {
              q: 'Does schema markup directly cause LLMs to cite my page?',
              a: 'Schema markup is not a primary driver of citations in LLM answers. LLMs are excellent at extracting meaning from well-structured plain HTML. Schema helps machines parse content efficiently and powers rich results in classic search. Implement it where it genuinely reflects the page, but prioritise excellent, clearly structured, authoritative content above all.',
            },
            {
              q: 'How do I measure AI referral traffic in GA4?',
              a: 'Go to Reports → Acquisition → Traffic Acquisition. Create a Custom Channel Group called "AI Traffic" using regex: chatgpt\\.com|perplexity\\.ai|claude\\.ai|gemini\\.google\\.com|copilot\\.microsoft\\.com. Note that some AI traffic has stripped referrers and appears as Direct.',
            },
            {
              q: 'When should I expand an existing page vs. create a new one?',
              a: 'If the fan-out sub-topics fit naturally as sections of an existing strong pillar page — expand it. If a sub-topic represents a meaningfully different intent or warrants its own comprehensive treatment — create a new supporting page in a topic cluster. Strong topical authority usually favours expanding existing assets when relevant.',
            },
            {
              q: 'What is HyDE (Hypothetical Document Embedding)?',
              a: "A query transformation technique where the LLM generates a hypothetical ideal answer to the user's question, then embeds that hypothetical answer to use as the retrieval query. The hypothesis often retrieves better results than the original sparse query because it's semantically closer to the type of document you want to retrieve.",
            },
          ].map((faq, i) => (
            <div key={i} className="border-b border-white/[0.06]">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === i ? null : i)}
                className="w-full flex items-start justify-between gap-3 py-4 text-left"
              >
                <span className="text-[14px] font-medium text-white/80">{faq.q}</span>
                {openFaq === i ? (
                  <ChevronUp className="w-4 h-4 text-white/30 shrink-0 mt-0.5" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-white/30 shrink-0 mt-0.5" />
                )}
              </button>
              {openFaq === i && (
                <p className="pb-4 text-[13px] text-white/50 leading-relaxed">{faq.a}</p>
              )}
            </div>
          ))}
        </div>

        {/* CTA */}
        <div className="mt-14 rounded-2xl border border-[#22ff6e]/20 bg-[#22ff6e]/5 p-8 text-center">
          <BookOpen className="w-8 h-8 text-[#22ff6e] mx-auto mb-4" />
          <h3 className="text-xl font-bold text-white mb-2">Test Your Citation Readiness</h3>
          <p className="text-[14px] text-white/50 max-w-sm mx-auto mb-6">
            Run a free AiVIS.biz audit to see how AI retrieval systems score your content — entity
            clarity, extractability, schema, and trust signals.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              to="/scan"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#22ff6e] text-[#080c0a] font-bold text-[14px] px-7 py-3 transition-all hover:bg-[#1fe060] active:scale-[0.98]"
            >
              Run Free Audit <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/glossary"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 text-white/70 text-[14px] px-7 py-3 transition-all hover:border-white/30 hover:text-white"
            >
              <ExternalLink className="w-3.5 h-3.5" /> AEO Glossary
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
