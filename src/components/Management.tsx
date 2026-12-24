import { useState, useEffect, useReducer, useMemo, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { InvitationManagement } from './InvitationManagement';
import type { Team, Player, TeamRoster, Formation } from '../types/schema';
import { FORMATION_TEMPLATES } from '../../amplify/data/formation-templates';
import { trackEvent, AnalyticsEvents } from '../utils/analytics';
import { showError, showWarning } from '../utils/toast';
import { handleApiError } from '../utils/errorHandler';
import {
  BIRTH_YEAR_MIN,
  BIRTH_YEAR_MAX_FN,
} from '../utils/validation';
import { useConfirm } from './ConfirmModal';
import { GuestBadge } from './GuestBadge';
import { GuestPlayerFields } from './GuestPlayerFields';
import { RosterAddModeToggle } from './RosterAddModeToggle';
import { createPlayerOnRoster, parseOptionalPlayerNumbers, RosterValidationError } from '../services/rosterService';
import { formatJerseyPrefix, formatJerseyNumber } from '../utils/playerUtils';
import { deletePlayerCascade, deleteFormationCascade, getPlayerImpact } from '../services/cascadeDeleteService';
import { removeDemoData } from '../services/demoDataService';
import { isTeamOwner, isTeamOwnershipAssigned, formatArchivedOn } from '../utils/teamUtils';
import { OnboardingNudge } from './Onboarding/OnboardingNudge';
import { DEFAULT_FORM_VALUES } from '../constants/gameConfig';
import { useSwipeDelete } from '../hooks/useSwipeDelete';
import {
  playerFormReducer, initialPlayerForm,
  formationFormReducer, initialFormationForm,
  teamFormReducer, initialTeamForm,
  rosterFormReducer, initialRosterForm,
} from './managementReducers';
import type { TeamFormState } from './managementReducers';
import { useTeamManagementData } from '../hooks/useTeamManagementData';
import { useTeamLifecycleActions } from '../hooks/useTeamLifecycleActions';
import { getAvailableBirthYears } from '../utils/rosterFilterUtils';
import { useHelpFab } from '../contexts/HelpFabContext';
import { useUIVersion } from '../contexts/UIVersionContext';
import {
  AGE_GROUP_PRESETS,
  findExactAgeGroupKey,
  inferAgeGroupKeyFromTeam,
} from '../utils/teamDefaultsUtils';
import type { HelpScreenKey } from '../help';
import { buildFlatDebugSnapshot } from '../utils/debugUtils';
import type { ManagementDebugContext } from '../types/debug';
import { FormationVisualEditor } from './FormationVisualEditor';
import { CalendarFeedSettings } from './CalendarFeedSettings';
import type { DraftPosition } from './FormationVisualEditor';
import { AppInfoCard } from './shared/AppInfoCard';
import {
  createTeam, updateTeam,
  TeamValidationError,
} from '../services/management/teamActions';
import {
  addPlayerToRoster, removePlayerFromRoster, updateRosterEntry,
  togglePlayerPreferredPosition, createPlayer, updatePlayer,
  RosterPlayerValidationError,
} from '../services/management/rosterPlayerActions';
import {
  createFormation, updateFormationWithPositions,
  FormationValidationError,
} from '../services/management/formationActions';
import {
  FormationMismatchError,
  resolveSelectedFormationPlayerCount as resolveSelectedFormationPlayerCountShared,
} from '../services/management/formationMismatch';

async function confirmAndDelete(
  confirmFn: ReturnType<typeof useConfirm>,
  opts: { title: string; message: string; confirmText?: string; deleteFn: () => Promise<unknown>; entityName: string; variant?: 'danger' | 'warning' | 'default' },
) {
  const confirmed = await confirmFn({
    title: opts.title,
    message: opts.message,
    confirmText: opts.confirmText || 'Delete',
    variant: opts.variant ?? 'danger',
  });
  if (!confirmed) return;
  try {
    await opts.deleteFn();
  } catch (error) {
    console.error(`Failed to delete ${opts.entityName}`, error);
    showError(error instanceof Error ? error.message : `Failed to delete ${opts.entityName}`);
  }
}

const BIRTH_YEAR_MAX = BIRTH_YEAR_MAX_FN();

// Mirrors UserProfile.tsx's isDirty memo: START_CREATE resets every field to
// initialTeamForm before setting isCreating, so "dirty while creating" is any
// field differing from its initial/default value; "dirty while editing" is
// simply editing != null (EDIT_TEAM always populates real, non-default values
// from the team being edited, so there is no meaningful "clean edit" state).
function isTeamFormDirty(form: TeamFormState): boolean {
  if (form.editing) return true;
  if (!form.isCreating) return false;
  return (
    form.name.trim() !== '' ||
    form.maxPlayers !== DEFAULT_FORM_VALUES.maxPlayers ||
    form.halfLength !== DEFAULT_FORM_VALUES.halfLength ||
    form.sport !== DEFAULT_FORM_VALUES.sport ||
    form.gameFormat !== DEFAULT_FORM_VALUES.gameFormat ||
    form.selectedFormation !== ''
  );
}

export function Management() {
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();
  const {
    teams, players, teamRosters, formations, formationPositions,
    currentUserId,
    teamsForDisplay, activeTeams, archivedTeams,
    accessibleFormations, accessiblePlayers,
    applyLifecycleOverride,
    setTeamRefreshKey, setPlayerRefreshKey, setFormationRefreshKey,
  } = useTeamManagementData();

  // Initialize activeSection from query param (read-only, one-way entry point)
  const [activeSection, setActiveSection] = useState<'teams' | 'formations' | 'players' | 'sharing' | 'app'>(() => {
    const section = searchParams.get('section');
    const valid = ['teams', 'players', 'formations', 'sharing', 'app'];
    return (valid.includes(section ?? '') ? section : 'teams') as 'teams' | 'formations' | 'players' | 'sharing' | 'app';
  });

  // Read demo team ID from localStorage
  const [demoTeamId] = useState(() => 
    typeof window !== 'undefined' ? localStorage.getItem('onboarding:demoTeamId') : null
  );

  const { setHelpContext, setDebugContext } = useHelpFab();
  const { version } = useUIVersion();

  // Phase 2 Item 4 ('new' Interface Mode only). UI-presentation-only, never
  // part of TeamFormState -- reset to false on every fresh START_CREATE/
  // EDIT_TEAM, set to true the moment the coach actually changes the
  // age-group <select>. Drives the first-time-coach blank-vs-selected
  // display rule (see Design section of the Phase 2 plan, Item 4).
  const [ageGroupTouched, setAgeGroupTouched] = useState(false);

  // Phase 2 Item 4 ('new' only). Tracks whether START_CREATE's own
  // preselection (inferAgeGroupKeyFromTeam, keyed off the coach's most
  // recently created team) actually found a matching preset -- NOT just
  // "does the coach have another team." A returning coach whose existing
  // team matches no preset (e.g. a 6-player/18-min futsal team) must see
  // the age-group select open blank, per the plan's own edge case, even
  // though DEFAULT_FORM_VALUES (7/25) happens to equal a real preset row
  // and would otherwise make findExactAgeGroupKey() wrongly "re-discover"
  // a selection nothing actually inferred or the coach chose.
  const [ageGroupSeeded, setAgeGroupSeeded] = useState(false);

  // Phase 2 Item 4 ('new' only). "Advanced settings ▼" disclosure for the
  // create-team form -- local, controlled-component useState (not native
  // <details>), same pattern as PlanTab.tsx's advancedTimingOpen. Closed by
  // default on every fresh create-form open.
  const [createTeamAdvancedOpen, setCreateTeamAdvancedOpen] = useState(false);

  // Map active section -> help key. Reactive: re-runs when the coach switches tabs.
  // @help-content: manage-teams, manage-players, manage-formations, manage-sharing, manage-app
  useEffect(() => {
    const sectionToKey: Record<'teams' | 'formations' | 'players' | 'sharing' | 'app', HelpScreenKey> = {
      teams:       'manage-teams',
      players:     'manage-players',
      formations:  'manage-formations',
      sharing:     'manage-sharing',
      app:         'manage-app',
    };
    const key = sectionToKey[activeSection] ?? 'manage-teams';
    setHelpContext(key);
    return () => setHelpContext(null);
  }, [activeSection, setHelpContext]);

  const [rosterView, setRosterView] = useState<'roster' | 'positions'>('roster');
  const [birthYearFilters, setBirthYearFilters] = useState<string[]>([]);

  const [teamsView, setTeamsView] = useState<'active' | 'archived'>('active');

  // Teams -> Formations cross-link: which formation row to scroll to and
  // briefly highlight after the coach follows the "Edit →" link on a team
  // card. Cleared automatically after the highlight window elapses.
  const [highlightedFormationId, setHighlightedFormationId] = useState<string | null>(null);
  const formationRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const handleFormationCrossLink = (formationId: string) => {
    setActiveSection('formations');
    setHighlightedFormationId(formationId);
  };

  // Scroll to and briefly highlight the formation row targeted by a Teams ->
  // Formations cross-link, then clear the highlight after ~1.5s.
  useEffect(() => {
    if (activeSection !== 'formations' || !highlightedFormationId) return;
    const el = formationRowRefs.current[highlightedFormationId];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timer = setTimeout(() => setHighlightedFormationId(null), 1500);
    return () => clearTimeout(timer);
  }, [activeSection, highlightedFormationId]);

  // Sharing state
  const [sharingResourceType, setSharingResourceType] = useState<'team' | null>(null);
  const [sharingResourceId, setSharingResourceId] = useState<string>('');
  const [sharingResourceName, setSharingResourceName] = useState<string>('');

  // Form state (useReducer)
  const [teamForm, teamDispatch] = useReducer(teamFormReducer, initialTeamForm);
  const [rosterForm, rosterDispatch] = useReducer(rosterFormReducer, initialRosterForm);

  // Phase 2 Item 3 (ungated, ships for everyone) -- roster-add modal's
  // keyboard/focus contract, mirroring GameManagement.tsx's halftime injury
  // modal implementation exactly (ref on modal content, heading ref for
  // initial focus, return-focus ref for the trigger button).
  const guestFirstNameRef = useRef<HTMLInputElement | null>(null);
  const guestSubmitInFlightRef = useRef(false);
  const [isSubmittingGuest, setIsSubmittingGuest] = useState(false);
  const rosterAddModalRef = useRef<HTMLDivElement | null>(null);
  const rosterAddModalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const rosterAddReturnFocusRef = useRef<HTMLElement | null>(null);

  // Swipe-to-delete
  const { getSwipeProps, getSwipeStyle, close: closeSwipe, swipedItemId } = useSwipeDelete();

  // Keeps the team edit panel's `editing` snapshot fresh as `teams` refetches
  // (e.g. after CalendarFeedSettings' onTeamDataChanged bumps teamRefreshKey
  // once syncTeamCalendar's SDK write — which bypasses AppSync subscriptions,
  // same gap as everywhere else in this app — actually lands). Without this,
  // `teamForm.editing` stays the point-in-time object captured when Edit was
  // clicked, so a coach who links a feed and stays on this same open edit
  // panel keeps seeing "no calendar linked" even though the save succeeded —
  // only closing and reopening Edit (a fresh EDIT_TEAM dispatch from the
  // live `teams` list) would otherwise pick it up.
  useEffect(() => {
    if (!teamForm.editing) return;
    const fresh = teams.find(t => t.id === teamForm.editing!.id);
    if (fresh && fresh !== teamForm.editing) {
      teamDispatch({ type: 'REFRESH_EDITING', team: fresh });
    }
  }, [teams, teamForm.editing]);

  // Override-merged lookup for the team currently being edited. `teamForm.editing`
  // is only ever set from EDIT_TEAM/REFRESH_EDITING, both of which read the raw
  // `teams` array — it never picks up an in-flight archiveTeam/restoreTeam/
  // assignTeamOwner override the way teamsForDisplay (and therefore the active
  // card's own ownership checks) already does. Used to gate/call the in-form
  // Archive control so it reflects current ownership, not a stale snapshot.
  const editingTeamMerged = teamForm.editing
    ? (teamsForDisplay.find(t => t.id === teamForm.editing!.id) ?? teamForm.editing)
    : null;

  const [formationForm, formationDispatch] = useReducer(formationFormReducer, initialFormationForm);
  const [playerForm, playerDispatch] = useReducer(playerFormReducer, initialPlayerForm);

  const [visualEditorFormationId, setVisualEditorFormationId] = useState<string | null>(null);
  const [savedPositions, setSavedPositions] = useState<Record<string, DraftPosition[]>>({});

  const managementDebugContext = useMemo((): ManagementDebugContext => ({
    activeSection,
    teamCount: teams.length,
    playerCount: players.length,
    rosterCount: teamRosters.length,
    formationCount: formations.length,
    formationPositionCount: formationPositions.length,
    editingTeamId: teamForm.editing?.id?.slice(0, 8) ?? null,
    editingFormationId: formationForm.editing?.id?.slice(0, 8) ?? null,
    birthYearFilterCount: birthYearFilters.length,
  }), [activeSection, teams, players, teamRosters, formations, formationPositions,
      teamForm.editing, formationForm.editing, birthYearFilters]);

  const managementDebugSnapshot = useMemo(
    () => buildFlatDebugSnapshot('Management Debug Snapshot', { ...managementDebugContext }),
    [managementDebugContext]
  );

  useEffect(() => {
    setDebugContext(managementDebugSnapshot);
    return () => setDebugContext(null);
  }, [managementDebugSnapshot, setDebugContext]);

  // M1 -- single shared lifecycle-orchestration hook (Archive/Restore/
  // Assign-Owner/Delete-Permanently), also used by the new 'new'-only
  // surfaces. `onTeamMutated` closes this component's own open edit form
  // if it's for the team just archived/deleted (today's RESET_IF_EDITING
  // dispatch) -- a no-op for consumers with no such form (e.g. TeamPage).
  const { archiveTeam: runArchiveTeam, restoreTeam: runRestoreTeam, assignTeamOwner: runAssignTeamOwner, deleteTeam: runDeleteTeam, pendingTeamActionId } =
    useTeamLifecycleActions({
      applyLifecycleOverride,
      bumpTeamRefreshKey: () => setTeamRefreshKey(k => k + 1),
      onTeamMutated: (teamId) => teamDispatch({ type: 'RESET_IF_EDITING', teamId }),
    });

  const handleCreateTeam = async () => {
    if (!currentUserId) { showError('User not authenticated'); return; }

    try {
      await createTeam(
        {
          name: teamForm.name,
          maxPlayers: teamForm.maxPlayers,
          halfLength: teamForm.halfLength,
          sport: teamForm.sport,
          gameFormat: teamForm.gameFormat,
          selectedFormation: teamForm.selectedFormation,
        },
        currentUserId,
        accessibleFormations,
      );
      teamDispatch({ type: 'RESET' });
      trackEvent(AnalyticsEvents.TEAM_CREATED.category, AnalyticsEvents.TEAM_CREATED.action);
    } catch (error) {
      if (error instanceof TeamValidationError) { showWarning(error.message); return; }
      if (error instanceof FormationMismatchError) { showError(error.message); return; }
      handleApiError(error, 'Failed to create team');
    }
  };

  const handleEditTeam = (team: Team) => {
    setAgeGroupTouched(false);
    setAgeGroupSeeded(false);
    teamDispatch({ type: 'EDIT_TEAM', team });
  };

  const handleUpdateTeam = async () => {
    if (!teamForm.editing) return;

    try {
      await updateTeam(
        teamForm.editing,
        {
          name: teamForm.name,
          maxPlayers: teamForm.maxPlayers,
          halfLength: teamForm.halfLength,
          sport: teamForm.sport,
          gameFormat: teamForm.gameFormat,
          selectedFormation: teamForm.selectedFormation,
        },
        currentUserId,
        accessibleFormations,
      );
      teamDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof TeamValidationError) { showWarning(error.message); return; }
      if (error instanceof FormationMismatchError) { showError(error.message); return; }
      handleApiError(error, 'Failed to update team');
    }
  };

  const handleCancelTeamEdit = () => {
    teamDispatch({ type: 'RESET' });
  };

  // UI review fix pass, Major 2: switching Active/Archived sub-tabs must not
  // silently discard an in-progress create/edit form. Mirrors
  // UserProfile.tsx's handleDiscardChanges dirty-check-and-confirm pattern.
  const handleTeamsViewChange = async (nextView: 'active' | 'archived') => {
    if (nextView === teamsView) return;
    if (isTeamFormDirty(teamForm)) {
      const confirmed = await confirm({
        title: 'Discard changes?',
        message: 'You have unsaved team changes. Discard them?',
        confirmText: 'Discard',
        variant: 'warning',
      });
      if (!confirmed) return;
    }
    teamDispatch({ type: 'RESET' });
    setTeamsView(nextView);
  };

  const handleArchiveTeam = (team: Team) => runArchiveTeam(team);

  const handleRestoreTeam = (team: Team) => runRestoreTeam(team);

  const handleAssignTeamOwner = (team: Team) => runAssignTeamOwner(team);

  const handleDeleteTeam = (id: string) => runDeleteTeam(id);

  const toggleBirthYearFilter = (year: string) => {
    setBirthYearFilters(prev => {
      const next = prev.includes(year) ? prev.filter(y => y !== year) : [...prev, year];
      // Deselect the currently chosen player if they no longer match the new filter
      if (rosterForm.selectedPlayer) {
        const selected = players.find(p => p.id === rosterForm.selectedPlayer);
        // Deselect if: player has a birth year that doesn't match, OR player has no birth year
        // (null-birthYear players are hidden by the filter predicate, so must also be deselected)
        const stillVisible = selected &&
          selected.birthYear != null &&
          next.includes(String(selected.birthYear));
        if (!stillVisible) {
          rosterDispatch({ type: 'SET_FIELD', field: 'selectedPlayer', value: '' });
        }
      }
      return next;
    });
  };

  const handleAddPlayerToRoster = async (teamId: string) => {
    try {
      const isGuest = rosterForm.markExistingAsGuest;
      await addPlayerToRoster(teamId, rosterForm, { players, teamRosters, teams });
      rosterDispatch({ type: 'RESET' });
      setBirthYearFilters([]);
      trackEvent(AnalyticsEvents.PLAYER_ADDED_TO_ROSTER.category, AnalyticsEvents.PLAYER_ADDED_TO_ROSTER.action);
      if (isGuest) {
        trackEvent(AnalyticsEvents.GUEST_PLAYER_ADDED.category, AnalyticsEvents.GUEST_PLAYER_ADDED.action);
      }
    } catch (error) {
      if (error instanceof RosterPlayerValidationError) { showWarning(error.message); return; }
      if (error instanceof Error && error.message === 'Team not found') { showError(error.message); return; }
      handleApiError(error, 'Failed to add player to roster');
    }
  };

  const handleAddGuestToRoster = async (teamId: string) => {
    if (guestSubmitInFlightRef.current) return;
    const team = teams.find(t => t.id === teamId);
    if (!team) {
      showError('Team not found');
      return;
    }
    if (!currentUserId) {
      showError('User not authenticated');
      return;
    }

    guestSubmitInFlightRef.current = true;
    setIsSubmittingGuest(true);
    try {
      const { birthYear, jerseyNumber } = parseOptionalPlayerNumbers({
        birthYear: rosterForm.guestBirthYear,
        jerseyNumber: rosterForm.playerNumber,
      });
      await createPlayerOnRoster({
        team,
        currentUserId,
        firstName: rosterForm.guestFirstName,
        lastName: rosterForm.guestLastName,
        birthYear,
        jerseyNumber,
        preferredPositionIds: rosterForm.preferredPositions,
        isGuest: true,
        existingNumbers: teamRosters.flatMap(r =>
          r.teamId === teamId && r.playerNumber != null ? [r.playerNumber] : []
        ),
      });
      rosterDispatch({ type: 'RESET' });
      trackEvent(AnalyticsEvents.GUEST_PLAYER_ADDED.category, AnalyticsEvents.GUEST_PLAYER_ADDED.action);
    } catch (error) {
      if (error instanceof RosterValidationError) {
        showWarning(error.message);
      } else {
        handleApiError(error, 'Failed to add guest player');
      }
    } finally {
      guestSubmitInFlightRef.current = false;
      setIsSubmittingGuest(false);
    }
  };

  const handleRemovePlayerFromRoster = (rosterId: string) => confirmAndDelete(confirm, {
    title: 'Remove from Roster',
    message: 'Are you sure you want to remove this player from the team roster?',
    confirmText: 'Remove',
    deleteFn: () => removePlayerFromRoster(rosterId),
    entityName: 'player from roster',
  });

  const handleEditRoster = (roster: TeamRoster) => {
    const player = players.find(p => p.id === roster.playerId);
    rosterDispatch({
      type: 'EDIT_ROSTER',
      roster,
      firstName: player?.firstName || '',
      lastName: player?.lastName || '',
    });
  };

  const handleUpdateRoster = async () => {
    if (!rosterForm.editing) return;

    try {
      await updateRosterEntry(rosterForm.editing, rosterForm, teamRosters);
      rosterDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof RosterPlayerValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to update roster');
    }
  };

  const handleCancelRosterEdit = () => {
    rosterDispatch({ type: 'RESET' });
    setBirthYearFilters([]);
  };

  useEffect(() => {
    if (rosterForm.isAdding && rosterForm.mode === 'guest') {
      guestFirstNameRef.current?.focus();
    }
  }, [rosterForm.isAdding, rosterForm.mode]);

  const closeRosterAddModal = useCallback(() => {
    rosterDispatch({ type: 'RESET' });
    setBirthYearFilters([]);
  }, []);

  // Phase 2 Item 3 -- full keyboard/focus-trap contract for the roster-add
  // modal, mirroring GameManagement.tsx's halftime injury modal
  // implementation exactly: Escape closes, initial focus moves to the
  // modal's heading on open, focus returns to the trigger on close (every
  // dismiss path -- Escape, backdrop, Cancel, successful Add all route
  // through RESET), and a full Tab/Shift+Tab focus trap cycles between the
  // first/last focusable element while open.
  useEffect(() => {
    if (!rosterForm.isAdding) {
      if (rosterAddReturnFocusRef.current) {
        rosterAddReturnFocusRef.current.focus({ preventScroll: true });
      }
      return;
    }

    rosterAddModalHeadingRef.current?.focus();
    const modal = rosterAddModalRef.current;
    if (!modal) {
      return;
    }

    const focusableSelectors = [
      'button:not(:disabled)',
      '[href]',
      'input:not(:disabled)',
      'select:not(:disabled)',
      'textarea:not(:disabled)',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeRosterAddModal();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelectors));
      if (focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }

      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    modal.addEventListener('keydown', onKeyDown);
    return () => {
      modal.removeEventListener('keydown', onKeyDown);
    };
  }, [closeRosterAddModal, rosterForm.isAdding]);

  const handleDeletePlayer = async (id: string) => {
    // Derive roster count from already-loaded subscription state (avoids extra DB round-trip)
    const rosterCount = teamRosters.filter((r) => r.playerId === id).length;

    let impact;
    try {
      impact = await getPlayerImpact(id);
    } catch {
      showError('Could not check player impact. Please try again.');
      return;
    }

    const totalImpact = rosterCount + impact.playTimeCount + impact.goalCount + impact.noteCount;

    let message = 'Are you sure you want to delete this player?';
    if (totalImpact > 0) {
      const parts: string[] = [];
      if (rosterCount > 0) parts.push(`${rosterCount} team roster${rosterCount !== 1 ? 's' : ''}`);
      if (impact.playTimeCount > 0) parts.push(`${impact.playTimeCount} play-time record${impact.playTimeCount !== 1 ? 's' : ''}`);
      if (impact.goalCount > 0) parts.push(`${impact.goalCount} goal${impact.goalCount !== 1 ? 's' : ''}`);
      if (impact.noteCount > 0) parts.push(`${impact.noteCount} game note${impact.noteCount !== 1 ? 's' : ''}`);
      message = `Deleting this player will also remove: ${parts.join(', ')}. This action cannot be undone.`;
    }

    await confirmAndDelete(confirm, {
      title: 'Delete Player',
      message,
      confirmText: totalImpact > 0 ? 'Delete Anyway' : 'Delete',
      variant: totalImpact > 0 ? 'warning' : 'danger',
      deleteFn: async () => {
        try {
          await deletePlayerCascade(id);
          trackEvent(AnalyticsEvents.PLAYER_DELETED.category, AnalyticsEvents.PLAYER_DELETED.action);
        } finally {
          setPlayerRefreshKey(k => k + 1);
        }
      },
      entityName: 'player',
    });
  };

  const handleTogglePlayerPosition = async (rosterId: string, positionId: string, add: boolean) => {
    const roster = teamRosters.find(r => r.id === rosterId);
    if (!roster) return;

    try {
      await togglePlayerPreferredPosition(roster, positionId, add);
    } catch (error) {
      handleApiError(error, 'Failed to update position assignment');
    }
  };

  const getTeamFormationPositions = (teamId: string) => {
    const team = teams.find(t => t.id === teamId);
    if (!team?.formationId) return [];
    return formationPositions.filter(fp => fp.formationId === team.formationId);
  };


  const handleCreatePlayer = async () => {
    if (!currentUserId) {
      showError('User not authenticated');
      return;
    }

    try {
      await createPlayer(playerForm, currentUserId);
      trackEvent(AnalyticsEvents.PLAYER_ADDED.category, AnalyticsEvents.PLAYER_ADDED.action);
      playerDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof RosterPlayerValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to create player');
    }
  };

  const handleEditPlayer = (player: Player) => {
    playerDispatch({ type: 'EDIT_PLAYER', player });
  };

  const handleUpdatePlayer = async () => {
    if (!playerForm.editing) return;

    try {
      await updatePlayer(playerForm.editing, playerForm);
      playerDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof RosterPlayerValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to update player');
    }
  };

  const handleCancelPlayerEdit = () => {
    playerDispatch({ type: 'RESET' });
  };

  const handleCreateFormation = async () => {
    if (!currentUserId) { showError('User not authenticated'); return; }

    try {
      await createFormation(formationForm, currentUserId);
      formationDispatch({ type: 'RESET' });
      trackEvent(AnalyticsEvents.FORMATION_CREATED.category, AnalyticsEvents.FORMATION_CREATED.action);
    } catch (error) {
      if (error instanceof FormationValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to create formation');
    }
  };

  const handleEditFormation = (formation: Formation) => {
    // Load existing positions for this formation
    const existingPositions = formationPositions
      .filter(p => p.formationId === formation.id)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
        .map(p => ({ positionName: p.positionName, abbreviation: p.abbreviation, role: p.role ?? null, xPct: p.xPct ?? null, yPct: p.yPct ?? null }));

    formationDispatch({ type: 'EDIT_FORMATION', formation, positions: existingPositions });
  };

  const handleUpdateFormation = async () => {
    if (!formationForm.editing) return;

    try {
      const existingPositions = formationPositions
        .filter(p => p.formationId === formationForm.editing!.id);
      const teamIdsUsingFormation = new Set(
        teams.filter(t => t.formationId === formationForm.editing!.id).map(t => t.id),
      );
      await updateFormationWithPositions(formationForm.editing, formationForm, existingPositions, teamIdsUsingFormation);
      formationDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof FormationValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to update formation');
    }
  };

  const handleCancelFormationEdit = () => {
    formationDispatch({ type: 'RESET' });
  };

  const handleDeleteFormation = async (id: string) => {
    // Guard: block deletion if any teams are using this formation.
    // Note: this check covers only teams visible to the current user via their
    // Amplify subscription. Co-coach teams referencing the same formation are
    // not checked; those would produce a dangling formationId reference.
    const usingTeams = teams.filter((t) => t.formationId === id);
    if (usingTeams.length > 0) {
      const teamNames = usingTeams.map((t) => t.name).join(', ');
      showError(
        `This formation is used by ${usingTeams.length === 1 ? '1 team' : `${usingTeams.length} teams`}: ${teamNames}. Remove or reassign the formation from those teams before deleting.`,
      );
      return;
    }
    const confirmed = await confirm({
      title: 'Delete Formation',
      message: 'Are you sure you want to delete this formation? This will also delete all positions in the formation.',
      confirmText: 'Delete',
      variant: 'danger',
    });

    if (!confirmed) return;

    try {
      await deleteFormationCascade(id);
      trackEvent(AnalyticsEvents.FORMATION_DELETED.category, AnalyticsEvents.FORMATION_DELETED.action);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete formation';
      showError(message);
    } finally {
      setFormationRefreshKey(k => k + 1);
    }
  };

  const handleRemoveDemoData = async () => {
    if (!demoTeamId) return;
    
    const confirmed = await confirm({
      title: 'Remove Demo Data',
      message: 'This will delete the demo team and all related data (players, games, etc.). Are you sure?',
      confirmText: 'Remove',
      variant: 'danger',
    });
    
    if (!confirmed) return;
    
    try {
      await removeDemoData(demoTeamId);
    } catch (error) {
      console.error('Failed to remove demo data', error);
      showError(error instanceof Error ? error.message : 'Failed to remove demo data');
    }
  };

  const updateFormationPosition = (index: number, field: 'positionName' | 'abbreviation' | 'role', value: string) => {
    formationDispatch({ type: 'UPDATE_POSITION', index, field, value });
  };

  const getFormationName = (formationId: string | null | undefined) => {
    if (!formationId) return null;
    return formations.find(f => f.id === formationId)?.name || null;
  };


  // Filter templates based on max players on field, preserving global index
  const getFilteredTemplates = () => {
    const maxPlayersNum = parseInt(teamForm.maxPlayers);
    const indexed = FORMATION_TEMPLATES.map((template, globalIndex) => ({ ...template, globalIndex }));
    if (isNaN(maxPlayersNum) || maxPlayersNum < 1) {
      return indexed;
    }
    return indexed.filter(template => template.playerCount === maxPlayersNum);
  };

  // Phase 2 Item 4 ('new' Interface Mode only, but also used by the
  // submit-time guard below which applies to both 'new' and 'classic').
  // Resolves the *currently selected* formation's actual player count --
  // covers both a template-N synthetic key (global index into
  // FORMATION_TEMPLATES, unfiltered -- same indexing getFilteredTemplates()
  // preserves) and a coach's own real Formation.id from accessibleFormations.
  const resolveSelectedFormationPlayerCount = (selectedFormation: string): number | undefined =>
    resolveSelectedFormationPlayerCountShared(selectedFormation, accessibleFormations);

  return (
    <div className="management">

      <div className="management-tabs">
        <button
          className={`management-tab ${activeSection === 'teams' ? 'active' : ''}`}
          onClick={() => setActiveSection('teams')}
        >
          🛡 Teams ({teams.length})
        </button>
        <button
          className={`management-tab ${activeSection === 'formations' ? 'active' : ''}`}
          onClick={() => setActiveSection('formations')}
        >
          📐 Formations ({accessibleFormations.length})
        </button>
        <button
          className={`management-tab ${activeSection === 'players' ? 'active' : ''}`}
          onClick={() => setActiveSection('players')}
        >
          👤 Players ({accessiblePlayers.length})
        </button>
        <button
          className={`management-tab ${activeSection === 'sharing' ? 'active' : ''}`}
          onClick={() => setActiveSection('sharing')}
        >
          🔗 Sharing
        </button>
        <button
          className={`management-tab ${activeSection === 'app' ? 'active' : ''}`}
          onClick={() => setActiveSection('app')}
        >
          ⚙️ App
        </button>
      </div>

      <OnboardingNudge />

      {activeSection === 'teams' && (
        <div className="management-section">
          {!teamForm.isCreating && !teamForm.editing && teamsView === 'active' && (
            <button
              onClick={() => {
                setAgeGroupTouched(false);
                setCreateTeamAdvancedOpen(false);
                if (version !== 'new') {
                  // 'classic' path: no preselection logic runs at all.
                  setAgeGroupSeeded(false);
                  teamDispatch({ type: 'START_CREATE' });
                  return;
                }
                const mostRecentTeam = activeTeams.length > 0
                  ? [...activeTeams].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
                  : undefined;
                const preselectAgeGroupKey = mostRecentTeam ? inferAgeGroupKeyFromTeam(mostRecentTeam) : undefined;
                setAgeGroupSeeded(preselectAgeGroupKey !== undefined);
                teamDispatch({ type: 'START_CREATE', preselectAgeGroupKey });
              }}
              className="btn-primary"
            >
              + Create New Team
            </button>
          )}

          <div className="view-toggle" style={{ margin: '0.75rem 0' }}>
            <button
              className={teamsView === 'active' ? 'active' : ''}
              onClick={() => handleTeamsViewChange('active')}
            >
              Active Teams ({activeTeams.length})
            </button>
            <button
              className={teamsView === 'archived' ? 'active' : ''}
              onClick={() => handleTeamsViewChange('archived')}
            >
              Archived Teams ({archivedTeams.length})
            </button>
          </div>

          {teamForm.editing && (
            <div className="create-form">
              <h3>Edit Team</h3>
              <label>
                Team Name *
                <input
                  type="text"
                  placeholder="Enter team name"
                  value={teamForm.name}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'name', value: e.target.value })}
                />
              </label>
              <label>
                Max Players on Field *
                <input
                  type="number"
                  placeholder="Enter max players"
                  value={teamForm.maxPlayers}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'maxPlayers', value: e.target.value })}
                  min="1"
                />
              </label>
              <label>
                Half Length (minutes) *
                <input
                  type="number"
                  placeholder="Enter half length"
                  value={teamForm.halfLength}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'halfLength', value: e.target.value })}
                  min="1"
                />
              </label>
              <label>
                Sport
                <select
                  value={teamForm.sport}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'sport', value: e.target.value })}
                >
                  <option value="Soccer">Soccer</option>
                </select>
              </label>
              <label>
                Game Format
                <select
                  value={teamForm.gameFormat}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'gameFormat', value: e.target.value })}
                >
                  <option value="Halves">Halves</option>
                  <option value="Quarters">Quarters</option>
                </select>
              </label>
              <label>
                Formation
                <select
                  value={teamForm.selectedFormation}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'selectedFormation', value: e.target.value })}
                >
                  <option value="">Select formation (optional)</option>
                  <optgroup label="My Formations">
                    {accessibleFormations.map((formation) => (
                      <option key={formation.id} value={formation.id}>
                        {formation.name} ({formation.playerCount} players)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Standard Templates">
                    {getFilteredTemplates().map((template) => (
                      <option key={`template-${template.globalIndex}`} value={`template-${template.globalIndex}`}>
                        {template.name} ({template.playerCount} players)
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <div className="form-actions">
                <button onClick={handleUpdateTeam} className="btn-primary">
                  Update
                </button>
                <button
                  onClick={handleCancelTeamEdit}
                  className="btn-secondary"
                >
                  Cancel
                </button>
              </div>
              {editingTeamMerged && isTeamOwner(editingTeamMerged, currentUserId) && (
                <div className="form-lifecycle-actions">
                  <p className="form-lifecycle-actions__hint" id="archive-team-hint">
                    Archiving moves this team out of Active Teams. It's reversible — restore it anytime from Archived Teams.
                  </p>
                  <button
                    className="btn-archive-in-form"
                    aria-describedby="archive-team-hint"
                    disabled={pendingTeamActionId === editingTeamMerged.id}
                    onClick={() => handleArchiveTeam(editingTeamMerged)}
                  >
                    Archive
                  </button>
                </div>
              )}
            </div>
          )}

          {teamForm.editing && (
            <CalendarFeedSettings
              // Keyed by team id (issue #189): clicking Edit on a different
              // team's card while this panel is still open swaps
              // teamForm.editing without unmounting this component, so an
              // unsubmitted URL typed for the previous team stayed in
              // feedUrlInput and got saved under the newly-selected team's
              // id instead. The key forces a remount (and fresh local
              // state) on every team switch.
              key={teamForm.editing.id}
              team={teamForm.editing}
              onTeamDataChanged={() => setTeamRefreshKey((k) => k + 1)}
            />
          )}

          {teamForm.isCreating && version === 'new' && (
            <div className="create-form">
              <h3>Create New Team</h3>
              <label>
                Team Name *
                <input
                  type="text"
                  placeholder="Enter team name"
                  value={teamForm.name}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'name', value: e.target.value })}
                />
              </label>
              <label htmlFor="create-team-age-group">
                Age group / format
                <select
                  id="create-team-age-group"
                  value={
                    ageGroupTouched || ageGroupSeeded
                      ? (findExactAgeGroupKey({
                          maxPlayersOnField: Number(teamForm.maxPlayers),
                          halfLengthMinutes: Number(teamForm.halfLength),
                        }) ?? '')
                      : ''
                  }
                  onChange={(e) => {
                    setAgeGroupTouched(true);
                    teamDispatch({
                      type: 'APPLY_AGE_GROUP_PRESET',
                      ageGroupKey: e.target.value,
                      currentSelectedFormationPlayerCount: resolveSelectedFormationPlayerCount(teamForm.selectedFormation),
                    });
                  }}
                >
                  <option value="">Select age group / format</option>
                  {AGE_GROUP_PRESETS.map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="team-create-age-group-hint">
                Auto-filled from age group — tap Advanced to adjust.
              </p>

              <div className="team-create-advanced-disclosure">
                <button
                  type="button"
                  className="btn-secondary team-create-advanced-toggle"
                  aria-expanded={createTeamAdvancedOpen}
                  onClick={() => setCreateTeamAdvancedOpen((prev) => !prev)}
                >
                  Advanced settings {createTeamAdvancedOpen ? "▲" : "▼"}
                </button>
                {createTeamAdvancedOpen && (
                  <div className="team-create-advanced-content">
                    <label>
                      Max Players on Field *
                      <input
                        type="number"
                        placeholder="Enter max players"
                        value={teamForm.maxPlayers}
                        onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'maxPlayers', value: e.target.value })}
                        min="1"
                      />
                    </label>
                    <label>
                      Half Length (minutes) *
                      <input
                        type="number"
                        placeholder="Enter half length"
                        value={teamForm.halfLength}
                        onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'halfLength', value: e.target.value })}
                        min="1"
                      />
                    </label>
                    <label>
                      Sport
                      <select
                        value={teamForm.sport}
                        onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'sport', value: e.target.value })}
                      >
                        <option value="Soccer">Soccer</option>
                      </select>
                    </label>
                    <label>
                      Game Format
                      <select
                        value={teamForm.gameFormat}
                        onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'gameFormat', value: e.target.value })}
                      >
                        <option value="Halves">Halves</option>
                        <option value="Quarters">Quarters</option>
                      </select>
                    </label>
                    <label>
                      Formation
                      <select
                        value={teamForm.selectedFormation}
                        onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'selectedFormation', value: e.target.value })}
                      >
                        <option value="">Select formation (optional)</option>
                        <optgroup label="My Formations">
                          {accessibleFormations.map((formation) => (
                            <option key={formation.id} value={formation.id}>
                              {formation.name} ({formation.playerCount} players)
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="Standard Templates">
                          {getFilteredTemplates().map((template) => (
                            <option key={`template-${template.globalIndex}`} value={`template-${template.globalIndex}`}>
                              {template.name} ({template.playerCount} players)
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </label>
                  </div>
                )}
              </div>

              <div className="form-actions">
                <button onClick={handleCreateTeam} className="btn-primary">
                  Create
                </button>
                <button
                  onClick={() => teamDispatch({ type: 'RESET' })}
                  className="btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* UI-VERSION-CLASSIC: unchanged byte-for-byte create-team form --
              always-visible Team Name*, Max Players*, Half Length*, Sport,
              Game Format, Formation. No age-group select, no disclosure. */}
          {teamForm.isCreating && version !== 'new' && (
            <div className="create-form">
              <h3>Create New Team</h3>
              <label>
                Team Name *
                <input
                  type="text"
                  placeholder="Enter team name"
                  value={teamForm.name}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'name', value: e.target.value })}
                />
              </label>
              <label>
                Max Players on Field *
                <input
                  type="number"
                  placeholder="Enter max players"
                  value={teamForm.maxPlayers}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'maxPlayers', value: e.target.value })}
                  min="1"
                />
              </label>
              <label>
                Half Length (minutes) *
                <input
                  type="number"
                  placeholder="Enter half length"
                  value={teamForm.halfLength}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'halfLength', value: e.target.value })}
                  min="1"
                />
              </label>
              <label>
                Sport
                <select
                  value={teamForm.sport}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'sport', value: e.target.value })}
                >
                  <option value="Soccer">Soccer</option>
                </select>
              </label>
              <label>
                Game Format
                <select
                  value={teamForm.gameFormat}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'gameFormat', value: e.target.value })}
                >
                  <option value="Halves">Halves</option>
                  <option value="Quarters">Quarters</option>
                </select>
              </label>
              <label>
                Formation
                <select
                  value={teamForm.selectedFormation}
                  onChange={(e) => teamDispatch({ type: 'SET_FIELD', field: 'selectedFormation', value: e.target.value })}
                >
                  <option value="">Select formation (optional)</option>
                  <optgroup label="My Formations">
                    {accessibleFormations.map((formation) => (
                      <option key={formation.id} value={formation.id}>
                        {formation.name} ({formation.playerCount} players)
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Standard Templates">
                    {getFilteredTemplates().map((template) => (
                      <option key={`template-${template.globalIndex}`} value={`template-${template.globalIndex}`}>
                        {template.name} ({template.playerCount} players)
                      </option>
                    ))}
                  </optgroup>
                </select>
              </label>
              <div className="form-actions">
                <button onClick={handleCreateTeam} className="btn-primary">
                  Create
                </button>
                <button
                  onClick={() => teamDispatch({ type: 'RESET' })}
                  className="btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="items-list">
            {teamsView === 'active' && activeTeams.length === 0 && (
              <p className="empty-message">No teams yet. Create your first team!</p>
            )}
            {teamsView === 'archived' && archivedTeams.length === 0 && (
              <p className="empty-message">No archived teams. Teams you archive will appear here for historical reference and can be restored anytime.</p>
            )}
            {teamsView === 'active' && activeTeams.map((team) => {
                const teamRosterList = teamRosters.filter(r => r.teamId === team.id);
                const isExpanded = teamForm.expandedTeamId === team.id;

                return (
                  <div key={team.id} className={`team-card-wrapper ${isExpanded ? 'expanded' : ''}`}>
                      <div className="item-card">
                        <div className="item-info">
                          <h3>{team.name}</h3>
                          <p className="item-meta">
                            {team.maxPlayersOnField} players | {team.halfLengthMinutes} min halves
                            {getFormationName(team.formationId) && (
                              <> | Formation: {getFormationName(team.formationId)}</>
                            )}
                          </p>
                          <p className="item-meta">Roster: {teamRosterList.length} player(s)</p>
                          {team.formationId && getFormationName(team.formationId) && (
                            <p className="item-meta item-cross-link">
                              <button
                                type="button"
                                className="btn-link"
                                onClick={() => handleFormationCrossLink(team.formationId as string)}
                              >
                                Uses formation: {getFormationName(team.formationId)} · Edit →
                              </button>
                            </p>
                          )}
                        </div>
                        <div className="card-actions">
                          <button
                            onClick={() => teamDispatch({ type: 'TOGGLE_EXPAND', teamId: team.id })}
                            className="btn-edit"
                            aria-label={isExpanded ? "Hide roster" : "Show roster"}
                            title={isExpanded ? "Hide roster" : "Show roster"}
                          >
                            {isExpanded ? '▼' : '▶'}
                          </button>
                          <button
                            onClick={() => handleEditTeam(team)}
                            className="btn-edit"
                            aria-label="Edit team"
                          >
                            ✎
                          </button>
                        </div>
                      </div>

                    {isExpanded && (
                      <div className="team-roster-section">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                          <h4 style={{ margin: 0 }}>Team Roster</h4>
                          {getTeamFormationPositions(team.id).length > 0 && (
                            <div className="view-toggle">
                              <button
                                className={rosterView === 'roster' ? 'active' : ''}
                                onClick={() => setRosterView('roster')}
                              >
                                Roster
                              </button>
                              <button
                                className={rosterView === 'positions' ? 'active' : ''}
                                onClick={() => setRosterView('positions')}
                              >
                                Positions
                              </button>
                            </div>
                          )}
                        </div>

                        {rosterView === 'positions' && getTeamFormationPositions(team.id).length > 0 ? (
                          <div className="position-assignments">
                            {getTeamFormationPositions(team.id).map(position => {
                              const assignedRosters = teamRosterList.filter(r =>
                                r.preferredPositions?.split(', ').includes(position.id)
                              );
                              const unassignedRosters = teamRosterList.filter(r =>
                                !r.preferredPositions?.split(', ').includes(position.id)
                              );

                              return (
                                <div key={position.id} className="position-assignment-card">
                                  <div className="position-assignment-header">
                                    <strong>{position.abbreviation} - {position.positionName}</strong>
                                    <span className="position-count">{assignedRosters.length}</span>
                                  </div>
                                  {assignedRosters.length > 0 && (
                                    <div className="position-assigned-players">
                                      {assignedRosters.map(roster => {
                                        const player = players.find(p => p.id === roster.playerId);
                                        if (!player) return null;
                                        return (
                                          <div key={roster.id} className="position-player-tag">
                                            <span>{formatJerseyPrefix(roster.playerNumber)}{player.firstName} {player.lastName}{roster.isGuest && <GuestBadge compact />}</span>
                                            <button
                                              type="button"
                                              onClick={() => handleTogglePlayerPosition(roster.id, position.id, false)}
                                              className="btn-remove-tag"
                                              aria-label={`Remove ${player.firstName} from ${position.abbreviation}`}
                                            >
                                              ✕
                                            </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                  {unassignedRosters.length > 0 && (
                                    <select
                                      className="player-select"
                                      value=""
                                      onChange={(e) => {
                                        if (e.target.value) {
                                          void handleTogglePlayerPosition(e.target.value, position.id, true);
                                        }
                                      }}
                                    >
                                      <option value="">+ Add player...</option>
                                      {unassignedRosters.map(roster => {
                                        const player = players.find(p => p.id === roster.playerId);
                                        if (!player) return null;
                                        return (
                                          <option key={roster.id} value={roster.id}>
                                            {formatJerseyPrefix(roster.playerNumber)}{player.firstName} {player.lastName}{roster.isGuest ? ' (Guest)' : ''}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                        <>
                        {!rosterForm.editing && (
                          // Stays mounted (not conditionally unmounted) even while the
                          // modal below is open -- same as the halftime injury modal
                          // keeps its own "Manage Injuries" trigger mounted underneath
                          // its overlay. Required for the return-focus-on-close effect:
                          // a detached/unmounted DOM node can never be re-focused, in
                          // jsdom or a real browser.
                          <button
                            onClick={(event) => {
                              rosterAddReturnFocusRef.current = event.currentTarget;
                              rosterDispatch({ type: 'START_ADD' });
                            }}
                            className="btn-secondary"
                            style={{ marginBottom: '1rem' }}
                            disabled={rosterForm.isAdding}
                          >
                            + Add Player to Roster
                          </button>
                        )}

                        {rosterForm.isAdding && (
                          <div className="modal-overlay" onClick={closeRosterAddModal}>
                            <div
                              ref={rosterAddModalRef}
                              className="modal-content roster-add-modal"
                              role="dialog"
                              aria-modal="true"
                              aria-labelledby="roster-add-modal-title"
                              onClick={(event) => event.stopPropagation()}
                            >
                          <div className="create-form">
                            <h5 id="roster-add-modal-title" tabIndex={-1} ref={rosterAddModalHeadingRef}>Add Player to Roster</h5>
                            <RosterAddModeToggle mode={rosterForm.mode} onChange={(mode) => rosterDispatch({ type: 'SET_MODE', mode })} />
                            {rosterForm.mode === 'guest' ? (
                              <GuestPlayerFields
                                idPrefix={`mgmt-guest-${team.id}`}
                                values={{
                                  firstName: rosterForm.guestFirstName,
                                  lastName: rosterForm.guestLastName,
                                  birthYear: rosterForm.guestBirthYear,
                                  jerseyNumber: rosterForm.playerNumber,
                                  preferredPositionIds: rosterForm.preferredPositions,
                                }}
                                positions={getTeamFormationPositions(team.id)}
                                disabled={isSubmittingGuest}
                                firstNameRef={guestFirstNameRef}
                                onFieldChange={(field, value) =>
                                  rosterDispatch({
                                    type: 'SET_FIELD',
                                    field: field === 'firstName' ? 'guestFirstName'
                                      : field === 'lastName' ? 'guestLastName'
                                      : field === 'birthYear' ? 'guestBirthYear'
                                      : 'playerNumber',
                                    value,
                                  })
                                }
                                onPositionsChange={(positions) => rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions })}
                              />
                            ) : (
                            <>
                            {(() => {
                              const availablePlayers = players.filter(p => !teamRosterList.some(r => r.playerId === p.id));
                              const years = getAvailableBirthYears(availablePlayers);
                              return years.length > 0 ? (
                                <div className="checkbox-group birth-year-filter">
                                  <div className="birth-year-filter__header">
                                    <label className="group-label">Filter by Birth Year</label>
                                    {birthYearFilters.length > 0 && (
                                      <button
                                        type="button"
                                        className="btn-link"
                                        onClick={() => {
                                          setBirthYearFilters([]);
                                          rosterDispatch({ type: 'SET_FIELD', field: 'selectedPlayer', value: '' });
                                        }}
                                      >
                                        Clear
                                      </button>
                                    )}
                                  </div>
                                  <div className="birth-year-filter__options">
                                    {years.map(year => (
                                      <label key={year} className="checkbox-label">
                                        <input
                                          type="checkbox"
                                          checked={birthYearFilters.includes(String(year))}
                                          onChange={() => toggleBirthYearFilter(String(year))}
                                        />
                                        <span>{year}</span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              ) : null;
                            })()}
                            <select
                              value={rosterForm.selectedPlayer}
                              onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'selectedPlayer', value: e.target.value })}
                            >
                              <option value="">Select Player *</option>
                              {players
                                .filter(p => !teamRosterList.some(r => r.playerId === p.id))
                                .filter(p => birthYearFilters.length === 0 || (p.birthYear != null && birthYearFilters.includes(String(p.birthYear))))
                                .map(player => (
                                  <option key={player.id} value={player.id}>
                                    {player.firstName} {player.lastName}
                                    {player.birthYear ? ` (${player.birthYear})` : ''}
                                  </option>
                                ))}
                            </select>
                            <input
                              type="number"
                              placeholder={rosterForm.markExistingAsGuest ? 'Player Number (optional)' : 'Player Number *'}
                              value={rosterForm.playerNumber}
                              onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'playerNumber', value: e.target.value })}
                              min="1"
                              max="99"
                            />
                            <label className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={rosterForm.markExistingAsGuest}
                                onChange={(e) => rosterDispatch({ type: 'SET_MARK_EXISTING_AS_GUEST', value: e.target.checked })}
                              />
                              Mark as guest
                            </label>
                            {getTeamFormationPositions(team.id).length > 0 && (
                              <div className="checkbox-group">
                                <label className="group-label">Preferred Positions (optional)</label>
                                {getTeamFormationPositions(team.id).map((position) => (
                                  <label key={position.id} className="checkbox-label">
                                    <input
                                      type="checkbox"
                                      checked={rosterForm.preferredPositions.includes(position.id)}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions: [...rosterForm.preferredPositions, position.id] });
                                        } else {
                                          rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions: rosterForm.preferredPositions.filter(id => id !== position.id) });
                                        }
                                      }}
                                    />
                                    {position.abbreviation} - {position.positionName}
                                  </label>
                                ))}
                              </div>
                            )}
                            </>
                            )}
                            <div className="form-actions">
                              <button
                                onClick={() => rosterForm.mode === 'guest' ? handleAddGuestToRoster(team.id) : handleAddPlayerToRoster(team.id)}
                                className="btn-primary"
                                disabled={isSubmittingGuest}
                              >
                                Add
                              </button>
                              <button
                                onClick={closeRosterAddModal}
                                className="btn-secondary"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                            </div>
                          </div>
                        )}

                        {teamRosterList.length === 0 ? (
                          <p className="empty-message" style={{ fontSize: '0.9em' }}>No players on roster yet.</p>
                        ) : (
                          <div className="roster-list" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            {teamRosterList.map((roster) => {
                              const player = players.find(p => p.id === roster.playerId);
                              if (!player) return null;

                              const isEditingRoster = rosterForm.editing?.id === roster.id;

                              if (isEditingRoster) {
                                return (
                                  <div key={roster.id} className="create-form" style={{ marginBottom: '0.25rem' }}>
                                    <h5>Edit Roster Entry {roster.isGuest && <GuestBadge />}</h5>
                                    <label>
                                      First Name *
                                      <input
                                        type="text"
                                        placeholder="Enter first name"
                                        value={rosterForm.editFirstName}
                                        onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'editFirstName', value: e.target.value })}
                                      />
                                    </label>
                                    <label>
                                      Last Name *
                                      <input
                                        type="text"
                                        placeholder="Enter last name"
                                        value={rosterForm.editLastName}
                                        onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'editLastName', value: e.target.value })}
                                      />
                                    </label>
                                    <label>
                                      {roster.isGuest ? 'Player Number (optional)' : 'Player Number *'}
                                      <input
                                        type="number"
                                        placeholder="Player Number"
                                        value={rosterForm.playerNumber}
                                        onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'playerNumber', value: e.target.value })}
                                        min="1"
                                        max="99"
                                      />
                                    </label>
                                    {getTeamFormationPositions(team.id).length > 0 && (
                                      <div className="checkbox-group">
                                        <label className="group-label">Preferred Positions (optional)</label>
                                        {getTeamFormationPositions(team.id).map((position) => (
                                          <label key={position.id} className="checkbox-label">
                                            <input
                                              type="checkbox"
                                              checked={rosterForm.preferredPositions.includes(position.id)}
                                              onChange={(e) => {
                                                if (e.target.checked) {
                                                  rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions: [...rosterForm.preferredPositions, position.id] });
                                                } else {
                                                  rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions: rosterForm.preferredPositions.filter(id => id !== position.id) });
                                                }
                                              }}
                                            />
                                            {position.abbreviation} - {position.positionName}
                                          </label>
                                        ))}
                                      </div>
                                    )}
                                    <div className="form-actions">
                                      <button onClick={handleUpdateRoster} className="btn-primary">
                                        Update
                                      </button>
                                      <button onClick={handleCancelRosterEdit} className="btn-secondary">
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                );
                              }

                              return (
                                <div key={roster.id} className="roster-item" style={{
                                  display: 'flex',
                                  justifyContent: 'space-between',
                                  alignItems: 'center',
                                  padding: '0.5rem',
                                  background: '#f5f5f5',
                                  borderRadius: '4px'
                                }}>
                                  <span>
                                    {formatJerseyPrefix(roster.playerNumber)}{player.firstName} {player.lastName}
                                    {roster.isGuest && <> <GuestBadge /></>}
                                  </span>
                                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                                    <button
                                      onClick={() => handleEditRoster(roster)}
                                      className="btn-edit"
                                      style={{ fontSize: '0.9em' }}
                                      aria-label="Edit roster entry"
                                    >
                                      ✎
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleRemovePlayerFromRoster(roster.id)}
                                      className="btn-delete"
                                      aria-label={`Remove ${player.firstName} from roster`}
                                    >
                                      ✕
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                        </>
                        )}
                      </div>
                    )}

                    {!isTeamOwnershipAssigned(team) && (
                      <div className="team-lifecycle-actions">
                        <span className="archive-badge">Owner Unassigned</span>
                        <button
                          className="btn-secondary"
                          disabled={pendingTeamActionId === team.id}
                          onClick={() => handleAssignTeamOwner(team)}
                        >
                          Assign Owner
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            {teamsView === 'archived' && archivedTeams.map((team) => (
              <div key={team.id} className="team-card-wrapper">
                <div className="item-card archived">
                  <div className="item-info">
                    <h3>{team.name} <span className="archive-badge">Archived</span></h3>
                    <p className="item-meta">
                      {formatArchivedOn(team.archivedAt) ? `Archived ${formatArchivedOn(team.archivedAt)}` : 'Archived'}
                      {team.archivedBy && (team.archivedBy === currentUserId ? ' by you' : ' by another coach')}
                    </p>
                  </div>
                </div>
                <div className="team-lifecycle-actions">
                  {isTeamOwner(team, currentUserId) && (
                    <button
                      className="btn-secondary"
                      disabled={pendingTeamActionId === team.id}
                      onClick={() => handleRestoreTeam(team)}
                    >
                      Restore Team
                    </button>
                  )}
                  {!isTeamOwnershipAssigned(team) && (
                    <>
                      <span className="archive-badge">Owner Unassigned</span>
                      <button
                        className="btn-secondary"
                        disabled={pendingTeamActionId === team.id}
                        onClick={() => handleAssignTeamOwner(team)}
                      >
                        Assign Owner
                      </button>
                    </>
                  )}
                  <button
                    className="btn-danger"
                    disabled={pendingTeamActionId === team.id}
                    onClick={() => handleDeleteTeam(team.id)}
                    aria-label="Delete team permanently"
                  >
                    Delete Permanently
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeSection === 'formations' && (
        <div className="management-section">
          {!formationForm.isCreating && !formationForm.editing && (
            <button onClick={() => formationDispatch({ type: 'START_CREATE' })} className="btn-primary">
              + Create Formation
            </button>
          )}

          {formationForm.editing && (
            <div className="create-form">
              <h3>Edit Formation</h3>
              <input
                type="text"
                placeholder="Formation Name (e.g., 4-3-3) *"
                value={formationForm.name}
                onChange={(e) => formationDispatch({ type: 'SET_FIELD', field: 'name', value: e.target.value })}
              />
              <input
                type="number"
                placeholder="Number of Players on Field *"
                value={formationForm.playerCount}
                onChange={(e) => formationDispatch({ type: 'SET_FIELD', field: 'playerCount', value: e.target.value })}
                min="1"
              />
              <div className="form-group">
                <label>Sport</label>
                <select
                  value={formationForm.sport}
                  onChange={(e) => formationDispatch({ type: 'SET_FIELD', field: 'sport', value: e.target.value })}
                >
                  <option value="Soccer">Soccer</option>
                </select>
              </div>
              <div className="form-group">
                <label>Positions {formationForm.playerCount && !isNaN(parseInt(formationForm.playerCount)) ? `(${formationForm.positions.length})` : ''}</label>
                {formationForm.positions.length === 0 && (
                  <p className="empty-message">Enter the number of players above to define positions.</p>
                )}
                {formationForm.positions.some(p => !p.role) && formationForm.positions.length > 0 && (
                  <div className="validation-errors" role="alert">
                    <h4>Missing Position Roles</h4>
                    <p>Every position needs a role (Goalkeeper, Defender, Midfielder, or Forward) before you can save.</p>
                  </div>
                )}
                {formationForm.positions.map((pos, index) => (
                  <div key={index} className="position-row">
                    <span className="position-number">{index + 1}.</span>
                    <input
                      type="text"
                      placeholder="Position Name (e.g., Left Forward)"
                      value={pos.positionName}
                      onChange={(e) => updateFormationPosition(index, 'positionName', e.target.value)}
                      style={{ flex: 2 }}
                    />
                    <input
                      type="text"
                      placeholder="Abbr (e.g., LF)"
                      value={pos.abbreviation}
                      onChange={(e) => updateFormationPosition(index, 'abbreviation', e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <select
                      value={pos.role ?? ''}
                      onChange={(e) => updateFormationPosition(index, 'role', e.target.value)}
                      aria-label={`Role for position ${index + 1}`}
                      aria-invalid={!pos.role}
                      className={!pos.role ? 'position-role-select position-role-select--error' : 'position-role-select'}
                      style={{ flex: 1 }}
                    >
                      <option value="">Role *</option>
                      <option value="GOALKEEPER">Goalkeeper</option>
                      <option value="DEFENDER">Defender</option>
                      <option value="MIDFIELDER">Midfielder</option>
                      <option value="FORWARD">Forward</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="form-actions">
                <button onClick={handleUpdateFormation} className="btn-primary">
                  Update
                </button>
                <button
                  onClick={handleCancelFormationEdit}
                  className="btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {formationForm.isCreating && (
            <div className="create-form">
              <h3>Create New Formation</h3>
              <input
                type="text"
                placeholder="Formation Name (e.g., 4-3-3) *"
                value={formationForm.name}
                onChange={(e) => formationDispatch({ type: 'SET_FIELD', field: 'name', value: e.target.value })}
              />
              <input
                type="number"
                placeholder="Number of Players on Field *"
                value={formationForm.playerCount}
                onChange={(e) => formationDispatch({ type: 'SET_FIELD', field: 'playerCount', value: e.target.value })}
                min="1"
              />
              <div className="form-group">
                <label>Sport</label>
                <select
                  value={formationForm.sport}
                  onChange={(e) => formationDispatch({ type: 'SET_FIELD', field: 'sport', value: e.target.value })}
                >
                  <option value="Soccer">Soccer</option>
                </select>
              </div>
              <div className="form-group">
                <label>Positions {formationForm.playerCount && !isNaN(parseInt(formationForm.playerCount)) ? `(${formationForm.positions.length})` : ''}</label>
                {formationForm.positions.length === 0 && (
                  <p className="empty-message">Enter the number of players above to define positions.</p>
                )}
                {formationForm.positions.some(p => !p.role) && formationForm.positions.length > 0 && (
                  <div className="validation-errors" role="alert">
                    <h4>Missing Position Roles</h4>
                    <p>Every position needs a role (Goalkeeper, Defender, Midfielder, or Forward) before you can save.</p>
                  </div>
                )}
                {formationForm.positions.map((pos, index) => (
                  <div key={index} className="position-row">
                    <span className="position-number">{index + 1}.</span>
                    <input
                      type="text"
                      placeholder="Position Name (e.g., Left Forward)"
                      value={pos.positionName}
                      onChange={(e) => updateFormationPosition(index, 'positionName', e.target.value)}
                      style={{ flex: 2 }}
                    />
                    <input
                      type="text"
                      placeholder="Abbr (e.g., LF)"
                      value={pos.abbreviation}
                      onChange={(e) => updateFormationPosition(index, 'abbreviation', e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <select
                      value={pos.role ?? ''}
                      onChange={(e) => updateFormationPosition(index, 'role', e.target.value)}
                      aria-label={`Role for position ${index + 1}`}
                      aria-invalid={!pos.role}
                      className={!pos.role ? 'position-role-select position-role-select--error' : 'position-role-select'}
                      style={{ flex: 1 }}
                    >
                      <option value="">Role *</option>
                      <option value="GOALKEEPER">Goalkeeper</option>
                      <option value="DEFENDER">Defender</option>
                      <option value="MIDFIELDER">Midfielder</option>
                      <option value="FORWARD">Forward</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="form-actions">
                <button onClick={handleCreateFormation} className="btn-primary">
                  Create
                </button>
                <button
                  onClick={() => formationDispatch({ type: 'RESET' })}
                  className="btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="items-list">
            {accessibleFormations.length === 0 ? (
              <p className="empty-message">No formations yet. Create your first formation!</p>
            ) : (
              accessibleFormations.map((formation) => {
                const formationPositionList = formationPositions.filter(p => p.formationId === formation.id);
                const isSwiped = swipedItemId === formation.id;

                return (
                  <div
                    key={formation.id}
                    id={`formation-row-${formation.id}`}
                    ref={(node) => { formationRowRefs.current[formation.id] = node; }}
                    className={`swipeable-item-container${highlightedFormationId === formation.id ? ' formation-row-highlight' : ''}`}
                  >
                    <div
                      className="item-card"
                      style={getSwipeStyle(formation.id)}
                      {...getSwipeProps(formation.id)}
                    >
                      <div className="item-info">
                        <h3>{formation.name}</h3>
                        <p className="item-meta">
                          {formation.playerCount} players | {formation.sport || 'Soccer'}
                        </p>
                        {formationPositionList.length > 0 && (
                          <p className="item-meta" style={{ marginTop: '0.5rem' }}>
                            Positions: {formationPositionList
                              .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
                              .map(p => p.abbreviation)
                              .join(', ')}
                          </p>
                        )}
                      </div>
                      <div className="card-actions">
                        <button
                          onClick={() => handleEditFormation(formation)}
                          className="btn-edit"
                          aria-label="Edit formation"
                          title="Edit formation"
                        >
                          ✎
                        </button>
                        <button
                          onClick={() => setVisualEditorFormationId(formation.id)}
                          className="btn-edit"
                          aria-label="Customize layout"
                          title="Customize layout"
                        >
                          ⊞
                        </button>
                      </div>
                    </div>
                    {isSwiped && (
                      <div className="delete-action">
                        <button
                          onClick={() => {
                            void handleDeleteFormation(formation.id);
                            closeSwipe();
                          }}
                          className="btn-delete-swipe"
                          aria-label="Delete formation"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeSection === 'players' && (
        <div className="management-section">
          {!playerForm.isCreating && !playerForm.editing && (
            <button onClick={() => playerDispatch({ type: 'START_CREATE' })} className="btn-primary">
              + Add Player
            </button>
          )}

          {playerForm.isCreating && (
            <div className="create-form">
              <h3>Add New Player</h3>
              <input
                type="text"
                placeholder="First Name *"
                value={playerForm.firstName}
                onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'firstName', value: e.target.value })}
              />
              <input
                type="text"
                placeholder="Last Name *"
                value={playerForm.lastName}
                onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'lastName', value: e.target.value })}
              />
              <input
                type="number"
                placeholder="Birth Year (optional, e.g. 2015)"
                value={playerForm.birthYear}
                onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'birthYear', value: e.target.value })}
                min={BIRTH_YEAR_MIN}
                max={BIRTH_YEAR_MAX}
              />
              <p className="form-hint">Players can be assigned to teams in the Team Management section.</p>
              <div className="form-actions">
                <button onClick={handleCreatePlayer} className="btn-primary">
                  Add
                </button>
                <button
                  onClick={() => playerDispatch({ type: 'RESET' })}
                  className="btn-secondary"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="items-list">
            {accessiblePlayers.length === 0 ? (
              <p className="empty-message">No players yet. Add your first player!</p>
            ) : (
              accessiblePlayers.map((player) => {
                // Get all team rosters for this player
                const playerRosters = teamRosters.filter(r => r.playerId === player.id);
                const teamsList = playerRosters.map(r => {
                  const team = teams.find(t => t.id === r.teamId);
                  return team ? `${team.name} ${formatJerseyNumber(r.playerNumber)}`.trim() : '';
                }).filter(Boolean).join(', ');
                const isSwiped = swipedItemId === player.id;
                const isEditing = playerForm.editing?.id === player.id;

                if (isEditing) {
                  return (
                    <div key={player.id} className="create-form" style={{ marginBottom: '0.5rem' }}>
                      <h4>Edit Player</h4>
                      <input
                        type="text"
                        placeholder="First Name *"
                        value={playerForm.firstName}
                        onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'firstName', value: e.target.value })}
                      />
                      <input
                        type="text"
                        placeholder="Last Name *"
                        value={playerForm.lastName}
                        onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'lastName', value: e.target.value })}
                      />
                      <input
                        type="number"
                        placeholder="Birth Year (optional, e.g. 2015)"
                        value={playerForm.birthYear}
                        onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'birthYear', value: e.target.value })}
                        min={BIRTH_YEAR_MIN}
                        max={BIRTH_YEAR_MAX}
                      />
                      <div className="form-actions">
                        <button onClick={handleUpdatePlayer} className="btn-primary">
                          Save
                        </button>
                        <button onClick={handleCancelPlayerEdit} className="btn-secondary">
                          Cancel
                        </button>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={player.id} className="swipeable-item-container">
                    <div
                      className="item-card"
                      style={getSwipeStyle(player.id)}
                      {...getSwipeProps(player.id)}
                    >
                      <div className="item-info">
                        <h3>{player.firstName} {player.lastName}{player.birthYear ? ` (${player.birthYear})` : ''}</h3>
                        <p className="item-meta">
                          {teamsList || 'Not assigned to any team'}
                        </p>
                      </div>
                      <div className="card-actions">
                        <button
                          onClick={() => handleEditPlayer(player)}
                          className="btn-edit"
                          aria-label="Edit player"
                        >
                          ✎
                        </button>
                      </div>
                    </div>
                    {isSwiped && (
                      <div className="delete-action">
                        <button
                          onClick={() => {
                            void handleDeletePlayer(player.id);
                            closeSwipe();
                          }}
                          className="btn-delete-swipe"
                          aria-label="Delete player"
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeSection === 'sharing' && (
        <div className="management-section">
          <h2>Sharing & Permissions</h2>
          <p className="section-description">
            Manage who has access to your teams. Invite other coaches to collaborate or add parents for read-only access.
          </p>

          {!sharingResourceType && (
            <div className="sharing-selection">
              <h3>Select a team to share:</h3>
              
              <div className="resource-list">
                {activeTeams.length === 0 ? (
                  <p className="empty-message">No teams yet</p>
                ) : (
                  activeTeams.map((team) => {
                    return (
                      <div key={team.id} className="resource-item">
                        <div className="resource-info">
                          <strong>{team.name}</strong>
                        </div>
                        <button
                          onClick={() => {
                            setSharingResourceType('team');
                            setSharingResourceId(team.id);
                            setSharingResourceName(team.name);
                          }}
                          className="btn-primary"
                        >
                          Manage Sharing
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {sharingResourceType && sharingResourceId && (
            <div className="sharing-details">
              <button
                onClick={() => {
                  setSharingResourceType(null);
                  setSharingResourceId('');
                  setSharingResourceName('');
                }}
                className="btn-secondary"
                style={{ marginBottom: '20px' }}
              >
                Back to Selection
              </button>
              
              <InvitationManagement
                type={sharingResourceType}
                resourceId={sharingResourceId}
                resourceName={sharingResourceName}
              />
            </div>
          )}
        </div>
      )}

      {activeSection === 'app' && (
        <div className="management-section">
          <AppInfoCard demoTeamId={demoTeamId} onRemoveDemoData={handleRemoveDemoData} />
        </div>
      )}

      {visualEditorFormationId !== null && (() => {
        const formation = formations.find(f => f.id === visualEditorFormationId);
        return formation ? (
          <FormationVisualEditor
            formationId={visualEditorFormationId}
            formationName={formation.name}
            initialPositions={savedPositions[visualEditorFormationId] ?? undefined}
            onClose={() => setVisualEditorFormationId(null)}
            onSaved={(positions: DraftPosition[]) => {
              setSavedPositions(prev => ({ ...prev, [visualEditorFormationId!]: positions }));
              setFormationRefreshKey(k => k + 1);
              setVisualEditorFormationId(null);
            }}
          />
        ) : null;
      })()}    </div>
  );
}