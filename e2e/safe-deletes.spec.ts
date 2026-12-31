import { test, expect } from '@playwright/test';
import {
  clickButton,
  clickConfirmModalCancel,
  clickConfirmModalConfirm,
  archiveAndDeleteTeam,
  createFormation,
  createTeam,
  fillInput,
  goToManageFormations,
  goToManagePlayers,
  navigateToApp,
  navigateToManagement,
  addPlayerToRoster,
  UI_TIMING,
} from './helpers';
import { TEST_CONFIG } from '../test-config';

/**
 * Safe-delete smoke specs intentionally keep only browser wiring checks.
 * Deeper semantics and payload assertions belong in contract/static test layers.
 */

function runSuffix(workerIndex: number) {
  return `${Date.now()}-${workerIndex}`;
}

const BASE_POSITIONS = [
  { name: 'Goalkeeper', abbreviation: 'GK', role: 'GOALKEEPER' as const },
  { name: 'Left Defender', abbreviation: 'LD', role: 'DEFENDER' as const },
  { name: 'Center Defender', abbreviation: 'CD', role: 'DEFENDER' as const },
  { name: 'Right Defender', abbreviation: 'RD', role: 'DEFENDER' as const },
  { name: 'Left Midfielder', abbreviation: 'LM', role: 'MIDFIELDER' as const },
  { name: 'Center Midfielder', abbreviation: 'CM', role: 'MIDFIELDER' as const },
  { name: 'Forward', abbreviation: 'FW', role: 'FORWARD' as const },
];

test.describe('Safe Delete Guards', () => {
  test.beforeEach(async () => {
    test.setTimeout(TEST_CONFIG.timeout.long);
  });

  test('formation in-use guard is surfaced in browser wiring', async ({ page }, testInfo) => {
    const suffix = runSuffix(testInfo.workerIndex);
    const formationName = `Safe Delete Formation ${suffix}`;
    const teamName = `Safe Delete Team ${suffix}`;

    await navigateToApp(page);
    await navigateToManagement(page);

    await createFormation(page, {
      name: formationName,
      playerCount: '7',
      positions: BASE_POSITIONS,
    });

    await createTeam(
      page,
      {
        name: teamName,
        maxPlayers: '7',
        halfLength: '25',
      },
      `${formationName} (7 players)`,
    );

    await goToManageFormations(page);
    await page.waitForTimeout(UI_TIMING.STANDARD);
    const formationItem = page.locator('.manage-list-item').filter({ hasText: formationName });
    await formationItem.getByRole('button', { name: 'Delete formation' }).click();
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    const toast = page.locator('[role="status"]').first();
    await expect(toast).toBeVisible({ timeout: 5000 });
    await expect(toast).toContainText(teamName);
    await expect(formationItem).toBeVisible();

    // Deterministic cleanup: remove team first, then formation.
    await archiveAndDeleteTeam(page, teamName);
    await expect(page.locator('.manage-list-item').filter({ hasText: teamName })).toHaveCount(0);

    await goToManageFormations(page);
    await formationItem.getByRole('button', { name: 'Delete formation' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    await expect(formationItem).toHaveCount(0);
  });

  test('player delete confirm/cancel wiring is surfaced for roster-linked player', async ({ page }, testInfo) => {
    const suffix = runSuffix(testInfo.workerIndex);
    const teamName = `Safe Delete Team ${suffix}`;
    const playerFirstName = `Roster${suffix}`;
    const playerLastName = 'Smoke';

    await navigateToApp(page);
    await navigateToManagement(page);

    await createTeam(page, {
      name: teamName,
      maxPlayers: '7',
      halfLength: '25',
    });

    await goToManagePlayers(page);
    await clickButton(page, '+ Add Player');
    await fillInput(page, 'input[placeholder*="First Name"]', playerFirstName);
    await fillInput(page, 'input[placeholder*="Last Name"]', playerLastName);
    await clickButton(page, 'Add');
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    const playerFullName = `${playerFirstName} ${playerLastName}`;
    await addPlayerToRoster(page, teamName, playerFullName, '9');

    await goToManagePlayers(page);
    const playerItem = page.locator('.manage-list-item').filter({ hasText: playerFirstName });
    await playerItem.getByRole('button', { name: 'Delete player' }).click();
    await expect(page.locator('.confirm-overlay')).toBeVisible({ timeout: 5000 });

    // Cancel wiring keeps the record.
    await clickConfirmModalCancel(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await expect(playerItem).toBeVisible();

    // Confirm wiring deletes the record.
    await playerItem.getByRole('button', { name: 'Delete player' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await expect(playerItem).toHaveCount(0);

    // Deterministic cleanup.
    await archiveAndDeleteTeam(page, teamName);
    await expect(page.locator('.manage-list-item').filter({ hasText: teamName })).toHaveCount(0);
  });
});
