import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useTeamManagementData } from './useTeamManagementData';
import { teamFixture } from '../test/fixtures/managementFixtures';
import type { Team } from '../types/schema';

const queryState = vi.hoisted(() => ({
  Team: { data: [] as Team[], isSynced: false },
  Player: { data: [] as unknown[], isSynced: false },
  TeamRoster: { data: [] as unknown[], isSynced: false },
  Formation: { data: [] as unknown[], isSynced: false },
  FormationPosition: { data: [] as unknown[], isSynced: false },
}));

vi.mock('./useAmplifyQuery', () => ({
  useAmplifyQuery: (modelName: keyof typeof queryState) => queryState[modelName],
}));

vi.mock('aws-amplify/auth', () => ({
  getCurrentUser: vi.fn().mockResolvedValue({ userId: 'user-1' }),
}));

const patchSignals = vi.fn();
vi.mock('../contexts/OnboardingContext', () => ({
  useOnboardingOptional: () => ({ patchSignals, signals: [false, false, false, false, false, false, false] }),
}));

function resetQueryState() {
  queryState.Team = { data: [], isSynced: false };
  queryState.Player = { data: [], isSynced: false };
  queryState.TeamRoster = { data: [], isSynced: false };
  queryState.Formation = { data: [], isSynced: false };
  queryState.FormationPosition = { data: [], isSynced: false };
}

describe('useTeamManagementData', () => {
  beforeEach(() => {
    resetQueryState();
    patchSignals.mockClear();
  });

  it('isSynced is false until every underlying query has synced', () => {
    const { result, rerender } = renderHook(() => useTeamManagementData());
    expect(result.current.isSynced).toBe(false);

    queryState.Team.isSynced = true;
    queryState.Player.isSynced = true;
    queryState.TeamRoster.isSynced = true;
    queryState.Formation.isSynced = true;
    // FormationPosition still not synced.
    rerender();
    expect(result.current.isSynced).toBe(false);

    queryState.FormationPosition.isSynced = true;
    rerender();
    expect(result.current.isSynced).toBe(true);
  });

  it('resolves currentUserId from getCurrentUser on mount', async () => {
    const { result } = renderHook(() => useTeamManagementData());
    await waitFor(() => expect(result.current.currentUserId).toBe('user-1'));
  });

  it('teamsForDisplay/activeTeams/archivedTeams split by status', () => {
    queryState.Team.data = [
      teamFixture({ id: 'active-1', status: undefined as unknown as 'active' }),
      teamFixture({ id: 'archived-1', status: 'archived' }),
    ];
    const { result } = renderHook(() => useTeamManagementData());
    expect(result.current.activeTeams.map(t => t.id)).toEqual(['active-1']);
    expect(result.current.archivedTeams.map(t => t.id)).toEqual(['archived-1']);
  });

  it('patches onboarding signals [0,2,3] from locally-derivable progress', async () => {
    queryState.Team.data = [teamFixture({ id: 'team-1', formationId: 'formation-1' })];
    renderHook(() => useTeamManagementData());
    await waitFor(() => expect(patchSignals).toHaveBeenCalled());
    const [indices] = patchSignals.mock.calls[patchSignals.mock.calls.length - 1];
    expect(indices).toEqual([0, 2, 3]);
  });
});
