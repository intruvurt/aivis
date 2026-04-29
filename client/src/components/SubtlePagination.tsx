import React from 'react';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type SubtlePaginationProps = {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  className?: string;
};

function buildVisiblePages(page: number, totalPages: number): number[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set<number>([1, totalPages, page - 1, page, page + 1]);
  return Array.from(pages)
    .filter((candidate) => candidate >= 1 && candidate <= totalPages)
    .sort((left, right) => left - right);
}

export default function SubtlePagination({
  page,
  totalPages,
  onPageChange,
  itemLabel = 'items',
  className = '',
}: SubtlePaginationProps) {
  if (totalPages <= 1) return null;

  const visiblePages = buildVisiblePages(page, totalPages);

  return (
    <motion.nav
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
      aria-label={`${itemLabel} pagination`}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 ${className}`.trim()}
    >
      <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-white/45">
        Page {page} of {totalPages}
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-charcoal text-white/65 transition hover:text-white hover:border-white/25 disabled:cursor-not-allowed disabled:opacity-35"
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {visiblePages.map((candidate, index) => {
          const previous = visiblePages[index - 1];
          const needsGap = previous && candidate - previous > 1;

          return (
            <React.Fragment key={candidate}>
              {needsGap && <span className="px-1 text-xs text-white/30">…</span>}
              <button
                type="button"
                onClick={() => onPageChange(candidate)}
                className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-semibold transition ${
                  candidate === page
                    ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/10 bg-charcoal text-white/65 hover:text-white hover:border-white/25'
                }`}
                aria-current={candidate === page ? 'page' : undefined}
              >
                {candidate}
              </button>
            </React.Fragment>
          );
        })}

        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= totalPages}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-charcoal text-white/65 transition hover:text-white hover:border-white/25 disabled:cursor-not-allowed disabled:opacity-35"
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </motion.nav>
  );
}
