import { Page, expect } from '@playwright/test';

/**
 * Helper functions for E2E tests
 */

/**
 * Wait for navigation and any loading states to complete
 */
export async function waitForPageLoad(page: Page) {
  await page.waitForLoadState('domcontentloaded');
  // Some routes keep long-lived network activity (subscriptions / SW), so
  // treat networkidle as best-effort instead of a hard requirement.
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => undefined);
  await closePWAPrompt(page);
  await closeWelcomeModal(page);
}

/**
 * Fill input and wait for React to update
 */
export async function fillInput(page: Page, selector: string, value: string) {
  await page.fill(selector, value);
}

/**
 * Click button and wait for action to complete
 */
export async function clickButton(page: Page, text: string) {
  // Prefer an exact name match. A string `name` is otherwise a case-insensitive
  // substring match, so 'Create' would also hit the onboarding nudge
  // ("Next: Create your team →"), which sits above the Management forms.
  const exactButtons = page.getByRole('button', { name: text, exact: true });
  const buttons = (await exactButtons.count()) > 0
    ? exactButtons
    : page.getByRole('button', { name: text });

  // Pick the first visible match to avoid strict mode conflicts when duplicate
  // button labels exist in the UI.
  const buttonCount = await buttons.count();
  let button = buttons.first();
  for (let i = 0; i < buttonCount; i++) {
    const candidate = buttons.nth(i);
    if (await candidate.isVisible().catch(() => false)) {
      button = candidate;
      break;
    }
  }

  // Scroll into view if needed, with center alignment to avoid bottom nav
  await button.scrollIntoViewIfNeeded();

  await button.click();
}

/**
 * Click button by text content (more flexible)
 */
export async function clickButtonByText(page: Page, text: string | RegExp) {
  await page.getByRole('button', { name: text }).click();
}

/**
 * Select option from dropdown
 */
export async function selectOption(page: Page, selector: string, value: string) {
  await page.selectOption(selector, value);
}

/**
 * Wait for element to be visible
 */
export async function waitForElement(page: Page, selector: string) {
  await page.waitForSelector(selector, { state: 'visible' });
}

/**
 * Get text content of element
 */
export async function getTextContent(page: Page, selector: string): Promise<string> {
  const element = await page.locator(selector);
  return (await element.textContent()) || '';
}

/**
 * Format time for display (MM:SS)
 */
export function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Parse time from display format (MM:SS) to seconds
 */
export function parseTime(timeString: string): number {
  const [mins, secs] = timeString.split(':').map(Number);
  return mins * 60 + secs;
}

/**
 * Close PWA update/offline prompt if it appears
 */
export async function closePWAPrompt(page: Page) {
  try {
    const overlay = page.locator('.update-prompt-overlay');
    if (await overlay.isVisible({ timeout: 2000 }).catch(() => false)) {
      console.log('Closing PWA prompt...');
      // Try to click OK or Later or Reload
      const okButton = overlay.locator('button:has-text("OK")');
      const laterButton = overlay.locator('button:has-text("Later")');
      const reloadButton = overlay.locator('button:has-text("Reload")');
      
      if (await okButton.isVisible()) {
        await okButton.click();
      } else if (await laterButton.isVisible()) {
        await laterButton.click();
      } else if (await reloadButton.isVisible()) {
        await reloadButton.click();
      }
      
      await expect(overlay).not.toBeVisible({ timeout: 5000 });
    }
  } catch {
    // Prompt may not appear or already closed
  }
}

/**
 * Close welcome modal overlay if it appears
 */
export async function closeWelcomeModal(page: Page) {
  try {
    const overlay = page.locator('.welcome-modal-overlay');
    if (await overlay.isVisible({ timeout: 2000 }).catch(() => false)) {
      const closeButton = page.locator('.welcome-modal-close');
      if (await closeButton.isVisible({ timeout: 1000 }).catch(() => false)) {
        await closeButton.click();
      } else {
        await overlay.click({ force: true });
      }

      await expect(overlay).not.toBeVisible({ timeout: 5000 });
    }

    // Dismiss quick-start checklist card if present, since it can intercept
    // or obscure interactions around the schedule game controls.
    const checklistDismiss = page.locator('.quick-start-dismiss');
    if (await checklistDismiss.isVisible({ timeout: 1000 }).catch(() => false)) {
      await checklistDismiss.click();
      await expect(page.locator('.quick-start-dismiss')).not.toBeVisible({ timeout: 2000 });
    }
  } catch {
    // Modal may not appear or already closed
  }
}

/**
 * Login user with email and password
 */
export async function loginUser(page: Page, email: string, password: string) {
  await page.goto('/');
  await waitForPageLoad(page);

  const authEmailInput = page.locator('input[name="username"], input[type="email"]').first();

  // AppRoot is lazy-loaded and restores the Cognito session asynchronously, so right after
  // navigation none of the three possible screens (signed-in app, landing page, auth form)
  // may have rendered yet -- on a cold dev server (first test of a run) or a slow session
  // restore. `isVisible()` is a point-in-time check that does not wait, so wait for one of
  // them before deciding which state we're in.
  const bottomNav = page.locator('.bottom-nav');
  await bottomNav
    .or(authEmailInput)
    .or(page.getByRole('button', { name: /Log In|Get Started/i }).first())
    .first()
    .waitFor({ state: 'visible', timeout: 60000 })
    .catch(() => undefined);

  // Check if already logged in (bottom nav visible)
  if (await bottomNav.isVisible().catch(() => false)) {
    console.log('User already logged in, signing out...');
    // Navigate to profile and sign out. Profile is a top-right avatar
    // <button> that opens a slide-over wrapping the sign-out control.
    await page.getByRole('link', { name: /profile/i }).or(page.getByRole('button', { name: /profile/i })).first().click();
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect
      .poll(async () => {
        if (await authEmailInput.isVisible().catch(() => false)) {
          return 'auth';
        }

        const headerLogin = page.getByRole('banner').getByRole('button', { name: 'Log In' });
        if (await headerLogin.isVisible().catch(() => false)) {
          return 'landing';
        }

        return 'transitioning';
      }, { timeout: 15000, message: 'Expected sign-out to return to either landing page or auth form' })
      .not.toBe('transitioning');
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (await authEmailInput.isVisible({ timeout: 1000 }).catch(() => false)) {
      break;
    }

    const loginButtons = [
      page.getByRole('banner').getByRole('button', { name: 'Log In' }).first(),
      page.getByRole('button', { name: /^Log In$/i }).first(),
      page.getByRole('button', { name: /Get Started Free|Get Started/i }).first(),
    ];

    let clickedLogin = false;
    for (const button of loginButtons) {
      if (!(await button.isVisible({ timeout: 500 }).catch(() => false))) {
        continue;
      }

      console.log(`Opening auth form (attempt ${attempt}/3)...`);
      await button.click();
      clickedLogin = true;
      break;
    }

    if (!clickedLogin) {
      break;
    }

    await authEmailInput.waitFor({ state: 'visible', timeout: 15000 }).catch(() => undefined);
    await closePWAPrompt(page);
    await closeWelcomeModal(page);
  }

  // Wait for auth UI to load
  await authEmailInput.waitFor({ state: 'visible', timeout: 15000 });
  
  // Enter credentials
  await fillInput(page, 'input[name="username"], input[type="email"]', email);
  await fillInput(page, 'input[name="password"], input[type="password"]', password);
  
  // Submit
  await clickButton(page, 'Sign in');

  // Click Skip Verification if it appears (wait longer for it to load)
  // try {
  //   await page.waitForSelector('button:has-text("Skip")', { timeout: 5000 });
  //   await clickButton(page, 'Skip');
  //   console.log('Clicked Skip on email verification');
  // } catch (e) {
  //   // Skip button may not appear if already verified
  //   console.log('No Skip button found - user may already be verified');
  // }
  
  // Wait for successful login
  await waitForPageLoad(page);
  
  // Wait for the app to be ready (bottom nav visible)
  await page.waitForSelector('.bottom-nav', { timeout: 30000 });
  
  // Close PWA update/offline prompt if it appears
  await closePWAPrompt(page);
  await closeWelcomeModal(page);
}

/**
 * Sign out via the Profile tab, if currently signed in. Tolerant of already
 * being signed out. Most call sites don't need this before `loginUser` — that
 * helper already signs out any existing session as part of logging in — this
 * is only needed when the next step is *not* an immediate `loginUser` call
 * (e.g., navigating to an unauthenticated `/invite/:id` link).
 */
export async function logout(page: Page) {
  // Wait (not just peek) for the signed-in shell: right after navigation the session may
  // still be restoring. If it never appears we are already signed out.
  const bottomNav = page.locator('.bottom-nav');
  const signedIn = await bottomNav
    .waitFor({ state: 'visible', timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!signedIn) {
    return;
  }

  // Profile is a top-right avatar <button> that opens a slide-over wrapping
  // the sign-out control.
  await page.getByRole('link', { name: /profile/i }).or(page.getByRole('button', { name: /profile/i })).first().click();
  await page.getByRole('button', { name: /sign out/i }).click();

  // Confirm the session actually ended (a skipped/failed sign-out would otherwise leave the
  // previous user's session active for whatever the caller does next).
  await expect(bottomNav).toBeHidden({ timeout: 15000 });
  await waitForPageLoad(page);
}

/**
 * Open an /invite/:id link as `email` and leave the page on the invitation screen, signed in.
 *
 * Handles every state the link can land in -- signed out (landing page, then auth form) or
 * already signed in as the invitee. Waits for the lazy-loaded app to render before deciding
 * which state it is in: peeking with `isVisible({ timeout })` does not wait, and skipping the
 * sign-in silently leaves the previous coach's session active (the invite is then "not found").
 */
export async function openInviteAsUser(page: Page, invitationId: string, email: string, password: string) {
  const invitePath = `/invite/${invitationId}`;
  await page.goto(invitePath);
  await waitForPageLoad(page);

  const headerLogin = page.getByRole('banner').getByRole('button', { name: 'Log In' });
  const authEmailInput = page.locator('input[name="username"], input[type="email"]').first();
  const acceptButton = page.getByRole('button', { name: /accept/i });
  await headerLogin.or(authEmailInput).or(acceptButton).first().waitFor({ state: 'visible', timeout: 30000 });

  if (await headerLogin.isVisible().catch(() => false)) {
    await headerLogin.click();
    await waitForPageLoad(page);
  }

  if (await authEmailInput.isVisible().catch(() => false)) {
    await fillInput(page, 'input[name="username"], input[type="email"]', email);
    await fillInput(page, 'input[name="password"], input[type="password"]', password);
    await clickButton(page, 'Sign in');

    const skipButton = page.locator('button:has-text("Skip")');
    await skipButton.waitFor({ state: 'visible', timeout: 2000 }).then(() => skipButton.click()).catch(() => undefined);

    // The invite screen has no bottom nav, so "signed in" is the auth form going away.
    await expect(authEmailInput).toBeHidden({ timeout: 30000 });
    await waitForPageLoad(page);
    // Amplify auth redirects to '/' after sign-in; navigate back to the invite URL.
    await page.goto(invitePath);
    await waitForPageLoad(page);
  }
}

/**
 * Navigate to the app and wait for it to be ready.
 * Use instead of loginUser when the smoke project provides stored auth state.
 */
export async function navigateToApp(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await closePWAPrompt(page);
  await closeWelcomeModal(page);
  await expect(page.locator('.bottom-nav')).toBeVisible({ timeout: 10000 });
}

/**
 * Clean up all test data (players, games, teams, seasons, formations)
 * Should be called after navigating to Management page
 */
export async function cleanupTestData(page: Page) {
  console.log('Cleaning up test data...');

  // Close overlays that can intercept bottom-nav clicks.
  await closePWAPrompt(page);
  await closeWelcomeModal(page);

  // Use direct route navigation to avoid overlay interception on nav clicks.
  await page.goto('/manage');
  await page.waitForSelector('.team-list', { timeout: 10000 });

  const cleanupTeamDialog = handleConfirmDialog(page, false);

  // Archive every active team (one at a time, via each team's own TeamPage
  // "⋯" overflow menu -- there is no inline archive affordance on the
  // TeamList card itself under the new UI).
  await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
  let activeLinks = page.locator('a.manage-list-item');
  let activeCount = await activeLinks.count();
  while (activeCount > 0) {
    await activeLinks.first().click();
    await page.waitForSelector('.team-page', { timeout: 10000 });
    const actionsButton = page.getByRole('button', { name: 'Team actions' });
    if (await actionsButton.isVisible({ timeout: 2000 }).catch(() => false)) {
      await actionsButton.click();
      const archiveItem = page.getByRole('menuitem', { name: 'Archive' });
      if (await archiveItem.isVisible({ timeout: 2000 }).catch(() => false)) {
        await archiveItem.click();
        await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
    await page.goto('/manage');
    await page.waitForSelector('.team-list', { timeout: 10000 });
    await page.waitForTimeout(UI_TIMING.QUICK);
    const newLinks = page.locator('a.manage-list-item');
    const newCount = await newLinks.count();
    if (newCount === activeCount) break; // ownerless legacy team with no Archive action; stop to avoid hanging
    activeLinks = newLinks;
    activeCount = newCount;
  }

  // Permanently delete every archived team.
  await page.getByRole('button', { name: /Archived Teams/ }).click().catch(() => {});
  let archivedCount = await page.locator('.manage-list-item').filter({ hasText: 'Archived' }).count();
  while (archivedCount > 0) {
    await page.getByRole('button', { name: 'Delete team permanently' }).first().click();
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    const newCount = await page.locator('.manage-list-item').filter({ hasText: 'Archived' }).count();
    if (newCount === archivedCount) break;
    archivedCount = newCount;
  }

  cleanupTeamDialog();
  console.log('✓ Teams archived and deleted');

  // Clean up players (now global)
  await page.goto('/manage/players');
  await expect(page.getByRole('button', { name: '+ Add Player' })).toBeVisible({ timeout: 10000 });
  // Wait for DynamoDB subscription to deliver items before counting
  await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

  let playerCount = await page.locator('.manage-list-item').count();

  if (playerCount > 0) {
    console.log(`Found ${playerCount} player(s), deleting...`);

    const cleanupPlayerDialog = handleConfirmDialog(page, false);

    while (playerCount > 0) {
      const deleteButton = page.getByRole('button', { name: 'Delete player' }).first();
      if (!(await deleteButton.isVisible({ timeout: 2000 }).catch(() => false))) break;
      await deleteButton.click();
      try {
        await expect(page.locator('.manage-list-item')).not.toHaveCount(playerCount, { timeout: 5000 });
      } catch {
        break; // delete didn't register; stop to avoid hanging
      }
      const newCount = await page.locator('.manage-list-item').count();
      if (newCount === playerCount) break;
      playerCount = newCount;
    }

    cleanupPlayerDialog();
    console.log('✓ Players deleted');
  }

  // Clean up formations (teams must already be gone, or a still-in-use
  // formation refuses to delete -- see FormationsLibrary's handleDeleteFormation).
  await page.goto('/manage/formations');
  await expect(page.getByRole('button', { name: '+ Create Formation' })).toBeVisible({ timeout: 10000 });

  let formationCount = await page.locator('.manage-list-item').count();

  if (formationCount > 0) {
    console.log(`Found ${formationCount} formation(s), deleting...`);

    const cleanupFormationDialog = handleConfirmDialog(page, false);

    let stuckCount = 0;
    while (formationCount > 0) {
      const deleteButton = page.getByRole('button', { name: 'Delete formation' }).first();
      if (!(await deleteButton.isVisible({ timeout: 2000 }).catch(() => false))) break;
      await deleteButton.click();
      try {
        await expect(page.locator('.manage-list-item')).not.toHaveCount(formationCount, { timeout: 5000 });
      } catch {
        stuckCount++;
        if (stuckCount >= 3) break;
        console.log(`  Formation delete stuck, retrying... (attempt ${stuckCount}/3)`);
        await page.waitForTimeout(2000);
        continue;
      }
      const newCount = await page.locator('.manage-list-item').count();
      if (newCount === formationCount) {
        stuckCount++;
        if (stuckCount >= 3) break;
        console.log(`  Formation delete stuck, retrying... (attempt ${stuckCount}/3)`);
        await page.waitForTimeout(2000);
      } else {
        stuckCount = 0;
        formationCount = newCount;
      }
    }

    cleanupFormationDialog();
    console.log('✓ Formations deleted');
  }
}

/**
 * Team Management Test Suite
 */

export async function navigateToManagement(page: Page) {
  // Close PWA prompt if it's still showing
  await closePWAPrompt(page);
  await closeWelcomeModal(page);

  // Wait for any loading state to disappear
  const loadingIndicator = page.getByText('Loading...', { exact: true });
  if (await loadingIndicator.isVisible({ timeout: 2000 }).catch(() => false)) {
    await expect(loadingIndicator).not.toBeVisible({ timeout: 10000 });
  }

  // Wait for the "My Team" bottom-nav tab to be visible, then click it.
  const manageButton = page.getByRole('link', { name: /my team/i }).first();
  await manageButton.waitFor({ state: 'visible', timeout: 10000 });

  await manageButton.click();
  await waitForPageLoad(page);

  // Wait for the My Team hub's team-list landing page to load.
  await page.waitForSelector('.team-list', { timeout: 5000 });
}

/**
 * Navigate to the My Team hub's team-list landing page (`/manage`,
 * `TeamList`). Equivalent of the old `clickManagementTab(page, 'Teams')`
 * under the new UI, which uses separate routes rather than tabs.
 */
export async function goToManageTeams(page: Page) {
  await page.goto('/manage');
  await page.waitForSelector('.team-list', { timeout: 10000 });
}

/**
 * Navigate to the standalone Players destination (`/manage/players`,
 * `AllPlayersView`). Equivalent of the old `clickManagementTab(page,
 * 'Players')`.
 */
export async function goToManagePlayers(page: Page) {
  await page.goto('/manage/players');
  await page.waitForSelector('.all-players-view', { timeout: 10000 });
}

/**
 * Navigate to the standalone Formations library (`/manage/formations`,
 * `FormationsLibrary`). Equivalent of the old `clickManagementTab(page,
 * 'Formations')`.
 */
export async function goToManageFormations(page: Page) {
  await page.goto('/manage/formations');
  await page.waitForSelector('.formations-library', { timeout: 10000 });
}

/**
 * Open a team's `TeamPage` (`/manage/:teamId`) by clicking its card from the
 * team-list landing page, and (optionally) jump to one of its sections via
 * the sticky mini-nav. Equivalent of the old `clickManagementTab(page,
 * 'Sharing')` + expand-team-card flow, which no longer exists -- Sharing
 * is a section of a specific team's page now, not a cross-team tab.
 */
export async function openTeamPage(page: Page, teamName: string, section?: 'formation' | 'roster' | 'sharing' | 'calendar') {
  if (!(await page.locator('.team-page').isVisible({ timeout: 500 }).catch(() => false))) {
    await goToManageTeams(page);
  }
  const teamLink = page.locator('a.manage-list-item').filter({ hasText: teamName }).first();
  if (await teamLink.isVisible({ timeout: 2000 }).catch(() => false)) {
    await teamLink.click();
    await page.waitForSelector('.team-page', { timeout: 10000 });
  }
  if (section) {
    const sectionLabel = section.charAt(0).toUpperCase() + section.slice(1);
    await page.getByRole('navigation', { name: /jump to section/i }).getByRole('button', { name: sectionLabel }).click();
  }
}

/**
 * Archive a team (via its `TeamPage` "⋯" overflow menu) and then
 * permanently delete it from the Archived Teams view. Equivalent of the
 * old classic-markup "open Edit team form -> Archive -> Archived Teams tab
 * -> Delete team permanently" sequence used throughout cleanup code.
 */
export async function archiveAndDeleteTeam(page: Page, teamName: string) {
  await openTeamPage(page, teamName);
  await page.getByRole('button', { name: 'Team actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await clickConfirmModalConfirm(page);
  await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

  await goToManageTeams(page);
  await page.getByRole('button', { name: /Archived Teams/ }).click();
  await page.locator('.manage-list-item').filter({ hasText: teamName })
    .getByRole('button', { name: 'Delete team permanently' }).click();
  await clickConfirmModalConfirm(page);
  await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
}

/**
 * Click a `.manage-list-item`'s delete ("✕") button, identified by its
 * accessible label and filtered by visible text (e.g. a player/formation
 * name). Equivalent of the old swipe-to-reveal-then-click
 * `swipeToDelete(page, itemSelector)` -- the new UI has no swipe-to-delete
 * gesture, only an always-visible "✕" button per `.manage-list-item`.
 */
export async function deleteManageListItem(page: Page, itemText: string, deleteButtonLabel: string) {
  const item = page.locator('.manage-list-item').filter({ hasText: itemText }).first();
  await item.locator('button', { hasText: '✕' }).or(item.getByRole('button', { name: deleteButtonLabel })).first().click();
}

/**
 * Open the create-team form's "Advanced settings" disclosure (Max
 * Players/Half Length/Sport/Game Format/Formation) if it's present and
 * closed. Call this before filling any of those fields directly, whether
 * or not going through createTeam().
 */
export async function openTeamFormAdvancedSettingsIfPresent(page: Page) {
  const advancedToggle = page.getByRole('button', { name: /Advanced settings/i });
  if (await advancedToggle.isVisible({ timeout: 1000 }).catch(() => false)) {
    console.log('  Opening Advanced settings...');
    await advancedToggle.click();
    await expect(page.locator('input[placeholder*="max players"]')).toBeVisible({ timeout: 5000 });
  }
}

/**
 * Create a new team
 * @param page - Playwright page object
 * @param teamData - Team data object with name, maxPlayers, and halfLength
 * @param formationName - Optional formation name to select (with player count, e.g., "3-3-1 (7 players)")
 */
export async function createTeam(
  page: Page,
  teamData: { name: string; maxPlayers: string; halfLength: string },
  formationName?: string
) {
  console.log(`Creating team: ${teamData.name}...`);

  // Make sure we're on the My Team hub's team-list landing page.
  if (!(await page.locator('.team-list').isVisible({ timeout: 1000 }).catch(() => false))) {
    console.log('  Navigating to /manage...');
    await page.goto('/manage');
    await page.waitForSelector('.team-list', { timeout: 10000 });
  }

  console.log('  Clicking Create New Team button...');
  await clickButton(page, '+ Create New Team');
  await expect(page.locator('.create-form').first()).toBeVisible({ timeout: 5000 });

  await openTeamFormAdvancedSettingsIfPresent(page);

  console.log('  Filling team form...');
  await fillInput(page, 'input[placeholder*="team name"]', teamData.name);
  await fillInput(page, 'input[placeholder*="max players"]', teamData.maxPlayers);
  await fillInput(page, 'input[placeholder*="half length"]', teamData.halfLength);
  console.log(`    Name: ${teamData.name}, MaxPlayers: ${teamData.maxPlayers}, HalfLength: ${teamData.halfLength}`);

  // Select formation if provided
  if (formationName) {
    console.log(`  Selecting formation: ${formationName}...`);
    const formationSelect = page.getByLabel('Formation');
    await formationSelect.selectOption({ label: formationName });
  }

  console.log('  Clicking Create button...');
  await clickButton(page, 'Create');

  console.log('  Verifying team was created...');

  // Verify team was created
  await expect(page.locator('.manage-list-item').filter({ hasText: teamData.name })).toBeVisible();
  console.log(`✓ Team created: ${teamData.name}`);
}

/**
 * Create a new formation with positions
 * @param page - Playwright page object
 * @param formationData - Formation data object with name, playerCount, and positions array
 */
export async function createFormation(
  page: Page,
  formationData: {
    name: string;
    playerCount: string;
    positions: Array<{ name: string; abbreviation: string; role: 'GOALKEEPER' | 'DEFENDER' | 'MIDFIELDER' | 'FORWARD' }>;
  }
) {
  console.log(`Creating formation: ${formationData.name}...`);

  if (!(await page.locator('.formations-library').isVisible({ timeout: 1000 }).catch(() => false))) {
    await page.goto('/manage/formations');
    await page.waitForSelector('.formations-library', { timeout: 10000 });
  }
  await clickButton(page, '+ Create Formation');
  // No explicit waitForTimeout needed here: page.fill() auto-waits for the input to be actionable.
  await fillInput(page, 'input[placeholder*="Formation Name"]', formationData.name);
  await fillInput(page, 'input[placeholder*="Number of Players on Field"]', formationData.playerCount);

  // Positions auto-populate when playerCount is entered — fill each slot by index
  await expect(page.locator('.position-row')).toHaveCount(parseInt(formationData.playerCount), { timeout: 5000 });
  const positionRows = page.locator('.position-row');
  for (let i = 0; i < formationData.positions.length; i++) {
    const row = positionRows.nth(i);
    await row.locator('input[placeholder*="Position Name"]').fill(formationData.positions[i].name);
    await row.locator('input[placeholder*="Abbr"]').fill(formationData.positions[i].abbreviation);
    await row.locator('select').selectOption(formationData.positions[i].role);
  }

  await clickButton(page, 'Create');

  // Verify formation was created
  await expect(
    page.locator('.manage-list-item').filter({ hasText: formationData.name }).first()
  ).toBeVisible({ timeout: 10000 });

  // Extended wait to ensure positions propagate to DynamoDB replicas
  // Formation positions are written asynchronously and may not be immediately
  // visible on eventually consistent reads
  await page.waitForTimeout(3000);

  console.log(`✓ Formation created: ${formationData.name}`);
}

/**
 * UI timing constants for consistent wait patterns across tests
 */
export const UI_TIMING = {
  /** Short delay for simple UI updates (100ms) */
  INSTANT: 100,
  /** Standard delay for form inputs and minor updates (200ms) */
  QUICK: 200,
  /** Medium delay for tab switches and modal animations (300ms) */
  STANDARD: 300,
  /** Longer delay for navigation and page loads (500ms) */
  NAVIGATION: 500,
  /** Extended delay for data operations and async updates (1000ms) */
  DATA_OPERATION: 1000,
  /** Extra long delay for complex operations (1500ms) */
  COMPLEX_OPERATION: 1500,
} as const;

/**
 * Wait for UI to update after an action
 * @param page - Playwright page object
 * @param duration - Optional duration in ms (defaults to UI_TIMING.STANDARD)
 */
export async function waitForUIUpdate(page: Page, duration: number = UI_TIMING.STANDARD) {
  await page.waitForTimeout(duration);
}

/**
 * Set up automatic confirmation for ConfirmModal dialogs.
 * Clicks the confirm button whenever a confirm modal appears.
 * Returns a cleanup function to stop auto-confirming.
 * @param page - Playwright page object
 * @param logMessage - Whether to log confirmation (default: true)
 * @returns Cleanup function to stop the observer
 */
export function handleConfirmDialog(page: Page, logMessage: boolean = true): () => void {
  let active = true;

  const poll = async () => {
    while (active) {
      try {
        const confirmBtn = page.locator('.confirm-btn--confirm');
        if (await confirmBtn.isVisible({ timeout: 200 }).catch(() => false)) {
          if (logMessage) {
            const message = await page.locator('.confirm-message').textContent().catch(() => '');
            console.log(`  Confirming: ${message}`);
          }
          await confirmBtn.click();
          await page.waitForTimeout(100);
        }
        await page.waitForTimeout(200);
      } catch {
        // ignore errors during polling (including "Test ended")
        break;
      }
    }
  };

  poll(); // fire and forget

  return () => {
    active = false;
  };
}

/**
 * Set up automatic dismissal for ConfirmModal dialogs.
 * Clicks the cancel button whenever a confirm modal appears.
 * Returns a cleanup function to stop auto-dismissing.
 * @param page - Playwright page object
 * @param logMessage - Whether to log dismissal (default: true)
 * @returns Cleanup function to stop the observer
 */
export function handleDismissDialog(page: Page, logMessage: boolean = true): () => void {
  let active = true;

  const poll = async () => {
    while (active) {
      try {
        const cancelBtn = page.locator('.confirm-btn--cancel');
        if (await cancelBtn.isVisible({ timeout: 200 }).catch(() => false)) {
          if (logMessage) {
            const message = await page.locator('.confirm-message').textContent().catch(() => '');
            console.log(`  Dismissing: ${message}`);
          }
          await cancelBtn.click();
          await page.waitForTimeout(100);
        }
        await page.waitForTimeout(200);
      } catch {
        // ignore errors during polling (including "Test ended")
        break;
      }
    }
  };

  poll(); // fire and forget

  return () => {
    active = false;
  };
}

/**
 * Wait for a ConfirmModal to appear and click the confirm button.
 * @param page - Playwright page object
 */
export async function clickConfirmModalConfirm(page: Page) {
  await page.locator('.confirm-overlay').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('.confirm-btn--confirm').click();
  await expect(page.locator('.confirm-overlay')).not.toBeVisible({ timeout: 3000 });
}

/**
 * Wait for a ConfirmModal to appear and click the cancel button.
 * @param page - Playwright page object
 */
export async function clickConfirmModalCancel(page: Page) {
  await page.locator('.confirm-overlay').waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('.confirm-btn--cancel').click();
  await expect(page.locator('.confirm-overlay')).not.toBeVisible({ timeout: 3000 });
}

/**
 * Add a player to a team's roster.
 * Navigates to the team's `TeamPage` (`/manage/:teamId`) if not already
 * there -- the new UI has no inline-expandable team card, roster add is a
 * modal opened directly from the team's own Roster section.
 * @param page - Playwright page object
 * @param teamName - Name of the team whose roster to add to
 * @param playerFullName - "FirstName LastName" as it appears in the dropdown
 * @param playerNumber - Jersey number (1-99)
 */
export async function addPlayerToRoster(
  page: Page,
  teamName: string,
  playerFullName: string,
  playerNumber: string,
) {
  console.log(`Adding ${playerFullName} (#${playerNumber}) to ${teamName} roster...`);

  await openTeamPage(page, teamName, 'roster');

  // Click Add Player to Roster
  await page.getByRole('button', { name: '+ Add Player to Roster' }).click();
  await expect(page.getByRole('dialog', { name: /add player to roster/i })).toBeVisible({ timeout: 5000 });

  // Select the player from the dropdown
  const rosterPlayerSelect = page.locator('.create-form select').first();
  await expect(rosterPlayerSelect).toBeVisible({ timeout: 5000 });
  await expect(async () => {
    const options = await rosterPlayerSelect.locator('option').allTextContents();
    expect(options.some((option) => option.includes(playerFullName))).toBeTruthy();
  }).toPass({ timeout: 10000 });
  await rosterPlayerSelect.selectOption({ label: playerFullName });

  // Enter jersey number
  await page.fill('input[placeholder*="Player Number"]', playerNumber);
  // Retained: no subsequent assertion before the Add click; this gives React time to
  // process the jersey number input change before the form is submitted.
  await page.waitForTimeout(UI_TIMING.QUICK);

  // Submit
  const addButton = page.locator('.create-form .form-actions .btn-primary', { hasText: 'Add' }).first();
  await addButton.click();

  console.log(`✓ Added ${playerFullName} to ${teamName} roster`);
}
