import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, Outlet } from 'react-router-dom';
import { TeamList } from './TeamList';
import { teamFixture } from '../../test/fixtures/managementFixtures';
import type { MyTeamOutletContext } from './MyTeamHub';

const mockSetHelpContext = vi.fn();
vi.mock('../../contexts/HelpFabContext', () => ({
  useHelpFab: () => ({ setHelpContext: mockSetHelpContext, setDebugContext: vi.fn() }),
}));

const mockConfirm = vi.fn().mockResolvedValue(true);
vi.mock('../ConfirmModal', () => ({
  useConfirm: () => mockConfirm,
}));

const mockCreateTeam = vi.hoisted(() => vi.fn().mockResolvedValue({ id: 'new-team' }));
vi.mock('../../services/management/teamActions', async () => {
  const actual = await vi.importActual<typeof import('../../services/management/teamActions')>('../../services/management/teamActions');
  return { ...actual, createTeam: mockCreateTeam };
});

function renderTeamList(context: Partial<MyTeamOutletContext>) {
  const fullContext: MyTeamOutletContext = {
    teams: [], players: [], teamRosters: [], formations: [], formationPositions: [],
    currentUserId: 'user-1', isSynced: true,
    teamsForDisplay: [], activeTeams: [], archivedTeams: [],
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
    <MemoryRouter initialEntries={['/manage']}>
      <Routes>
        <Route path="/manage" element={<Layout />}>
          <Route index element={<TeamList />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('TeamList', () => {
  beforeEach(() => {
    mockCreateTeam.mockClear();
    mockConfirm.mockResolvedValue(true);
  });

  it('shows the empty state when there are no active teams', () => {
    renderTeamList({});
    expect(screen.getByText(/no teams yet/i)).toBeInTheDocument();
  });

  it('sets the manage-team-list help key on mount', () => {
    renderTeamList({});
    expect(mockSetHelpContext).toHaveBeenCalledWith('manage-team-list');
  });

  it('renders active team cards as links to /manage/:teamId', () => {
    const team = teamFixture({ id: 'team-1', name: 'Thunder FC' });
    renderTeamList({ activeTeams: [team], teamsForDisplay: [team] });
    const link = screen.getByRole('link', { name: /thunder fc/i });
    expect(link).toHaveAttribute('href', '/manage/team-1');
  });

  it('archived team cards are not links, and show the inline action row', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', name: 'Old FC', status: 'archived' as never, ownerId: 'user-1', coaches: ['user-1'] });
    renderTeamList({ archivedTeams: [team], teamsForDisplay: [team] });
    await user.click(screen.getByRole('button', { name: /archived teams/i }));

    expect(screen.queryByRole('link', { name: /old fc/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /restore team/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete team permanently/i })).toBeInTheDocument();
  });

  it('archived card gating: a non-owner coach still sees Delete Permanently but not Restore', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', name: 'Old FC', status: 'archived' as never, ownerId: 'coach-a', coaches: ['coach-a', 'user-1'] });
    renderTeamList({ archivedTeams: [team], teamsForDisplay: [team], currentUserId: 'user-1' });
    await user.click(screen.getByRole('button', { name: /archived teams/i }));

    expect(screen.queryByRole('button', { name: /restore team/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete team permanently/i })).toBeInTheDocument();
  });

  it('submits the create-team form via teamActions.createTeam', async () => {
    const user = userEvent.setup();
    renderTeamList({});
    await user.click(screen.getByRole('button', { name: /\+ create new team/i }));
    await user.type(screen.getByPlaceholderText(/enter team name/i), 'New Team');
    await user.click(screen.getByRole('button', { name: /^create$/i }));
    expect(mockCreateTeam).toHaveBeenCalled();
  });

  it('has "Manage Players" and "Manage Formations" links', () => {
    renderTeamList({});
    expect(screen.getByRole('link', { name: /manage players/i })).toHaveAttribute('href', '/manage/players');
    expect(screen.getByRole('link', { name: /manage formations/i })).toHaveAttribute('href', '/manage/formations');
  });

  // ===========================================================================
  // Review fix #6 -- Sport/Game Format fields in the create-team Advanced
  // settings block.
  // ===========================================================================
  it('Advanced settings includes Sport and Game Format, and submits their values via teamActions.createTeam', async () => {
    const user = userEvent.setup();
    renderTeamList({});
    await user.click(screen.getByRole('button', { name: /\+ create new team/i }));
    await user.type(screen.getByPlaceholderText(/enter team name/i), 'New Team');
    await user.click(screen.getByRole('button', { name: /advanced settings/i }));

    const sportSelect = screen.getByRole('combobox', { name: /^sport$/i });
    const gameFormatSelect = screen.getByRole('combobox', { name: /game format/i });
    expect(sportSelect).toBeInTheDocument();
    expect(gameFormatSelect).toBeInTheDocument();
    await user.selectOptions(gameFormatSelect, 'Quarters');

    await user.click(screen.getByRole('button', { name: /^create$/i }));

    expect(mockCreateTeam).toHaveBeenCalledWith(
      expect.objectContaining({ sport: 'Soccer', gameFormat: 'Quarters' }),
      expect.anything(),
      expect.anything(),
    );
  });
});
