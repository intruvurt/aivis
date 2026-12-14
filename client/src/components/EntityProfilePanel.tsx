import React, { useState } from 'react';
import { Fingerprint } from 'lucide-react';
import type { SiteEntityProfile } from '@aivis/shared-types';

const KIND_LABEL: Record<string, string> = {
  homepage: 'Homepage title and description',
  structured_data: 'Structured data (JSON-LD)',
  about: 'About page',
  privacy: 'Privacy policy',
  terms: 'Terms of service',
  imprint: 'Imprint / legal notice',
};

const METHOD_LABEL: Record<SiteEntityProfile['method'], string> = {
  llm_grounded: 'Written from the collected pages only',
  deterministic: 'Assembled from extracted facts',
  insufficient_evidence: 'Not enough evidence collected',
};

/**
 * Entity profile: what the site is and how an AI system is likely to perceive
 * it, built only from pages collected during this audit. Every source is
 * listed with its evidence ID and URL so the description can be verified.
 */
export default function EntityProfilePanel({ profile }: { profile: SiteEntityProfile }) {
  const [showSources, setShowSources] = useState(false);
  const facts = profile.facts || { same_as: [] };
  const factRows: Array<[string, string | undefined]> = [
    ['Name', facts.name],
    ['Legal entity', facts.legal_name],
    ['Jurisdiction', facts.jurisdiction],
    ['Location', facts.location],
    ['Founded', facts.founding_date],
    ['Legal docs updated', facts.legal_last_updated],
    ['Linked profiles (sameAs)', facts.same_as?.length ? String(facts.same_as.length) : undefined],
  ];

  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04]">
          <Fingerprint className="h-4 w-4 text-white/60" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold tracking-tight text-white">Entity profile</h2>
          <p className="mt-0.5 text-xs text-white/45">
            What this site is, and how AI is likely to see it, based on its title, description,
            About page and legal documents.
          </p>
        </div>
        <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-white/55">
          {METHOD_LABEL[profile.method]}
        </span>
      </div>

      <p className="text-sm leading-relaxed text-white/80">{profile.summary}</p>

      {factRows.some(([, v]) => v) && (
        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
          {factRows
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} className="flex gap-2">
                <dt className="text-white/45">{k}:</dt>
                <dd className="text-white/75">{v}</dd>
              </div>
            ))}
        </dl>
      )}

      {profile.missing?.length > 0 && (
        <p className="mt-4 text-xs text-amber-300/80">
          Not collected in this audit (the site may still have them):{' '}
          {profile.missing.map((k) => KIND_LABEL[k] || k).join(', ')}.
        </p>
      )}

      {profile.sources?.length > 0 && (
        <div className="mt-5">
          <button
            type="button"
            onClick={() => setShowSources((v) => !v)}
            className="text-xs text-white/55 underline-offset-2 hover:text-white/85 hover:underline"
          >
            {showSources ? 'Hide' : 'Show'} the {profile.sources.length} source
            {profile.sources.length === 1 ? '' : 's'} used
          </button>
          {showSources && (
            <ul className="mt-3 space-y-3">
              {profile.sources.map((s) => (
                <li
                  key={s.evidence_id}
                  className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2 text-white/60">
                    <span className="font-medium text-white/80">
                      {KIND_LABEL[s.kind] || s.kind}
                    </span>
                    <code className="text-white/40">{s.evidence_id}</code>
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="truncate text-sky-300/80 hover:underline"
                    >
                      {s.url}
                    </a>
                  </div>
                  <p className="mt-2 line-clamp-4 whitespace-pre-line text-white/55">{s.excerpt}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
