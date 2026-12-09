import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, Outlet } from 'react-router-dom';
import { AllPlayersView } from './AllPlayersView';
import { teamFixture, playerFixture, teamRosterFixture } from '../../test/fixtures/managementFixtures';
import type { MyTeamOutletContext } from './MyTeamHub';

const mockSetHelpContext = vi.fn();
vi.mock('../../contexts/HelpFabContext', () => ({
  useHelpFab: () => ({ setHelpContext: mockSetHelpContext, setDebugContext: vi.fn() }),
}));

const mockConfirm = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock('../ConfirmModal', () => ({
  useConfirm: () => mockConfirm,
}));

const mockCreatePlayer = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const mockUpdatePlayer = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../../services/management/rosterPlayerActions', async () => {
  const actual = await vi.importActual<typeof import('../../services/management/rosterPlayerActions')>('../../services/management/rosterPlayerActions');
  return { ...actual, createPlayer: mockCreatePlayer, updatePlayer: mockUpdatePlayer };
});

const mockGetPlayerImpact = vi.hoisted(() => vi.fn().mockResolvedValue({ playTimeCount: 0, goalCount: 0, noteCount: 0 }));
const mockDeletePlayerCascade = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../services/cascadeDeleteService', () => ({
  getPlayerImpact: mockGetPlayerImpact,
  deletePlayerCascade: mockDeletePlayerCascade,
}));

function renderAllPlayersView(context: Partial<MyTeamOutletContext> = {}) {
  const fullContext: MyTeamOutletContext = {
    teams: [], players: [], teamRosters: [], formations: [], formationPositions: [],
    currentUserId: 'test-user-id', isSynced: true,
    teamsForDisplay: [], activeTeams: [], archivedTeams: [],
    accessibleFormations: [], accessiblePlayers: [],
    teamLifecycleOverrides: {}, applyLifecycleOverride: vi.fn(),
    teamRefreshKey: 0, setTeamRefreshKey: vi.fn(),
    playerRefreshKey: 0, setPlayerRefreshKey: vi.fn(),
    formationRefreshKey: 0, setFormationRefreshKey: vi.fn(),
    lifecycle: { archiveTeam: vi.fn(), restoreTeam: vi.fn(), assignTeamOwner: vi.fn(), deleteTeam: vi.fn(), pendingTeamActionId: null },
    focusParam: null,
    ...context,
  };

  function Layout() {
    return <Outlet context={fullContext} />;
  }

  return render(
    <MemoryRouter initialEntries={['/manage/players']}>
      <Routes>
        <Route path="/manage" element={<Layout />}>
          <Route path="players" element={<AllPlayersView />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('AllPlayersView', () => {
  beforeEach(() => {
    mockCreatePlayer.mockClear();
    mockUpdatePlayer.mockClear();
    mockGetPlayerImpact.mockClear().mockResolvedValue({ playTimeCount: 0, goalCount: 0, noteCount: 0 });
    mockDeletePlayerCascade.mockClear();
    mockConfirm.mockClear().mockResolvedValue(true);
  });

  it('sets the manage-players-new help key', () => {
    renderAllPlayersView();
    expect(mockSetHelpContext).toHaveBeenCalledWith('manage-players-new');
  });

  it('shows the empty message when there are no accessible players', () => {
    renderAllPlayersView();
    expect(screen.getByText(/no players yet/i)).toBeInTheDocument();
  });

  it('renders players not assigned to any team with the explanatory annotation', () => {
    const player = playerFixture({ id: 'player-1' });
    renderAllPlayersView({ accessiblePlayers: [player] });
    expect(screen.getByText('Not assigned to any team')).toBeInTheDocument();
  });

  it('renders a player row as a .manage-list-item showing team + jersey number', () => {
    const team = teamFixture({ id: 'team-1', name: 'Thunder FC' });
    const player = playerFixture({ id: 'player-1' });
    const roster = teamRosterFixture({ id: 'roster-1', teamId: 'team-1', playerId: 'player-1', playerNumber: 9 });
    renderAllPlayersView({ accessiblePlayers: [player], teams: [team], teamRosters: [roster] });
    expect(screen.getByText('Thunder FC #9')).toBeInTheDocument();
    expect(document.querySelector('.manage-list-item')).toBeInTheDocument();
  });

  it('creating a player calls rosterPlayerActions.createPlayer', async () => {
    const user = userEvent.setup();
    renderAllPlayersView();
    await user.click(screen.getByRole('button', { name: '+ Add Player' }));
    await user.type(screen.getByPlaceholderText('First Name *'), 'Sam');
    await user.type(screen.getByPlaceholderText('Last Name *'), 'Lee');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(mockCreatePlayer).toHaveBeenCalled();
  });

  it('editing a player calls rosterPlayerActions.updatePlayer', async () => {
    const user = userEvent.setup();
    const player = playerFixture({ id: 'player-1', firstName: 'Alex' });
    renderAllPlayersView({ accessiblePlayers: [player] });
    await user.click(screen.getByRole('button', { name: 'Edit player' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(mockUpdatePlayer).toHaveBeenCalled();
  });

  it('deleting a player with no impact asks for a simple confirmation and calls deletePlayerCascade', async () => {
    const user = userEvent.setup();
    const player = playerFixture({ id: 'player-1' });
    renderAllPlayersView({ accessiblePlayers: [player] });
    await user.click(screen.getByRole('button', { name: 'Delete player' }));
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
      confirmText: 'Delete',
      variant: 'danger',
    }));
    expect(mockDeletePlayerCascade).toHaveBeenCalledWith('player-1');
  });

  it('deleting a player with impact shows the impact-aware confirmation copy', async () => {
    const user = userEvent.setup();
    mockGetPlayerImpact.mockResolvedValue({ playTimeCount: 3, goalCount: 1, noteCount: 0 });
    const player = playerFixture({ id: 'player-1' });
    renderAllPlayersView({ accessiblePlayers: [player] });
    await user.click(screen.getByRole('button', { name: 'Delete player' }));
    expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({
      confirmText: 'Delete Anyway',
      variant: 'warning',
      message: expect.stringContaining('play-time record'),
    }));
  });

  it('declining the confirmation does not call deletePlayerCascade', async () => {
    const user = userEvent.setup();
    mockConfirm.mockResolvedValue(false);
    const player = playerFixture({ id: 'player-1' });
    renderAllPlayersView({ accessiblePlayers: [player] });
    await user.click(screen.getByRole('button', { name: 'Delete player' }));
    expect(mockDeletePlayerCascade).not.toHaveBeenCalled();
  });

  it('renders the back-to-My-Team link', () => {
    renderAllPlayersView();
    expect(screen.getByRole('link', { name: /back to my team/i })).toHaveAttribute('href', '/manage');
  });
});
