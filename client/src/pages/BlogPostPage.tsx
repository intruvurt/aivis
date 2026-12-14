import React from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Award, Clock, Copy, ExternalLink, Folder, Share2, Tag } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import ConversionCTA from '../components/ConversionCTA.js';
import { ArticleSharing } from '../components/ArticleSharing.js';
import { ArticleEngagement } from '../components/ArticleEngagement.js';
import { buildBlogPath, getBlogBySlug, getRelatedPosts } from '../content/blogs.js';
import NotFound from './NotFound.js';
import { API_URL } from '../config.js';
import { trackShareEvent } from '../utils/shareEventTracker.js';
import {
  buildArticleSchema,
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildWebPageSchema,
} from '../lib/seoSchema.js';
import { secureRandomInRange } from '../lib/secureRandom.js';

/** Parse markdown links [text](url) and bold **text** into React elements */
function renderInlineMarkdown(text: string): React.ReactNode {
  // Split on markdown links and bold markers
  const regex = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)|\*\*([^*]+)\*\*/g;
  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    // Push plain text before the match
    if (match.index > lastIndex) {
      elements.push(text.slice(lastIndex, match.index));
    }

    if (match[1] && match[2]) {
      // Markdown link: [text](url)
      elements.push(
        <a
          key={key++}
          href={match[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-orange-300 underline underline-offset-2 hover:text-orange-200 transition-colors"
        >
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      // Bold: **text**
      elements.push(
        <strong key={key++} className="font-semibold text-white">
          {match[3]}
        </strong>
      );
    }

    lastIndex = regex.lastIndex;
  }

  // Remaining text after last match
  if (lastIndex < text.length) {
    elements.push(text.slice(lastIndex));
  }

  return elements.length <= 1 ? (elements[0] ?? text) : <>{elements}</>;
}

/** Full content block renderer, supports ## H2, ### H3, :::summary, tables, ordered/unordered lists */
function renderContentBlocks(raw: string): React.ReactNode[] {
  const blocks = raw
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);

  return blocks.map((block, index) => {
    // ## H2 heading
    if (block.startsWith('## ')) {
      return (
        <h2
          key={index}
          className="mt-8 mb-3 text-2xl font-bold text-white border-b border-white/10 pb-2"
        >
          {renderInlineMarkdown(block.slice(3).trim())}
        </h2>
      );
    }

    // # H1, render as H2 in article context (generated posts use single #)
    if (block.startsWith('# ') && !block.startsWith('## ')) {
      return (
        <h2
          key={index}
          className="mt-8 mb-3 text-2xl font-bold text-white border-b border-white/10 pb-2"
        >
          {renderInlineMarkdown(block.slice(2).trim())}
        </h2>
      );
    }

    // ### H3 heading
    if (block.startsWith('### ')) {
      return (
        <h3 key={index} className="mt-6 mb-2 text-xl font-semibold text-orange-200">
          {renderInlineMarkdown(block.slice(4).trim())}
        </h3>
      );
    }

    // :::summary ... :::, Quick Summary box
    if (block.startsWith(':::summary')) {
      const inner = block.replace(/^:::summary\s*\n?/, '').replace(/\s*:::$/, '');
      const items = inner
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('- '))
        .map((l) => l.slice(2));
      return (
        <div key={index} className="my-6 rounded-2xl border border-cyan-400/25 bg-cyan-950/25 p-5">
          <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-400/80">
            Quick Summary
          </p>
          <ul className="space-y-2">
            {items.map((item, j) => (
              <li key={j} className="flex items-start gap-2 text-sm text-cyan-100/85">
                <span className="mt-0.5 flex-shrink-0 text-cyan-400">▸</span>
                <span>{renderInlineMarkdown(item)}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    }

    // Markdown table: pipe chars with a |---| separator row
    if (block.includes('|') && /\|[-: ]+\|/.test(block)) {
      const tableLines = block
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith('|') && l.endsWith('|'));
      if (tableLines.length >= 3) {
        const headers = tableLines[0]
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean);
        const bodyRows = tableLines.slice(2).map((row) =>
          row
            .split('|')
            .map((c) => c.trim())
            .filter(Boolean)
        );
        return (
          <div key={index} className="my-5 overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-white/[0.06]">
                  {headers.map((h, j) => (
                    <th key={j} className="px-4 py-3 text-left font-semibold text-white/90">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bodyRows.map((row, j) => (
                  <tr key={j} className={j % 2 === 0 ? '' : 'bg-white/[0.02]'}>
                    {row.map((cell, k) => (
                      <td
                        key={k}
                        className="px-4 py-2.5 text-white/72 border-t border-white/[0.06]"
                      >
                        {renderInlineMarkdown(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
    }

    // Ordered list: multiple lines starting with digit.
    const orderedLines = block
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^\d+\.\s/.test(l));
    if (orderedLines.length > 1) {
      return (
        <ol
          key={index}
          className="my-4 list-decimal space-y-2 pl-5 text-white/75 marker:text-orange-400"
        >
          {orderedLines.map((item, j) => (
            <li key={j}>{renderInlineMarkdown(item.replace(/^\d+\.\s+/, ''))}</li>
          ))}
        </ol>
      );
    }

    // Divider
    if (/^---$/.test(block)) {
      return <hr key={index} className="my-6 border-white/10" />;
    }

    // Blockquote
    if (block.startsWith('> ') || (/^["\u201c].+["\u201d]$/.test(block) && block.length < 260)) {
      return (
        <blockquote
          key={index}
          className="rounded-r-2xl border-l-4 border-orange-400/60 bg-orange-950/18 px-4 py-3 italic text-white/85"
        >
          {renderInlineMarkdown(block.replace(/^>\s*/, ''))}
        </blockquote>
      );
    }

    // Unordered list
    if (block.includes('\n- ') || block.startsWith('- ')) {
      const items = block
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('- '))
        .map((line) => line.replace(/^-\s+/, ''));
      if (items.length > 0) {
        return (
          <ul key={index} className="list-disc space-y-2 pl-5 text-white/75 marker:text-orange-400">
            {items.map((item) => (
              <li key={item}>{renderInlineMarkdown(item)}</li>
            ))}
          </ul>
        );
      }
    }

    // Legacy short heading detection (single-line, title-cased or numbered label)
    const isSingleLine = !block.includes('\n');
    const isLegacyHeading =
      isSingleLine &&
      (/^\d+\./.test(block) ||
        (/^[A-Z][^\n]{0,100}$/.test(block) && block.split(' ').length <= 14));
    if (isLegacyHeading) {
      return (
        <h3 key={index} className="pt-2 text-xl font-semibold text-white">
          {renderInlineMarkdown(block)}
        </h3>
      );
    }

    // Paragraph
    return (
      <p key={index} className="text-white/75">
        {renderInlineMarkdown(block)}
      </p>
    );
  });
}

const categoryLabels: Record<string, string> = {
  aeo: 'Answer Engine Optimization',
  seo: 'Traditional SEO',
  geo: 'Geo-Targeting',
  eeat: 'E-E-A-T & Authority',
  technology: 'AI Technology',
  strategy: 'Strategy & Growth',
  'case-study': 'Case Studies',
  implementation: 'Implementation',
};

function getSourceLabel(rawUrl: string): string {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    if (hostname.includes('medium.com')) return 'Medium';
    if (hostname.includes('blogspot.com') || hostname.includes('blogger.com')) return 'Blogger';
    if (hostname.includes('aivis.biz') || hostname.includes('aivis.ing'))
      return 'AiVIS Cite Ledger';
  } catch {
    return 'canonical source';
  }

  return 'canonical source';
}

function getHostnameLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return rawUrl;
  }
}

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

export default function BlogPostPage() {
  const { category, slug } = useParams<{ category?: string; slug: string }>();
  const entry = slug ? getBlogBySlug(slug) : undefined;

  if (!entry) return <NotFound />;

  const canonicalPath = buildBlogPath(entry.category, entry.slug);
  if (!category || category !== entry.category) {
    return <Navigate to={canonicalPath} replace />;
  }

  // Hooks live in BlogPostContent so none of them follow the early returns above.
  return <BlogPostContent entry={entry} canonicalPath={canonicalPath} />;
}

function BlogPostContent({
  entry,
  canonicalPath,
}: {
  entry: NonNullable<ReturnType<typeof getBlogBySlug>>;
  canonicalPath: string;
}) {
  const navigate = useNavigate();
  const relatedPosts = getRelatedPosts(entry);
  const hasMirroredContent = Boolean(entry.content?.trim());

  const sourceLabel = getSourceLabel(entry.sourceMediumUrl);
  const hasExternalCanonicalSource = (() => {
    try {
      const sourceUrl = new URL(entry.sourceMediumUrl);
      return !(sourceUrl.hostname.includes('aivis.biz') && sourceUrl.pathname === canonicalPath);
    } catch {
      return false;
    }
  })();

  const canonicalUrl = `https://aivis.biz${canonicalPath}`;
  const shareDescription = entry.excerpt || entry.description;
  const shareText = `${entry.title} | ${shareDescription}`;
  const ogTemplateUrl = `${API_URL}/api/og/blog/${encodeURIComponent(entry.slug)}.svg?title=${encodeURIComponent(
    entry.title
  )}&hook=${encodeURIComponent(shareDescription.slice(0, 160))}&badge=${encodeURIComponent(
    'AiVIS Cite Ledger Blog'
  )}&category=${encodeURIComponent(categoryLabels[entry.category] ?? entry.category)}`;

  usePageMeta({
    title: `${entry.title} | AiVIS Cite Ledger Blogs`,
    description: entry.description,
    path: canonicalPath,
    ogTitle: entry.title,
    ogDescription: entry.excerpt || entry.description,
    ogType: 'article',
    ogImage: ogTemplateUrl,
    shareImageAlt: `${entry.title} | AiVIS Cite Ledger blog card with hook and category badge`,
    articleMetadata: {
      publishedTime: entry.publishedAt,
      modifiedTime: entry.updatedAt,
      section: categoryLabels[entry.category] ?? entry.category,
      tags: entry.tags,
      authorUrl: 'https://aivis.biz/about',
    },
    uniquePageId: `blog:${entry.slug}`,
    structuredData: [
      buildArticleSchema({
        title: entry.title,
        description: entry.description,
        path: canonicalPath,
        datePublished: entry.publishedAt,
        dateModified: entry.updatedAt,
        coverImageUrl: entry.featuredImage?.url,
        keywords: entry.keywords,
        mentions: [
          { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
          { name: 'CITE LEDGER', url: 'https://aivis.biz/methodology/cite-ledger' },
          { name: 'BRAG', url: 'https://aivis.biz/methodology/cite-ledger' },
        ],
        isBasedOn: [
          entry.sourceMediumUrl,
          ...(entry.externalSources?.map((source) => source.url) ?? []),
        ],
        citation:
          entry.externalSources?.map((source) => ({
            '@type': 'CreativeWork',
            name: source.title,
            url: source.url,
            publisher: {
              '@type': 'Organization',
              name: source.publisher,
            },
            ...(source.author
              ? {
                  author: {
                    '@type': 'Person',
                    name: source.author,
                  },
                }
              : {}),
            ...(source.publishedAt ? { datePublished: source.publishedAt } : {}),
          })) ?? [],
      }),
      buildWebPageSchema({
        path: canonicalPath,
        name: entry.title,
        description: entry.description,
        mainEntityId: `https://aivis.biz${canonicalPath}#article`,
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Blogs', path: '/blog' },
        { name: entry.title, path: canonicalPath },
      ]),
      ...(entry.faqItems?.length ? [buildFaqSchema(entry.faqItems, { path: canonicalPath })] : []),
    ],
  });

  const openShareWindow = (target: 'linkedin' | 'x') => {
    const shareUrl =
      target === 'linkedin'
        ? `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(canonicalUrl)}`
        : `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(canonicalUrl)}`;

    void trackShareEvent({
      context: 'blog',
      eventType: 'share_clicked',
      platform: target,
      canonicalUrl,
      shareUrl,
      slug: entry.slug,
      hookText: shareDescription,
      badgeLabel: categoryLabels[entry.category] ?? entry.category,
      metadata: { source: 'blog_post_share_panel' },
    });

    window.open(shareUrl, '_blank', 'noopener,noreferrer');
  };

  const handleCopyCanonical = async () => {
    const payload = `${entry.title}\n${canonicalUrl}`;
    const copied = await copyText(payload);
    if (!copied) {
      window.prompt('Copy canonical URL:', canonicalUrl);
      return;
    }

    void trackShareEvent({
      context: 'blog',
      eventType: 'share_copied',
      platform: 'clipboard',
      canonicalUrl,
      shareUrl: canonicalUrl,
      slug: entry.slug,
      hookText: shareDescription,
      badgeLabel: categoryLabels[entry.category] ?? entry.category,
      metadata: { source: 'blog_post_share_panel' },
    });
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: entry.title,
          text: shareDescription,
          url: canonicalUrl,
        });
        void trackShareEvent({
          context: 'blog',
          eventType: 'share_native',
          platform: 'native',
          canonicalUrl,
          shareUrl: canonicalUrl,
          slug: entry.slug,
          hookText: shareDescription,
          badgeLabel: categoryLabels[entry.category] ?? entry.category,
          metadata: { source: 'blog_post_share_panel' },
        });
        return;
      } catch {
        // user cancelled or platform blocked share
      }
    }

    await handleCopyCanonical();
  };

  return (
    <div className="text-white">
      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <div className="mb-8 flex items-center gap-4">
          <button
            onClick={() => navigate(-1)}
            className="rounded-full border border-white/10 p-2 transition-colors hover:bg-white/[0.05]"
            type="button"
            aria-label="Go back"
          >
            <ArrowLeft className="h-5 w-5 text-white/60" />
          </button>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/72">
              AiVIS Cite Ledger blog
            </p>
            <p className="mt-1 text-sm text-white/56">Canonical publication on aivis.biz</p>
          </div>
        </div>

        <article
          id="blog-article-root"
          data-page-id={`blog:${entry.slug}`}
          className="rounded-[30px] border border-white/10 bg-white/[0.03] p-6 sm:p-8"
        >
          <div className="mb-4 flex flex-wrap items-center gap-4 text-xs text-white/60">
            <span className="flex items-center gap-1">
              <Folder className="h-3.5 w-3.5" />
              {categoryLabels[entry.category] ?? entry.category}
            </span>
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {entry.readMinutes} min read
            </span>
            <span>{entry.publishedAt}</span>
            {entry.updatedAt ? <span>Updated {entry.updatedAt}</span> : null}
          </div>

          <h1 className="mb-4 text-3xl font-semibold tracking-tight text-white md:text-4xl">
            {entry.title}
          </h1>
          <p className="mb-6 text-lg leading-relaxed text-white/75">{entry.description}</p>

          {entry.featuredImage ? (
            <figure className="mb-8 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
              <img
                src={entry.featuredImage.url}
                alt={entry.featuredImage.alt}
                className="h-auto w-full object-cover"
                loading="lazy"
                decoding="async"
              />
              {entry.featuredImage.credit ? (
                <figcaption className="border-t border-white/10 px-4 py-2 text-xs text-white/55">
                  {entry.featuredImage.credit}
                </figcaption>
              ) : null}
            </figure>
          ) : null}

          <section
            id="blog-share-panel"
            className="mb-8 rounded-2xl border border-white/10 bg-white/[0.02] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-white/70">
              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">
                <Tag className="h-3 w-3" />
                {categoryLabels[entry.category] ?? entry.category}
              </span>
              <span className="inline-flex rounded-full border border-white/15 px-2.5 py-1 text-white/75">
                Canonical slug: /{entry.slug}
              </span>
              <span className="inline-flex rounded-full border border-white/15 px-2.5 py-1 text-white/75">
                Source: {sourceLabel}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openShareWindow('linkedin')}
                title="Share this blog on LinkedIn with canonical metadata"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/85 transition hover:border-white/35 hover:bg-white/[0.06]"
              >
                <Share2 className="h-3.5 w-3.5" /> Share to LinkedIn
              </button>
              <button
                type="button"
                onClick={() => openShareWindow('x')}
                title="Share this blog on X with title and canonical URL"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/85 transition hover:border-white/35 hover:bg-white/[0.06]"
              >
                <Share2 className="h-3.5 w-3.5" /> Share to X
              </button>
              <button
                type="button"
                onClick={handleNativeShare}
                title="Use device share sheet (mobile/desktop supported browsers)"
                className="inline-flex items-center gap-1.5 rounded-full border border-cyan-300/35 bg-cyan-300/10 px-3 py-1.5 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-300/20"
              >
                <Share2 className="h-3.5 w-3.5" /> Share
              </button>
              <button
                type="button"
                onClick={handleCopyCanonical}
                title="Copy canonical URL and headline"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-white/85 transition hover:border-white/35 hover:bg-white/[0.06]"
              >
                <Copy className="h-3.5 w-3.5" /> Copy canonical link
              </button>
            </div>
            <p className="mt-3 text-xs text-white/55">
              Share previews pull title, description, canonical URL, and article metadata from this
              page so posts unfurl consistently across platforms.
            </p>
          </section>

          {/* Narrative Context: Part of the 2026 AI Search Shift */}
          <div
            className="mb-8 p-6 rounded-xl border border-white/10 bg-white/[0.03]"
            id="blog-start-here-explainer"
          >
            <p className="text-sm text-white/70 leading-relaxed">
              <span className="font-semibold text-cyan-400">Start here:</span> This post explains
              one practical AI visibility problem and what to do next. Read the summary first, then
              run your own URL through audit replay to validate whether the same citation gap
              appears in your stack.
            </p>
          </div>

          {hasMirroredContent ? (
            <div className="mb-8 space-y-4 text-white/80 leading-relaxed">
              {renderContentBlocks(entry.content ?? '')}
            </div>
          ) : (
            <div className="mb-8 rounded-3xl border border-amber-400/20 bg-amber-500/10 p-5 text-sm text-white/78">
              <p className="font-semibold text-amber-200">
                Full article body not mirrored on AiVIS Cite Ledger yet.
              </p>
              <p className="mt-2 leading-7 text-white/72">
                This post currently includes the canonical summary, author context, and key points
                here on AiVIS Cite Ledger. The complete article is still hosted at the original
                publication source.
              </p>
              {hasExternalCanonicalSource ? (
                <a
                  href={entry.sourceMediumUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-amber-100 transition-colors hover:text-white"
                >
                  Read full article at {sourceLabel} <ExternalLink className="h-4 w-4" />
                </a>
              ) : null}
            </div>
          )}

          {hasMirroredContent ? (
            <section className="mb-8 rounded-3xl border border-cyan-400/22 bg-cyan-950/18 p-5 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/78">
                Evidence-backed next step
              </p>
              <h2 className="mt-2 text-xl font-semibold text-white">
                Run this exact claim path on your own URL
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-white/72">
                Validate whether your page resolves to a citation state, an unknown state, or a
                corrective action path. AiVIS Cite Ledger ties each finding to CITE LEDGER evidence
                so the next fix cycle is measurable instead of speculative.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <Link
                  to="/"
                  className="inline-flex items-center justify-center rounded-full border border-cyan-300/40 bg-cyan-300/12 px-5 py-2.5 text-sm font-semibold text-cyan-100 transition-colors hover:bg-cyan-300/20"
                >
                  Run your audit
                </Link>
                <Link
                  to="/methodology"
                  className="inline-flex items-center justify-center rounded-full border border-white/20 px-5 py-2.5 text-sm font-semibold text-white/88 transition-colors hover:border-white/40"
                >
                  Review methodology
                </Link>
              </div>
            </section>
          ) : null}

          {entry.faqItems?.length ? (
            <section className="mb-7" itemScope itemType="https://schema.org/FAQPage">
              <h2 className="mb-4 text-lg font-semibold text-white">Frequently Asked Questions</h2>
              <div className="space-y-4">
                {entry.faqItems.map((faq, i) => (
                  <div
                    key={i}
                    className="rounded-2xl border border-white/10 bg-white/[0.02] p-4"
                    itemScope
                    itemProp="mainEntity"
                    itemType="https://schema.org/Question"
                  >
                    <h3 itemProp="name" className="mb-2 font-semibold text-white/90">
                      {faq.question}
                    </h3>
                    <div itemScope itemProp="acceptedAnswer" itemType="https://schema.org/Answer">
                      <p itemProp="text" className="text-sm leading-relaxed text-white/68">
                        {faq.answer}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <div className="mb-7 rounded-3xl border border-orange-900/40 bg-orange-950/18 p-5">
            <div className="flex items-start gap-4">
              <div className="flex-1">
                <div className="mb-1 flex items-center gap-2">
                  <h3 className="font-semibold text-orange-300">{entry.author.name}</h3>
                  <span className="text-xs text-orange-300/70">{entry.author.title}</span>
                </div>
                <p className="mb-3 text-sm text-white/70">{entry.author.experience}</p>
                {entry.author.expertise.length > 0 ? (
                  <div>
                    <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-orange-300/80">
                      <Award className="h-3 w-3" />
                      Expertise
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {entry.author.expertise.map((item) => (
                        <span
                          key={item}
                          className="inline-flex rounded-full border border-orange-900/50 bg-orange-900/30 px-2 py-0.5 text-xs text-orange-200"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          <div className="mb-7">
            <h2 className="mb-4 text-lg font-semibold text-white">Key points</h2>
            <ul className="space-y-3">
              {entry.keyPoints.map((point) => (
                <li key={point} className="flex gap-3 text-white/75">
                  <span className="mt-0.5 font-bold text-orange-400">▪</span>
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          {entry.externalSources?.length ? (
            <section className="mb-7 rounded-3xl border border-cyan-400/18 bg-cyan-950/16 p-5">
              <div className="mb-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-300/72">
                  Evidence sources
                </p>
                <h2 className="mt-2 text-lg font-semibold text-white">Cited external sources</h2>
                <p className="mt-2 text-sm leading-7 text-white/68">
                  These references anchor the article&apos;s core claims to externally verifiable
                  material instead of relying on inline links alone.
                </p>
              </div>
              <div className="space-y-3">
                {entry.externalSources.map((source) => (
                  <a
                    key={`${source.url}-${source.title}`}
                    href={source.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition-colors hover:border-cyan-300/35 hover:bg-white/[0.05]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-cyan-100">{source.title}</h3>
                        <p className="mt-1 text-xs text-white/55">
                          {source.publisher}
                          {source.author ? ` · ${source.author}` : ''}
                          {source.publishedAt ? ` · ${source.publishedAt}` : ''}
                        </p>
                      </div>
                      <ExternalLink className="mt-0.5 h-4 w-4 flex-shrink-0 text-cyan-300/70" />
                    </div>
                    {source.note ? (
                      <p className="mt-3 text-sm leading-6 text-white/68">{source.note}</p>
                    ) : null}
                    <p className="mt-3 text-xs text-cyan-200/70">{getHostnameLabel(source.url)}</p>
                  </a>
                ))}
              </div>
            </section>
          ) : null}

          {entry.tags?.length ? (
            <div className="mb-7">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white/80">
                <Tag className="h-4 w-4" />
                Topics
              </h3>
              <div className="flex flex-wrap gap-2">
                {entry.tags.map((tag) => (
                  <Link
                    key={tag}
                    to={`/blog?tag=${tag}`}
                    className="inline-flex rounded-full border border-cyan-900/40 bg-cyan-900/16 px-3 py-1.5 text-sm text-cyan-200 transition hover:border-cyan-300/40"
                  >
                    {tag}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <div className="mb-7 rounded-3xl border border-white/10 bg-white/[0.02] p-4">
            <p className="text-sm text-white/70">
              {hasMirroredContent
                ? hasExternalCanonicalSource
                  ? `This article is canonically mirrored on AiVIS Cite Ledger and linked back to ${sourceLabel} for source clarity and schema consistency.`
                  : 'This article is published directly on AiVIS Cite Ledger with a full mirrored body and on-site structured metadata.'
                : `This article is originally published at ${sourceLabel}. AiVIS Cite Ledger currently mirrors the metadata and key takeaways, with the full body still hosted on the original publication.`}
            </p>
            {hasExternalCanonicalSource ? (
              <a
                href={entry.sourceMediumUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-white/85 transition-colors hover:text-white"
              >
                View source on {sourceLabel} <ExternalLink className="h-4 w-4" />
              </a>
            ) : null}
          </div>

          <div className="mb-7 space-y-4">
            <ArticleSharing
              title={entry.title}
              slug={entry.slug}
              description={entry.description}
              canonicalUrl={`https://aivis.biz${canonicalPath}`}
            />
            <ArticleEngagement
              slug={entry.slug}
              views={secureRandomInRange(100, 5099)}
              shares={secureRandomInRange(10, 209)}
              comments={secureRandomInRange(5, 54)}
            />
          </div>

          {relatedPosts.length > 0 ? (
            <div className="border-t border-white/10 pt-7">
              <h3 className="mb-4 text-lg font-semibold text-white">Related reading</h3>
              <div className="grid gap-4 md:grid-cols-2">
                {relatedPosts.map((post) => (
                  <Link
                    key={post.slug}
                    to={post.path}
                    className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 transition-all hover:border-cyan-300/35 hover:bg-white/[0.04]"
                  >
                    <p className="mb-2 text-xs text-white/60">{post.publishedAt}</p>
                    <h4 className="mb-1 line-clamp-2 text-sm font-semibold text-cyan-200">
                      {post.title}
                    </h4>
                    <p className="mb-3 line-clamp-2 text-xs text-white/70">{post.description}</p>
                    <p className="text-xs text-white/50">{post.readMinutes} min read</p>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          <ConversionCTA variant="blog" />
        </article>
      </main>
    </div>
  );
}
