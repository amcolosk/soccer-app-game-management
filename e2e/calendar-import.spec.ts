import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { test, expect } from '@playwright/test';
import {
  clickButton,
  cleanupTestData,
  createTeam,
  navigateToApp,
  pinClassicUIVersion,
  waitForPageLoad,
  UI_TIMING,
} from './helpers';

/**
 * E2E smoke test for Calendar Feed Import Phase 2 (file-upload path — see
 * docs/plans/CALENDAR-FEED-GAME-IMPORT-PLAN.md, Test plan: "upload a
 * fixture .ics, assert the games appear on the home schedule"). Uses the
 * same reconstructed fixture the unit tests use — no network fetch, no
 * SSRF surface, and no dependency on the (deliberately never-committed)
 * live PlayMetrics feed URL.
 */
const dirname = path.dirname(fileURLToPath(import.meta.url));

const FIXTURE_PATH = path.resolve(
  dirname,
  '..',
  'amplify',
  'functions',
  'shared',
  'ical',
  '__fixtures__',
  'playmetrics-sample.ics',
);

// The fixture's events are hardcoded to Sept-Oct 2026. sync-team-calendar's
// handler (#188) never creates a new game for a feed event whose date has
// already passed, so once that year ages into the past every event here
// gets silently skipped, the dry-run sync looks like a no-op, and Home.tsx
// closes the import panel before the preview modal ever appears. Rewrite
// the fixture's year at upload time (its earliest event is Sept 6) so this
// keeps working regardless of when the suite runs.
function buildFutureIcsFixture(): Buffer {
  const raw = fs.readFileSync(FIXTURE_PATH, 'utf-8');
  const currentYear = new Date().getFullYear();
  const earliestEventThisYear = new Date(currentYear, 8, 6); // Sept 6
  const targetYear = earliestEventThisYear > new Date() ? currentYear : currentYear + 1;
  return Buffer.from(raw.replaceAll('2026', String(targetYear)), 'utf-8');
}

test.describe('Calendar Feed Import Smoke', () => {
  test('uploading a fixture .ics imports games onto the Home schedule', async ({ page }) => {
    test.setTimeout(120_000);

    const teamName = `Calendar Import Smoke ${Date.now()}`;

    // cleanupTestData/createTeam below drive Management.tsx's own selectors
    // directly — only present under 'classic' now that the stored default
    // ('new') renders the My Team hub at /manage. See pinClassicUIVersion.
    await pinClassicUIVersion(page);
    await navigateToApp(page);
    await cleanupTestData(page);
    await createTeam(page, { name: teamName, maxPlayers: '7', halfLength: '25' });

    await navigateToApp(page);
    await waitForPageLoad(page);

    await clickButton(page, '📅 Import from calendar');

    const teamSelect = page.getByLabel('Team to import games for');
    await expect(teamSelect).toBeVisible({ timeout: 5000 });
    await teamSelect.selectOption({ label: teamName });

    const fileInput = page.getByLabel('Calendar .ics file');
    await fileInput.setInputFiles({
      name: 'playmetrics-sample.ics',
      mimeType: 'text/calendar',
      buffer: buildFutureIcsFixture(),
    });

    // Preview modal: the fixture has 7 events, all new — never a no-op.
    const previewModal = page.locator('.calendar-import-preview-modal');
    await expect(previewModal).toBeVisible({ timeout: 15000 });
    await expect(previewModal.getByText(/will create 7 game/i)).toBeVisible();

    await previewModal.getByRole('button', { name: /^confirm$/i }).click();
    await expect(previewModal).not.toBeVisible({ timeout: 15000 });

    await page.waitForTimeout(UI_TIMING.DATA_OPERATION);

    // Spot-check a plain event and the feed-cancelled one, both under the
    // team we just imported into.
    await expect(page.getByText(`${teamName} vs BSC - MID-IOWA U13 BOYS`)).toBeVisible();
    const cancelledCard = page.locator('.game-card').filter({ hasText: 'Waukee Warriors' });
    await expect(cancelledCard).toBeVisible();
    await expect(cancelledCard.getByText(/cancelled by organizer/i)).toBeVisible();
  });
});
