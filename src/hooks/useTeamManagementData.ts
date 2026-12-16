import { useState, useEffect, useMemo } from 'react';
import { getCurrentUser } from 'aws-amplify/auth';
import { useAmplifyQuery } from './useAmplifyQuery';
import { useOnboardingOptional } from '../contexts/OnboardingContext';
import { computeOnboardingSignals } from '../utils/onboardingSignals';
import { isTeamActive, isTeamArchived } from '../utils/teamUtils';
import { logError } from '../utils/errorHandler';
import type { Team } from '../types/schema';

type TeamLifecycleFields = Pick<Team, 'status' | 'ownerId' | 'archivedAt' | 'archivedBy'>;

/**
 * Second shared layer (alongside `src/services/management/*`): extracts the
 * read-side logic `Management.tsx` has always inlined, and that the new
 * 'new'-only My Team hub components need identically -- the five
 * `useAmplifyQuery` subscriptions, `currentUserId`, the
 * `teamLifecycleOverrides` SDK-write-bypasses-subscription reconciliation
 * workaround (see docs/plans/TEAM-ARCHIVE-STEP5-FRONTEND-UX.md),
 * `teamsForDisplay`/`activeTeams`/`archivedTeams`, `accessibleFormations`,
 * `accessiblePlayers`, the three `*RefreshKey` bump functions, `isSynced`
 * (M5), and the onboarding-progress-patch side effect (M4).
 *
 * Both `Management.tsx` (refactored to consume this instead of its own
 * inline state/effects) and the new 'new'-only components call this same
 * hook -- there is exactly one implementation of this read-side/reconcile
 * logic, not two to keep in sync.
 */
export function useTeamManagementData() {
  const [teamRefreshKey, setTeamRefreshKey] = useState(0);
  const [playerRefreshKey, setPlayerRefreshKey] = useState(0);
  const [formationRefreshKey, setFormationRefreshKey] = useState(0);

  const { data: teams, isSynced: teamsSynced } = useAmplifyQuery('Team', undefined, [teamRefreshKey]);
  const { data: players, isSynced: playersSynced } = useAmplifyQuery('Player', undefined, [playerRefreshKey]);
  const { data: teamRosters, isSynced: teamRostersSynced } = useAmplifyQuery('TeamRoster', undefined, [teamRefreshKey]);
  const { data: formations, isSynced: formationsSynced } = useAmplifyQuery('Formation', undefined, [formationRefreshKey]);
  const { data: formationPositions, isSynced: formationPositionsSynced } = useAmplifyQuery('FormationPosition', undefined, [formationRefreshKey]);

  const [currentUserId, setCurrentUserId] = useState<string>('');

  useEffect(() => {
    void (async () => {
      try {
        const user = await getCurrentUser();
        setCurrentUserId(user.userId);
      } catch (error) {
        logError('getCurrentUser', error);
      }
    })();
  }, []);

  // M5 -- combined sync flag. `Team` is the minimum needed for every
  // team-count-dependent "not found" branch downstream; combining all five
  // means no consumer can race ahead of any of the underlying data either.
  const isSynced = teamsSynced && playersSynced && teamRostersSynced && formationsSynced && formationPositionsSynced;

  const [teamLifecycleOverrides, setTeamLifecycleOverrides] =
    useState<Record<string, TeamLifecycleFields>>({});

  function applyLifecycleOverride(updated: { id: string } & Partial<TeamLifecycleFields>) {
    setTeamLifecycleOverrides(prev => ({
      ...prev,
      [updated.id]: {
        status: updated.status ?? null,
        ownerId: updated.ownerId ?? null,
        archivedAt: updated.archivedAt ?? null,
        archivedBy: updated.archivedBy ?? null,
      },
    }));
  }

  useEffect(() => {
    setTeamLifecycleOverrides(prev => {
      if (Object.keys(prev).length === 0) return prev;
      let changed = false;
      const next: typeof prev = {};
      for (const [id, override] of Object.entries(prev)) {
        const raw = teams.find(t => t.id === id);
        const converged =
          !!raw &&
          raw.status === override.status &&
          raw.ownerId === override.ownerId &&
          raw.archivedAt === override.archivedAt &&
          raw.archivedBy === override.archivedBy;
        if (converged) {
          changed = true;
        } else {
          next[id] = override;
        }
      }
      return changed ? next : prev;
    });
  }, [teams]);

  const teamsForDisplay = useMemo(
    () => teams.map(t => {
      const override = teamLifecycleOverrides[t.id];
      return override ? { ...t, ...override } : t;
    }),
    [teams, teamLifecycleOverrides]
  );
  // Deliberately NOT memoized (new array reference every render, matching
  // `Management.tsx`'s original un-memoized computation) -- the onboarding
  // progress-patch effect below depends on `managementOnboardingSignals`,
  // whose own memo depends on `activeTeams`'s reference identity. Memoizing
  // `activeTeams` here would make that inner memo return a cached, stale
  // array across the render where `OnboardingContext`'s baseline `signals`
  // first become non-null (a sibling-context state change that doesn't
  // itself change `teamsForDisplay`), silently breaking the "merge onto
  // whatever baseline Home already set" patch on that render.
  const activeTeams = teamsForDisplay.filter(isTeamActive);
  const archivedTeams = teamsForDisplay.filter(isTeamArchived);

  // Filter formations to only show those where user is a coach OR used by
  // teams the user has access to.
  const accessibleFormations = useMemo(
    () => formations.filter(formation =>
      formation.coaches?.includes(currentUserId) ||
      teams.some(team => team.formationId === formation.id)
    ),
    [formations, teams, currentUserId]
  );

  // Filter players to show those on rosters for accessible teams OR where user is a coach.
  const accessiblePlayers = useMemo(() => {
    const teamIds = new Set(teams.map(t => t.id));
    const accessiblePlayerIds = new Set(
      teamRosters
        .filter(roster => teamIds.has(roster.teamId))
        .map(roster => roster.playerId)
    );
    return players.filter(player =>
      player.coaches?.includes(currentUserId) || accessiblePlayerIds.has(player.id)
    );
  }, [players, teams, teamRosters, currentUserId]);

  // M4 -- onboarding nudge support, patched once here instead of once per
  // consumer: signals 1 (team created), 3 (roster has players), 4
  // (formation assigned) are all derivable from data this hook already
  // holds -- merged onto whatever baseline Home already set in context;
  // no-ops if there's no baseline yet (see OnboardingContext.patchSignals).
  const onboardingCtx = useOnboardingOptional();
  const managementOnboardingSignals = useMemo(
    () => computeOnboardingSignals({
      teams: activeTeams,
      games: [],
      teamRosters,
      gamePlans: [],
      profileComplete: false,
    }),
    [activeTeams, teamRosters]
  );
  const patchOnboardingSignals = onboardingCtx?.patchSignals;
  useEffect(() => {
    patchOnboardingSignals?.(
      [0, 2, 3],
      [managementOnboardingSignals[0], managementOnboardingSignals[2], managementOnboardingSignals[3]]
    );
  }, [patchOnboardingSignals, managementOnboardingSignals]);

  return {
    teams,
    players,
    teamRosters,
    formations,
    formationPositions,
    currentUserId,
    isSynced,
    teamsForDisplay,
    activeTeams,
    archivedTeams,
    accessibleFormations,
    accessiblePlayers,
    teamLifecycleOverrides,
    applyLifecycleOverride,
    teamRefreshKey,
    setTeamRefreshKey,
    playerRefreshKey,
    setPlayerRefreshKey,
    formationRefreshKey,
    setFormationRefreshKey,
  };
}

export type TeamManagementData = ReturnType<typeof useTeamManagementData>;
