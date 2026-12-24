/**
 * Regression guard for the Today/Home page (and other top-level
 * `.app-container` flex-item page wrappers) growing wider than the
 * viewport on narrow/mobile widths.
 *
 * Root cause (first fixed in PR #244): a top-level page wrapper like
 * `.home`/`.user-profile`/`.management` is a flex item of `.app-container`
 * (`flex-direction: column`) with `max-width: Npx; margin: 0 auto;` and no
 * explicit `width`. The auto left/right margins disable the default flex
 * stretch alignment, so the item sizes off its own content instead of
 * stretching to the container's width — nothing then caps it at the
 * viewport, and a wide-enough descendant (e.g. a `<select>` sized off its
 * widest `<option>` on WebKit) drags the whole wrapper past the viewport.
 *
 * The fix (`width: 100%; overflow-x: hidden;` on the wrapper) was silently
 * dropped for `.home`/`.user-profile` during a later merge-conflict
 * resolution (the App.css merge for PR #226) that didn't touch
 * `.app-container` or `.profile-slideover-panel` — the other two hunks of
 * the same original fix — so nothing else caught it. This spec checks
 * `document.documentElement.scrollWidth` directly against the viewport
 * width, which neither lint, Vitest (jsdom doesn't do real layout), nor
 * the rest of the E2E suite (desktop-viewport only) previously did.
 */

import { test, expect } from '@playwright/test';
import { navigateToApp, waitForPageLoad } from './helpers';

const MOBILE_VIEWPORT = { width: 390, height: 844 }; // iPhone 12/13 width

async function expectNoHorizontalOverflow(page: import('@playwright/test').Page) {
  const { scrollWidth, viewportWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(viewportWidth);
}

test.describe('Page width stays within viewport at mobile widths', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(MOBILE_VIEWPORT);
  });

  test('Today page does not overflow horizontally @smoke', async ({ page }) => {
    await navigateToApp(page);
    await expect(page.locator('.home')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('My Team page does not overflow horizontally', async ({ page }) => {
    await navigateToApp(page);
    await page.getByRole('link', { name: 'My Team' }).click();
    await waitForPageLoad(page);
    await expectNoHorizontalOverflow(page);
  });

  test('Profile slide-over does not overflow horizontally', async ({ page }) => {
    await navigateToApp(page);
    const avatar = page.getByRole('button', { name: 'Profile' });
    if (await avatar.isVisible({ timeout: 2000 }).catch(() => false)) {
      await avatar.click();
      await expect(page.locator('.profile-slideover-panel')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });
});
