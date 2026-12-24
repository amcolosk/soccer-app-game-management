/**
 * E2E Spec — Phase 3 Item 1: 3-Tab Nav Shell, Interface Mode 'classic' regression
 *
 * The actual "classic is untouched" regression guard: nothing in
 * `nav-shell.spec.ts` exercises 'classic' by default (the stored default
 * for a fresh browser context is 'new'). Small and fast by design — joins
 * `npm run test:e2e:smoke` in full (Phase 3 Item 1 plan, Revision 4's m6).
 */

import { test, expect } from '@playwright/test';
import { navigateToApp, waitForPageLoad } from './helpers';

test.describe('Nav shell (Interface Mode "classic") regression', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('teamtrack-ui-version', 'classic');
    });
    await navigateToApp(page);
  });

  test('renders the original 4 tabs with original labels, no avatar, no slide-over, no banner', async ({ page }) => {
    await expect(page.getByRole('link', { name: 'Games' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Reports' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Manage' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Profile' })).toBeVisible();

    // The 'new'-only labels/tabs must not exist.
    await expect(page.getByRole('link', { name: 'Today' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'My Team' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Stats' })).toHaveCount(0);

    // No avatar button, no slide-over, no global banner under 'classic'.
    await expect(page.getByRole('button', { name: 'Profile' })).toHaveCount(0);
    await expect(page.locator('.profile-slideover-panel')).toHaveCount(0);
    await expect(page.locator('.live-game-banner')).toHaveCount(0);
  });

  test('navigating to /profile directly renders the full-page route, not an overlay', async ({ page }) => {
    await page.goto('/profile');
    await waitForPageLoad(page);

    await expect(page.locator('.user-profile')).toBeVisible();
    await expect(page.locator('.user-profile')).toHaveCount(1);
    // No backdrop/slide-over wrapper — this is the ordinary full-page route.
    await expect(page.locator('.profile-slideover-backdrop')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Profile' })).toHaveCount(0);
  });

  test('Profile tab in the bottom nav navigates to the full-page route', async ({ page }) => {
    await page.getByRole('link', { name: 'Profile' }).click();
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.locator('.user-profile')).toBeVisible();
    await expect(page.locator('.user-profile')).toHaveCount(1);
  });
});
