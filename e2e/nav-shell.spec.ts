/**
 * E2E Spec — Phase 3 Item 1: 3-Tab Nav Shell (Interface Mode 'new')
 *
 * Covers the 3-tab bottom nav (Today / My Team / Stats), the top-right
 * avatar -> route-driven profile slide-over, and the global live/imminent
 * game override banner — all gated behind Interface Mode 'new', the stored
 * default for a fresh browser context (`UIVersionContext`'s own
 * `readStoredVersion()`).
 *
 * Two cases below are tagged '@smoke' and join `npm run test:e2e:smoke`
 * (Phase 3 Item 1 plan, Revision 4's m6 — resolved "yes"); the rest
 * (live-transition/tick-cadence assertions, which depend on real
 * subscription timing) are full-suite-only.
 */

import { test, expect } from '@playwright/test';
import { navigateToApp, waitForPageLoad } from './helpers';

test.describe('Nav shell (Interface Mode "new")', () => {
  test.beforeEach(async ({ page }) => {
    // Explicit for clarity/documentation even though 'new' is also the
    // stored default for a fresh context.
    await page.addInitScript(() => {
      window.localStorage.setItem('teamtrack-ui-version', 'new');
    });
    await navigateToApp(page);
  });

  test('renders 3 tabs with correct labels and routes @smoke', async ({ page }) => {
    const today = page.getByRole('link', { name: 'Today' });
    const myTeam = page.getByRole('link', { name: 'My Team' });
    const stats = page.getByRole('link', { name: 'Stats' });

    await expect(today).toBeVisible();
    await expect(myTeam).toBeVisible();
    await expect(stats).toBeVisible();

    // The old 4th tab (labeled "Profile") must not exist as a nav link under
    // 'new' — it has moved to the avatar.
    await expect(page.locator('.bottom-nav').getByRole('link', { name: /profile/i })).toHaveCount(0);

    await myTeam.click();
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage$/);
    await expect(page.locator('.my-team-hub')).toBeVisible();

    await stats.click();
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/reports/);

    await today.click();
    await waitForPageLoad(page);
    await expect(page).toHaveURL('/');
    await expect(page.locator('.home')).toBeVisible();
  });

  test('avatar opens and closes the profile slide-over @smoke', async ({ page }) => {
    const avatar = page.getByRole('button', { name: 'Profile' });
    await expect(avatar).toBeVisible();
    await avatar.focus();
    await avatar.click();

    const panel = page.getByRole('dialog', { name: 'Profile' });
    await expect(panel).toBeVisible();
    await expect(page).toHaveURL(/\/profile$/);

    // Exactly one .user-profile node is ever mounted — the direct
    // regression guard for the double-render hazard the "background
    // location" pattern (M1) was specifically designed to avoid.
    await expect(page.locator('.user-profile')).toHaveCount(1);

    // The background route (Today) stays mounted underneath the overlay.
    await expect(page.locator('.home')).toBeVisible();

    // Initial focus lands on the panel container itself (acknowledged,
    // deliberate deviation from Management.tsx's heading-focus precedent —
    // Revision 4's m3), not inside UserProfile's own controls.
    await expect(panel).toBeFocused();

    // Close via the X button; focus returns to the avatar trigger and the
    // URL pops back to the background location.
    await panel.getByRole('button', { name: 'Close' }).click();
    await expect(panel).not.toBeVisible();
    await expect(page).toHaveURL('/');
    await expect(avatar).toBeFocused();
  });

  test('backdrop click and Escape both close the slide-over', async ({ page }) => {
    const avatar = page.getByRole('button', { name: 'Profile' });
    await avatar.click();

    const panel = page.getByRole('dialog', { name: 'Profile' });
    await expect(panel).toBeVisible();

    // Backdrop click (outside the panel) closes it.
    await page.locator('.profile-slideover-backdrop').click({ position: { x: 2, y: 2 } });
    await expect(panel).not.toBeVisible();
    await expect(page).toHaveURL('/');

    await avatar.click();
    await expect(panel).toBeVisible();

    // Escape closes it too.
    await page.keyboard.press('Escape');
    await expect(panel).not.toBeVisible();
    await expect(page).toHaveURL('/');
  });

  test('browser back button from an open slide-over returns to the prior background route without a full reload', async ({ page }) => {
    const myTeam = page.getByRole('link', { name: 'My Team' });
    await myTeam.click();
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage$/);

    const avatar = page.getByRole('button', { name: 'Profile' });
    await avatar.click();
    const panel = page.getByRole('dialog', { name: 'Profile' });
    await expect(panel).toBeVisible();

    await page.goBack();
    await expect(panel).not.toBeVisible();
    await expect(page).toHaveURL(/\/manage$/);
    await expect(page.locator('.my-team-hub')).toBeVisible();
  });

  test('avatar is hidden and slide-over is not reachable via the nav while chrome is hidden mid-game', async ({ page }) => {
    const inProgressCard = page.locator('.game-card.active-game').first();
    const hasActiveGame = await inProgressCard.isVisible({ timeout: 2000 }).catch(() => false);
    test.skip(!hasActiveGame, 'No active in-progress game available to validate chrome-hidden behavior in this environment.');

    await inProgressCard.click();
    await waitForPageLoad(page);

    const statBarVisible = await page.locator('.game-stat-bar').isVisible({ timeout: 5000 }).catch(() => false);
    test.skip(!statBarVisible, 'Opened game did not reach chrome-hidden in-progress state.');

    await expect(page.locator('.app-header')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Profile' })).toHaveCount(0);
  });

  test.describe('Live/imminent game override banner', () => {
    test('banner is absent on Today and on an active game screen even when a qualifying game exists', async ({ page }) => {
      // Today (/) is route-suppressed under 'new' regardless of whether a
      // qualifying game exists — Home.tsx's own Game Day banner already
      // covers this route (M4).
      await expect(page.locator('.live-game-banner')).toHaveCount(0);

      const inProgressCard = page.locator('.game-card.active-game').first();
      const hasActiveGame = await inProgressCard.isVisible({ timeout: 2000 }).catch(() => false);
      test.skip(!hasActiveGame, 'No active in-progress game available to validate /game/* route suppression in this environment.');

      await inProgressCard.click();
      await waitForPageLoad(page);
      await expect(page.locator('.live-game-banner')).toHaveCount(0);
    });

    test('banner shows for a live game on another route and navigates to it on tap', async ({ page }) => {
      const myTeam = page.getByRole('link', { name: 'My Team' });
      await myTeam.click();
      await waitForPageLoad(page);

      const banner = page.locator('.live-game-banner');
      const bannerVisible = await banner.isVisible({ timeout: 5000 }).catch(() => false);
      test.skip(!bannerVisible, 'No live/imminent game available to validate the banner in this environment.');

      await expect(banner).toHaveClass(/live-game-banner--(live|imminent)/);
      // Never shows a score — regression guard against the Revision 1 mistake.
      await expect(banner).not.toContainText(/\d+\s*[–-]\s*\d+/);

      const cta = banner.getByRole('button', { name: /View Live Game|Plan \/ Start Game/ });
      await cta.click();
      await waitForPageLoad(page);
      await expect(page).toHaveURL(/\/game\//);
    });

    test('banner is absent on /profile even when a qualifying game exists (Revision 5)', async ({ page }) => {
      const myTeam = page.getByRole('link', { name: 'My Team' });
      await myTeam.click();
      await waitForPageLoad(page);

      const bannerVisible = await page.locator('.live-game-banner').isVisible({ timeout: 5000 }).catch(() => false);
      test.skip(!bannerVisible, 'No live/imminent game available to validate /profile banner suppression in this environment.');

      await page.getByRole('button', { name: 'Profile' }).click();
      await expect(page.getByRole('dialog', { name: 'Profile' })).toBeVisible();
      await expect(page.locator('.live-game-banner')).toHaveCount(0);
    });

    test('a live game transitioning to completed removes the banner within one poll cycle', async ({ page, browser }) => {
      const myTeam = page.getByRole('link', { name: 'My Team' });
      await myTeam.click();
      await waitForPageLoad(page);

      const banner = page.locator('.live-game-banner.live-game-banner--live');
      const bannerVisible = await banner.isVisible({ timeout: 5000 }).catch(() => false);
      test.skip(!bannerVisible, 'No live game available to validate the M2 stale-banner regression in this environment.');

      const cta = banner.getByRole('button', { name: 'View Live Game' });
      const bannerHref = await cta.evaluate(() => window.location.href).catch(() => null);

      // Second context (a second coach/device) ends the same game.
      const secondContext = await browser.newContext({ storageState: '.auth/user1.json' });
      const secondPage = await secondContext.newPage();
      try {
        await secondPage.goto(bannerHref ?? '/');
        await waitForPageLoad(secondPage);
        const endGameButton = secondPage.getByRole('button', { name: /end game/i }).first();
        const canEnd = await endGameButton.isVisible({ timeout: 5000 }).catch(() => false);
        test.skip(!canEnd, 'Could not reach an End Game control on the second context.');
        await endGameButton.click();
        const confirmButton = secondPage.getByRole('button', { name: /confirm|end game/i }).last();
        await confirmButton.click().catch(() => undefined);

        // Best-effort: subscription delivery timing can vary.
        await expect(page.locator('.live-game-banner.live-game-banner--live')).toHaveCount(0, { timeout: 20000 });
      } finally {
        await secondContext.close();
      }
    });
  });
});
