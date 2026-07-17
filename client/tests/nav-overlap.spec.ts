import { test, expect } from '@playwright/test';

// NOTE: this repo's Vite dev server runs on port 3001 (client/vite.config.ts),
// not the Vite default 5173 — overridable via NAV_TEST_BASE_URL.
//
// NOTE: TopNav (the Research/AI Tools/Docs cascade nav) is intentionally NOT
// rendered on "/" — PublicLayout.tsx hides the shell chrome for the landing
// page (`hidePublicShellChrome = pathname === '/' || pathname === '/landing'`).
// Use any other public route (e.g. /guide) to exercise the real TopNav.
const BASE_URL = process.env.NAV_TEST_BASE_URL || 'http://localhost:3001';
const NAV_PAGE_PATH = process.env.NAV_TEST_PATH || '/guide';

test.describe('Navigation dropdown overlap', () => {
  test('landing nav dropdowns do not stack', async ({ page }) => {
    await page.goto(`${BASE_URL}${NAV_PAGE_PATH}`, {
      waitUntil: 'domcontentloaded',
    });

    // Wait for the real TopNav to mount (it's React.lazy + Suspense, so it
    // isn't present immediately after domcontentloaded/load).
    await page.locator('nav').first().waitFor({ state: 'attached', timeout: 15_000 });

    // Dismiss the cookie consent dialog if present — it sits on top of the
    // nav and can intercept pointer events for the click()s below.
    const acceptCookies = page.getByRole('button', { name: 'Accept cookies' });
    if (await acceptCookies.isVisible().catch(() => false)) {
      await acceptCookies.click();
    }

    // animations: 'disabled' avoids Playwright's screenshot call hanging on
    // the page's continuous background/mesh CSS animation.
    await page.screenshot({
      path: 'screenshots/landing-initial.png',
      fullPage: false,
      animations: 'disabled',
      timeout: 10_000,
    });

    const menus = ['Research', 'AI Tools', 'Docs'];

    for (const menu of menus) {
      // Trigger buttons carry the label text; scope to role=button so the
      // exact-text match can't collide with menu items or mobile-menu clones.
      await page.getByRole('button', { name: menu, exact: true }).click();
      // let the opacity/scale transition settle before measuring
      await page.waitForTimeout(250);

      await page.screenshot({
        path: `screenshots/landing-${menu.replace(' ', '-')}.png`,
        fullPage: false,
        animations: 'disabled',
        timeout: 10_000,
      });

      // Dropdown panels stay mounted at all times (opacity/scale transition),
      // so plain [role="menu"]:visible would always match all three panels
      // regardless of open state. aria-hidden reflects real open/closed state.
      const visibleDropdowns = await page
        .locator('[role="menu"][aria-hidden="false"]')
        .count();

      console.log(`${menu}: open dropdowns = ${visibleDropdowns}`);

      expect(visibleDropdowns).toBeLessThanOrEqual(1);

      // close it again before the next iteration
      await page.getByRole('button', { name: menu, exact: true }).click();
      await page.waitForTimeout(250);
    }
  });

  test('detect nav stacking context issues', async ({ page }) => {
    await page.goto(`${BASE_URL}${NAV_PAGE_PATH}`, { waitUntil: 'domcontentloaded' });
    await page.locator('nav').first().waitFor({ state: 'attached', timeout: 15_000 });

    const result = await page.evaluate(() => {
      const nav = document.querySelector('nav');

      if (!nav) return { error: 'no nav found' };

      const ancestors: Array<Record<string, any>> = [];
      let el: Element | null = nav;

      while (el) {
        const style = getComputedStyle(el as Element);

        ancestors.push({
          tag: el.tagName,
          className: (el as Element).className,
          overflow: style.overflow,
          transform: style.transform,
          filter: style.filter,
          backdropFilter: style.backdropFilter,
          zIndex: style.zIndex,
        });

        el = el.parentElement;
      }

      return ancestors;
    });

    console.log(JSON.stringify(result, null, 2));
  });
});
