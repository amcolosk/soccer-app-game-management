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
 * Pin Interface Mode to 'classic' for a fresh browser context, *before* the
 * first navigation. The stored default for a context with nothing saved is
 * 'new' (`UIVersionContext`'s own `readStoredVersion()`), under which
 * `/manage` now renders the Phase 3 Item 2 "My Team hub"
 * (`MyTeamHub`/`TeamList`/`TeamPage`) instead of `Management.tsx`'s
 * tab-based UI.
 *
 * Call this in `test.beforeEach` (before `navigateToApp`/`cleanupTestData`)
 * in any spec that drives `Management.tsx`'s own selectors directly
 * (`.management`, `clickManagementTab`, `.item-card`, `.team-card-wrapper`,
 * etc.) — those selectors only exist under 'classic' now. 'new'-mode
 * coverage of the equivalent flows lives in `e2e/my-team-hub.spec.ts` and
 * `e2e/formations-library.spec.ts`; `e2e/my-team-hub-classic-regression.spec.ts`
 * confirms 'classic' stays byte-identical to what these pinned specs exercise.
 */
export async function pinClassicUIVersion(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('teamtrack-ui-version', 'classic');
  });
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
    // Navigate to profile and sign out. Under Interface Mode 'classic',
    // Profile is a labeled bottom-nav <Link>; under 'new' (the stored
    // default), it's a top-right avatar <button> that opens a slide-over
    // wrapping the same sign-out control.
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

  // Under Interface Mode 'classic', Profile is a labeled bottom-nav <Link>; under
  // 'new' (the stored default), it's a top-right avatar <button> that opens a
  // slide-over wrapping the same sign-out control.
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
  await page.waitForSelector('.management', { timeout: 10000 });
  
  // Clean up teams first (which will clean up rosters)
  await clickManagementTab(page, 'Teams');
  await expect(page.getByRole('button', { name: '+ Create New Team' })).toBeVisible({ timeout: 5000 });
  // Wait for DynamoDB subscription to deliver items before counting
  await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
  
  const teamCards = page.locator('.item-card');
  const teamCount = await teamCards.count();

  // Teams no longer support swipe-to-delete (archive-first lifecycle — see
  // docs/plans/TEAM-ARCHIVE-STEP5-FRONTEND-UX.md). Archive every active card
  // left over from a previous run, then permanently delete everything under
  // the Archived Teams sub-tab. The archived-team sweep below runs
  // unconditionally, independent of `teamCount` (the active-team guard), so a
  // prior run that archived a team but crashed before deleting it still gets
  // cleaned up even when zero active teams remain.
  const cleanupTeamDialog = handleConfirmDialog(page, false);

  if (teamCount > 0) {
    console.log(`Found ${teamCount} team(s), archiving...`);
    const activeCards = page.locator('.team-card-wrapper:has(.item-card:not(.archived))');
    let activeCount = await activeCards.count();
    while (activeCount > 0) {
      // Archive now lives inside the team's Edit Team form (see
      // docs/plans/ISSUE-171-ARCHIVE-EDIT-FORM-RELOCATION.md), not on the card
      // itself — open Edit first, then click Archive at the page level.
      await activeCards.first().getByRole('button', { name: 'Edit team' }).click().catch(() => {});
      await page.getByRole('button', { name: 'Archive', exact: true }).click().catch(() => {});
      // Defensive: if this active card has no owner (legacy ownerless team), no
      // Archive button renders inside the opened edit form — close it so a
      // stuck-open form doesn't interfere with the next loop iteration's card
      // lookup. Scoped to the edit form specifically to avoid Playwright
      // strict-mode ambiguity with the ConfirmModal's own Cancel button.
      await page.locator('.create-form').getByRole('button', { name: 'Cancel' }).click().catch(() => {});
      await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
      const newCount = await page.locator('.team-card-wrapper:has(.item-card:not(.archived))').count();
      if (newCount === activeCount) break; // no Archive button (ownerless legacy team) or stuck; stop to avoid hanging
      activeCount = newCount;
    }
  }

  // Unconditional archived-team sweep — see note above; does not depend on teamCount.
  await page.getByRole('button', { name: /Archived Teams/ }).click().catch(() => {});
  let archivedCount = await page.locator('.item-card.archived').count();
  while (archivedCount > 0) {
    await page.getByRole('button', { name: 'Delete team permanently' }).first().click();
    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
    const newCount = await page.locator('.item-card.archived').count();
    if (newCount === archivedCount) break;
    archivedCount = newCount;
  }

  cleanupTeamDialog();
  console.log('✓ Teams archived and deleted');

  // Clean up players (now global)
  await clickManagementTab(page, 'Players');
  await expect(page.getByRole('button', { name: '+ Add Player' })).toBeVisible({ timeout: 5000 });
  // Wait for DynamoDB subscription to deliver items before counting
  await page.waitForTimeout(UI_TIMING.DATA_OPERATION);
  
  let playerCards = page.locator('.item-card');
  let playerCount = await playerCards.count();
  
  if (playerCount > 0) {
    console.log(`Found ${playerCount} player(s), deleting...`);
    
    const cleanupPlayerDialog = handleConfirmDialog(page, false);
    
    while (playerCount > 0) {
      await swipeToDelete(page, '.item-card');
      try {
        await expect(page.locator('.item-card')).not.toHaveCount(playerCount, { timeout: 5000 });
      } catch {
        break; // swipe didn't register; stop to avoid hanging
      }
      playerCards = page.locator('.item-card'); // Re-query to get updated list
      const newCount = await playerCards.count();
      if (newCount === playerCount) break;
      playerCount = newCount;
    }
    
    cleanupPlayerDialog();
    console.log('✓ Players deleted');
  }
  
  // Use page.goto to force a full SPA route change to /manage, remounting the
  // Management component and resetting all Amplify observeQuery subscription caches.
  // This avoids nav-link click issues with overlays (e.g. welcome-modal-overlay).
  console.log('Remounting Management component to reset subscription state...');
  await page.goto('/manage');
  await page.waitForSelector('.management', { timeout: 10000 });
  await page.waitForTimeout(1000);
  // Dismiss any overlays that may have appeared after navigation
  await closePWAPrompt(page);
  await closeWelcomeModal(page);

  // Clean up formations
  await clickManagementTab(page, 'Formations');
  await expect(page.getByRole('button', { name: '+ Create Formation' })).toBeVisible({ timeout: 5000 });
  
  let formationCards = page.locator('.item-card');
  let formationCount = await formationCards.count();
  
  if (formationCount > 0) {
    console.log(`Found ${formationCount} formation(s), deleting...`);
    
    const cleanupFormationDialog = handleConfirmDialog(page, false);
    
    let stuckCount = 0;
    while (formationCount > 0) {
      await swipeToDelete(page, '.item-card');
      try {
        await expect(page.locator('.item-card')).not.toHaveCount(formationCount, { timeout: 5000 });
      } catch {
        stuckCount++;
        if (stuckCount >= 3) break;
        console.log(`  Formation delete stuck, retrying... (attempt ${stuckCount}/3)`);
        await page.waitForTimeout(2000);
        continue;
      }
      formationCards = page.locator('.item-card'); // Re-query to get updated list
      const newCount = await formationCards.count();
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

  // Wait for Manage button to be visible. Under Interface Mode 'classic' the
  // bottom-nav tab is labeled "Manage"; under 'new' (the stored default) it's
  // relabeled "My Team" and repoints to the same /manage route.
  const manageButton = page.getByRole('link', { name: /manage/i }).or(page.getByRole('link', { name: /my team/i })).first();
  await manageButton.waitFor({ state: 'visible', timeout: 10000 });

  // Click Manage tab in bottom navigation
  await manageButton.click();
  await waitForPageLoad(page);
  
  // Wait for management page to load
  await page.waitForSelector('.management', { timeout: 5000 });
}

/**
 * Click a specific management tab (Teams, Formations, or Players)
 * @param page - Playwright page object
 * @param tabName - Name of the tab: 'Teams' | 'Formations' | 'Players' | 'Sharing' | 'App'
 */
export async function clickManagementTab(page: Page, tabName: 'Teams' | 'Formations' | 'Players' | 'Sharing' | 'App') {
  // Tab buttons are prefixed with a decorative icon (e.g. "🛡 Teams (3)"), so match the
  // name anywhere in the button text rather than anchoring to the very start.
  // eslint-disable-next-line security/detect-non-literal-regexp
  const tab = page.locator('button.management-tab', { hasText: new RegExp(tabName) });
  await tab.click();
  await expect(tab).toHaveClass(/active/, { timeout: 3000 });
}

/**
 * Phase 2 Item 4 ('new' Interface Mode, the stored default for a fresh
 * browser context): Max Players/Half Length/Formation on the create-team
 * form now live behind a closed-by-default "Advanced settings" disclosure.
 * Open it first if present; under 'classic' (no disclosure), these fields
 * are already visible and this is a no-op. Call this before filling any
 * of those fields directly, whether or not going through createTeam().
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
  
  // Make sure we're on the Management page
  const manageTab = page.locator('a.nav-item', { hasText: /Manage/i });
  if (await manageTab.isVisible({ timeout: 1000 }).catch(() => false)) {
    console.log('  Navigating to Management page...');
    await manageTab.click();
  }
  
  console.log('  Clicking Teams tab...');
  await clickManagementTab(page, 'Teams');
  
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
  await expect(page.locator('.item-card').filter({ hasText: teamData.name })).toBeVisible();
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
  
  await clickManagementTab(page, 'Formations');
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
    page.locator('.item-card, .formation-card').filter({ hasText: formationData.name }).first()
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
 * Assumes the caller is already on the Teams tab and the team card is visible.
 * @param page - Playwright page object
 * @param teamName - Name of the team to expand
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

  // Expand the team card to show roster section
  const teamCard = page.locator('.item-card').filter({ hasText: teamName });
  const expandButton = teamCard.locator('button[aria-label*="roster"]').first();
  await expandButton.click();

  // Click Add Player to Roster
  await page.getByRole('button', { name: '+ Add Player to Roster' }).click();
  await expect(page.locator('.create-form').first()).toBeVisible({ timeout: 5000 });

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

/**
 * Swipe an item to reveal the delete button and click it
 * This simulates the swipe-to-delete interaction for teams, players, and formations
 * @param page - Playwright page object
 * @param itemSelector - Selector for the item card to swipe
 */
export async function swipeToDelete(page: Page, itemSelector: string) {
  // Wait up to 5s for a matching element to be visible (handles async DynamoDB subscription loading)
  const itemCard = page.locator(itemSelector).first();
  const isVisible = await itemCard.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);
  if (!isVisible) {
    return;
  }

  await itemCard.scrollIntoViewIfNeeded();
  
  // Get the bounding box to calculate swipe coordinates
  const box = await itemCard.boundingBox();
  if (!box) {
    throw new Error('Could not get bounding box for item');
  }
  
  // Perform a mouse drag from right to left to reveal delete button
  // Start from 30% of the card width (text area, well away from right-side action buttons)
  const startX = box.x + box.width * 0.3;
  const startY = box.y + box.height / 2;
  const endX = startX - 100;
  const endY = startY;
  
  // Perform the drag operation
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 10 });
  await page.mouse.up();
  
  // Wait for animation to complete
  await page.waitForTimeout(UI_TIMING.STANDARD);
  
  // Click the delete button that's now visible
  const deleteButton = page.locator('.btn-delete-swipe').first();
  const deleteButtonVisible = await deleteButton
    .waitFor({ state: 'visible', timeout: 1000 })
    .then(() => true)
    .catch(() => false);
  if (!deleteButtonVisible) {
    return;
  }
  await deleteButton.click();
  await page.locator('.btn-delete-swipe').first().waitFor({ state: 'hidden', timeout: 2000 });
}