// @vitest-environment happy-dom
import React from 'react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';

import TopNav from './TopNav.js';

function renderSignedOut(path = '/integrations') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <TopNav />
    </MemoryRouter>
  );
}

const HOMEPAGE_LINKS: Array<[string, string]> = [
  ['Methodology', '/methodology'],
  ['Guide', '/guide'],
  ['Pricing', '/pricing'],
  ['Compare', '/compare'],
  ['Blog', '/blog'],
  ['FAQ', '/faq'],
  ['API', '/api-docs'],
];

describe('TopNav (signed out)', () => {
  it('shows the same menu links as the homepage header', () => {
    renderSignedOut();
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    for (const [label, href] of HOMEPAGE_LINKS) {
      const link = within(nav)
        .getAllByRole('link', { name: label })
        .find((a) => a.getAttribute('href') === href);
      expect(link, `${label} -> ${href}`).toBeTruthy();
    }
    // The app-only dropdowns are for signed-in users.
    expect(within(nav).queryByRole('button', { name: /research/i })).toBeNull();
  });

  it('has one "Run Free Audit" button and no FREE pill beside it', () => {
    renderSignedOut();
    expect(screen.getAllByRole('link', { name: 'Run Free Audit' })).toHaveLength(1);
    expect(screen.queryByText('FREE')).toBeNull();
  });

  it('does not repeat "Run Free Audit" inside the opened menu', () => {
    renderSignedOut();
    fireEvent.click(screen.getByRole('button', { name: 'Toggle menu' }));
    const menu = document.getElementById('mobile-nav-menu');
    expect(menu).not.toBeNull();
    expect(within(menu as HTMLElement).queryByRole('link', { name: 'Run Free Audit' })).toBeNull();
    expect(within(menu as HTMLElement).getByRole('link', { name: 'Pricing' })).toBeTruthy();
    expect(screen.queryByText('FREE TO START')).toBeNull();
  });
});
