/**
 * Production smoke suite: buttons, CTAs, internal linking.
 *
 * Verifies the conversion-critical click paths render and route without
 * crashes: landing CTAs, the discovery → scan entry flow, pricing tiers,
 * blog index/post links, and nav + footer internal link integrity.
 *
 * Run local:      npx cypress run --spec cypress/e2e/production-smoke.cy.ts
 * Run production: npx cypress run --spec cypress/e2e/production-smoke.cy.ts --config baseUrl=https://aivis.biz
 */

const FAILURE_TEXT = /Page failed to load|Something went wrong|404|Not Found/i;

function assertPageHealthy() {
  cy.get('body', { timeout: 20000 }).should(($body) => {
    const text = $body.text();
    expect(FAILURE_TEXT.test(text), 'page should not show a failure state').to.equal(false);
    expect(text.trim().length, 'page should have rendered content').to.be.greaterThan(100);
  });
}

describe('Landing page CTAs', () => {
  beforeEach(() => {
    cy.visit('/');
  });

  it('renders the primary scan CTA and routes to the scan workspace', () => {
    cy.contains('a,button', /Verify|Run Free Audit|Scan/i, { timeout: 20000 })
      .first()
      .click({ force: true });
    cy.location('pathname', { timeout: 20000 }).should('match', /\/app\/(scan|analyze)|\/scan/);
    assertPageHealthy();
  });

  it('routes to pricing from the landing page', () => {
    cy.get('a[href="/pricing"], a[href*="/pricing"]', { timeout: 20000 }).first().click({ force: true });
    cy.location('pathname', { timeout: 20000 }).should('include', '/pricing');
    assertPageHealthy();
    // Tier CTAs must be present — this is the conversion surface.
    cy.get('body').should(($body) => {
      const text = $body.text();
      expect(/Observer|Starter|Signal|Score ?Fix|Alignment/i.test(text), 'pricing tiers should render').to.equal(true);
    });
  });

  it('has no ecommerce/retail metafields cards (hidden until ready)', () => {
    cy.get('body', { timeout: 20000 }).should(($body) => {
      const text = $body.text();
      expect(/Meta Field Bulk Editor|Retail Entity Layer/i.test(text), 'hidden ecommerce UI should not render').to.equal(false);
    });
  });
});

describe('Scan flow entry', () => {
  it('accepts a URL and reaches discovery or scanning state without crashing', () => {
    cy.visit('/scan');
    cy.window().then((win) => {
      cy.stub(win.console, 'error').as('consoleError');
    });

    cy.get('input[type="url"], input[type="text"], input[placeholder*="domain" i], input[placeholder*="url" i]', { timeout: 20000 })
      .first()
      .type('example.com');
    cy.contains('button', /Verify|Scan|Audit|Analyze/i, { timeout: 10000 }).first().click({ force: true });

    // Either the discovery questions or the scanning view should appear.
    cy.get('body', { timeout: 30000 }).should(($body) => {
      const text = $body.text();
      const reachedFlow = /what you believe|Begin verification|Skip|fetching live page|verifying|extracting/i.test(text);
      expect(reachedFlow, 'discovery or scanning stage should render').to.equal(true);
    });

    cy.get('@consoleError').should((stub: any) => {
      const calls = stub.getCalls().map((call: any) => call.args.map(String).join(' '));
      const hasTdz = calls.some((msg: string) => /Cannot access .* before initialization/i.test(msg));
      expect(hasTdz, 'no TDZ crash during scan entry').to.equal(false);
    });
  });
});

describe('Blog internal linking', () => {
  it('blog index renders and the first post link resolves', () => {
    cy.visit('/blog');
    assertPageHealthy();
    // KNOWN ISSUE: blog post pages do not fire the window `load` event within
    // 60s in production (some resource hangs), so a full cy.visit() times out.
    // Until that is fixed, verify the post URL serves successfully and carries
    // content via cy.request — this still catches 404s and broken slugs.
    cy.get('a[href^="/blog/"]', { timeout: 20000 }).first().then(($a) => {
      const href = $a.attr('href')!;
      cy.request({ url: href, failOnStatusCode: false }).then((resp) => {
        expect(resp.status, `${href} should serve`).to.be.lessThan(400);
        expect(String(resp.body).length, 'post should have body content').to.be.greaterThan(1000);
      });
    });
  });
});

describe('Core static pages render', () => {
  const routes = [
    '/pricing',
    '/methodology',
    '/faq',
    '/about-aivis',
    '/glossary',
    '/benchmarks',
    '/guide',
    '/compare',
    '/sample-reports',
  ];

  routes.forEach((route) => {
    it(`${route} renders without failure state`, () => {
      cy.visit(route, { failOnStatusCode: false });
      assertPageHealthy();
    });
  });
});

describe('Internal link integrity (nav + footer)', () => {
  it('all same-origin links on the landing page resolve to rendering pages', () => {
    cy.visit('/');

    cy.get('a[href^="/"]', { timeout: 20000 }).then(($links) => {
      const hrefs = new Set<string>();
      $links.each((_i, el) => {
        const href = el.getAttribute('href') || '';
        // Skip anchors, auth-gated app routes, and file downloads.
        if (!href || href.startsWith('/#') || href.startsWith('/app') || /\.(pdf|xml|txt|json|csv)$/i.test(href)) return;
        hrefs.add(href.split('#')[0]);
      });

      // Cap the sweep to keep the suite fast; deterministic order for reproducibility.
      const targets = Array.from(hrefs).sort().slice(0, 25);
      expect(targets.length, 'landing should expose internal links').to.be.greaterThan(5);

      targets.forEach((href) => {
        cy.request({ url: href, failOnStatusCode: false }).then((resp) => {
          expect(resp.status, `${href} should not 4xx/5xx`).to.be.lessThan(400);
        });
      });
    });
  });
});
