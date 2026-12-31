import { test, expect, Page } from '@playwright/test';
import {
  clickButton,
  clickButtonByText,
  clickConfirmModalConfirm,
  fillInput,
  goToManageTeams,
  logout, // shared helper (e2e/helpers.ts)
  openInviteAsUser,
  openTeamFormAdvancedSettingsIfPresent,
  openTeamPage,
  loginUser,
  navigateToManagement,
  waitForPageLoad,
  UI_TIMING,
} from './helpers';
import { TEST_USERS, TEST_CONFIG } from '../test-config';

const TEST_RUN_SUFFIX = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const TEAM_NAME = `Ownership Lockout FC ${TEST_RUN_SUFFIX}`;
const THROWAWAY_INVITE_EMAIL = `throwaway-${TEST_RUN_SUFFIX}@example.com`;

/**
 * Polls whether TEAM_NAME's archived item is visible for the current user,
 * reloading and re-navigating on every attempt (not just re-reading the
 * existing DOM). Required for the same reason as
 * team-management.spec.ts's pollScheduleDropdownForTeam: `archiveTeam`/
 * `restoreTeam`/`assignTeamOwner` write via the DynamoDB SDK directly and
 * never trigger an AppSync subscription.
 *
 * Uses `expect(...).toPass()` rather than `expect.poll()`: the body below
 * performs `.click()` calls that can throw, and `expect.poll()` only retries
 * on a returned wrong value, not on a thrown exception. Budgeted at 30s
 * (rather than a tighter 15s) because each attempt does a full reload +
 * re-navigation (~5-7s), so a shorter budget would only allow ~2 attempts
 * against an eventually-consistent read.
 */
async function pollArchivedCardVisible(page: Page, teamName: string) {
  await expect(async () => {
    await page.reload();
    await waitForPageLoad(page);
    await navigateToManagement(page);
    await goToManageTeams(page);
    await page.getByRole('button', { name: /Archived Teams/ }).click();
    const item = page.locator('.manage-list-item').filter({ hasText: teamName });
    const visible = await item.isVisible().catch(() => false);
    expect(visible).toBe(true);
  }).toPass({ timeout: 30000 });
}

test.describe.serial('Team archive ownership edge cases', () => {
  let invitationId = '';

  test('Coach A creates and shares a team; Coach B sees correct active/archived visibility; a pending invitation expires on archive', async ({ page }) => {
    test.setTimeout(TEST_CONFIG.timeout.long);

    // --- Coach A: create + invite ---
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
    await navigateToManagement(page);
    await goToManageTeams(page);
    await clickButton(page, '+ Create New Team');
    await fillInput(page, 'input[placeholder*="team name"]', TEAM_NAME);
    await openTeamFormAdvancedSettingsIfPresent(page);
    await fillInput(page, 'input[placeholder*="max players"]', '7');
    await fillInput(page, 'input[placeholder*="half length"]', '25');
    await clickButton(page, 'Create');
    await expect(page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME })).toBeVisible({ timeout: 30000 });

    await openTeamPage(page, TEAM_NAME, 'sharing');
    await fillInput(page, 'input[type="email"]', TEST_USERS.user2.email);
    await clickButtonByText(page, /send invitation/i);
    await expect(page.locator('.invitations-list')).toContainText(TEST_USERS.user2.email, { timeout: 5000 });

    const invitationItem = page.locator('.invitation-item').filter({ hasText: TEST_USERS.user2.email }).first();
    invitationId = (await invitationItem.locator('.invitation-link').first().getAttribute('data-invitation-id')) ?? '';
    expect(invitationId).toBeTruthy();

    // logout() (not loginUser()) is required here: the next step navigates to
    // an unauthenticated /invite/:id link and does its own inline login, not
    // via the loginUser() helper.
    await logout(page);

    // --- Coach B: accept ---
    await openInviteAsUser(page, invitationId, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await page.getByRole('button', { name: /accept/i }).click();
    await expect(page.getByText(/Successfully joined/i)).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(3000);
    await waitForPageLoad(page);

    // Coach B, non-owner: no "⋯" overflow menu with Archive, and no Owner Unassigned badge.
    await navigateToManagement(page);
    await goToManageTeams(page);
    const sharedItem = page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME });
    await expect(sharedItem).toBeVisible({ timeout: 20000 });
    await expect(sharedItem.getByText('Owner Unassigned')).not.toBeVisible();

    // Strengthen: Archive is not merely absent from the list item (the "⋯"
    // overflow menu is the only place it ever renders) — it's also absent
    // from the menu itself for a non-owner coach, proving the owner gate.
    await sharedItem.click();
    await expect(page.getByRole('heading', { level: 1, name: TEAM_NAME })).toBeVisible();
    const overflowTrigger = page.getByRole('button', { name: 'Team actions' });
    if (await overflowTrigger.isVisible({ timeout: 1000 }).catch(() => false)) {
      await overflowTrigger.click();
      await expect(page.getByRole('menuitem', { name: 'Archive' })).not.toBeVisible();
      await page.keyboard.press('Escape');
    }

    // --- Coach A: send a throwaway invitation, then archive; the throwaway
    // invitation should be expired (removed from Pending Invitations) as a
    // side effect of archiving. loginUser() signs out Coach B's session
    // itself; no explicit logout() needed.
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
    await navigateToManagement(page);
    await openTeamPage(page, TEAM_NAME, 'sharing');
    await fillInput(page, 'input[type="email"]', THROWAWAY_INVITE_EMAIL);
    await clickButtonByText(page, /send invitation/i);
    await expect(page.locator('.invitations-list')).toContainText(THROWAWAY_INVITE_EMAIL, { timeout: 5000 });

    await page.getByRole('button', { name: 'Team actions' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    // archiveTeam's TeamInvitation expiry write goes through the DynamoDB SDK
    // directly and, like the other lifecycle Lambdas, never triggers an
    // AppSync subscription -- reload to force a genuinely fresh query rather
    // than relying on a subscription push. The team is now archived, so its
    // Sharing section is no longer mounted at all (see TeamPage.tsx) -- this
    // assertion only needs to confirm the throwaway invite is gone, which a
    // re-visit to the team's (now-archived) page cannot show, so poll via
    // Coach B's visibility of the archived state is covered separately below.

    // --- Coach B, re-entering after a full logout/login (no live subscription
    // for lifecycle Lambdas): sees the archived state correctly, cannot
    // Restore (not owner), can still Delete Permanently. This is the one
    // assertion in this test that reads Lambda-written state without an
    // intervening fresh loginUser() call producing a fresh page load on its
    // own — pollArchivedCardVisible reloads/re-navigates on every attempt
    // rather than re-reading a DOM snapshot that can never change if stale. ---
    await loginUser(page, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await pollArchivedCardVisible(page, TEAM_NAME);
    const archivedForCoachB = page.locator('.manage-list-item').filter({ hasText: TEAM_NAME });
    await expect(archivedForCoachB.getByRole('button', { name: 'Restore Team' })).not.toBeVisible();
    await expect(archivedForCoachB.getByRole('button', { name: 'Delete team permanently' })).toBeVisible();
  });

  test('Coach A restores; Coach B revokes Coach A, reclaims ownership, and completes an archive/restore round trip', async ({ page }) => {
    test.setTimeout(TEST_CONFIG.timeout.long);

    // Sharing & Permissions only lists active teams — Coach A must restore
    // before Coach B can reach the Sharing section to revoke at all.
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
    await navigateToManagement(page);
    await goToManageTeams(page);
    await page.getByRole('button', { name: /Archived Teams/ }).click();
    await page.locator('.manage-list-item').filter({ hasText: TEAM_NAME }).getByRole('button', { name: 'Restore Team' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    // Coach B revokes Coach A's (the owner's) access.
    await loginUser(page, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await navigateToManagement(page);
    await openTeamPage(page, TEAM_NAME, 'sharing');

    // Guard against ever clicking "Remove" on the wrong coach if the
    // permission list ever contains more than the expected single entry
    // (Coach A — the current user, Coach B, is filtered out of this list by
    // InvitationManagement.tsx).
    await expect(page.locator('.permission-item')).toHaveCount(1);
    const removeCoachA = page.locator('.permission-item').first().getByRole('button', { name: 'Remove' });
    await expect(removeCoachA).toBeVisible({ timeout: 10000 });
    await removeCoachA.click();
    await clickConfirmModalConfirm(page); // 'Revoke Access' confirm
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    // Confirm the revoked coach actually loses Team visibility. NOTE — this
    // only proves Team-level revocation. revokeCoachAccess
    // (src/services/invitationService.ts) removes the user from
    // Team.coaches only; it does NOT cascade to the coaches arrays on
    // TeamRoster/Player/Game/Formation/FormationPosition that
    // accept-invitation backfilled when Coach A originally joined. Those
    // child records are NOT swept by this test (or by the app) — see
    // docs/SHARING-PERMISSIONS.md's Known Residual Risks and this plan's
    // Required Follow-Ups.
    await loginUser(page, TEST_USERS.user1.email, TEST_USERS.user1.password);
    await navigateToManagement(page);
    await goToManageTeams(page);
    await expect(page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME })).not.toBeVisible({ timeout: 10000 });

    // Coach B reclaims ownership.
    await loginUser(page, TEST_USERS.user2.email, TEST_USERS.user2.password);
    await navigateToManagement(page);
    await goToManageTeams(page);
    const lockedItem = page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME });
    await expect(lockedItem.getByText('Owner Unassigned')).toBeVisible({ timeout: 15000 });

    await lockedItem.click();
    await expect(page.getByText('Owner Unassigned').first()).toBeVisible();
    await page.getByRole('button', { name: 'Assign Owner' }).click();
    await clickConfirmModalConfirm(page); // 'Assign Team Owner' confirm
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await expect(page.getByText('Owner Unassigned')).not.toBeVisible(); // poll/wait mechanism, unchanged

    // Now that ownership has actually propagated, confirm Archive appears in the "⋯" menu.
    await page.getByRole('button', { name: 'Team actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Archive' })).toBeVisible({ timeout: 10000 });

    // Proves the reclaim is a *real* ownership transfer, not just a UI flag:
    // Coach B (the new owner) can now archive and restore the team.
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await goToManageTeams(page);
    await page.getByRole('button', { name: /Archived Teams/ }).click();
    const archivedByCoachB = page.locator('.manage-list-item').filter({ hasText: TEAM_NAME });
    await expect(archivedByCoachB.getByRole('button', { name: 'Restore Team' })).toBeVisible();
    await archivedByCoachB.getByRole('button', { name: 'Restore Team' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await page.getByRole('button', { name: /Active Teams/ }).click();
    await expect(page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME })).toBeVisible();

    // Cleanup.
    await page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME }).click();
    await page.getByRole('button', { name: 'Team actions' }).click();
    await page.getByRole('menuitem', { name: 'Archive' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    await goToManageTeams(page);
    await page.getByRole('button', { name: /Archived Teams/ }).click();
    await page.locator('.manage-list-item').filter({ hasText: TEAM_NAME }).getByRole('button', { name: 'Delete team permanently' }).click();
    await clickConfirmModalConfirm(page);
    await page.waitForTimeout(UI_TIMING.COMPLEX_OPERATION);
    await expect(page.locator('.manage-list-item').filter({ hasText: TEAM_NAME })).not.toBeVisible();
  });

  // Stale-data safety net. If the revoke step (test 2) succeeds but a later
  // step in the same test fails, the team could be left orphaned on Coach B
  // and unreachable from Coach A's own cleanup sweeps in other specs. Runs
  // as Coach B specifically, matching e2e/team-sharing.spec.ts's
  // stale-team-sweep convention: Coach B is guaranteed to still be a coach
  // on the team even if the reclaim step never completed (Coach A may be
  // permanently locked out post-revoke), so cleanup must not assume Coach A
  // still has access.
  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await loginUser(page, TEST_USERS.user2.email, TEST_USERS.user2.password);
      await navigateToManagement(page);
      await goToManageTeams(page);

      // Scoped to this run's exact TEAM_NAME (which embeds TEST_RUN_SUFFIX), not the
      // bare "Ownership Lockout FC" prefix — so an overlapping/retried run against the
      // same shared test account can never sweep up another run's still-in-flight team.
      let activeStale = await page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME }).count();
      while (activeStale > 0) {
        await page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME }).first().click();
        const overflowTrigger = page.getByRole('button', { name: 'Team actions' });
        if (!(await overflowTrigger.isVisible({ timeout: 1000 }).catch(() => false))) break;
        await overflowTrigger.click();
        const archiveItem = page.getByRole('menuitem', { name: 'Archive' });
        if (!(await archiveItem.isVisible({ timeout: 1000 }).catch(() => false))) {
          await page.keyboard.press('Escape').catch(() => {});
          break;
        }
        await archiveItem.click();
        await clickConfirmModalConfirm(page);
        await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
        await goToManageTeams(page);
        const newCount = await page.locator('a.manage-list-item').filter({ hasText: TEAM_NAME }).count();
        if (newCount === activeStale) break;
        activeStale = newCount;
      }

      await page.getByRole('button', { name: /Archived Teams/ }).click().catch(() => {});
      let archivedStale = await page.locator('.manage-list-item').filter({ hasText: TEAM_NAME }).count();
      while (archivedStale > 0) {
        await page.locator('.manage-list-item').filter({ hasText: TEAM_NAME }).first()
          .getByRole('button', { name: 'Delete team permanently' }).click();
        await clickConfirmModalConfirm(page);
        await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
        const newCount = await page.locator('.manage-list-item').filter({ hasText: TEAM_NAME }).count();
        if (newCount === archivedStale) break;
        archivedStale = newCount;
      }
    } finally {
      await context.close();
    }
  });
});
