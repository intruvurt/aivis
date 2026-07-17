import { test, expect } from '@playwright/test';

test.describe('Navigation dropdown overlap', () => {
  test('landing nav dropdowns do not stack', async ({ page }) => {
    await page.goto('http://localhost:5173/', {
      waitUntil: 'networkidle',
    });

    await page.screenshot({
      path: 'screenshots/landing-initial.png',
      fullPage: false,
    });

    const menus = ['Research', 'AI Tools', 'Docs'];

    for (const menu of menus) {
      await page.getByText(menu, { exact: true }).click();

      await page.screenshot({
        path: `screenshots/landing-${menu.replace(' ', '-')}.png`,
        fullPage: false,
      });

      const visibleDropdowns = await page.locator('[role="menu"]:visible').count();

      console.log(`${menu}: visible dropdowns = ${visibleDropdowns}`);

      expect(visibleDropdowns).toBeLessThanOrEqual(1);
    }
  });

  test('detect nav stacking context issues', async ({ page }) => {
    await page.goto('http://localhost:5173/');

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
