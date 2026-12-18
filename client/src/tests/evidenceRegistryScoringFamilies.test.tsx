import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  CANONICAL_DIMENSIONS,
  CANONICAL_DIMENSION_LABELS,
  CANONICAL_WEIGHTS,
} from '@aivis/shared-types';

vi.mock('../utils/api.js', () => ({
  default: vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      audits: [
        {
          id: 'a1',
          url: 'https://www.alpha.com/page',
          visibility_score: 40,
          recommendations: [{ title: 'Add FAQ schema', category: 'schema' }],
        },
        {
          id: 'a2',
          url: 'https://beta.io',
          visibility_score: 60,
          recommendations: [{ title: 'Add FAQ schema', category: 'schema' }],
        },
      ],
    }),
  })),
}));
vi.mock('../components/AppPageFrame.js', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import EvidenceRegistryPage from '../views/EvidenceRegistryPage';

describe('Cite Ledger page: scoring families', () => {
  it('shows each canonical family once, with the scorer weights, totalling 100', async () => {
    render(<EvidenceRegistryPage />);
    await waitFor(() => screen.getByText('The Ten Scoring Families'));
    const section = screen.getByText('The Ten Scoring Families').closest('section')!;
    const rows = [...section.querySelectorAll('.space-y-3 > div')];
    const shown = rows.map((r) => {
      const spans = r.querySelectorAll('span');
      return [spans[0].textContent, Number(spans[1].textContent!.replace('%', ''))];
    });
    const expected = CANONICAL_DIMENSIONS.map((k) => [
      CANONICAL_DIMENSION_LABELS[k],
      CANONICAL_WEIGHTS[k],
    ]);
    expect(shown).toEqual(expected);
    expect(shown.reduce((sum, [, w]) => sum + Number(w), 0)).toBe(100);
  });
});

describe('Cite Ledger page: pattern registry', () => {
  it('is labelled cross-site and attributes each pattern to its source sites', async () => {
    render(<EvidenceRegistryPage />);
    await waitFor(() => screen.getByText('Cross-site Pattern Registry'));
    const section = screen.getByText('Cross-site Pattern Registry').closest('section')!;
    expect(section.textContent).toContain('across 2 sites');
    expect(section.textContent).toContain('not verified findings for any one site');
    expect(section.textContent).toContain('Seen on alpha.com, beta.io');
  });
});
