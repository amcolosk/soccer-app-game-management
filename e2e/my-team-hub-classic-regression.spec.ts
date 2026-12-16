/**
 * E2E Spec — Phase 3 Item 2: 'classic' regression guard.
 *
 * Proves `/manage` under Interface Mode 'classic' is byte-identical to
 * today's `Management.tsx` behavior — the same role
 * `e2e/nav-shell-classic-regression.spec.ts` plays for Phase 3 Item 1.
 * Explicit `'classic'` pin (not the stored default, which is 'new').
 */

import { test, expect } from '@playwright/test';
import { navigateToApp, waitForPageLoad } from './helpers';

test.describe('My Team hub — "classic" regression', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('teamtrack-ui-version', 'classic');
    });
    await navigateToApp(page);
  });

  test('/manage still shows the original five tabs and tab content @smoke', async ({ page }) => {
    await page.goto('/manage');
    await waitForPageLoad(page);
    await expect(page.locator('.management')).toBeVisible();

    for (const tabName of ['Teams', 'Formations', 'Players', 'Sharing', 'App']) {
      // eslint-disable-next-line security/detect-non-literal-regexp
      await expect(page.locator('button.management-tab', { hasText: new RegExp(tabName) })).toBeVisible();
    }

    await page.locator('button.management-tab', { hasText: /Teams/ }).click();
    await expect(page.getByRole('button', { name: '+ Create New Team' })).toBeVisible();
  });

  test('Archive still lives inside the Edit Team form, not an overflow menu', async ({ page }) => {
    await page.goto('/manage');
    await waitForPageLoad(page);
    await page.locator('button.management-tab', { hasText: /Teams/ }).click();

    // No "⋯" team-actions trigger anywhere on this page under 'classic'.
    await expect(page.getByRole('button', { name: 'Team actions' })).toHaveCount(0);

    const firstTeamCard = page.locator('.team-card-wrapper').first();
    const hasTeam = await firstTeamCard.isVisible({ timeout: 2000 }).catch(() => false);
    if (hasTeam) {
      await firstTeamCard.getByRole('button', { name: 'Edit team' }).click();
      await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
      await page.locator('.create-form').getByRole('button', { name: 'Cancel' }).click();
    }
  });

  test('Sharing still requires selecting a team first', async ({ page }) => {
    await page.goto('/manage');
    await waitForPageLoad(page);
    await page.locator('button.management-tab', { hasText: /Sharing/ }).click();
    // No InvitationManagement form is directly visible without a
    // "Manage Sharing" click on a specific team's resource item first.
    await expect(page.locator('input[type="email"]')).toHaveCount(0);
  });

  test('/manage/:teamId (stale "new"-authored bookmark) redirects to /manage rather than erroring', async ({ page }) => {
    await page.goto('/manage/some-team-id-that-does-not-exist');
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage$/);
    await expect(page.locator('.management')).toBeVisible();
    await expect(page.getByText(/not found/i)).not.toBeVisible();
  });

  test('/manage/players and /manage/formations (stale bookmarks) redirect to ?section= equivalents, not plain /manage (m4)', async ({ page }) => {
    await page.goto('/manage/players');
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage\?section=players$/);
    await expect(page.locator('.management')).toBeVisible();

    await page.goto('/manage/formations');
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage\?section=formations$/);
    await expect(page.locator('.management')).toBeVisible();
  });

  test('the App Info card stays inside Management.tsx\'s own "App" tab, not duplicated onto UserProfile', async ({ page }) => {
    await page.goto('/manage');
    await waitForPageLoad(page);
    await page.locator('button.management-tab', { hasText: /App/ }).click();
    await expect(page.getByRole('heading', { name: 'App Info' })).toBeVisible();

    const profileTab = page.getByRole('link', { name: /profile/i });
    await profileTab.click();
    await waitForPageLoad(page);
    await expect(page.getByRole('heading', { name: 'App Info' })).not.toBeVisible();
  });
});
