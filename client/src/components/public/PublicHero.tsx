import type { FC } from 'react';

export type PublicHeroProps = {
  audience: string;
  headline: string;
  outcome: string;
  supportingVisual: {
    type: 'product_mock' | 'benchmark_snapshot' | 'evidence_workflow';
    src?: string;
    alt: string;
    width?: number;
    height?: number;
  };
  cta: {
    label: string;
    href: string;
  };
};

export const PublicHero: FC<PublicHeroProps> = ({
  audience,
  headline,
  outcome,
  supportingVisual,
  cta,
}) => {
  if (!audience?.trim()) throw new Error('PublicHero requires audience.');
  if (!outcome?.trim()) throw new Error('PublicHero requires outcome.');
  if (!supportingVisual?.alt?.trim()) throw new Error('PublicHero requires visual alt text.');
  if (!cta?.label?.trim() || !cta?.href?.trim()) throw new Error('PublicHero requires CTA.');

  return (
    <section className="rounded-2xl border border-white/10 bg-slate-950 p-8 text-slate-100">
      <p className="text-sm uppercase tracking-wide text-cyan-300">For {audience}</p>
      <h1 className="mt-3 text-3xl font-semibold">{headline}</h1>
      <p className="mt-4 text-base text-slate-300">{outcome}</p>
      <div className="mt-6 rounded-xl border border-white/10 bg-slate-900 p-4">
        {supportingVisual.src ? (
          <img
            src={supportingVisual.src}
            alt={supportingVisual.alt}
            width={supportingVisual.width ?? 1200}
            height={supportingVisual.height ?? 675}
            className="h-auto w-full rounded-lg"
          />
        ) : (
          <div className="text-sm text-slate-400">{supportingVisual.alt}</div>
        )}
      </div>
      <a
        href={cta.href}
        className="mt-6 inline-flex rounded-lg bg-cyan-500 px-4 py-2 font-medium text-slate-950"
      >
        {cta.label}
      </a>
    </section>
  );
};
