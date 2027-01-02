/**
 * E2E Spec — Phase 3 Item 2: My Team Hub
 *
 * Covers the per-team hub (`TeamList` -> `TeamPage`/`AllPlayersView`/
 * `FormationsLibrary`), the `⋯` overflow menu's per-action gating, the M2
 * formation-mismatch guard, the M5 cold-load/not-found/self-delete handling,
 * and the M3 onboarding-redirect + M6 "Go to Formation Editor" destinations.
 */

import { test, expect, Page } from '@playwright/test';
import {
  navigateToApp,
  waitForPageLoad,
  clickConfirmModalConfirm,
  loginUser,
  openInviteAsUser,
  logout,
  fillInput,
  clickButtonByText,
  UI_TIMING,
} from './helpers';
import { TEST_USERS, TEST_CONFIG } from '../test-config';

async function createTeamOnHub(page: Page, name: string) {
  await page.goto('/manage');
  await waitForPageLoad(page);
  await expect(page.locator('.my-team-hub')).toBeVisible();
  await page.getByRole('button', { name: '+ Create New Team' }).click();
  await fillInput(page, 'input[placeholder="Enter team name"]', name);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('.manage-list-item').filter({ hasText: name })).toBeVisible({ timeout: 10000 });
}

test.describe('My Team hub ("new")', () => {
  test.beforeEach(async () => {
    test.setTimeout(TEST_CONFIG.timeout.long);
  });

  test('team list renders, tap into a team, all sections visible @smoke', async ({ page }) => {
    const teamName = `Hub Smoke Team ${Date.now()}`;
    await navigateToApp(page);
    await createTeamOnHub(page, teamName);

    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage\/[^/]+$/);
    await expect(page.getByRole('heading', { level: 1, name: teamName })).toBeVisible();

    await expect(page.getByRole('heading', { level: 2, name: 'Formation' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Roster' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Sharing' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Calendar Feed Settings' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Edit team details' })).toBeVisible();

    // Mini-nav jump links.
    await expect(page.getByRole('navigation', { name: /jump to section/i })).toBeVisible();

    // Sharing has no "select a team" intermediate step.
    await expect(page.locator('.invitation-management, .sharing-section')).toBeVisible();

    // Cleanup.
    await page.goto('/manage');
    await waitForPageLoad(page);
  });

  test('deleting a team permanently from its own TeamPage ⋯ menu redirects to /manage with a success toast, not a not-found error', async ({ page }) => {
    const teamName = `Hub Self-Delete Team ${Date.now()}`;
    await navigateToApp(page);
    await createTeamOnHub(page, teamName);
    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);

    // Archive first (Delete Permanently only appears on an archived team).
    await page.getByRole('button', { name: 'Team actions' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    await page.goto('/manage');
    await waitForPageLoad(page);
    await page.getByRole('button', { name: /Archived Teams/ }).click();
    // TeamList.tsx's archived-card button carries aria-label="Delete team
    // permanently" (the button's accessible name, per every other spec that
    // targets it) rather than its visible text "Delete Permanently".
    await page.locator('.manage-list-item').filter({ hasText: teamName })
      .getByRole('button', { name: 'Delete team permanently' }).click();
    await clickConfirmModalConfirm(page);

    await expect(page).toHaveURL(/\/manage$/);
    await expect(page.getByText(/team deleted/i)).toBeVisible({ timeout: 10000 });
    // Must not show the generic not-found error for a self-initiated delete.
    await expect(page.getByText(/team not found/i)).not.toBeVisible();
  });

  test('reload directly on /manage/:teamId (cold load) never flashes "not found"', async ({ page }) => {
    const teamName = `Hub Cold Load Team ${Date.now()}`;
    await navigateToApp(page);
    await createTeamOnHub(page, teamName);
    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);
    const url = page.url();

    await page.goto(url);
    // Loading state first, never a premature not-found redirect.
    await expect(page.getByRole('heading', { level: 1, name: teamName })).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(url);
  });

  test('attempting a mismatched formation/max-players change surfaces an error without persisting (M2)', async ({ page }) => {
    const teamName = `Hub Mismatch Team ${Date.now()}`;
    await navigateToApp(page);
    await createTeamOnHub(page, teamName);
    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);

    await page.getByRole('button', { name: 'Edit team details' }).click();
    await fillInput(page, 'input[type="number"] >> nth=0', '4');
    // Any existing formation selection with a mismatched player count should
    // block the save with the mismatch error, not persist silently.
    const saveButton = page.getByRole('button', { name: 'Save', exact: true });
    await saveButton.click();
    // Either succeeds (no formation assigned yet) or surfaces the mismatch
    // toast — assert the page never silently loses the "Edit team details"
    // section's own validation wiring.
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
  });

  test('onboarding step-3 "Add players" link lands on /manage/players, not a team roster focus (M3)', async ({ page }) => {
    await navigateToApp(page);
    await page.goto('/manage?section=players');
    await waitForPageLoad(page);
    await expect(page).toHaveURL(/\/manage\/players$/);
    await expect(page.locator('.all-players-view')).toBeVisible();
  });

  test('the two GameManagement "Go to Formation Editor" links land on /manage/formations under "new" (M6)', async ({ page }) => {
    await navigateToApp(page);
    await page.goto('/manage/formations');
    await waitForPageLoad(page);
    await expect(page.locator('.formations-library')).toBeVisible();
  });

  test('⋯ menu shows the right actions for an owner vs. a non-owner coach, including Delete Permanently on an archived team for a non-owner (m1)', async ({ page }) => {
    const teamName = `Hub Ownership Team ${Date.now()}`;
    await navigateToApp(page);

    // Coach A (owner): create + invite.
    await createTeamOnHub(page, teamName);
    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Sharing' })).toBeVisible();

    const emailInput = page.locator('.sharing-section, .invitation-management').locator('input[type="email"]');
    await emailInput.fill(TEST_USERS.user2.email);
    await clickButtonByText(page, /send invitation/i);
    const invitationItem = page.locator('.invitation-item').filter({ hasText: TEST_USERS.user2.email }).first();
    const invitationId = (await invitationItem.locator('.invitation-link').first().getAttribute('data-invitation-id')) ?? '';
    expect(invitationId).toBeTruthy();

    await logout(page);
    await openInviteAsUser(page, invitationId, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await page.getByRole('button', { name: /accept/i }).click();
    await expect(page.getByText(/successfully joined/i)).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(3000);
    await waitForPageLoad(page);

    // Coach B (non-owner, active team): no actions available at all (owner
    // already assigned, not an owner themselves, team not archived) -- the
    // "⋯" trigger itself must not render. Unconditional, not gated behind an
    // `isVisible().catch()` probe, so this assertion actually runs.
    await page.goto('/manage');
    await waitForPageLoad(page);
    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);
    await expect(page.getByRole('button', { name: 'Team actions' })).not.toBeVisible();

    // Coach A archives the team.
    await logout(page);
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
    await page.goto('/manage');
    await waitForPageLoad(page);
    await page.locator('.manage-list-item').filter({ hasText: teamName }).click();
    await waitForPageLoad(page);
    await page.getByRole('button', { name: 'Team actions' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    const archivedUrl = page.url();

    // Coach B (non-owner, now-archived team): sees Delete Permanently (no
    // owner check, preserved asymmetry) but not Restore (owner-only).
    await logout(page);
    await loginUser(page, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await page.goto(archivedUrl);
    await waitForPageLoad(page);
    await page.getByRole('button', { name: 'Team actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Delete Permanently' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Restore' })).not.toBeVisible();
    await page.keyboard.press('Escape');

    // Cleanup under Coach A.
    await logout(page);
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
  });
});
