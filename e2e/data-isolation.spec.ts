import { test, expect, Page } from '@playwright/test';
import {
  clickConfirmModalConfirm,
  clickManagementTab,
  createTeam,
  loginUser,
  navigateToApp,
  navigateToManagement,
  pinClassicUIVersion,
  UI_TIMING,
  waitForPageLoad,
} from './helpers';
import { TEST_USERS, TEST_CONFIG } from '../test-config';

function runSuffix(workerIndex: number) {
  return `${Date.now()}-${workerIndex}`;
}

async function logout(page: Page) {
  const profileTab = page.getByRole('link', { name: /profile/i });
  if (await profileTab.isVisible({ timeout: 2000 }).catch(() => false)) {
    await profileTab.click();
    await page.waitForTimeout(UI_TIMING.NAVIGATION);
  }

  const signOutButton = page.getByRole('button', { name: /sign out/i });
  if (await signOutButton.isVisible({ timeout: 2000 }).catch(() => false)) {
    await signOutButton.click();
    await waitForPageLoad(page);
  }
}

test.describe.serial('Data isolation smoke wiring', () => {
  test('switching users wires visibility to owner-scoped data', async ({ page }, testInfo) => {
    test.setTimeout(TEST_CONFIG.timeout.long);
    const teamName = `Isolation Smoke Team ${runSuffix(testInfo.workerIndex)}`;
    // Management.tsx-specific selectors below only exist under 'classic'
    // now that the stored default ('new') renders the My Team hub at /manage.
    await pinClassicUIVersion(page);

    await navigateToApp(page);
    await navigateToManagement(page);
    await createTeam(page, {
      name: teamName,
      maxPlayers: '7',
      halfLength: '25',
    });

    await logout(page);

    await loginUser(page, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await navigateToManagement(page);
    await clickManagementTab(page, 'Teams');
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    await expect(page.locator('.item-card').filter({ hasText: teamName })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '+ Create New Team' })).toBeVisible();

    // Deterministic cleanup under the creating owner.
    await logout(page);
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
    await navigateToManagement(page);
    await clickManagementTab(page, 'Teams');

    await page.locator('.team-card-wrapper').filter({ hasText: teamName }).getByRole('button', { name: 'Edit team' }).click();
    await page.getByRole('button', { name: 'Archive', exact: true }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    await page.getByRole('button', { name: /Archived Teams/ }).click();
    await page.locator('.team-card-wrapper').filter({ hasText: teamName })
      .getByRole('button', { name: 'Delete team permanently' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await expect(page.locator('.item-card').filter({ hasText: teamName })).toHaveCount(0);
  });
});
