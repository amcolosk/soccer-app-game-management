import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useOutletContext } from 'react-router-dom';
import type { MyTeamOutletContext } from './MyTeamHub';
import { useHelpFab } from '../../contexts/HelpFabContext';
import { useConfirm } from '../ConfirmModal';
import { showError, showSuccess, showWarning } from '../../utils/toast';
import { handleApiError } from '../../utils/errorHandler';
import { trackEvent, AnalyticsEvents } from '../../utils/analytics';
import {
  isTeamArchived, isTeamOwner, isTeamOwnershipAssigned, getTeamLifecycleActions,
} from '../../utils/teamUtils';
import { ArchivedTeamBanner } from '../shared/ArchivedTeamBanner';
import { TeamOverflowMenu } from './TeamOverflowMenu';
import { FormationVisualEditor } from '../FormationVisualEditor';
import type { DraftPosition } from '../FormationVisualEditor';
import { InvitationManagement } from '../InvitationManagement';
import { CalendarFeedSettings } from '../CalendarFeedSettings';
import { updateTeam, updateTeamFormation, TeamValidationError } from '../../services/management/teamActions';
import { FormationMismatchError } from '../../services/management/formationMismatch';
import {
  addPlayerToRoster, removePlayerFromRoster, updateRosterEntry, togglePlayerPreferredPosition,
  RosterPlayerValidationError,
} from '../../services/management/rosterPlayerActions';
import { rosterFormReducer, initialRosterForm } from '../managementReducers';
import { GuestBadge } from '../GuestBadge';
import { GuestPlayerFields } from '../GuestPlayerFields';
import { RosterAddModeToggle } from '../RosterAddModeToggle';
import { createPlayerOnRoster, parseOptionalPlayerNumbers, RosterValidationError } from '../../services/rosterService';
import { formatJerseyPrefix } from '../../utils/playerUtils';
import { getAvailableBirthYears } from '../../utils/rosterFilterUtils';
import { FORMATION_TEMPLATES } from '../../../amplify/data/formation-templates';

type Section = 'formation' | 'roster' | 'sharing' | 'calendar';

/**
 * The per-team composite scroll -- the core of the My Team hub. Structure
 * top to bottom: header (◀ Teams / name / ⋯), archived-team banner (when
 * applicable), mini-nav, Formation, Roster, Sharing, Calendar Feed
 * Settings, Edit team details.
 */
export function TeamPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const { setHelpContext } = useHelpFab();
  const {
    teamsForDisplay, players, teamRosters, formations, formationPositions,
    accessibleFormations, currentUserId, isSynced,
    setTeamRefreshKey, setFormationRefreshKey,
    lifecycle, focusParam,
  } = useOutletContext<MyTeamOutletContext>();

  useEffect(() => {
    setHelpContext('manage-team-page');
    return () => setHelpContext(null);
  }, [setHelpContext]);

  const team = teamsForDisplay.find((t) => t.id === teamId);

  const [menuOpen, setMenuOpen] = useState(false);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [visualEditorOpen, setVisualEditorOpen] = useState(false);
  const [savedPositions, setSavedPositions] = useState<DraftPosition[] | undefined>(undefined);
  const [editingDetails, setEditingDetails] = useState(false);
  const [detailsForm, setDetailsForm] = useState({ name: '', maxPlayers: '', halfLength: '', sport: 'Soccer', gameFormat: 'Halves', selectedFormation: '' });
  const [rosterForm, rosterDispatch] = useReducer(rosterFormReducer, initialRosterForm);
  const [birthYearFilters, setBirthYearFilters] = useState<string[]>([]);
  const [highlightSection, setHighlightSection] = useState<Section | null>(null);
  const [editingRosterId, setEditingRosterId] = useState<string | null>(null);
  const [rosterView, setRosterView] = useState<'roster' | 'positions'>('roster');

  const guestFirstNameRef = useRef<HTMLInputElement | null>(null);
  const guestSubmitInFlightRef = useRef(false);
  const [isSubmittingGuest, setIsSubmittingGuest] = useState(false);
  const rosterAddModalRef = useRef<HTMLDivElement | null>(null);
  const rosterAddModalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const rosterAddReturnFocusRef = useRef<HTMLElement | null>(null);

  const formationRef = useRef<HTMLDivElement | null>(null);
  const rosterRef = useRef<HTMLDivElement | null>(null);
  const sharingRef = useRef<HTMLDivElement | null>(null);
  const calendarRef = useRef<HTMLDivElement | null>(null);
  const sectionRefs: Record<Section, typeof formationRef> = {
    formation: formationRef, roster: rosterRef, sharing: sharingRef, calendar: calendarRef,
  };

  const scrollToSection = useCallback((section: Section) => {
    const el = sectionRefs[section].current;
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightSection(section);
    const timer = setTimeout(() => setHighlightSection(null), 1500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!focusParam) return;
    const section = (['roster', 'formation', 'sharing'] as const).find((s) => s === focusParam);
    if (section) scrollToSection(section);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusParam]);

  useEffect(() => {
    if (rosterForm.isAdding && rosterForm.mode === 'guest') {
      guestFirstNameRef.current?.focus();
    }
  }, [rosterForm.isAdding, rosterForm.mode]);

  const closeRosterAddModal = useCallback(() => {
    rosterDispatch({ type: 'RESET' });
    setBirthYearFilters([]);
  }, []);

  // Full keyboard/focus-trap contract for the roster-add modal, mirroring
  // Management.tsx's identical implementation for the same modal shape:
  // Escape closes, initial focus moves to the modal's heading on open,
  // focus returns to the trigger on close (every dismiss path -- Escape,
  // backdrop, Cancel, successful Add all route through RESET), and a full
  // Tab/Shift+Tab focus trap cycles between the first/last focusable
  // element while open.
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

  // M5 -- only decide "team not found" once isSynced && currentUserId are
  // both ready; a cold load / direct reload on /manage/:teamId must never
  // flash a false "not found" before data has loaded.
  if (!team) {
    if (isSynced && currentUserId) {
      showError('Team not found or no longer accessible');
      return <Navigate to="/manage" replace />;
    }
    return <div className="team-page">Loading…</div>;
  }

  const archived = isTeamArchived(team);
  const lifecycleActions = getTeamLifecycleActions(team, currentUserId);
  const showOverflowTrigger = lifecycleActions.archive || lifecycleActions.restore || lifecycleActions.assignOwner || lifecycleActions.deletePermanently;

  const formationName = team.formationId ? formations.find((f) => f.id === team.formationId)?.name ?? null : null;
  const teamFormationPositions = team.formationId ? formationPositions.filter((fp) => fp.formationId === team.formationId) : [];
  const usedByCount = team.formationId ? teamsForDisplay.filter((t) => t.formationId === team.formationId).length : 0;
  const teamRosterList = teamRosters.filter((r) => r.teamId === team.id);

  /** Defense-in-depth handler guard (Revision 5/Design decision 10): every
   * archived-team write control's own handler also checks archived state
   * and no-ops, since `pointer-events: none` alone only blocks pointer
   * activation, not keyboard (Enter/Space) activation. */
  function guardArchived<Args extends unknown[]>(fn: (...args: Args) => void | Promise<void>) {
    return (...args: Args): void => {
      if (archived) return;
      void fn(...args);
    };
  }

  const handleChangeFormation = guardArchived(async (selectedFormation: string) => {
    try {
      await updateTeamFormation(team, selectedFormation, currentUserId, accessibleFormations);
      setTeamRefreshKey((k) => k + 1);
    } catch (error) {
      if (error instanceof FormationMismatchError) { showError(error.message); return; }
      handleApiError(error, 'Failed to update team formation');
    }
  });

  const startEditDetails = guardArchived(() => {
    setDetailsForm({
      name: team.name,
      maxPlayers: String(team.maxPlayersOnField),
      halfLength: String(team.halfLengthMinutes ?? 30),
      sport: team.sport ?? 'Soccer',
      gameFormat: team.gameFormat ?? 'Halves',
      selectedFormation: team.formationId ?? '',
    });
    setEditingDetails(true);
  });

  const handleSaveDetails = guardArchived(async () => {
    try {
      await updateTeam(team, detailsForm, currentUserId, accessibleFormations);
      setEditingDetails(false);
      setTeamRefreshKey((k) => k + 1);
    } catch (error) {
      if (error instanceof TeamValidationError) { showWarning(error.message); return; }
      if (error instanceof FormationMismatchError) { showError(error.message); return; }
      handleApiError(error, 'Failed to update team');
    }
  });

  const handleAssignOwnerInline = guardArchived(() => { void lifecycle.assignTeamOwner(team); });

  const openRosterAdd = guardArchived(() => rosterDispatch({ type: 'START_ADD' }));

  const handleAddPlayerToRoster = guardArchived(async () => {
    try {
      const isGuest = rosterForm.markExistingAsGuest;
      await addPlayerToRoster(team.id, rosterForm, { players, teamRosters, teams: teamsForDisplay });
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
  });

  const handleAddGuestToRoster = guardArchived(async () => {
    if (guestSubmitInFlightRef.current) return;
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
        existingNumbers: teamRosters.flatMap((r) =>
          r.teamId === team.id && r.playerNumber != null ? [r.playerNumber] : []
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
  });

  const handleRemoveFromRoster = guardArchived(async (rosterId: string) => {
    const confirmed = await confirm({
      title: 'Remove from Roster',
      message: 'Are you sure you want to remove this player from the team roster?',
      confirmText: 'Remove',
      variant: 'danger',
    });
    if (!confirmed) return;
    try {
      await removePlayerFromRoster(rosterId);
    } catch (error) {
      handleApiError(error, 'Failed to remove player from roster');
    }
  });

  const handleUpdateRoster = guardArchived(async () => {
    if (!rosterForm.editing) return;
    try {
      await updateRosterEntry(rosterForm.editing, rosterForm, teamRosters);
      rosterDispatch({ type: 'RESET' });
      setEditingRosterId(null);
    } catch (error) {
      if (error instanceof RosterPlayerValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to update roster');
    }
  });

  const handleTogglePlayerPosition = async (rosterId: string, positionId: string, add: boolean) => {
    const roster = teamRosters.find((r) => r.id === rosterId);
    if (!roster) return;
    try {
      await togglePlayerPreferredPosition(roster, positionId, add);
    } catch (error) {
      handleApiError(error, 'Failed to update position assignment');
    }
  };

  const disabledProps = (enabled: boolean, reason = 'Unavailable — this team is archived') => enabled
    ? {}
    : { 'aria-disabled': true as const, title: reason };

  return (
    <main className="team-page" role="main" aria-labelledby="team-page-heading">
      <div className="team-page__header">
        <Link to="/manage">◀ Teams</Link>
        <h1 id="team-page-heading">{team.name}</h1>
        {showOverflowTrigger && (
          <button
            type="button"
            ref={menuTriggerRef}
            aria-label="Team actions"
            aria-haspopup="menu"
            onClick={() => setMenuOpen(true)}
          >
            ⋯
          </button>
        )}
      </div>

      {menuOpen && (
        <TeamOverflowMenu
          team={team}
          currentUserId={currentUserId}
          lifecycle={lifecycle}
          onClose={() => setMenuOpen(false)}
          triggerRef={menuTriggerRef}
          onDeleted={() => {
            showSuccess('Team deleted');
            void navigate('/manage', { replace: true });
          }}
        />
      )}

      <ArchivedTeamBanner team={team} />

      <nav className="team-page__mini-nav" aria-label="Jump to section">
        <button type="button" onClick={() => scrollToSection('formation')}>Formation</button>
        <button type="button" onClick={() => scrollToSection('roster')}>Roster</button>
        {!archived && <button type="button" onClick={() => scrollToSection('sharing')}>Sharing</button>}
        {!archived && <button type="button" onClick={() => scrollToSection('calendar')}>Calendar</button>}
      </nav>

      {!isTeamOwnershipAssigned(team) && (
        <div className="team-lifecycle-actions">
          <span className="archive-badge">Owner Unassigned</span>
          <button
            className="btn-secondary"
            disabled={lifecycle.pendingTeamActionId === team.id}
            onClick={handleAssignOwnerInline}
            {...disabledProps(!archived)}
          >
            Assign Owner
          </button>
        </div>
      )}

      <section
        ref={formationRef}
        className={`team-page__section${highlightSection === 'formation' ? ' team-page__section--highlight' : ''}`}
      >
        <h2>Formation</h2>
        <p>
          {formationName ? `${formationName} (${teamFormationPositions.length} positions)` : 'No formation assigned'}
          {usedByCount > 1 && <span className="manage-list-item__meta"> · Used by {usedByCount} teams</span>}
        </p>
        <button
          type="button"
          className="btn-secondary"
          onClick={guardArchived(() => {
            if (!team.formationId) return;
            setVisualEditorOpen(true);
          })}
          {...disabledProps(
            !archived && !!team.formationId,
            archived ? 'Unavailable — this team is archived' : 'Assign a formation first',
          )}
        >
          Edit layout →
        </button>
        <label>
          {team.formationId ? 'Change formation' : 'Assign formation'}
          <select
            value={team.formationId ?? ''}
            onChange={(e) => handleChangeFormation(e.target.value)}
            {...disabledProps(!archived)}
          >
            <option value="">No formation</option>
            <optgroup label="My Formations">
              {accessibleFormations.map((formation) => (
                <option key={formation.id} value={formation.id}>{formation.name} ({formation.playerCount} players)</option>
              ))}
            </optgroup>
            <optgroup label="Standard Templates">
              {FORMATION_TEMPLATES
                .map((template, globalIndex) => ({ ...template, globalIndex }))
                .filter((template) => template.playerCount === team.maxPlayersOnField)
                .map((template) => (
                  <option key={`template-${template.globalIndex}`} value={`template-${template.globalIndex}`}>
                    {template.name} ({template.playerCount} players)
                  </option>
                ))}
            </optgroup>
          </select>
        </label>
      </section>

      <section
        ref={rosterRef}
        className={`team-page__section${highlightSection === 'roster' ? ' team-page__section--highlight' : ''}`}
      >
        <h2>Roster</h2>
        {teamFormationPositions.length > 0 && (
          <div className="view-toggle">
            <button
              type="button"
              className={rosterView === 'roster' ? 'active' : ''}
              onClick={() => setRosterView('roster')}
            >
              Roster
            </button>
            <button
              type="button"
              className={rosterView === 'positions' ? 'active' : ''}
              onClick={() => setRosterView('positions')}
            >
              Positions
            </button>
          </div>
        )}
        {rosterView === 'roster' && (
          // Stays mounted (not conditionally unmounted) even while the modal
          // below is open -- same reasoning as Management.tsx's identical
          // trigger: a detached/unmounted DOM node can never be re-focused
          // in jsdom or a real browser, which the return-focus-on-close
          // effect relies on.
          <button
            className="btn-secondary"
            disabled={rosterForm.isAdding}
            onClick={(event) => {
              rosterAddReturnFocusRef.current = event.currentTarget;
              openRosterAdd();
            }}
            {...disabledProps(!archived)}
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
              aria-labelledby="team-page-roster-add-title"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="create-form">
                <h5 id="team-page-roster-add-title" tabIndex={-1} ref={rosterAddModalHeadingRef}>Add Player to Roster</h5>
                <RosterAddModeToggle mode={rosterForm.mode} onChange={(mode) => rosterDispatch({ type: 'SET_MODE', mode })} />
                {rosterForm.mode === 'guest' ? (
                  <GuestPlayerFields
                    idPrefix={`team-page-guest-${team.id}`}
                    values={{
                      firstName: rosterForm.guestFirstName,
                      lastName: rosterForm.guestLastName,
                      birthYear: rosterForm.guestBirthYear,
                      jerseyNumber: rosterForm.playerNumber,
                      preferredPositionIds: rosterForm.preferredPositions,
                    }}
                    positions={teamFormationPositions}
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
                  const availablePlayers = players.filter((p) => !teamRosterList.some((r) => r.playerId === p.id));
                  const years = getAvailableBirthYears(availablePlayers);
                  return years.length > 0 ? (
                    <div className="checkbox-group birth-year-filter">
                      {years.map((year) => (
                        <label key={year} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={birthYearFilters.includes(String(year))}
                            onChange={() => setBirthYearFilters((prev) => prev.includes(String(year)) ? prev.filter((y) => y !== String(year)) : [...prev, String(year)])}
                          />
                          <span>{year}</span>
                        </label>
                      ))}
                    </div>
                  ) : null;
                })()}
                <select
                  value={rosterForm.selectedPlayer}
                  onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'selectedPlayer', value: e.target.value })}
                >
                  <option value="">Select Player *</option>
                  {players
                    .filter((p) => !teamRosterList.some((r) => r.playerId === p.id))
                    .filter((p) => birthYearFilters.length === 0 || (p.birthYear != null && birthYearFilters.includes(String(p.birthYear))))
                    .map((player) => (
                      <option key={player.id} value={player.id}>
                        {player.firstName} {player.lastName}{player.birthYear ? ` (${player.birthYear})` : ''}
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
                {teamFormationPositions.length > 0 && (
                  <div className="checkbox-group">
                    <label className="group-label">Preferred Positions (optional)</label>
                    {teamFormationPositions.map((position) => (
                      <label key={position.id} className="checkbox-label">
                        <input
                          type="checkbox"
                          checked={rosterForm.preferredPositions.includes(position.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions: [...rosterForm.preferredPositions, position.id] });
                            } else {
                              rosterDispatch({ type: 'SET_PREFERRED_POSITIONS', positions: rosterForm.preferredPositions.filter((id) => id !== position.id) });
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
                    onClick={rosterForm.mode === 'guest' ? handleAddGuestToRoster : handleAddPlayerToRoster}
                    className="btn-primary"
                    disabled={isSubmittingGuest}
                  >
                    Add
                  </button>
                  <button onClick={closeRosterAddModal} className="btn-secondary">Cancel</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {rosterView === 'positions' && teamFormationPositions.length > 0 ? (
          <div className="position-assignments">
            {teamFormationPositions.map((position) => {
              const assignedRosters = teamRosterList.filter((r) =>
                r.preferredPositions?.split(', ').includes(position.id)
              );
              const unassignedRosters = teamRosterList.filter((r) =>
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
                      {assignedRosters.map((roster) => {
                        const player = players.find((p) => p.id === roster.playerId);
                        if (!player) return null;
                        return (
                          <div key={roster.id} className="position-player-tag">
                            <span>{formatJerseyPrefix(roster.playerNumber)}{player.firstName} {player.lastName}{roster.isGuest && <GuestBadge compact />}</span>
                            <button
                              type="button"
                              onClick={guardArchived(() => handleTogglePlayerPosition(roster.id, position.id, false))}
                              className="btn-remove-tag"
                              aria-label={`Remove ${player.firstName} from ${position.abbreviation}`}
                              {...disabledProps(!archived)}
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
                          void guardArchived(() => handleTogglePlayerPosition(e.target.value, position.id, true))();
                        }
                      }}
                      {...disabledProps(!archived)}
                    >
                      <option value="">+ Add player...</option>
                      {unassignedRosters.map((roster) => {
                        const player = players.find((p) => p.id === roster.playerId);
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
        ) : teamRosterList.length === 0 ? (
          <p className="empty-message">No players on roster yet.</p>
        ) : (
          <div className="roster-list">
            {teamRosterList.map((roster) => {
              const player = players.find((p) => p.id === roster.playerId);
              if (!player) return null;
              if (editingRosterId === roster.id) {
                return (
                  <div key={roster.id} className="create-form">
                    <input
                      type="number"
                      aria-label={roster.isGuest ? 'Player number (optional)' : 'Player number'}
                      placeholder={roster.isGuest ? 'Player Number (optional)' : 'Player Number'}
                      value={rosterForm.playerNumber}
                      onChange={(e) => rosterDispatch({ type: 'SET_FIELD', field: 'playerNumber', value: e.target.value })}
                      min="1"
                      max="99"
                    />
                    <div className="form-actions">
                      <button onClick={handleUpdateRoster} className="btn-primary">Update</button>
                      <button onClick={() => { rosterDispatch({ type: 'RESET' }); setEditingRosterId(null); }} className="btn-secondary">Cancel</button>
                    </div>
                  </div>
                );
              }
              return (
                <div key={roster.id} className="roster-item">
                  <span>
                    {formatJerseyPrefix(roster.playerNumber)}{player.firstName} {player.lastName}
                    {roster.isGuest && <> <GuestBadge /></>}
                  </span>
                  <div className="card-actions">
                    <button
                      className="btn-edit"
                      aria-label="Edit roster entry"
                      onClick={guardArchived(() => {
                        setEditingRosterId(roster.id);
                        rosterDispatch({ type: 'EDIT_ROSTER', roster, firstName: player.firstName, lastName: player.lastName });
                      })}
                      {...disabledProps(!archived)}
                    >
                      ✎
                    </button>
                    <button
                      className="btn-delete"
                      aria-label={`Remove ${player.firstName} from roster`}
                      onClick={() => handleRemoveFromRoster(roster.id)}
                      {...disabledProps(!archived)}
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p><Link to="/manage/players">Don't see a player? Manage all players →</Link></p>
      </section>

      {!archived && (
        <section ref={sharingRef} className={`team-page__section${highlightSection === 'sharing' ? ' team-page__section--highlight' : ''}`}>
          <h2>Sharing</h2>
          <InvitationManagement type="team" resourceId={team.id} resourceName={team.name} />
        </section>
      )}

      {!archived && (
        <section ref={calendarRef} className={`team-page__section${highlightSection === 'calendar' ? ' team-page__section--highlight' : ''}`}>
          <h2>Calendar Feed Settings</h2>
          <CalendarFeedSettings key={team.id} team={team} onTeamDataChanged={() => setTeamRefreshKey((k) => k + 1)} />
        </section>
      )}

      {archived && (
        <p className="empty-message">
          Sharing and calendar sync are unavailable for an archived team — archiving already expired invitations, and the sync Lambda rejects archived teams.
        </p>
      )}

      <section className="team-page__section">
        <h2>Edit team details</h2>
        {!editingDetails ? (
          <button className="btn-secondary" onClick={startEditDetails} {...disabledProps(!archived)}>
            Edit team details
          </button>
        ) : (
          <div className="create-form">
            <label>
              Team Name *
              <input type="text" value={detailsForm.name} onChange={(e) => setDetailsForm((f) => ({ ...f, name: e.target.value }))} />
            </label>
            <label>
              Max Players on Field *
              <input type="number" value={detailsForm.maxPlayers} onChange={(e) => setDetailsForm((f) => ({ ...f, maxPlayers: e.target.value }))} min="1" />
            </label>
            <label>
              Half Length (minutes) *
              <input type="number" value={detailsForm.halfLength} onChange={(e) => setDetailsForm((f) => ({ ...f, halfLength: e.target.value }))} min="1" />
            </label>
            <label>
              Sport
              <select value={detailsForm.sport} onChange={(e) => setDetailsForm((f) => ({ ...f, sport: e.target.value }))}>
                <option value="Soccer">Soccer</option>
              </select>
            </label>
            <label>
              Game Format
              <select value={detailsForm.gameFormat} onChange={(e) => setDetailsForm((f) => ({ ...f, gameFormat: e.target.value }))}>
                <option value="Halves">Halves</option>
                <option value="Quarters">Quarters</option>
              </select>
            </label>
            <div className="form-actions">
              <button onClick={handleSaveDetails} className="btn-primary">Save</button>
              <button onClick={() => setEditingDetails(false)} className="btn-secondary">Cancel</button>
            </div>
          </div>
        )}
        {isTeamOwner(team, currentUserId) && !archived && (
          <p className="form-lifecycle-actions__hint">Archive this team from the "⋯" menu above.</p>
        )}
      </section>

      {visualEditorOpen && team.formationId && (
        <FormationVisualEditor
          formationId={team.formationId}
          formationName={formationName ?? ''}
          initialPositions={savedPositions}
          parentHelpKey="manage-team-page"
          onClose={() => setVisualEditorOpen(false)}
          onSaved={(positions) => {
            setSavedPositions(positions);
            setFormationRefreshKey((k) => k + 1);
            setVisualEditorOpen(false);
          }}
        />
      )}
    </main>
  );
}
