import { test, expect } from '@playwright/test';
import {
  clickButton,
  clickConfirmModalCancel,
  clickConfirmModalConfirm,
  cleanupTestData,
  createTeam,
  fillInput,
  goToManagePlayers,
  navigateToApp,
  navigateToManagement,
  UI_TIMING,
} from './helpers';
import { TEST_CONFIG } from '../test-config';

test.describe('Player Management Smoke', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async () => {
    test.setTimeout(TEST_CONFIG.timeout.long);
  });

  test('creates a player and verifies delete cancel/confirm', async ({ page }) => {
    const firstName = 'Smoke';
    const lastName = `Player${Date.now()}`;

    await navigateToApp(page);
    await navigateToManagement(page);
    await cleanupTestData(page);

    await createTeam(page, {
      name: `Roster Team ${Date.now()}`,
      maxPlayers: '7',
      halfLength: '25',
    });

    await goToManagePlayers(page);
    await clickButton(page, '+ Add Player');

    await fillInput(page, 'input[placeholder*="First Name"]', firstName);
    await fillInput(page, 'input[placeholder*="Last Name"]', lastName);
    await clickButton(page, 'Add');

    const fullName = `${firstName} ${lastName}`;
    const playerItem = page.locator('.manage-list-item').filter({ hasText: fullName });
    await expect(playerItem).toBeVisible();

    await playerItem.getByRole('button', { name: 'Delete player' }).click();
    await clickConfirmModalCancel(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await expect(playerItem).toBeVisible();

    await playerItem.getByRole('button', { name: 'Delete player' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.COMPLEX_OPERATION);
    await expect(playerItem).not.toBeVisible();
  });
});
