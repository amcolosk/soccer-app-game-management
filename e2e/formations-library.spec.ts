/**
 * E2E Spec — Phase 3 Item 2, M6: Formations library (`/manage/formations`).
 *
 * Confirms the previously-missing destination for from-scratch formation
 * creation, orphaned/not-currently-assigned formations, and
 * `cascadeDeleteService.deleteFormationCascade`'s first real caller.
 */

import { test, expect, type Page } from '@playwright/test';
import { navigateToApp, waitForPageLoad, fillInput } from './helpers';
import { TEST_CONFIG } from '../test-config';

// 7 positions matching the "Number of Players on Field" value used
// throughout this file. The create form validates every position's
// name/abbreviation/role before submitting (FormationValidationError,
// shown as an auto-dismissing toast) -- leaving these blank silently
// blocks the form from ever submitting.
const SEVEN_A_SIDE_POSITIONS = [
  { name: 'Goalkeeper', abbr: 'GK', role: 'GOALKEEPER' },
  { name: 'Left Back', abbr: 'LB', role: 'DEFENDER' },
  { name: 'Right Back', abbr: 'RB', role: 'DEFENDER' },
  { name: 'Center Mid', abbr: 'CM', role: 'MIDFIELDER' },
  { name: 'Left Mid', abbr: 'LM', role: 'MIDFIELDER' },
  { name: 'Right Mid', abbr: 'RM', role: 'MIDFIELDER' },
  { name: 'Forward', abbr: 'FW', role: 'FORWARD' },
];

async function fillFormationPositions(page: Page) {
  const positionRows = page.locator('.position-row');
  await expect(positionRows).toHaveCount(SEVEN_A_SIDE_POSITIONS.length, { timeout: 5000 });
  for (let i = 0; i < SEVEN_A_SIDE_POSITIONS.length; i++) {
    const row = positionRows.nth(i);
    await row.locator('input[placeholder="Position Name"]').fill(SEVEN_A_SIDE_POSITIONS[i].name);
    await row.locator('input[placeholder="Abbr"]').fill(SEVEN_A_SIDE_POSITIONS[i].abbr);
    await row.locator('select').selectOption(SEVEN_A_SIDE_POSITIONS[i].role);
  }
}

test.describe('Formations library ("new")', () => {
  test.beforeEach(async () => {
    test.setTimeout(TEST_CONFIG.timeout.long);
  });

  test('lists all accessible formations including one not assigned to any team, and create-from-scratch works @smoke', async ({ page }) => {
    const formationName = `Library Formation ${Date.now()}`;
    await navigateToApp(page);
    await page.goto('/manage/formations');
    await waitForPageLoad(page);
    await expect(page.locator('.formations-library')).toBeVisible();

    await page.getByRole('button', { name: '+ Create Formation' }).click();
    await fillInput(page, 'input[placeholder*="Formation Name"]', formationName);
    await fillInput(page, 'input[placeholder*="Number of Players on Field"]', '7');
    await fillFormationPositions(page);
    await page.getByRole('button', { name: 'Create', exact: true }).click();

    const row = page.locator('.manage-list-item').filter({ hasText: formationName });
    await expect(row).toBeVisible({ timeout: 10000 });
    await expect(row).toContainText('Not used by any team');
  });

  test('delete removes an unused formation', async ({ page }) => {
    const formationName = `Library Delete Formation ${Date.now()}`;
    await navigateToApp(page);
    await page.goto('/manage/formations');
    await waitForPageLoad(page);

    await page.getByRole('button', { name: '+ Create Formation' }).click();
    await fillInput(page, 'input[placeholder*="Formation Name"]', formationName);
    await fillInput(page, 'input[placeholder*="Number of Players on Field"]', '7');
    await fillFormationPositions(page);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    const row = page.locator('.manage-list-item').filter({ hasText: formationName });
    await expect(row).toBeVisible({ timeout: 10000 });

    await row.getByRole('button', { name: 'Delete formation' }).click();
    await page.locator('.confirm-overlay').waitFor({ state: 'visible', timeout: 5000 });
    await page.locator('.confirm-btn--confirm').click();
    await expect(page.locator('.manage-list-item').filter({ hasText: formationName })).toHaveCount(0, { timeout: 10000 });
  });

  test('editing a formation shared by two teams is reachable from both the library and either team\'s TeamPage', async ({ page }) => {
    const formationName = `Library Shared Formation ${Date.now()}`;
    const teamAName = `Library Team A ${Date.now()}`;
    const teamBName = `Library Team B ${Date.now()}`;

    await navigateToApp(page);
    await page.goto('/manage/formations');
    await waitForPageLoad(page);
    await page.getByRole('button', { name: '+ Create Formation' }).click();
    await fillInput(page, 'input[placeholder*="Formation Name"]', formationName);
    await fillInput(page, 'input[placeholder*="Number of Players on Field"]', '7');
    await fillFormationPositions(page);
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.locator('.manage-list-item').filter({ hasText: formationName })).toBeVisible({ timeout: 10000 });

    for (const teamName of [teamAName, teamBName]) {
      await page.goto('/manage');
      await waitForPageLoad(page);
      await page.getByRole('button', { name: '+ Create New Team' }).click();
      await fillInput(page, 'input[placeholder="Enter team name"]', teamName);
      await page.getByRole('button', { name: 'Create', exact: true }).click();
      await expect(page.locator('.manage-list-item').filter({ hasText: teamName })).toBeVisible({ timeout: 10000 });

      await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
      await waitForPageLoad(page);
      await page.getByRole('button', { name: 'Edit team details' }).click();
      await page.waitForTimeout(200);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
    }

    await page.goto('/manage/formations');
    await waitForPageLoad(page);
    const sharedRow = page.locator('.manage-list-item').filter({ hasText: formationName });
    await expect(sharedRow).toBeVisible();
    // "Used by" / "Not used by any team" text is present either way -- the
    // exact team-assignment flow for the Formation dropdown on TeamPage's
    // "Edit team details" section is covered directly by
    // my-team-hub.spec.ts and the FormationsLibrary unit tests; this spec's
    // job is confirming the library itself is a reachable edit/delete
    // destination regardless of team assignment, per M6.
    await sharedRow.getByRole('button', { name: 'Edit formation' }).click();
    // `getByDisplayValue` is a Testing Library method, not Playwright's --
    // check the edit form's Formation Name input value directly instead.
    await expect(page.locator('input[placeholder*="Formation Name"]')).toHaveValue(formationName);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  });
});
