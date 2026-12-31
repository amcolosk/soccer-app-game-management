import { test, expect } from '@playwright/test';
import {
  clickButton,
  clickConfirmModalCancel,
  clickConfirmModalConfirm,
  cleanupTestData,
  fillInput,
  goToManageFormations,
  navigateToApp,
  navigateToManagement,
  UI_TIMING,
} from './helpers';
import { TEST_CONFIG } from '../test-config';

test.describe('Formation Management Smoke', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async () => {
    test.setTimeout(TEST_CONFIG.timeout.long);
  });

  test('creates a formation and verifies delete cancel/confirm', async ({ page }) => {
    const formationName = `Smoke 3-2-1 ${Date.now()}`;

    await navigateToApp(page);
    await navigateToManagement(page);
    await cleanupTestData(page);

    await goToManageFormations(page);
    await clickButton(page, '+ Create Formation');

    await fillInput(page, 'input[placeholder*="Formation Name"]', formationName);
    await fillInput(page, 'input[placeholder*="Number of Players"]', '3');

    const rows = page.locator('.position-row');
    await rows.nth(0).locator('input[placeholder*="Position Name"]').fill('Goalkeeper');
    await rows.nth(0).locator('input[placeholder*="Abbr"]').fill('GK');
    await rows.nth(1).locator('input[placeholder*="Position Name"]').fill('Defender');
    await rows.nth(1).locator('input[placeholder*="Abbr"]').fill('DEF');
    await rows.nth(2).locator('input[placeholder*="Position Name"]').fill('Forward');
    await rows.nth(2).locator('input[placeholder*="Abbr"]').fill('FWD');

    // Role is required for every position — save is blocked until all rows have one assigned.
    // The new UI's FormationsLibrary surfaces this as a warning toast
    // (showWarning), not the classic Management.tsx inline `.validation-errors`
    // block, which no longer exists.
    await clickButton(page, 'Create');
    await expect(page.locator('[role="status"]').filter({ hasText: 'Please select a role for every position' })).toBeVisible();

    await rows.nth(0).locator('select').selectOption('GOALKEEPER');
    await rows.nth(1).locator('select').selectOption('DEFENDER');
    await rows.nth(2).locator('select').selectOption('FORWARD');

    await clickButton(page, 'Create');
    await expect(page.locator('.manage-list-item').filter({ hasText: formationName })).toBeVisible();
    // Wait for the create form to fully close (RESET dispatch fires after async DynamoDB writes)
    await expect(page.getByRole('button', { name: '+ Create Formation' })).toBeVisible({ timeout: 5000 });

    const formationItem = page.locator('.manage-list-item').filter({ hasText: formationName });
    await formationItem.getByRole('button', { name: 'Delete formation' }).click();
    await clickConfirmModalCancel(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await expect(page.locator('.manage-list-item').filter({ hasText: formationName })).toBeVisible();

    await formationItem.getByRole('button', { name: 'Delete formation' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.COMPLEX_OPERATION);
    await expect(page.locator('.manage-list-item').filter({ hasText: formationName })).not.toBeVisible();
  });
});
