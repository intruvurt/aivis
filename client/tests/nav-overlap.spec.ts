import { test, expect } from '@playwright/test';

// NOTE: this repo's Vite dev server runs on port 3001 (client/vite.config.ts),
// not the Vite default 5173 — overridable via NAV_TEST_BASE_URL.
const BASE_URL = process.env.NAV_TEST_BASE_URL || 'http://localhost:3001';

test.describe('Navigation dropdown overlap', () => {
  test('landing nav dropdowns do not stack', async ({ page }) => {
    await page.goto(`${BASE_URL}/`, {
      waitUntil: 'networkidle',
    });

    await page.screenshot({
      path: 'screenshots/landing-initial.png',
      fullPage: false,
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
    await page.goto(`${BASE_URL}/`);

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
