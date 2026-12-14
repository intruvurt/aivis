import type { PropsWithChildren } from 'react';

export function WhyThisMatters({ children }: PropsWithChildren) {
  return (
    <aside className="rounded-xl border border-cyan-400/40 bg-cyan-400/5 p-4">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-cyan-300">
        Why this matters
      </h3>
      <div className="mt-2 text-sm text-slate-200">{children}</div>
    </aside>
  );
}
