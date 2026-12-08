import { useState, useEffect, useReducer, useMemo, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { generateClient } from 'aws-amplify/data';
import { getCurrentUser } from 'aws-amplify/auth';
import { InvitationManagement } from './InvitationManagement';
import type { Schema } from '../../amplify/data/resource';
import type { Team, Player, TeamRoster, Formation, FormationPositionRole } from '../types/schema';
import { FORMATION_TEMPLATES } from '../../amplify/data/formation-templates';
import { trackEvent, AnalyticsEvents } from '../utils/analytics';
import { showError, showWarning } from '../utils/toast';
import { handleApiError, logError } from '../utils/errorHandler';
import { togglePreferredPosition } from '../utils/gameCalculations';
import {
  BIRTH_YEAR_MIN,
  BIRTH_YEAR_MAX_FN,
  parseBirthYear,
  validateTeamFormData,
  validateFormationFormData,
} from '../utils/validation';
import { useConfirm } from './ConfirmModal';
import { deleteTeamCascade, deletePlayerCascade, deleteFormationCascade, getPlayerImpact } from '../services/cascadeDeleteService';
import { removeDemoData } from '../services/demoDataService';
import { archiveTeam, restoreTeam, assignTeamOwner } from '../services/teamLifecycleService';
import { isTeamArchived, isTeamActive, isTeamOwner, isTeamOwnershipAssigned, formatArchivedOn } from '../utils/teamUtils';
import { useOnboardingOptional } from '../contexts/OnboardingContext';
import { computeOnboardingSignals } from '../utils/onboardingSignals';
import { OnboardingNudge } from './Onboarding/OnboardingNudge';
import { DEFAULT_FORM_VALUES } from '../constants/gameConfig';
import { computeFormationPositionDiff, scrubDeletedPositionPreferences } from '../utils/formationUtils';
import { useSwipeDelete } from '../hooks/useSwipeDelete';
import {
  playerFormReducer, initialPlayerForm,
  formationFormReducer, initialFormationForm,
  teamFormReducer, initialTeamForm,
  rosterFormReducer, initialRosterForm,
} from './managementReducers';
import type { TeamFormState } from './managementReducers';
import { useAmplifyQuery } from '../hooks/useAmplifyQuery';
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

const client = generateClient<Schema>();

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

function validateTeamForm(form: { name: string; maxPlayers: string; halfLength: string }) {
  const result = validateTeamFormData(form);
  if ('error' in result) { showWarning(result.error); return null; }
  return result;
}

async function resolveFormationId(selectedFormation: string, currentUserId: string, coaches: string[] = [currentUserId]) {
  if (selectedFormation.startsWith('template-')) {
    const templateIndex = parseInt(selectedFormation.replace('template-', ''));
    const template = FORMATION_TEMPLATES[templateIndex];
    if (template) {
      const newFormation = await client.models.Formation.create({
        name: template.name,
        playerCount: template.playerCount,
        sport: 'Soccer',
        coaches,
      });
      if (newFormation.data) {
        for (let i = 0; i < template.positions.length; i++) {
          const pos = template.positions[i];
          await client.models.FormationPosition.create({
            formationId: newFormation.data.id,
            positionName: pos.name,
            abbreviation: pos.abbr,
            role: pos.role as FormationPositionRole,
            sortOrder: i + 1,
            coaches,
          });
        }
        return newFormation.data.id;
      }
    }
  }
  return selectedFormation || undefined;
}

function validateFormationForm(form: { name: string; playerCount: string; positions: { positionName: string; abbreviation: string; role?: string | null }[] }) {
  const result = validateFormationFormData(form);
  if ('error' in result) { showWarning(result.error); return null; }
  return result;
}

async function createFormationPositions(
  formationId: string,
  positions: { positionName: string; abbreviation: string; role?: string | null }[],
  coaches: string[],
) {
  for (let i = 0; i < positions.length; i++) {
    const pos = positions[i];
    await client.models.FormationPosition.create({
      formationId,
      positionName: pos.positionName,
      abbreviation: pos.abbreviation,
      role: pos.role as FormationPositionRole,
      sortOrder: i + 1,
      coaches,
    });
  }
}

export function Management() {
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();
  const [teamRefreshKey, setTeamRefreshKey] = useState(0);
  const [playerRefreshKey, setPlayerRefreshKey] = useState(0);
  const [formationRefreshKey, setFormationRefreshKey] = useState(0);
  const { data: teams } = useAmplifyQuery('Team', undefined, [teamRefreshKey]);
  const { data: players } = useAmplifyQuery('Player', undefined, [playerRefreshKey]);
  const { data: teamRosters } = useAmplifyQuery('TeamRoster', undefined, [teamRefreshKey]);
  const { data: formations } = useAmplifyQuery('Formation', undefined, [formationRefreshKey]);
  const { data: formationPositions } = useAmplifyQuery('FormationPosition', undefined, [formationRefreshKey]);
  
  // Initialize activeSection from query param (read-only, one-way entry point)
  const [activeSection, setActiveSection] = useState<'teams' | 'formations' | 'players' | 'sharing' | 'app'>(() => {
    const section = searchParams.get('section');
    const valid = ['teams', 'players', 'formations', 'sharing', 'app'];
    return (valid.includes(section ?? '') ? section : 'teams') as 'teams' | 'formations' | 'players' | 'sharing' | 'app';
  });
  
  const [currentUserId, setCurrentUserId] = useState<string>('');
  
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
  const [pendingTeamActionId, setPendingTeamActionId] = useState<string | null>(null);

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

  type TeamLifecycleFields = Pick<Team, 'status' | 'ownerId' | 'archivedAt' | 'archivedBy'>;
  const [teamLifecycleOverrides, setTeamLifecycleOverrides] =
    useState<Record<string, TeamLifecycleFields>>({});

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
  const rosterAddModalRef = useRef<HTMLDivElement | null>(null);
  const rosterAddModalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const rosterAddReturnFocusRef = useRef<HTMLElement | null>(null);

  // Swipe-to-delete
  const { getSwipeProps, getSwipeStyle, close: closeSwipe, swipedItemId } = useSwipeDelete();

  // Team lifecycle (archive/restore/assign-owner) override mechanism.
  // archiveTeam/restoreTeam/assignTeamOwner write via the DynamoDB SDK directly
  // and do NOT trigger AppSync subscriptions, so `teams` (from useAmplifyQuery)
  // can lag behind a just-completed mutation. `teamLifecycleOverrides` layers
  // each mutation's own returned Team on top of `teams` until the raw list
  // converges. See docs/plans/TEAM-ARCHIVE-STEP5-FRONTEND-UX.md, Decision
  // (round 2, Major 1).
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

  // Reconciler: once the raw `teams` list (from useAmplifyQuery, refreshed by the
  // existing teamRefreshKey bump) agrees with an override, drop the override —
  // raw `teams` resumes being authoritative for that id. Runs whenever `teams`
  // changes, so it self-heals with no further user action once the eventually-
  // consistent list catches up.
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

  // Merged list used for all lifecycle-dependent rendering.
  const teamsForDisplay = useMemo(
    () => teams.map(t => {
      const override = teamLifecycleOverrides[t.id];
      return override ? { ...t, ...override } : t;
    }),
    [teams, teamLifecycleOverrides]
  );
  const activeTeams = teamsForDisplay.filter(isTeamActive);

  // Onboarding nudge support: Management already has Team/TeamRoster data
  // (not Game/GamePlan, so those indices are left alone) and can supply
  // signals 1 (team created), 3 (roster has players), 4 (formation
  // assigned) locally, so the nudge doesn't go stale when the coach
  // completes a step here without a round-trip through Home. Patched onto
  // whatever baseline Home already set in context; no-ops if there's no
  // baseline yet (see OnboardingContext.patchSignals).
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
  const archivedTeams = teamsForDisplay.filter(isTeamArchived);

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

  useEffect(() => {
    void loadCurrentUser();
  }, []);


  async function loadCurrentUser() {
    try {
      const user = await getCurrentUser();
      setCurrentUserId(user.userId);
    } catch (error) {
      logError('getCurrentUser', error);
    }
  }

  const handleCreateTeam = async () => {
    const validated = validateTeamForm(teamForm);
    if (!validated) return;
    if (!currentUserId) { showError('User not authenticated'); return; }

    // [architect-confirm, Major -- fixed] Submit-time guard, as an
    // unconditional backstop regardless of the reducer-level
    // APPLY_AGE_GROUP_PRESET clear. Catches every mismatch path including a
    // coach hand-editing maxPlayers directly in Advanced after already
    // picking a formation.
    if (teamForm.selectedFormation) {
      const resolvedCount = resolveSelectedFormationPlayerCount(teamForm.selectedFormation);
      if (resolvedCount !== undefined && resolvedCount !== validated.maxPlayersNum) {
        showError(`Selected formation has ${resolvedCount} players, but Max Players on Field is set to ${validated.maxPlayersNum}. Please update one to match.`);
        return;
      }
    }

    try {
      const formationId = await resolveFormationId(teamForm.selectedFormation, currentUserId, [currentUserId]);
      await client.models.Team.create({
        name: teamForm.name,
        coaches: [currentUserId],
        ownerId: currentUserId,
        formationId,
        maxPlayersOnField: validated.maxPlayersNum,
        halfLengthMinutes: validated.halfLengthNum,
        sport: teamForm.sport,
        gameFormat: teamForm.gameFormat,
      });
      teamDispatch({ type: 'RESET' });
      trackEvent(AnalyticsEvents.TEAM_CREATED.category, AnalyticsEvents.TEAM_CREATED.action);
    } catch (error) {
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
    const validated = validateTeamForm(teamForm);
    if (!validated) return;

    // Same submit-time guard as handleCreateTeam -- the Edit Team form
    // shares the identical formation-select-plus-maxPlayers combination, so
    // the same mismatch is possible there too.
    if (teamForm.selectedFormation) {
      const resolvedCount = resolveSelectedFormationPlayerCount(teamForm.selectedFormation);
      if (resolvedCount !== undefined && resolvedCount !== validated.maxPlayersNum) {
        showError(`Selected formation has ${resolvedCount} players, but Max Players on Field is set to ${validated.maxPlayersNum}. Please update one to match.`);
        return;
      }
    }

    try {
      const teamCoaches = teamForm.editing.coaches && teamForm.editing.coaches.length > 0
        ? teamForm.editing.coaches
        : [currentUserId];
      const formationId = await resolveFormationId(teamForm.selectedFormation, currentUserId, teamCoaches);
      await client.models.Team.update({
        id: teamForm.editing.id,
        name: teamForm.name,
        formationId,
        maxPlayersOnField: validated.maxPlayersNum,
        halfLengthMinutes: validated.halfLengthNum,
        sport: teamForm.sport,
        gameFormat: teamForm.gameFormat,
      });
      teamDispatch({ type: 'RESET' });
    } catch (error) {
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

  const handleArchiveTeam = async (team: Team) => {
    const confirmed = await confirm({
      title: 'Archive Team',
      message: 'Archiving is reversible — you can restore this team anytime from the Archived Teams view. All players, games, and other data are preserved. Any pending team invitations will be expired.',
      confirmText: 'Archive Team',
      variant: 'warning',
    });
    if (!confirmed) return;
    setPendingTeamActionId(team.id);
    try {
      const updated = await archiveTeam(team.id);
      applyLifecycleOverride(updated);
      trackEvent(AnalyticsEvents.TEAM_ARCHIVED.category, AnalyticsEvents.TEAM_ARCHIVED.action);
      // Close the edit form once the team being edited is the one just archived
      // (it leaves activeTeams, so there's nothing left to edit). RESET_IF_EDITING
      // re-checks against the reducer's current state at dispatch time rather than
      // a `teamForm.editing` value closed over before the two awaits above (confirm
      // dialog, then the archive call) — otherwise a coach who cancels this form and
      // opens a different team's edit while the archive call is still in flight
      // would have that unrelated form closed out from under them once this resolves.
      // Dispatched here (success path only, before `finally` clears
      // pendingTeamActionId) so the form unmounts slightly before the disabled state
      // would otherwise clear — a non-issue since no re-render ever shows an
      // enabled-but-stale button.
      teamDispatch({ type: 'RESET_IF_EDITING', teamId: team.id });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to archive team';
      showError(message);
    } finally {
      setPendingTeamActionId(null);
      setTeamRefreshKey(k => k + 1);
    }
  };

  const handleRestoreTeam = async (team: Team) => {
    const confirmed = await confirm({
      title: 'Restore Team',
      message: 'This team will become active again. Invitations that expired while archived are not automatically revived — re-send them if needed.',
      confirmText: 'Restore Team',
      variant: 'default',
    });
    if (!confirmed) return;
    setPendingTeamActionId(team.id);
    try {
      const updated = await restoreTeam(team.id);
      applyLifecycleOverride(updated);
      trackEvent(AnalyticsEvents.TEAM_RESTORED.category, AnalyticsEvents.TEAM_RESTORED.action);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to restore team';
      showError(message);
    } finally {
      setPendingTeamActionId(null);
      setTeamRefreshKey(k => k + 1);
    }
  };

  const handleAssignTeamOwner = async (team: Team) => {
    const confirmed = await confirm({
      title: 'Assign Team Owner',
      message: "You will become the owner of this team. Ownership cannot be transferred directly — it can only change later if the owner is removed from the team's coaches.",
      confirmText: 'Assign Owner',
      variant: 'warning',
    });
    if (!confirmed) return;
    setPendingTeamActionId(team.id);
    try {
      const updated = await assignTeamOwner(team.id);
      applyLifecycleOverride(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to assign team owner';
      showError(message);
    } finally {
      setPendingTeamActionId(null);
      setTeamRefreshKey(k => k + 1);
    }
  };

  const handleDeleteTeam = (id: string) => confirmAndDelete(confirm, {
    title: 'Delete Team',
    message: 'Are you sure you want to delete this team? This will also delete all players, positions, and games.',
    confirmText: 'Delete Permanently',
    deleteFn: async () => {
      setPendingTeamActionId(id);
      try {
        await deleteTeamCascade(id);
        trackEvent(AnalyticsEvents.TEAM_DELETED.category, AnalyticsEvents.TEAM_DELETED.action);
      } finally {
        setPendingTeamActionId(null);
        setTeamRefreshKey(k => k + 1);
      }
    },
    entityName: 'team',
  });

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
    if (!rosterForm.selectedPlayer || !rosterForm.playerNumber.trim()) {
      showWarning('Please select a player and enter a player number');
      return;
    }

    const num = parseInt(rosterForm.playerNumber);
    if (isNaN(num) || num < 1 || num > 99) {
      showWarning('Please enter a valid player number (1-99)');
      return;
    }

    // Check if player is already on this team's roster
    if (teamRosters.some(r => r.teamId === teamId && r.playerId === rosterForm.selectedPlayer)) {
      showWarning('This player is already on the team roster');
      return;
    }

    // Check if number is already in use on this team
    if (teamRosters.some(r => r.teamId === teamId && r.playerNumber === num)) {
      showWarning('This player number is already in use on this team');
      return;
    }

    const team = teams.find(t => t.id === teamId);
    if (!team) {
      showError('Team not found');
      return;
    }

    try {
      const selectedPlayer = players.find(p => p.id === rosterForm.selectedPlayer);
      const createRosterResponse = await client.models.TeamRoster.create({
        teamId,
        playerId: rosterForm.selectedPlayer,
        playerNumber: num,
        preferredPositions: rosterForm.preferredPositions.length > 0
          ? rosterForm.preferredPositions.join(', ')
          : undefined,
        coaches: team.coaches, // Copy coaches array from team
      });

      const mergedPlayerCoaches = Array.from(new Set([
        ...(selectedPlayer?.coaches ?? []),
        ...(team.coaches ?? []),
      ]));

      if (selectedPlayer && mergedPlayerCoaches.length !== (selectedPlayer.coaches?.length ?? 0)) {
        try {
          await client.models.Player.update({
            id: selectedPlayer.id,
            coaches: mergedPlayerCoaches,
          });
        } catch (playerUpdateError) {
          // Compensate for partial success so roster/player permissions stay consistent.
          const createdRosterId = createRosterResponse.data?.id;
          if (createdRosterId) {
            try {
              await client.models.TeamRoster.delete({ id: createdRosterId });
            } catch (rollbackError) {
              logError('TeamRoster.delete rollback after Player.update failure', rollbackError);
            }
          }
          throw playerUpdateError;
        }
      }

      rosterDispatch({ type: 'RESET' });
      setBirthYearFilters([]);
      trackEvent(AnalyticsEvents.PLAYER_ADDED_TO_ROSTER.category, AnalyticsEvents.PLAYER_ADDED_TO_ROSTER.action);
    } catch (error) {
      handleApiError(error, 'Failed to add player to roster');
    }
  };

  const handleRemovePlayerFromRoster = (rosterId: string) => confirmAndDelete(confirm, {
    title: 'Remove from Roster',
    message: 'Are you sure you want to remove this player from the team roster?',
    confirmText: 'Remove',
    deleteFn: () => client.models.TeamRoster.delete({ id: rosterId }),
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

    if (!rosterForm.playerNumber.trim()) {
      showWarning('Please enter a player number');
      return;
    }

    const num = parseInt(rosterForm.playerNumber);
    if (isNaN(num) || num < 1 || num > 99) {
      showWarning('Player number must be between 1 and 99');
      return;
    }

    // Check if number is already in use by another player on this team
    if (teamRosters.some(r => r.teamId === rosterForm.editing!.teamId && r.playerNumber === num && r.id !== rosterForm.editing!.id)) {
      showWarning('This player number is already in use on this team');
      return;
    }

    if (!rosterForm.editFirstName.trim() || !rosterForm.editLastName.trim()) {
      showWarning('Please enter first name and last name');
      return;
    }

    try {
      // Update player name
      await client.models.Player.update({
        id: rosterForm.editing.playerId,
        firstName: rosterForm.editFirstName,
        lastName: rosterForm.editLastName,
      });

      // Update roster entry
      await client.models.TeamRoster.update({
        id: rosterForm.editing.id,
        playerNumber: num,
        preferredPositions: rosterForm.preferredPositions.length > 0
          ? rosterForm.preferredPositions.join(', ')
          : undefined,
      });

      rosterDispatch({ type: 'RESET' });
    } catch (error) {
      handleApiError(error, 'Failed to update roster');
    }
  };

  const handleCancelRosterEdit = () => {
    rosterDispatch({ type: 'RESET' });
    setBirthYearFilters([]);
  };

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
      await client.models.TeamRoster.update({
        id: rosterId,
        preferredPositions: togglePreferredPosition(roster.preferredPositions, positionId, add),
      });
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
    if (!playerForm.firstName.trim() || !playerForm.lastName.trim()) {
      showWarning('Please enter first name and last name');
      return;
    }

    const birthYear = parseBirthYear(playerForm.birthYear);
    if (birthYear === null) {
      showWarning(`Birth year must be between ${BIRTH_YEAR_MIN} and ${BIRTH_YEAR_MAX}`);
      return;
    }

    if (!currentUserId) {
      showError('User not authenticated');
      return;
    }

    try {
      await client.models.Player.create({
        firstName: playerForm.firstName,
        lastName: playerForm.lastName,
        birthYear,
        coaches: [currentUserId],
      });

      trackEvent(AnalyticsEvents.PLAYER_ADDED.category, AnalyticsEvents.PLAYER_ADDED.action);
      playerDispatch({ type: 'RESET' });
    } catch (error) {
      handleApiError(error, 'Failed to create player');
    }
  };

  const handleEditPlayer = (player: Player) => {
    playerDispatch({ type: 'EDIT_PLAYER', player });
  };

  const handleUpdatePlayer = async () => {
    if (!playerForm.editing) return;

    if (!playerForm.firstName.trim() || !playerForm.lastName.trim()) {
      showWarning('Please enter first name and last name');
      return;
    }

    const birthYear = parseBirthYear(playerForm.birthYear);
    if (birthYear === null) {
      showWarning(`Birth year must be between ${BIRTH_YEAR_MIN} and ${BIRTH_YEAR_MAX}`);
      return;
    }

    try {
      await client.models.Player.update({
        id: playerForm.editing.id,
        firstName: playerForm.firstName,
        lastName: playerForm.lastName,
        birthYear,
      });

      playerDispatch({ type: 'RESET' });
    } catch (error) {
      handleApiError(error, 'Failed to update player');
    }
  };

  const handleCancelPlayerEdit = () => {
    playerDispatch({ type: 'RESET' });
  };

  const handleCreateFormation = async () => {
    const validated = validateFormationForm(formationForm);
    if (!validated) return;
    if (!currentUserId) { showError('User not authenticated'); return; }

    try {
      const formation = await client.models.Formation.create({
        name: formationForm.name,
        playerCount: validated.count,
        sport: formationForm.sport,
        coaches: [currentUserId],
      });
      if (formation.data) {
        await createFormationPositions(formation.data.id, formationForm.positions, [currentUserId]);
      }
      formationDispatch({ type: 'RESET' });
      trackEvent(AnalyticsEvents.FORMATION_CREATED.category, AnalyticsEvents.FORMATION_CREATED.action);
    } catch (error) {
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
    const validated = validateFormationForm(formationForm);
    if (!validated) return;

    try {
      await client.models.Formation.update({
        id: formationForm.editing.id,
        name: formationForm.name,
        playerCount: validated.count,
        sport: formationForm.sport,
      });

      // Use in-place updates to preserve FormationPosition IDs.
      // TeamRoster.preferredPositions stores comma-separated position IDs, so
      // deleting + recreating positions would silently invalidate all player prefs.
      const existingPositions = formationPositions
        .filter(p => p.formationId === formationForm.editing!.id);

      const { toUpdate, toCreate, toDeleteIds } = computeFormationPositionDiff(
        existingPositions,
        formationForm.positions,
      );

      // 1. Update existing positions in-place (IDs preserved) - parallelized
      await Promise.all(toUpdate.map(pos =>
        client.models.FormationPosition.update({
          id: pos.id,
          positionName: pos.positionName,
          abbreviation: pos.abbreviation,
          role: pos.role as FormationPositionRole,
          sortOrder: pos.sortOrder,
          xPct: pos.xPct ?? null,
          yPct: pos.yPct ?? null,
        })
      ));

      // 2. Create new positions if the count increased - parallelized
      await Promise.all(toCreate.map(pos =>
        client.models.FormationPosition.create({
          formationId: formationForm.editing!.id,
          positionName: pos.positionName,
          abbreviation: pos.abbreviation,
          role: pos.role as FormationPositionRole,
          sortOrder: pos.sortOrder,
          xPct: pos.xPct ?? null,
          yPct: pos.yPct ?? null,
          coaches: formationForm.editing!.coaches || [],
        })
      ));

      // 3. Delete excess positions and scrub their IDs from TeamRoster.preferredPositions.
      //    Re-fetch live roster data so we don't miss entries added by co-coaches
      //    after this component loaded (M-1: stale component state race condition).
      //    Scrub and delete are interleaved per-position so a partial failure does
      //    not leave scrubbed roster entries pointing at still-existing positions.
      if (toDeleteIds.length > 0) {
        const affectedTeamIds = new Set(
          teams.filter(t => t.formationId === formationForm.editing!.id).map(t => t.id),
        );
        // Live-fetch roster entries for all affected teams in parallel
        const liveRosterPages = await Promise.all(
          [...affectedTeamIds].map(teamId =>
            client.models.TeamRoster.list({ filter: { teamId: { eq: teamId } }, limit: 1000 })
          )
        );
        const liveRosters = liveRosterPages.flatMap(r => r.data);

        // For each position being deleted: scrub roster entries first, then delete position
        for (const posId of toDeleteIds) {
          const deletedSet = new Set([posId]);
          await Promise.all(
            liveRosters
              .map(entry => ({ entry, cleaned: scrubDeletedPositionPreferences(entry.preferredPositions, deletedSet) }))
              .filter(({ entry, cleaned }) => cleaned !== entry.preferredPositions)
              .map(({ entry, cleaned }) =>
                client.models.TeamRoster.update({
                  id: entry.id,
                  preferredPositions: cleaned ?? undefined,
                })
              )
          );
          await client.models.FormationPosition.delete({ id: posId });
        }
      }

      formationDispatch({ type: 'RESET' });
    } catch (error) {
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


  // Filter formations to only show those where user is a coach OR used by teams the user has access to
  const accessibleFormations = formations.filter(formation => 
    formation.coaches?.includes(currentUserId) || 
    teams.some(team => team.formationId === formation.id)
  );

  // Filter players to show those on rosters for accessible teams OR where user is a coach
  const teamIds = new Set(teams.map(t => t.id));
  const accessiblePlayerIds = new Set(
    teamRosters
      .filter(roster => teamIds.has(roster.teamId))
      .map(roster => roster.playerId)
  );
  const accessiblePlayers = players.filter(player => 
    player.coaches?.includes(currentUserId) || accessiblePlayerIds.has(player.id)
  );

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
  const resolveSelectedFormationPlayerCount = (selectedFormation: string): number | undefined => {
    if (!selectedFormation) return undefined;
    if (selectedFormation.startsWith('template-')) {
      const templateIndex = parseInt(selectedFormation.replace('template-', ''));
      return FORMATION_TEMPLATES[templateIndex]?.playerCount;
    }
    return accessibleFormations.find(f => f.id === selectedFormation)?.playerCount;
  };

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
                                            <span>#{roster.playerNumber} {player.firstName} {player.lastName}</span>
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
                                            #{roster.playerNumber} {player.firstName} {player.lastName}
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
                              placeholder="Player Number *"
                              value={rosterForm.playerNumber}
                              onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'playerNumber', value: e.target.value })}
                              min="1"
                              max="99"
                            />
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
                              <button onClick={() => handleAddPlayerToRoster(team.id)} className="btn-primary">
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
                                    <h5>Edit Roster Entry</h5>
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
                                      Player Number *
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
                                    #{roster.playerNumber} {player.firstName} {player.lastName}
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
                  return team ? `${team.name} #${r.playerNumber}` : '';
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
          <div className="app-info-section">
            <div className="app-info-card">
              <h3>App Information</h3>
              <div className="app-info-item">
                <span className="info-label">Version:</span>
                <span className="info-value">{import.meta.env.VITE_APP_VERSION || '1.0.0'}</span>
              </div>
              <div className="app-info-item">
                <span className="info-label">Build Date:</span>
                <span className="info-value">
                  {import.meta.env.VITE_BUILD_TIMESTAMP 
                    ? new Date(import.meta.env.VITE_BUILD_TIMESTAMP).toLocaleString()
                    : 'Unknown'}
                </span>
              </div>
              <div className="app-info-item">
                <span className="info-label">Source Code:</span>
                <span className="info-value">
                  <a 
                    href="https://github.com/amcolosk/soccer-app-game-management" 
                    target="_blank" 
                    rel="noopener noreferrer"
                    style={{ color: 'var(--primary-green)', textDecoration: 'underline' }}
                  >
                    GitHub Repository
                  </a>
                </span>
              </div>
            </div>

            {demoTeamId && (
              <div className="app-info-card" style={{ marginTop: '16px' }}>
                <h3>Demo Data</h3>
                <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                  You have a demo team active. This is sample data for exploring the app.
                </p>
                <button
                  onClick={handleRemoveDemoData}
                  className="btn-delete"
                  style={{ width: 'auto' }}
                >
                  Remove Demo Data
                </button>
              </div>
            )}

          </div>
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