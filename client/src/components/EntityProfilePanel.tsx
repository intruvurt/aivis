import React, { useState } from 'react';
import { Fingerprint, CheckCircle2, XCircle, FileText, AlertTriangle } from 'lucide-react';
import type { SiteEntityProfile } from '@aivis/shared-types';

const KIND_LABEL: Record<string, string> = {
  homepage: 'Homepage title and description',
  structured_data: 'Structured data (JSON-LD)',
  about: 'About page',
  privacy: 'Privacy policy',
  terms: 'Terms of service',
  imprint: 'Imprint / legal notice',
};

type Assessment = NonNullable<SiteEntityProfile['assessment']>;
type Point = Assessment['points'][number];

const RELATION: Record<
  Point['relation'],
  { label: string; cls: string; Icon: typeof CheckCircle2 }
> = {
  supported: {
    label: 'Backed by code/schema',
    cls: 'text-emerald-300/90 border-emerald-400/25',
    Icon: CheckCircle2,
  },
  contradicted: {
    label: 'Contradicted by code/schema',
    cls: 'text-rose-300/90 border-rose-400/25',
    Icon: XCircle,
  },
  page_text_only: {
    label: 'Page text only, no code/schema signal',
    cls: 'text-sky-300/85 border-sky-400/25',
    Icon: FileText,
  },
  code_only: {
    label: 'Code/schema gap the profile does not mention',
    cls: 'text-amber-300/90 border-amber-400/25',
    Icon: AlertTriangle,
  },
};

const RELATION_ORDER: Point['relation'][] = [
  'contradicted',
  'code_only',
  'page_text_only',
  'supported',
];

/**
 * Key points: what the profile (model) says vs what the code and schema show.
 * Quotes are validated server-side as exact text from the profile; check text
 * is written by code from the scrape. Nothing here is model free text.
 */
function ModelVsCodeSummary({ assessment }: { assessment: Assessment }) {
  const checkById = new Map(assessment.checks.map((c) => [c.id, c]));
  const points = [...assessment.points].sort(
    (a, b) => RELATION_ORDER.indexOf(a.relation) - RELATION_ORDER.indexOf(b.relation)
  );
  return (
    <div className="mt-6 border-t border-white/10 pt-5">
      <h3 className="text-sm font-semibold tracking-tight text-white">
        Model view vs code and schema: key points
      </h3>
      <p className="mt-1 text-xs text-white/55">{assessment.headline}</p>
      {assessment.method === 'code_only' && (
        <p className="mt-1 text-[11px] text-white/40">
          The profile could not be matched claim by claim, so only the code and schema findings are
          listed.
        </p>
      )}
      {points.length > 0 && (
        <ul className="mt-4 space-y-3">
          {points.map((p, i) => {
            const r = RELATION[p.relation];
            const checks = p.check_ids.map((id) => checkById.get(id)).filter(Boolean);
            return (
              <li
                key={`${p.relation}-${i}`}
                className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs"
              >
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${r.cls}`}
                >
                  <r.Icon className="h-3 w-3" />
                  {r.label}
                </span>
                {p.profile_quote && (
                  <p className="mt-2 text-white/75">
                    <span className="text-white/45">Profile says: </span>&ldquo;{p.profile_quote}
                    &rdquo;
                  </p>
                )}
                {checks.map((c) => (
                  <p key={c!.id} className="mt-1.5 text-white/65">
                    <span className="text-white/45">{c!.label}: </span>
                    {c!.detail}
                  </p>
                ))}
                {p.relation === 'page_text_only' && (
                  <p className="mt-1.5 text-white/50">
                    No code or schema check covers this statement. It comes from the page text in
                    the sources below.
                  </p>
                )}
                {p.evidence_ids.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-white/35">
                    Evidence:{' '}
                    {p.evidence_ids.map((id) => (
                      <code key={id} className="mr-1.5">
                        {id}
                      </code>
                    ))}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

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

      {profile.assessment && <ModelVsCodeSummary assessment={profile.assessment} />}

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
