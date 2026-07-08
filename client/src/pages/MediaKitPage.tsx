import React from 'react';
import { Download, Palette } from 'lucide-react';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildWebPageSchema, buildSharedProductSchema } from '../lib/seoSchema.js';

const CACHE_BUST = '20260508-logo-v1';

const MEDIA_ASSETS = [
  {
    id: 'primary-symbol',
    label: 'Primary Symbol (High Visibility)',
    usage: 'Favicons, app icon surfaces, social avatars, and low-size placements.',
    preview: `/aivis-symbol.png?v=${CACHE_BUST}`,
    downloads: [
      { label: 'PNG', href: `/aivis-symbol.png?v=${CACHE_BUST}` },
      { label: 'ICO', href: `/favicon.ico?v=${CACHE_BUST}` },
    ],
  },
  {
    id: 'legacy-logo',
    label: 'Legacy Full Logo',
    usage: 'Press stories, partner collateral, and legacy brand continuity placements.',
    preview: `/full-logo.png?v=${CACHE_BUST}`,
    downloads: [{ label: 'PNG', href: `/full-logo.png?v=${CACHE_BUST}` }],
  },
  {
    id: 'contrast-symbol',
    label: 'Contrast Symbol',
    usage: 'Dark themes, icon masks, and high-contrast display contexts.',
    preview: `/contrast-logo-symbol.png?v=${CACHE_BUST}`,
    downloads: [{ label: 'PNG', href: `/contrast-logo-symbol.png?v=${CACHE_BUST}` }],
  },
] as const;

export default function MediaKitPage() {
  usePageMeta({
    title: 'Media Kit | Logos and Brand Assets',
    description:
      'Official AiVIS Cite Ledger media kit with high-visibility icon assets, legacy logo files, and deterministic usage guidance for platform-safe rendering.',
    path: '/media-kit',
    ogTitle: 'AiVIS Cite Ledger Media Kit',
    structuredData: [
      buildWebPageSchema({
        path: '/media-kit',
        name: 'AiVIS Cite Ledger Media Kit',
        description:
          'Official brand logos and icon usage guidance for high-visibility platform rendering.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Media Kit', path: '/media-kit' },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <PublicPageFrame
      icon={Palette}
      title="Media Kit"
      subtitle="Official logos, icon files, and visibility-first usage guidance."
      maxWidthClass="max-w-6xl"
    >
      <section className="mx-auto max-w-5xl py-4 md:py-8">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 md:p-8">
          <h2 className="text-2xl font-semibold text-white">Brand Asset Policy</h2>
          <p className="mt-3 text-sm leading-relaxed text-white/70">
            AiVIS Cite Ledger uses a dual-logo policy to preserve historical recognition while improving icon clarity
            in constrained UI surfaces. Use the primary symbol for icon-sized placements and use the
            legacy full logo for long-form collateral and press references.
          </p>
          <ul className="mt-4 space-y-2 list-disc pl-5 text-sm text-white/70">
            <li>Primary symbol is mandatory for favicon, PWA icons, and small avatar contexts.</li>
            <li>Legacy full logo remains approved for editorial and marketing continuity.</li>
            <li>Do not stretch logos. Preserve clear space and native aspect ratio.</li>
          </ul>
        </div>
      </section>

      <section className="mx-auto max-w-5xl py-8">
        <div className="grid gap-5 md:grid-cols-3">
          {MEDIA_ASSETS.map((asset) => (
            <article
              key={asset.id}
              className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
            >
              <div className="mb-4 flex h-36 items-center justify-center rounded-xl border border-white/10 bg-charcoal-deep p-4">
                <img
                  src={asset.preview}
                  alt={asset.label}
                  className="max-h-full max-w-full object-contain"
                  loading="lazy"
                />
              </div>
              <h3 className="text-base font-semibold text-white">{asset.label}</h3>
              <p className="mt-2 text-sm text-white/65">{asset.usage}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {asset.downloads.map((download) => (
                  <a
                    key={`${asset.id}-${download.label}`}
                    href={download.href}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {download.label}
                  </a>
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>
    </PublicPageFrame>
  );
}

