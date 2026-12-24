import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MyTeamHub } from './MyTeamHub';

const mockData = vi.hoisted(() => ({
  teams: [], players: [], teamRosters: [], formations: [], formationPositions: [],
  currentUserId: 'user-1', isSynced: true,
  teamsForDisplay: [], activeTeams: [], archivedTeams: [],
  accessibleFormations: [], accessiblePlayers: [],
  teamLifecycleOverrides: {}, applyLifecycleOverride: vi.fn(),
  teamRefreshKey: 0, setTeamRefreshKey: vi.fn(),
  playerRefreshKey: 0, setPlayerRefreshKey: vi.fn(),
  formationRefreshKey: 0, setFormationRefreshKey: vi.fn(),
}));

vi.mock('../../hooks/useTeamManagementData', () => ({
  useTeamManagementData: () => mockData,
}));

vi.mock('../../hooks/useTeamLifecycleActions', () => ({
  useTeamLifecycleActions: () => ({
    archiveTeam: vi.fn(), restoreTeam: vi.fn(), assignTeamOwner: vi.fn(), deleteTeam: vi.fn(),
    pendingTeamActionId: null,
  }),
}));

vi.mock('../Onboarding/OnboardingNudge', () => ({
  OnboardingNudge: () => <div data-testid="onboarding-nudge" />,
}));

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="manage" element={<MyTeamHub />}>
          <Route index element={<div data-testid="outlet-child">TeamList</div>} />
          <Route path="players" element={<div data-testid="outlet-child">AllPlayersView</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('MyTeamHub', () => {
  it('renders the OnboardingNudge and the matched child via Outlet', () => {
    renderAt('/manage');
    expect(screen.getByTestId('onboarding-nudge')).toBeInTheDocument();
    expect(screen.getByTestId('outlet-child')).toHaveTextContent('TeamList');
  });

  it('M3 -- ?section=players redirects unconditionally to /manage/players', () => {
    renderAt('/manage?section=players');
    expect(screen.getByTestId('outlet-child')).toHaveTextContent('AllPlayersView');
  });
});
