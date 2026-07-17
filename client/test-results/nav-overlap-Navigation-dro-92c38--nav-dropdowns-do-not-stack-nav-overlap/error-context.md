# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: nav-overlap.spec.ts >> Navigation dropdown overlap >> landing nav dropdowns do not stack
- Location: tests\nav-overlap.spec.ts:8:3

# Error details

```
Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3001/
Call log:
  - navigating to "http://localhost:3001/", waiting until "networkidle"

```

# Page snapshot

```yaml
- generic [ref=e3]:
  - generic [ref=e6]:
    - heading "This site can’t be reached" [level=1] [ref=e7]
    - paragraph [ref=e8]:
      - strong [ref=e9]: localhost
      - text: refused to connect.
    - generic [ref=e10]:
      - paragraph [ref=e11]: "Try:"
      - list [ref=e12]:
        - listitem [ref=e13]: Checking the connection
        - listitem [ref=e14]:
          - link "Checking the proxy and the firewall" [ref=e15] [cursor=pointer]:
            - /url: "#buttons"
    - generic [ref=e16]: ERR_CONNECTION_REFUSED
  - generic [ref=e17]:
    - button "Reload" [ref=e19] [cursor=pointer]
    - button "Details" [ref=e20] [cursor=pointer]
```

# Test source

```ts
  1  | import { test, expect } from '@playwright/test';
  2  | 
  3  | // NOTE: this repo's Vite dev server runs on port 3001 (client/vite.config.ts),
  4  | // not the Vite default 5173 — overridable via NAV_TEST_BASE_URL.
  5  | const BASE_URL = process.env.NAV_TEST_BASE_URL || 'http://localhost:3001';
  6  | 
  7  | test.describe('Navigation dropdown overlap', () => {
  8  |   test('landing nav dropdowns do not stack', async ({ page }) => {
> 9  |     await page.goto(`${BASE_URL}/`, {
     |                ^ Error: page.goto: net::ERR_CONNECTION_REFUSED at http://localhost:3001/
  10 |       waitUntil: 'networkidle',
  11 |     });
  12 | 
  13 |     await page.screenshot({
  14 |       path: 'screenshots/landing-initial.png',
  15 |       fullPage: false,
  16 |     });
  17 | 
  18 |     const menus = ['Research', 'AI Tools', 'Docs'];
  19 | 
  20 |     for (const menu of menus) {
  21 |       // Trigger buttons carry the label text; scope to role=button so the
  22 |       // exact-text match can't collide with menu items or mobile-menu clones.
  23 |       await page.getByRole('button', { name: menu, exact: true }).click();
  24 |       // let the opacity/scale transition settle before measuring
  25 |       await page.waitForTimeout(250);
  26 | 
  27 |       await page.screenshot({
  28 |         path: `screenshots/landing-${menu.replace(' ', '-')}.png`,
  29 |         fullPage: false,
  30 |       });
  31 | 
  32 |       // Dropdown panels stay mounted at all times (opacity/scale transition),
  33 |       // so plain [role="menu"]:visible would always match all three panels
  34 |       // regardless of open state. aria-hidden reflects real open/closed state.
  35 |       const visibleDropdowns = await page
  36 |         .locator('[role="menu"][aria-hidden="false"]')
  37 |         .count();
  38 | 
  39 |       console.log(`${menu}: open dropdowns = ${visibleDropdowns}`);
  40 | 
  41 |       expect(visibleDropdowns).toBeLessThanOrEqual(1);
  42 | 
  43 |       // close it again before the next iteration
  44 |       await page.getByRole('button', { name: menu, exact: true }).click();
  45 |       await page.waitForTimeout(250);
  46 |     }
  47 |   });
  48 | 
  49 |   test('detect nav stacking context issues', async ({ page }) => {
  50 |     await page.goto(`${BASE_URL}/`);
  51 | 
  52 |     const result = await page.evaluate(() => {
  53 |       const nav = document.querySelector('nav');
  54 | 
  55 |       if (!nav) return { error: 'no nav found' };
  56 | 
  57 |       const ancestors: Array<Record<string, any>> = [];
  58 |       let el: Element | null = nav;
  59 | 
  60 |       while (el) {
  61 |         const style = getComputedStyle(el as Element);
  62 | 
  63 |         ancestors.push({
  64 |           tag: el.tagName,
  65 |           className: (el as Element).className,
  66 |           overflow: style.overflow,
  67 |           transform: style.transform,
  68 |           filter: style.filter,
  69 |           backdropFilter: style.backdropFilter,
  70 |           zIndex: style.zIndex,
  71 |         });
  72 | 
  73 |         el = el.parentElement;
  74 |       }
  75 | 
  76 |       return ancestors;
  77 |     });
  78 | 
  79 |     console.log(JSON.stringify(result, null, 2));
  80 |   });
  81 | });
  82 | 
```