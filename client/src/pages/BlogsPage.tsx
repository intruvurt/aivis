import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Search, X, Clock, Tag, Folder, Share2 } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  BLOG_ENTRIES,
  getAllTags,
  getAllCategories,
  filterEntries,
  buildBlogPath,
  BlogTag,
  BlogCategory,
  BlogEntry,
} from '../content/blogs.js';
import { trackShareEvent } from '../utils/shareEventTracker.js';
import {
  buildBreadcrumbSchema,
  buildCollectionSchema,
  buildFaqSchema,
  buildItemListSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import PublicPageFrame from '../components/PublicPageFrame.js';

/**
 * Returns the excerpt to display on a blog card.
 *
 * Prefers `entry.excerpt` when it is present and differs from `entry.description`
 * (so cards do not repeat the same text twice). Falls back to `entry.description`
 * only when no distinct excerpt exists. Never fabricates synthetic fallback text
 * and never repeats the title, category, or shared boilerplate.
 */
function getBlogCardExcerpt(entry: BlogEntry): string | undefined {
  const excerpt = entry.excerpt?.trim();
  const description = entry.description?.trim();

  if (excerpt && excerpt !== description) {
    return excerpt;
  }

  return description || undefined;
}

const BLOG_FAQ: Array<{ question: string; answer: string }> = [
  {
    question: 'What is AiVIS Cite Ledger and what does this blog cover?',
    answer:
      'AiVIS Cite Ledger is an AI visibility and citation-readiness platform. This blog covers answer-engine optimization, entity clarity, evidence design, and implementation patterns that improve whether AI systems cite your site.',
  },
  {
    question: 'Who should read this blog?',
    answer:
      'Growth teams, SEO leaders, content strategists, and technical operators who need evidence-backed guidance on improving AI visibility and citation probability.',
  },
  {
    question: 'Does AiVIS Cite Ledger focus on rankings or citations?',
    answer:
      'AiVIS Cite Ledger is citation-first. The methodology focuses on whether AI models can reconstruct your claims accurately and cite your pages, not just where a page ranks in traditional SERPs.',
  },
  {
    question: 'How is this different from a typical SEO blog?',
    answer:
      'Posts are structured around extraction reliability, entity resolution, brand integrity signals, and corrective action paths tied to evidence, instead of generic keyword tactics.',
  },
  {
    question: 'How do I use blog insights in practice?',
    answer:
      'Pick one recommendation pattern, apply it to a target URL, re-audit the same URL, and compare score and citation-state deltas to verify measurable lift.',
  },
];

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export default function BlogsPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<BlogTag[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<BlogCategory[]>([]);
  const [readTimeRange, setReadTimeRange] = useState<{ min: number; max: number }>({
    min: 0,
    max: 20,
  });
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'readtime-asc' | 'readtime-desc'>(
    'newest'
  );

  const allTags = useMemo(() => getAllTags(), []);
  const allCategories = useMemo(() => getAllCategories(), []);

  // Filter entries
  const filteredEntries = useMemo(() => {
    const results = filterEntries({
      tags: selectedTags.length > 0 ? selectedTags : undefined,
      categories: selectedCategories.length > 0 ? selectedCategories : undefined,
      searchQuery: searchQuery || undefined,
      minReadTime: readTimeRange.min,
      maxReadTime: readTimeRange.max,
    });

    // Sort
    switch (sortBy) {
      case 'oldest':
        results.sort(
          (a, b) => new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
        );
        break;
      case 'readtime-asc':
        results.sort((a, b) => a.readMinutes - b.readMinutes);
        break;
      case 'readtime-desc':
        results.sort((a, b) => b.readMinutes - a.readMinutes);
        break;
      case 'newest':
      default:
        results.sort(
          (a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
        );
        break;
    }

    return results;
  }, [selectedTags, selectedCategories, searchQuery, readTimeRange, sortBy]);

  const featuredPosts = useMemo(
    () => BLOG_ENTRIES.filter((entry) => entry.featured).slice(0, 3),
    []
  );

  const retrievalBattlefieldPosts = useMemo(() => {
    const launchSlugs = new Set([
      'best-generative-engine-optimization-tools-2026-evidence-matrix',
      'how-to-run-a-geo-audit-checklist-citation-first',
      'geo-vs-aeo-vs-seo-which-layer-controls-citations',
    ]);
    return BLOG_ENTRIES.filter((entry) => launchSlugs.has(entry.slug));
  }, []);

  const categoryLabels: Record<BlogCategory, string> = {
    aeo: 'Answer Engine Optimization',
    seo: 'Traditional SEO',
    geo: 'Geo-Targeting',
    eeat: 'E-E-A-T & Authority',
    technology: 'AI Technology',
    strategy: 'Strategy & Growth',
    'case-study': 'Case Studies',
    implementation: 'Implementation',
    'ai-search': 'AI Search',
    'visibility-systems': 'Visibility Systems',
    'founder-notes': 'Founder Notes',
    infrastructure: 'Infrastructure',
    security: 'Security',
    'market-analysis': 'Market Analysis',
    comparison: 'Comparisons',
    playbook: 'Playbooks',
    methodology: 'Methodology',
  };

  const categoryIcons: Record<BlogCategory, string> = {
    aeo: '🎯',
    seo: '📊',
    geo: '📍',
    eeat: '⭐',
    technology: '⚙️',
    strategy: '🧠',
    'case-study': '📈',
    implementation: '🚀',
    'ai-search': '🤖',
    'visibility-systems': '👁',
    'founder-notes': '✏️',
    infrastructure: '🏗',
    security: '🔒',
    'market-analysis': '📉',
    comparison: '⚖️',
    playbook: '📋',
    methodology: '🔬',
  };

  const toggleTag = (tag: BlogTag) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const toggleCategory = (cat: BlogCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const clearAllFilters = () => {
    setSearchQuery('');
    setSelectedTags([]);
    setSelectedCategories([]);
    setReadTimeRange({ min: 0, max: 20 });
    setSortBy('newest');
  };

  const hasActiveFilters =
    searchQuery || selectedTags.length > 0 || selectedCategories.length > 0 || sortBy !== 'newest';

  const getCanonicalBlogPath = (entry: (typeof BLOG_ENTRIES)[number]) =>
    buildBlogPath(entry.category, entry.slug);

  const handleSharePost = async (path: string, title: string, description: string) => {
    const canonicalUrl = `https://aivis.biz${path}`;
    const slug = path.split('/').filter(Boolean).pop() || '';

    if (navigator.share) {
      try {
        await navigator.share({ title, text: description, url: canonicalUrl });
        void trackShareEvent({
          context: 'blog',
          eventType: 'share_native',
          platform: 'native',
          canonicalUrl,
          shareUrl: canonicalUrl,
          slug,
          hookText: description,
          badgeLabel: 'Blog Library',
          metadata: { source: 'blog_index_card' },
        });
        return;
      } catch {
        // user cancelled or browser blocked share sheet
      }
    }

    const copied = await copyText(`${title}\n${canonicalUrl}`);
    if (!copied) {
      window.prompt('Copy blog URL:', canonicalUrl);
      return;
    }

    void trackShareEvent({
      context: 'blog',
      eventType: 'share_copied',
      platform: 'clipboard',
      canonicalUrl,
      shareUrl: canonicalUrl,
      slug,
      hookText: description,
      badgeLabel: 'Blog Library',
      metadata: { source: 'blog_index_card' },
    });
  };

  usePageMeta({
    title: 'AI Visibility Blog | Citation & AEO Insights',
    description:
      'AiVIS Cite Ledger blog for AI visibility engineering: citation readiness, entity clarity, extractability, and evidence-backed implementation playbooks.',
    path: '/blog',
    ogTitle: 'AiVIS Cite Ledger Blog: AI Citation & Visibility Insights',
    structuredData: [
      buildCollectionSchema(
        'AiVIS Cite Ledger Blogs',
        'Evidence-first blog on AI visibility, Answer Engine Optimization, citation readiness, and visionary content strategy.',
        '/blog'
      ),
      buildItemListSchema(
        filteredEntries.map((entry) => ({ name: entry.title, path: getCanonicalBlogPath(entry) }))
      ),
      buildFaqSchema(BLOG_FAQ, { path: '/blog' }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Blogs', path: '/blog' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <PublicPageFrame
      icon={BookOpen}
      title="AiVIS Cite Ledger Insights"
      subtitle="Evidence-first blog on AI visibility, extractability, and citations."
      maxWidthClass="max-w-6xl"
      showStandardBlocks={false}
    >
      <main id="blogs-main-content" aria-label="Blogs and insights content">
        {retrievalBattlefieldPosts.length > 0 && (
          <section className="mb-10 rounded-2xl border border-cyan-400/25 bg-cyan-500/5 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-semibold text-cyan-300 uppercase tracking-wider">
                Retrieval Battlefield Series
              </h2>
              <span className="text-[11px] text-white/60">
                Surfaced in UI at /blog and searchable in global search
              </span>
            </div>
            <p className="text-sm text-white/75 mb-4 max-w-[80ch]">
              New launch cluster for GEO/AEO operators: comparison pages, citation-first audit
              guides, and layer-model explainers designed as citation anchors instead of generic SEO
              listicles.
            </p>
            <div className="grid md:grid-cols-3 gap-3">
              {retrievalBattlefieldPosts.map((entry) => (
                <Link
                  key={entry.slug}
                  to={getCanonicalBlogPath(entry)}
                  className="rounded-xl border border-white/12 bg-charcoal-light/40 p-4 hover:border-cyan-300/50 transition-colors"
                >
                  <div className="text-[11px] text-cyan-200/80 uppercase tracking-[0.08em] mb-2">
                    {entry.category}
                  </div>
                  <h3 className="text-sm font-semibold text-white mb-2 line-clamp-2">
                    {entry.title}
                  </h3>
                  <p className="text-xs text-white/70 line-clamp-3">{entry.description}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Featured carousel */}
        {featuredPosts.length > 0 && !hasActiveFilters && (
          <section className="mb-12">
            <h2 className="text-sm font-semibold text-orange-400 uppercase tracking-wider mb-4">
              Featured
            </h2>
            <div className="grid md:grid-cols-3 gap-4">
              {featuredPosts.map((entry) => (
                <Link
                  key={entry.slug}
                  to={getCanonicalBlogPath(entry)}
                  className="group rounded-2xl border border-white/10 bg-gradient-to-br from-charcoal to-charcoal-deep p-5 hover:border-orange-400/50 transition-all"
                >
                  <div className="flex items-center justify-between mb-3 text-xs text-white/60">
                    <span className="flex items-center gap-1">
                      <Folder className="h-3 w-3" />
                      {categoryLabels[entry.category]}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {entry.readMinutes} min
                    </span>
                  </div>
                  <h3 className="text-lg font-semibold text-orange-300 group-hover:text-orange-200 mb-2 line-clamp-3">
                    {entry.title}
                  </h3>
                  <p className="text-sm text-white/70 mb-3 line-clamp-4">{entry.description}</p>
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {entry.tags.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex text-xs px-2 py-1 rounded bg-orange-900/30 text-orange-300 border border-orange-900/50"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  <p className="text-xs text-white/50">{entry.publishedAt}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Search and filters */}
        <section className="mb-10 space-y-4">
          <div className="rounded-2xl border border-white/10 bg-charcoal p-5">
            <h2 className="text-sm font-semibold text-orange-300 uppercase tracking-wider mb-2">
              AiVIS Cite Ledger Editorial Focus
            </h2>
            <p className="text-sm text-white/75 leading-6">
              AiVIS Cite Ledger publishes evidence-first guidance on one question: whether AI
              engines will cite your content or skip it. Each post is built to support
              implementation, audit replay, and measurable citation-state improvement.
            </p>
            <p className="mt-3 text-sm text-white/65 leading-6" id="blog-index-start-here">
              New to the platform: start with one post, use the built-in share action to send the
              canonical link to your team, then validate the claim path in your own audit workflow.
            </p>
          </div>

          <h2 className="text-sm font-semibold text-white/80 uppercase tracking-wider">
            Search & Filter
          </h2>

          {/* Search bar */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
            <input
              type="text"
              placeholder="Search posts by title, topic, or keywords..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-white/10 bg-charcoal text-white placeholder-white/40 focus:border-orange-400/50 focus:outline-none transition-colors"
            />
          </div>

          {/* Category buttons */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-white/60">Category</label>
            <div className="flex flex-wrap gap-2">
              {allCategories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => toggleCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all border ${
                    selectedCategories.includes(cat)
                      ? 'bg-orange-500/20 border-orange-400/60 text-orange-300'
                      : 'border-white/10 bg-white/5 text-white/70 hover:border-white/20'
                  }`}
                >
                  {categoryIcons[cat]} {categoryLabels[cat]}
                </button>
              ))}
            </div>
          </div>

          {/* Tag cloud */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-white/60 flex items-center gap-1">
              <Tag className="h-3 w-3" />
              Topics
            </label>
            <div className="flex flex-wrap gap-2">
              {allTags.map((tag) => (
                <button
                  key={tag}
                  onClick={() => toggleTag(tag)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-all border ${
                    selectedTags.includes(tag)
                      ? 'bg-blue-900/30 border-blue-400/60 text-blue-300'
                      : 'border-white/10 bg-white/5 text-white/70 hover:border-white/20'
                  }`}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {/* Reading time slider */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-white/60 flex items-center gap-1">
              <Clock className="h-3 w-3" />
              Reading time: {readTimeRange.min}-{readTimeRange.max} minutes
            </label>
            <div className="flex gap-3 items-center">
              <input
                type="range"
                min="0"
                max="20"
                value={readTimeRange.min}
                onChange={(e) =>
                  setReadTimeRange((prev) => ({
                    ...prev,
                    min: Math.min(parseInt(e.target.value), prev.max),
                  }))
                }
                className="flex-1 h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-orange-400"
              />
              <input
                type="range"
                min="0"
                max="20"
                value={readTimeRange.max}
                onChange={(e) =>
                  setReadTimeRange((prev) => ({
                    ...prev,
                    max: Math.max(parseInt(e.target.value), prev.min),
                  }))
                }
                className="flex-1 h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-orange-400"
              />
            </div>
          </div>

          {/* Sort and clear */}
          <div className="flex items-center justify-between pt-2">
            <div className="flex gap-2 items-center">
              <label className="text-xs font-semibold text-white/60">Sort:</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="px-3 py-1.5 rounded-lg border border-white/10 bg-charcoal text-sm text-white focus:border-orange-400/50 focus:outline-none"
              >
                <option value="newest">Newest</option>
                <option value="oldest">Oldest</option>
                <option value="readtime-asc">Shortest read</option>
                <option value="readtime-desc">Longest read</option>
              </select>
            </div>
            {hasActiveFilters && (
              <button
                onClick={clearAllFilters}
                className="flex items-center gap-1 text-xs px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 text-white/80 transition-colors"
              >
                <X className="h-3.5 w-3.5" />
                Clear filters
              </button>
            )}
          </div>
        </section>

        {/* Results count */}
        <div className="mb-6 text-sm text-white/60">
          {filteredEntries.length === 0 ? (
            <p>No posts match your filters. Try adjusting your search.</p>
          ) : (
            <p>
              {filteredEntries.length} post{filteredEntries.length !== 1 ? 's' : ''} found
            </p>
          )}
        </div>

        <section className="mb-10 rounded-2xl border border-white/10 bg-charcoal p-5">
          <h2 className="text-sm font-semibold text-orange-300 uppercase tracking-wider mb-3">
            Blog FAQ
          </h2>
          <div className="space-y-3">
            {BLOG_FAQ.map((item) => (
              <details
                key={item.question}
                className="group rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3"
              >
                <summary className="cursor-pointer list-none text-sm font-medium text-white/85 group-open:text-orange-200">
                  {item.question}
                </summary>
                <p className="mt-2 text-sm text-white/70 leading-6">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Blog grid */}
        {filteredEntries.length > 0 && (
          <section className="grid md:grid-cols-2 gap-5">
            {filteredEntries.map((entry) => (
              <article
                key={entry.slug}
                className="rounded-2xl border border-white/10 hover:border-orange-400/30 bg-charcoal p-6 transition-all hover:shadow-lg hover:shadow-orange-900/20"
              >
                <div className="flex items-center justify-between mb-3 text-xs text-white/60 gap-2">
                  <span className="flex items-center gap-1">
                    <Folder className="h-3 w-3" />
                    {categoryLabels[entry.category]}
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    <Clock className="h-3 w-3" />
                    {entry.readMinutes} min
                  </span>
                </div>
                <h2 className="text-lg font-semibold text-transparent bg-clip-text bg-gradient-to-r from-blue-300 to-indigo-400 mb-2 line-clamp-2">
                  {entry.title}
                </h2>
                {getBlogCardExcerpt(entry) && (
                  <p className="text-sm text-white/75 mb-4 leading-relaxed line-clamp-5">
                    {getBlogCardExcerpt(entry)}
                  </p>
                )}

                {/* Tags */}
                {entry.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-4">
                    {entry.tags.map((tag) => (
                      <span
                        key={tag}
                        onClick={() => !selectedTags.includes(tag) && toggleTag(tag)}
                        className="inline-flex text-xs px-2 py-0.5 rounded bg-white/10 text-white/70 hover:bg-white/20 cursor-pointer transition-colors border border-white/10"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <span className="text-xs text-white/50">{entry.publishedAt}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleSharePost(getCanonicalBlogPath(entry), entry.title, entry.description)
                      }
                      title="Share this blog post using canonical URL"
                      className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1.5 text-xs font-semibold text-white/80 transition hover:border-white/35 hover:bg-white/5"
                    >
                      <Share2 className="h-3.5 w-3.5" /> Share
                    </button>
                    <Link
                      to={getCanonicalBlogPath(entry)}
                      className="inline-flex items-center px-3 py-1.5 text-sm font-semibold text-white/85 hover:text-white rounded-lg hover:bg-white/5 transition"
                    >
                      Read →
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </section>
        )}
      </main>
    </PublicPageFrame>
  );
}
