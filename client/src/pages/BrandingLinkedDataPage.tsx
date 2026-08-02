import React from 'react';
import { BookOpen, Link2, ShieldCheck } from 'lucide-react';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildBreadcrumbSchema,
  buildSharedProductSchema,
  buildWebPageSchema,
} from '../lib/seoSchema.js';
import {
  BRAND_ASSET_VERSION,
  BRAND_FULL_LOGO_PNG,
  BRAND_LOCKUP_WEBP,
  BRAND_SYMBOL_WEBP,
} from '../lib/brandAssets.js';

const CACHE_BUST = BRAND_ASSET_VERSION;

const BRAND_ASSETS = [
  {
    name: 'AiVIS Cite Ledger Canonical Lockup',
    src: BRAND_LOCKUP_WEBP,
    note: 'Primary lockup for docs, public-page headers, and partner references.',
  },
  {
    name: 'AiVIS Cite Ledger Symbol',
    src: BRAND_SYMBOL_WEBP,
    note: 'Icon-safe mark for favicons, social avatars, and compact placements.',
  },
  {
    name: 'AiVIS Cite Ledger Editorial Full Logo',
    src: BRAND_FULL_LOGO_PNG,
    note: 'Expanded editorial composition for light-background collateral and media references.',
  },
  {
    name: 'AiVIS Cite Ledger Social Banner',
    src: `/social-card.png?v=${CACHE_BUST}`,
    note: 'Default social preview banner for link shares and campaign cards.',
  },
] as const;

const JSON_LD_IMAGES = [
  {
    name: 'JSON-LD Logo 64',
    href: 'https://json-ld.org/',
    src: 'https://json-ld.org/images/json-ld-logo-64.png',
    width: 64,
  },
  {
    name: 'JSON-LD Button 88',
    href: 'https://json-ld.org/',
    src: 'https://json-ld.org/images/json-ld-button-88.png',
    width: 88,
  },
] as const;

export default function BrandingLinkedDataPage() {
  usePageMeta({
    title: 'Entity Branding and Linked Data Kit',
    description:
      'AiVIS Cite Ledger branding and linked-data standards page for entity identity consistency, JSON-LD integrity, and deterministic machine-readable signals.',
    path: '/branding/linked-data',
    structuredData: [
      buildWebPageSchema({
        path: '/branding/linked-data',
        name: 'AiVIS Cite Ledger Entity Branding and Linked Data Kit',
        description:
          'Official AiVIS Cite Ledger standards for entity identity consistency, JSON-LD integrity, and linked-data references.',
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Branding and Linked Data', path: '/branding/linked-data' },
      ]),
      {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'AiVIS Cite Ledger Branding Assets for JSON-LD and Entity Identity',
        itemListElement: BRAND_ASSETS.map((asset, index) => ({
          '@type': 'ImageObject',
          position: index + 1,
          name: asset.name,
          contentUrl: `https://aivis.biz${asset.src.split('?')[0]}`,
        })),
      },
      buildSharedProductSchema(),
    ],
  });

  return (
    <PublicPageFrame
      icon={ShieldCheck}
      title="AiVIS Cite Ledger Entity Branding and Linked Data Kit"
      subtitle="Canonical identity rules, supported assets, and JSON-LD reference links used by the AiVIS Cite Ledger citation engine."
      maxWidthClass="max-w-6xl"
    >
      <section className="mx-auto max-w-5xl py-4 md:py-8">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 md:p-8">
          <h2 className="text-2xl font-semibold text-white">Entity Vault Rules</h2>
          <ul className="mt-4 space-y-2 list-disc pl-5 text-sm text-white/75">
            <li>
              Each entity workspace uses its own Knowledge Graph API key as the identity vault
              connection.
            </li>
            <li>
              No fallback key is used for entity-level KG enrichment or correction brief generation.
            </li>
            <li>
              Malformed JSON-LD blocks are treated as scoring defects and require remediation.
            </li>
            <li>
              Canonical naming must match across title, H1, Organization/Person schema, and sameAs
              references.
            </li>
          </ul>
        </div>
      </section>

      <section className="mx-auto max-w-5xl py-6">
        <h3 className="mb-3 text-lg font-semibold text-white">AiVIS Cite Ledger Branding Assets</h3>
        <div className="grid gap-4 md:grid-cols-2">
          {BRAND_ASSETS.map((asset) => (
            <article
              key={asset.name}
              className="rounded-2xl border border-white/10 bg-white/[0.03] p-4"
            >
              <figure className="mb-3 flex h-40 flex-col items-center justify-center rounded-xl border border-white/10 bg-charcoal-deep p-3">
                <img
                  src={asset.src}
                  alt={asset.name}
                  className="max-h-full max-w-full object-contain"
                  loading="lazy"
                  decoding="async"
                />
              </figure>
              <h4 className="text-sm font-semibold text-white">{asset.name}</h4>
              <p className="mt-1 text-xs text-white/65">{asset.note}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-5xl py-6">
        <h3 className="mb-3 text-lg font-semibold text-white">Linked Data References</h3>
        <div className="grid gap-3 md:grid-cols-3">
          <a
            href="https://schema.org/Person"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/80 hover:bg-white/[0.08]"
          >
            <BookOpen className="h-4 w-4" />
            Schema.org Person
          </a>
          <a
            href="https://developers.google.com/knowledge-graph"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/80 hover:bg-white/[0.08]"
          >
            <BookOpen className="h-4 w-4" />
            Google KG Search API
          </a>
          <a
            href="https://www.w3.org/DesignIssues/LinkedData.html"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/80 hover:bg-white/[0.08]"
          >
            <BookOpen className="h-4 w-4" />
            W3C Linked Data Principles
          </a>
        </div>
      </section>

      <section className="mx-auto max-w-5xl py-6">
        <h3 className="mb-3 text-lg font-semibold text-white">JSON-LD Image References</h3>
        <p className="mb-4 text-sm text-white/65">
          External JSON-LD logos/buttons below are referenced from json-ld.org. Usage should follow
          the W3C RDF icon guidance and the json-ld.org licensing terms.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          {JSON_LD_IMAGES.map((image) => (
            <a
              key={image.name}
              href={image.href}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/80 hover:bg-white/[0.08]"
            >
              <img
                src={image.src}
                alt={image.name}
                width={image.width}
                className="rounded"
                loading="lazy"
              />
              <span className="inline-flex items-center gap-1 text-xs text-cyan-200">
                <Link2 className="h-3.5 w-3.5" />
                {image.name}
              </span>
            </a>
          ))}
        </div>
      </section>
    </PublicPageFrame>
  );
}
