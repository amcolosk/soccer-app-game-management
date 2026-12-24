import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import '../test/mockAmplifyClient';
import { Management } from './Management';
import { renderWithProviders } from '../test/renderWithProviders';
import {
  managementModelMocks,
  managementUiMocks,
  resetManagementHarness,
  setAmplifyQueryData,
  setConfirmResult,
  setSwipedItemId,
} from '../test/mockAmplifyClient';
import { teamFixture, formationFixture } from '../test/fixtures/managementFixtures';
import type { ManagementQueryFixtures } from '../test/fixtures/managementFixtures';
import { OnboardingProvider, useOnboarding } from '../contexts/OnboardingContext';
import { UIVersionProvider, useUIVersion } from '../contexts/UIVersionContext';

/** Seeds an OnboardingContext.signals baseline (or leaves it null) and
 * Interface Mode version before Management mounts underneath. */
function OnboardingSeed({ baseline, children }: { baseline: boolean[] | null; children: React.ReactNode }) {
  const { setSignals } = useOnboarding();
  const { setVersion } = useUIVersion();

  React.useEffect(() => {
    setVersion('new');
    if (baseline) {
      setSignals(baseline);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <>{children}</>;
}

function renderManagementWithOnboarding(baseline: boolean[] | null, queryData: Partial<ManagementQueryFixtures> = {}) {
  resetManagementHarness();
  setAmplifyQueryData(queryData);
  setConfirmResult(true);
  setSwipedItemId(null);

  return render(
    <MemoryRouter>
      <UIVersionProvider>
        <OnboardingProvider>
          <OnboardingSeed baseline={baseline}>
            <Management />
          </OnboardingSeed>
        </OnboardingProvider>
      </UIVersionProvider>
    </MemoryRouter>
  );
}

/** Renders Management under a real UIVersionProvider pinned to the given
 * Interface Mode version (Phase 2 items 3/4's describe.each(['classic',
 * 'new']) convention). localStorage is the real, unmocked source
 * UIVersionProvider reads on mount -- cleared in afterEach below so it
 * doesn't leak into other test files/tests in this file. */
function renderManagementAs(version: 'classic' | 'new', queryData: Partial<ManagementQueryFixtures> = {}) {
  resetManagementHarness();
  setAmplifyQueryData(queryData);
  setConfirmResult(true);
  setSwipedItemId(null);
  localStorage.setItem('teamtrack-ui-version', version);

  return render(
    <MemoryRouter>
      <UIVersionProvider>
        <Management />
      </UIVersionProvider>
    </MemoryRouter>
  );
}

const mockSyncTeamCalendar = vi.hoisted(() => vi.fn());
vi.mock('../services/calendarSyncService', () => ({
  syncTeamCalendar: mockSyncTeamCalendar,
  unlinkTeamCalendar: vi.fn(),
}));

// jsdom doesn't implement scrollIntoView; the formation cross-link scrolls
// to the target row after switching tabs.
Element.prototype.scrollIntoView = vi.fn();

describe('Management', () => {
  beforeEach(() => {
    managementUiMocks.helpFab.setHelpContext.mockClear();
    mockSyncTeamCalendar.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.removeItem('teamtrack-ui-version');
  });

  it('renders tab navigation (smoke)', () => {
    renderWithProviders(<Management />);
    expect(screen.getByRole('button', { name: /^🛡 teams/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /formations/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /players/i })).toBeInTheDocument();
  });

  it('shows an icon on every tab pill', () => {
    renderWithProviders(<Management />);
    expect(screen.getByRole('button', { name: /^🛡 Teams/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^📐 Formations/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^👤 Players/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^🔗 Sharing/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^⚙️ App/ })).toBeInTheDocument();
  });

  it('shows the formation cross-link only when a team has a formation assigned', () => {
    renderWithProviders(<Management />, {
      queryData: {
        Team: [
          teamFixture({ id: 'team-with-formation', name: 'Thunder FC', formationId: 'formation-1' }),
          teamFixture({ id: 'team-no-formation', name: 'Lightning FC', formationId: null }),
        ],
        Formation: [formationFixture({ id: 'formation-1', name: '4-3-3' })],
      },
    });

    expect(screen.getByRole('button', { name: /uses formation: 4-3-3 · edit/i })).toBeInTheDocument();
    // Only one cross-link should render (for the team with a formation).
    expect(screen.getAllByRole('button', { name: /uses formation/i })).toHaveLength(1);
  });

  it('clicking the formation cross-link switches to the Formations tab and scrolls to the target row', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Management />, {
      queryData: {
        Team: [
          teamFixture({ id: 'team-with-formation', name: 'Thunder FC', formationId: 'formation-1' }),
        ],
        Formation: [formationFixture({ id: 'formation-1', name: '4-3-3' })],
      },
    });

    await user.click(screen.getByRole('button', { name: /uses formation: 4-3-3 · edit/i }));

    // Landed on the Formations tab.
    expect(screen.getByRole('button', { name: /^📐 Formations/ })).toHaveClass('active');

    // The target row is reachable and was scrolled into view.
    const row = document.getElementById('formation-row-formation-1');
    expect(row).not.toBeNull();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('updates help context when switching tabs', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Management />);

    await user.click(screen.getByRole('button', { name: /players/i }));
    await user.click(screen.getByRole('button', { name: /formations/i }));
    await user.click(screen.getByRole('button', { name: /sharing/i }));

    expect(managementUiMocks.helpFab.setHelpContext).toHaveBeenCalledWith('manage-teams');
    expect(managementUiMocks.helpFab.setHelpContext).toHaveBeenCalledWith('manage-players');
    expect(managementUiMocks.helpFab.setHelpContext).toHaveBeenCalledWith('manage-formations');
    expect(managementUiMocks.helpFab.setHelpContext).toHaveBeenCalledWith('manage-sharing');
  });

  it('clears help context on unmount', () => {
    const { unmount } = renderWithProviders(<Management />);
    unmount();
    expect(managementUiMocks.helpFab.setHelpContext).toHaveBeenCalledWith(null);
  });

  it('shows hash-bearing app version in the App section when VITE_APP_VERSION is set', async () => {
    vi.stubEnv('VITE_APP_VERSION', '1.1.0-42+abc123ef');
    const user = userEvent.setup();

    renderWithProviders(<Management />);
    await user.click(screen.getByRole('button', { name: /app/i }));

    expect(screen.getByText('1.1.0-42+abc123ef')).toBeInTheDocument();
  });

  it('preserves App section fallback when VITE_APP_VERSION is empty', async () => {
    vi.stubEnv('VITE_APP_VERSION', '');
    const user = userEvent.setup();

    renderWithProviders(<Management />);
    await user.click(screen.getByRole('button', { name: /app/i }));

    expect(screen.getByText('1.0.0')).toBeInTheDocument();
  });

  it('regression (#189): switching Edit to a different team clears an unsubmitted calendar feed URL instead of saving it under the new team', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Management />, {
      queryData: {
        Team: [
          teamFixture({ id: 'team-10u', name: '10U Sharks' }),
          teamFixture({ id: 'team-13u', name: '13U Sharks' }),
        ],
      },
    });
    mockSyncTeamCalendar.mockResolvedValue({
      createdGames: [], updatedGames: [], skippedCount: 0, cancelledCount: 0,
      adoptedCount: 0, protectedCount: 0, failedCount: 0, warnings: [],
    });

    // Start editing the 13U team and type a feed URL, but never submit it.
    const editButtons = screen.getAllByRole('button', { name: /edit team/i });
    await user.click(editButtons[1]); // 13U Sharks card
    const urlInput = screen.getByLabelText(/calendar feed url/i);
    await user.type(urlInput, 'https://calendar.playmetrics.com/13u.ics');
    expect(urlInput).toHaveValue('https://calendar.playmetrics.com/13u.ics');

    // Switch to editing the 10U team without closing the panel or clicking Link.
    await user.click(screen.getAllByRole('button', { name: /edit team/i })[0]); // 10U Sharks card

    // The URL field must reset — not carry the 13U team's unsaved text into
    // whatever gets submitted for 10U.
    const urlInputAfterSwitch = screen.getByLabelText(/calendar feed url/i);
    expect(urlInputAfterSwitch).toHaveValue('');

    await user.type(urlInputAfterSwitch, 'https://calendar.playmetrics.com/10u.ics');
    await user.click(screen.getByRole('button', { name: /^link$/i }));

    expect(mockSyncTeamCalendar).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-10u', feedUrl: 'https://calendar.playmetrics.com/10u.ics' })
    );
  });
});

describe('Management — OnboardingNudge (§7-8 local signal push)', () => {
  it('advances the nudge from locally-available signals, without a round-trip through Home', async () => {
    // Baseline as if Home had already run: profile complete (index 1),
    // everything else (including team/roster/formation) still incomplete.
    const baseline = [false, true, false, false, false, false, false];

    renderManagementWithOnboarding(baseline, {
      Team: [teamFixture({ id: 'team-1', formationId: 'formation-1' })],
      TeamRoster: [{ id: 'roster-1', teamId: 'team-1', playerId: 'player-1' } as never],
    });

    // Management supplies signals 1 (team created), 3 (roster has
    // players), 4 (formation assigned) itself — all now true from the
    // query data above — merged onto the baseline's already-true profile
    // signal. Next incomplete is step 5 (schedule a game).
    expect(await screen.findByText(/next: schedule a game/i)).toBeInTheDocument();
  });

  it('renders no nudge on a cold load with no context baseline at all', () => {
    renderManagementWithOnboarding(null, {
      Team: [teamFixture({ id: 'team-1', formationId: 'formation-1' })],
      TeamRoster: [{ id: 'roster-1', teamId: 'team-1', playerId: 'player-1' } as never],
    });

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

// =============================================================================
// Phase 2 Item 3 — Teams roster-add modal (ungated, ships for everyone)
// =============================================================================

describe('Management — Add Player to Roster modal (Phase 2 Item 3)', () => {
  async function openRosterAddModal() {
    const user = userEvent.setup();
    renderWithProviders(<Management />, {
      queryData: {
        Team: [teamFixture({ id: 'team-1', name: 'Thunder FC' })],
      },
    });

    await user.click(screen.getByRole('button', { name: /show roster/i }));
    const trigger = screen.getByRole('button', { name: /\+ add player to roster/i });
    await user.click(trigger);

    return { user, trigger };
  }

  it('renders inside .modal-overlay/.modal-content with .create-form still present inside, and the dialog a11y contract', async () => {
    await openRosterAddModal();

    const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog.className).toContain('modal-content');
    expect(dialog.closest('.modal-overlay')).not.toBeNull();
    expect(dialog.querySelector('.create-form')).not.toBeNull();
  });

  it('backdrop click dismisses and calls the same cancel path as the Cancel button', async () => {
    const { user } = await openRosterAddModal();

    const overlay = screen.getByRole('dialog', { name: /add player to roster/i }).closest('.modal-overlay');
    expect(overlay).not.toBeNull();
    await user.click(overlay!);

    expect(screen.queryByRole('dialog', { name: /add player to roster/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+ add player to roster/i })).toBeInTheDocument();
  });

  it('Escape closes the modal', async () => {
    const { user } = await openRosterAddModal();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog', { name: /add player to roster/i })).not.toBeInTheDocument();
  });

  it('initial focus lands on the modal heading on open', async () => {
    await openRosterAddModal();

    expect(screen.getByRole('heading', { name: /add player to roster/i })).toHaveFocus();
  });

  it('focus returns to the "+ Add Player to Roster" trigger on close via Cancel', async () => {
    const { user, trigger } = await openRosterAddModal();

    const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
    await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));

    expect(trigger).toHaveFocus();
  });

  it('focus returns to the trigger on close via Escape', async () => {
    const { user, trigger } = await openRosterAddModal();

    await user.keyboard('{Escape}');

    expect(trigger).toHaveFocus();
  });

  it('full Tab/Shift+Tab focus trap cycles between first and last focusable element', async () => {
    const { user } = await openRosterAddModal();

    const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
    const focusable = dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    expect(focusable.length).toBeGreaterThan(1);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    // Shift+Tab from the first focusable element wraps to the last.
    first.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();

    // Tab from the last focusable element wraps to the first.
    last.focus();
    await user.tab();
    expect(first).toHaveFocus();
  });
});

// =============================================================================
// Phase 2 Item 4 — Team-creation collapsed-advanced defaults ('new' only)
// =============================================================================

describe.each(['classic', 'new'] as const)('Management — Create Team form (Phase 2 Item 4), version=%s', (version) => {
  it('opens the create form from "+ Create New Team"', async () => {
    const user = userEvent.setup();
    renderManagementAs(version);

    await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

    expect(screen.getByRole('heading', { name: /create new team/i })).toBeInTheDocument();
  });

  if (version === 'new') {
    it('renders the age-group select and a closed-by-default Advanced settings disclosure', async () => {
      const user = userEvent.setup();
      renderManagementAs('new');

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

      expect(screen.getByLabelText(/age group \/ format/i)).toBeInTheDocument();
      expect(screen.queryByPlaceholderText(/enter max players/i)).not.toBeInTheDocument();

      const toggle = screen.getByRole('button', { name: /advanced settings/i });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });

    it('opening Advanced reveals the 5 relocated fields with their * intact on Max Players/Half Length', async () => {
      const user = userEvent.setup();
      renderManagementAs('new');

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));
      await user.click(screen.getByRole('button', { name: /advanced settings/i }));

      expect(screen.getByText(/max players on field \*/i)).toBeInTheDocument();
      expect(screen.getByText(/half length \(minutes\) \*/i)).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/enter max players/i)).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/enter half length/i)).toBeInTheDocument();
      expect(screen.getByLabelText('Sport')).toBeInTheDocument();
      expect(screen.getByLabelText('Game Format')).toBeInTheDocument();
      expect(screen.getByLabelText('Formation')).toBeInTheDocument();
    });

    it('picking a preset updates the (hidden-until-opened) Max Players/Half Length values', async () => {
      const user = userEvent.setup();
      renderManagementAs('new');

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));
      await user.selectOptions(screen.getByLabelText(/age group \/ format/i), '11u-12u-9v9');
      await user.click(screen.getByRole('button', { name: /advanced settings/i }));

      expect(screen.getByPlaceholderText(/enter max players/i)).toHaveValue(9);
      expect(screen.getByPlaceholderText(/enter half length/i)).toHaveValue(30);
    });

    it("a first-time coach's select renders blank even though DEFAULT_FORM_VALUES (7/25) exactly equals the 9U–10U preset's row", async () => {
      const user = userEvent.setup();
      renderManagementAs('new', { Team: [] });

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

      expect(screen.getByLabelText(/age group \/ format/i)).toHaveValue('');
    });

    it('once that same first-time coach explicitly picks "9U–10U", the select now shows it selected', async () => {
      const user = userEvent.setup();
      renderManagementAs('new', { Team: [] });

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));
      await user.selectOptions(screen.getByLabelText(/age group \/ format/i), '9u-10u-7v7');

      expect(screen.getByLabelText(/age group \/ format/i)).toHaveValue('9u-10u-7v7');
    });

    it("a second team's create form preselects the age group matching the most-recently-created existing team (closest-match, incl. 11-player tie-break)", async () => {
      const user = userEvent.setup();
      renderManagementAs('new', {
        Team: [
          teamFixture({ id: 'older', maxPlayersOnField: 7, halfLengthMinutes: 25, createdAt: '2024-01-01T00:00:00.000Z' }),
          // Most recent team: 11 players / 38 min -- ties among 13U-14U
          // (35), 15U-16U (40), 17U-19U (45); closest is 15U-16U (|38-40|=2).
          teamFixture({ id: 'newest', maxPlayersOnField: 11, halfLengthMinutes: 38, createdAt: '2024-06-01T00:00:00.000Z' }),
        ],
      });

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

      expect(screen.getByLabelText(/age group \/ format/i)).toHaveValue('15u-16u-11v11');
    });

    it('a first team\'s create form does not preselect anything', async () => {
      const user = userEvent.setup();
      renderManagementAs('new', { Team: [] });

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

      expect(screen.getByLabelText(/age group \/ format/i)).toHaveValue('');
    });

    it('a returning coach whose most recent team matches no preset (e.g. a 6-player/18-min futsal team) sees a blank select, not a false "9U–10U" match from DEFAULT_FORM_VALUES coinciding with that preset row', async () => {
      const user = userEvent.setup();
      renderManagementAs('new', {
        Team: [
          teamFixture({ id: 'futsal', maxPlayersOnField: 6, halfLengthMinutes: 18, createdAt: '2024-06-01T00:00:00.000Z' }),
        ],
      });

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

      expect(screen.getByLabelText(/age group \/ format/i)).toHaveValue('');
    });
  }

  if (version === 'classic') {
    it('renders the current four-always-visible-field form unchanged, with no age-group select or disclosure', async () => {
      const user = userEvent.setup();
      renderManagementAs('classic');

      await user.click(screen.getByRole('button', { name: /\+ create new team/i }));

      expect(screen.getByPlaceholderText(/enter max players/i)).toBeInTheDocument();
      expect(screen.getByPlaceholderText(/enter half length/i)).toBeInTheDocument();
      expect(screen.queryByLabelText(/age group \/ format/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /advanced settings/i })).not.toBeInTheDocument();
    });
  }
});

describe('Management — formation/maxPlayers mismatch submit-time guard (Phase 2 Item 4)', () => {
  it('handleCreateTeam blocks submission and shows an error when the selected formation player count does not match Max Players', async () => {
    const user = userEvent.setup();
    renderWithProviders(<Management />, {
      queryData: {
        Formation: [formationFixture({ id: 'formation-11', name: '4-4-2', playerCount: 11, coaches: ['test-user-id'] })],
      },
    });

    await user.click(screen.getByRole('button', { name: /\+ create new team/i }));
    await user.type(screen.getByPlaceholderText(/enter team name/i), 'Mismatch FC');
    await user.clear(screen.getByPlaceholderText(/enter max players/i));
    await user.type(screen.getByPlaceholderText(/enter max players/i), '7');
    await user.clear(screen.getByPlaceholderText(/enter half length/i));
    await user.type(screen.getByPlaceholderText(/enter half length/i), '25');
    await user.selectOptions(screen.getByLabelText('Formation'), 'formation-11');

    await user.click(screen.getByRole('button', { name: /^create$/i }));

    expect(managementUiMocks.toast.showError).toHaveBeenCalledWith(expect.stringContaining('11 players'));
    expect(managementModelMocks.Team.create).not.toHaveBeenCalled();
  });

  it('handleUpdateTeam blocks submission and shows an error when the selected formation player count does not match Max Players', async () => {
    const user = userEvent.setup();
    const team = teamFixture({
      id: 'team-1',
      name: 'Owned FC',
      coaches: ['test-user-id'],
      ownerId: 'test-user-id',
      maxPlayersOnField: 7,
      formationId: null,
    });

    renderWithProviders(<Management />, {
      queryData: {
        Team: [team],
        Formation: [formationFixture({ id: 'formation-11', name: '4-4-2', playerCount: 11, coaches: ['test-user-id'] })],
      },
    });

    await screen.findByText('Owned FC');
    await user.click(screen.getByRole('button', { name: 'Edit team' }));
    expect(screen.getByRole('heading', { name: /edit team/i })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Formation'), 'formation-11');
    await user.click(screen.getByRole('button', { name: /^update$/i }));

    expect(managementUiMocks.toast.showError).toHaveBeenCalledWith(expect.stringContaining('11 players'));
    expect(managementModelMocks.Team.update).not.toHaveBeenCalled();
  });
});
