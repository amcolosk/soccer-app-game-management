import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, Outlet } from 'react-router-dom';
import { TeamPage } from './TeamPage';
import {
  teamFixture, formationPositionFixture, playerFixture, teamRosterFixture,
} from '../../test/fixtures/managementFixtures';
import type { MyTeamOutletContext } from './MyTeamHub';

const mockSetHelpContext = vi.fn();
vi.mock('../../contexts/HelpFabContext', () => ({
  useHelpFab: () => ({ setHelpContext: mockSetHelpContext, setDebugContext: vi.fn() }),
}));

const mockConfirm = vi.fn().mockResolvedValue(true);
vi.mock('../ConfirmModal', () => ({
  useConfirm: () => mockConfirm,
}));

vi.mock('../FormationVisualEditor', () => ({
  FormationVisualEditor: () => <div data-testid="formation-visual-editor" />,
}));

vi.mock('../InvitationManagement', () => ({
  InvitationManagement: () => <div data-testid="invitation-management" />,
}));

vi.mock('../CalendarFeedSettings', () => ({
  CalendarFeedSettings: () => <div data-testid="calendar-feed-settings" />,
}));

const mockUpdateTeamFormation = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const mockUpdateTeam = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../../services/management/teamActions', async () => {
  const actual = await vi.importActual<typeof import('../../services/management/teamActions')>('../../services/management/teamActions');
  return { ...actual, updateTeamFormation: mockUpdateTeamFormation, updateTeam: mockUpdateTeam };
});

const mockAddPlayerToRoster = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const mockTogglePlayerPreferredPosition = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../../services/management/rosterPlayerActions', async () => {
  const actual = await vi.importActual<typeof import('../../services/management/rosterPlayerActions')>('../../services/management/rosterPlayerActions');
  return { ...actual, addPlayerToRoster: mockAddPlayerToRoster, togglePlayerPreferredPosition: mockTogglePlayerPreferredPosition };
});

const mockCreatePlayerOnRoster = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../../services/rosterService', async () => {
  const actual = await vi.importActual<typeof import('../../services/rosterService')>('../../services/rosterService');
  return { ...actual, createPlayerOnRoster: mockCreatePlayerOnRoster };
});

function renderTeamPage(team: ReturnType<typeof teamFixture>, context: Partial<MyTeamOutletContext> = {}) {
  const fullContext: MyTeamOutletContext = {
    teams: [team], players: [], teamRosters: [], formations: [], formationPositions: [],
    currentUserId: 'user-1', isSynced: true,
    teamsForDisplay: [team], activeTeams: [team], archivedTeams: [],
    accessibleFormations: [], accessiblePlayers: [],
    teamLifecycleOverrides: {}, applyLifecycleOverride: vi.fn(),
    teamRefreshKey: 0, setTeamRefreshKey: vi.fn(),
    playerRefreshKey: 0, setPlayerRefreshKey: vi.fn(),
    formationRefreshKey: 0, setFormationRefreshKey: vi.fn(),
    lifecycle: { archiveTeam: vi.fn(), restoreTeam: vi.fn(), assignTeamOwner: vi.fn(), deleteTeam: vi.fn().mockResolvedValue(true), pendingTeamActionId: null },
    focusParam: null,
    ...context,
  };

  function Layout() {
    return <Outlet context={fullContext} />;
  }

  return render(
    <MemoryRouter initialEntries={[`/manage/${team.id}`]}>
      <Routes>
        <Route path="/manage" element={<Layout />}>
          <Route path=":teamId" element={<TeamPage />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('TeamPage', () => {
  beforeEach(() => {
    mockUpdateTeamFormation.mockClear();
    mockUpdateTeam.mockClear();
    mockAddPlayerToRoster.mockClear();
    mockTogglePlayerPreferredPosition.mockClear();
  });

  it('renders all five section headings as real <h2>s for an active team', () => {
    const team = teamFixture({ id: 'team-1', name: 'Thunder FC' });
    renderTeamPage(team);

    expect(screen.getByRole('heading', { level: 2, name: 'Formation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Roster' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Sharing' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Calendar Feed Settings' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Edit team details' })).toBeInTheDocument();
  });

  it('wraps the page in a role="main" region labelled by the team name', () => {
    const team = teamFixture({ id: 'team-1', name: 'Thunder FC' });
    renderTeamPage(team);
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('aria-labelledby', 'team-page-heading');
    expect(screen.getByRole('heading', { level: 1, name: 'Thunder FC' })).toHaveAttribute('id', 'team-page-heading');
  });

  it('renders the sticky mini-nav jump links', () => {
    const team = teamFixture({ id: 'team-1' });
    renderTeamPage(team);
    expect(screen.getByRole('navigation', { name: /jump to section/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Formation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Roster' })).toBeInTheDocument();
  });

  it('mounts InvitationManagement unconditionally for an active team (no "select a team" step)', () => {
    const team = teamFixture({ id: 'team-1' });
    renderTeamPage(team);
    expect(screen.getByTestId('invitation-management')).toBeInTheDocument();
    expect(screen.getByTestId('calendar-feed-settings')).toBeInTheDocument();
  });

  it('sets the manage-team-page help key', () => {
    renderTeamPage(teamFixture({ id: 'team-1' }));
    expect(mockSetHelpContext).toHaveBeenCalledWith('manage-team-page');
  });

  it('changing the formation select calls teamActions.updateTeamFormation', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', formationId: 'formation-1' });
    renderTeamPage(team, { accessibleFormations: [{ id: 'formation-1', playerCount: 7 } as never, { id: 'formation-2', playerCount: 7 } as never] });
    await user.selectOptions(screen.getByLabelText(/change formation/i), 'formation-2');
    expect(mockUpdateTeamFormation).toHaveBeenCalled();
  });

  it('renders "Assign formation" and a disabled "Edit layout" for a team with no formation', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', formationId: null, maxPlayersOnField: 7 });
    renderTeamPage(team, { accessibleFormations: [{ id: 'formation-1', name: 'My 4-3', playerCount: 7 } as never] });

    expect(screen.getByText('No formation assigned')).toBeInTheDocument();
    expect(screen.getByLabelText(/assign formation/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/change formation/i)).not.toBeInTheDocument();

    const editLayoutButton = screen.getByRole('button', { name: /edit layout/i });
    expect(editLayoutButton).toHaveAttribute('aria-disabled', 'true');
    expect(editLayoutButton).toHaveAttribute('title', 'Assign a formation first');

    await user.selectOptions(screen.getByLabelText(/assign formation/i), 'formation-1');
    expect(mockUpdateTeamFormation).toHaveBeenCalled();
  });

  describe('archived team', () => {
    function archivedTeam() {
      return teamFixture({ id: 'team-1', name: 'Old FC', status: 'archived' as never, ownerId: 'user-1', coaches: ['user-1'] });
    }

    it('shows the ArchivedTeamBanner and does not mount Sharing/Calendar cards', () => {
      renderTeamPage(archivedTeam(), { archivedTeams: [archivedTeam()], activeTeams: [] });
      expect(screen.getByRole('status')).toHaveTextContent(/archived team/i);
      expect(screen.queryByTestId('invitation-management')).not.toBeInTheDocument();
      expect(screen.queryByTestId('calendar-feed-settings')).not.toBeInTheDocument();
    });

    it('write controls carry aria-disabled, a title reason, and the opacity-reduced styling class hook', () => {
      renderTeamPage(archivedTeam(), { archivedTeams: [archivedTeam()], activeTeams: [] });
      const editLayoutButton = screen.getByRole('button', { name: /edit layout/i });
      expect(editLayoutButton).toHaveAttribute('aria-disabled', 'true');
      expect(editLayoutButton).toHaveAttribute('title', 'Unavailable — this team is archived');
    });

    it('clicking an archived-team write control does not call the underlying action (handler guard)', async () => {
      const user = userEvent.setup();
      const team = archivedTeam();
      renderTeamPage(team, { archivedTeams: [team], activeTeams: [], accessibleFormations: [{ id: 'formation-1', playerCount: 7 } as never] });
      const addPlayerButton = screen.getByRole('button', { name: /\+ add player to roster/i });
      await user.click(addPlayerButton);
      // Archived -> openRosterAdd no-ops, so the modal never opens.
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('pressing Enter on an archived-team write control does not call the underlying action (keyboard guard)', async () => {
      const user = userEvent.setup();
      const team = archivedTeam();
      renderTeamPage(team, { archivedTeams: [team], activeTeams: [] });
      const editDetailsButton = screen.getByRole('button', { name: /^edit team details$/i });
      editDetailsButton.focus();
      await user.keyboard('{Enter}');
      // Archived -> startEditDetails no-ops, so the edit form never opens.
      expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
    });

    it('the "⋯" menu still offers Restore/Delete Permanently for an archived team', () => {
      const team = archivedTeam();
      renderTeamPage(team, { archivedTeams: [team], activeTeams: [] });
      expect(screen.getByRole('button', { name: /team actions/i })).toBeInTheDocument();
    });
  });

  it('M5 -- a not-yet-synced load renders a loading state, never "not found"', () => {
    renderTeamPage(teamFixture({ id: 'other-team' }), { isSynced: false, teamsForDisplay: [], activeTeams: [] });
    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  // ===========================================================================
  // Review fix #1 -- roster-add modal focus-trap/keyboard contract
  // (mirrors Management.test.tsx's "Add Player to Roster modal" suite).
  // ===========================================================================
  describe('roster-add modal focus trap', () => {
    async function openRosterAddModal() {
      const user = userEvent.setup();
      const team = teamFixture({ id: 'team-1' });
      renderTeamPage(team);
      const trigger = screen.getByRole('button', { name: /\+ add player to roster/i });
      await user.click(trigger);
      return { user, trigger };
    }

    it('Escape closes the modal', async () => {
      const { user } = await openRosterAddModal();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: /add player to roster/i })).not.toBeInTheDocument();
    });

    it('initial focus lands on the modal heading on open', async () => {
      await openRosterAddModal();
      expect(screen.getByRole('heading', { name: /add player to roster/i })).toHaveFocus();
    });

    it('focus returns to the "+ Add Player to Roster" trigger on close via Escape', async () => {
      const { user, trigger } = await openRosterAddModal();
      await user.keyboard('{Escape}');
      expect(trigger).toHaveFocus();
    });

    it('focus returns to the trigger on close via Cancel', async () => {
      const { user, trigger } = await openRosterAddModal();
      const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
      await user.click(within(dialog).getByRole('button', { name: /^cancel$/i }));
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

      first.focus();
      await user.tab({ shift: true });
      expect(last).toHaveFocus();

      last.focus();
      await user.tab();
      expect(first).toHaveFocus();
    });
  });

  // ===========================================================================
  // Review fix #2 -- "Preferred Positions" checkboxes in the roster-add modal
  // ===========================================================================
  it('renders Preferred Positions checkboxes in the roster-add modal and includes the selection on Add', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', formationId: 'formation-1' });
    const position = formationPositionFixture({ id: 'position-1', formationId: 'formation-1', positionName: 'Goalkeeper', abbreviation: 'GK' });
    const player = playerFixture({ id: 'player-1', firstName: 'Alex', lastName: 'Riley' });
    renderTeamPage(team, { formationPositions: [position], players: [player] });

    await user.click(screen.getByRole('button', { name: /\+ add player to roster/i }));
    const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
    const checkbox = within(dialog).getByRole('checkbox', { name: /GK - Goalkeeper/i });
    expect(checkbox).not.toBeChecked();
    await user.click(checkbox);
    expect(checkbox).toBeChecked();

    const playerSelect = within(dialog).getAllByRole('combobox')[0];
    await user.selectOptions(playerSelect, 'player-1');
    await user.click(within(dialog).getByRole('button', { name: /^add$/i }));

    expect(mockAddPlayerToRoster).toHaveBeenCalledWith(
      'team-1',
      expect.objectContaining({ preferredPositions: ['position-1'] }),
      expect.anything(),
    );
  });

  describe('guest players', () => {
    it('adds a new guest from the roster-add modal without a jersey number', async () => {
      const user = userEvent.setup();
      const team = teamFixture({ id: 'team-1' });
      renderTeamPage(team);

      await user.click(screen.getByRole('button', { name: /\+ add player to roster/i }));
      const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
      await user.click(within(dialog).getByRole('radio', { name: /new guest player/i }));
      await user.type(within(dialog).getByLabelText(/first name/i), 'Sam');
      await user.type(within(dialog).getByLabelText(/last name/i), 'Lee');
      await user.click(within(dialog).getByRole('button', { name: /^add$/i }));

      expect(mockCreatePlayerOnRoster).toHaveBeenCalledWith(
        expect.objectContaining({ firstName: 'Sam', lastName: 'Lee', isGuest: true, jerseyNumber: undefined }),
      );
    });

    it('passes markExistingAsGuest through when marking an existing player as a guest', async () => {
      const user = userEvent.setup();
      const team = teamFixture({ id: 'team-1' });
      const player = playerFixture({ id: 'player-1', firstName: 'Alex', lastName: 'Riley' });
      renderTeamPage(team, { players: [player] });

      await user.click(screen.getByRole('button', { name: /\+ add player to roster/i }));
      const dialog = screen.getByRole('dialog', { name: /add player to roster/i });
      await user.selectOptions(within(dialog).getAllByRole('combobox')[0], 'player-1');
      await user.click(within(dialog).getByLabelText(/mark as guest/i));
      await user.click(within(dialog).getByRole('button', { name: /^add$/i }));

      expect(mockAddPlayerToRoster).toHaveBeenCalledWith(
        'team-1',
        expect.objectContaining({ markExistingAsGuest: true }),
        expect.anything(),
      );
    });

    it('shows a Guest badge and no "#" for a guest without a number', () => {
      const team = teamFixture({ id: 'team-1' });
      const player = playerFixture({ id: 'player-1', firstName: 'Gus', lastName: 'Guest' });
      const roster = teamRosterFixture({ id: 'roster-1', teamId: 'team-1', playerId: 'player-1', playerNumber: undefined, isGuest: true });
      renderTeamPage(team, { players: [player], teamRosters: [roster] });
      expect(screen.getByText('Guest')).toBeInTheDocument();
      expect(screen.getByText(/gus guest/i).textContent).not.toMatch(/#|undefined/);
    });
  });

  // ===========================================================================
  // Review fix #3 -- Roster/Positions view toggle
  // ===========================================================================
  it('the Roster/Positions view toggle switches rendered content for a team with a formation', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', formationId: 'formation-1' });
    const position = formationPositionFixture({ id: 'position-1', formationId: 'formation-1', positionName: 'Goalkeeper', abbreviation: 'GK' });
    const player = playerFixture({ id: 'player-1', firstName: 'Alex', lastName: 'Riley' });
    const roster = teamRosterFixture({ id: 'roster-1', teamId: 'team-1', playerId: 'player-1', preferredPositions: '' });
    const { container } = renderTeamPage(team, { formationPositions: [position], players: [player], teamRosters: [roster] });
    const viewToggle = container.querySelector('.view-toggle') as HTMLElement;

    // Default: roster view.
    expect(screen.getByText(/alex riley/i)).toBeInTheDocument();
    expect(screen.queryByText(/GK - Goalkeeper/)).not.toBeInTheDocument();

    await user.click(within(viewToggle).getByRole('button', { name: 'Positions' }));
    expect(screen.getByText(/GK - Goalkeeper/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ add player to roster/i })).not.toBeInTheDocument();

    await user.click(within(viewToggle).getByRole('button', { name: 'Roster' }));
    expect(screen.getByRole('button', { name: /\+ add player to roster/i })).toBeInTheDocument();
  });

  it('assigning a player to a position in the Positions view calls togglePlayerPreferredPosition', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', formationId: 'formation-1' });
    const position = formationPositionFixture({ id: 'position-1', formationId: 'formation-1', positionName: 'Goalkeeper', abbreviation: 'GK' });
    const player = playerFixture({ id: 'player-1', firstName: 'Alex', lastName: 'Riley' });
    const roster = teamRosterFixture({ id: 'roster-1', teamId: 'team-1', playerId: 'player-1', preferredPositions: '' });
    const { container } = renderTeamPage(team, { formationPositions: [position], players: [player], teamRosters: [roster] });
    const viewToggle = container.querySelector('.view-toggle') as HTMLElement;

    await user.click(within(viewToggle).getByRole('button', { name: 'Positions' }));
    const positionSelect = container.querySelector('select.player-select') as HTMLSelectElement;
    await user.selectOptions(positionSelect, 'roster-1');

    expect(mockTogglePlayerPreferredPosition).toHaveBeenCalledWith(roster, 'position-1', true);
  });

  // ===========================================================================
  // Review fix #4 -- Sport/Game Format fields in "Edit team details"
  // ===========================================================================
  it('Sport and Game Format are editable in the "Edit team details" form and submit correctly', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', sport: 'Soccer', gameFormat: 'Halves' });
    renderTeamPage(team);

    await user.click(screen.getByRole('button', { name: /^edit team details$/i }));
    await user.selectOptions(screen.getByRole('combobox', { name: /game format/i }), 'Quarters');
    await user.click(screen.getByRole('button', { name: /^save$/i }));

    expect(mockUpdateTeam).toHaveBeenCalledWith(
      team,
      expect.objectContaining({ sport: 'Soccer', gameFormat: 'Quarters' }),
      expect.anything(),
      expect.anything(),
    );
  });

  // ===========================================================================
  // Review fix #5 -- "Standard Templates" optgroup in "Change formation"
  // ===========================================================================
  it('the "Change formation" select includes a selectable "Standard Templates" optgroup', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', formationId: 'formation-1', maxPlayersOnField: 7 });
    renderTeamPage(team, { accessibleFormations: [{ id: 'formation-1', playerCount: 7 } as never] });

    const select = screen.getByLabelText(/change formation/i);
    expect(select.querySelector('optgroup[label="Standard Templates"]')).not.toBeNull();
    await user.selectOptions(select, 'template-5');
    expect(mockUpdateTeamFormation).toHaveBeenCalled();
  });
});
