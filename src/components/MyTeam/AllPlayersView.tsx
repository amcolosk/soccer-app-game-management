import { useEffect, useReducer } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { MyTeamOutletContext } from './MyTeamHub';
import { useHelpFab } from '../../contexts/HelpFabContext';
import { useConfirm } from '../ConfirmModal';
import { playerFormReducer, initialPlayerForm } from '../managementReducers';
import {
  createPlayer, updatePlayer, RosterPlayerValidationError,
} from '../../services/management/rosterPlayerActions';
import { deletePlayerCascade, getPlayerImpact } from '../../services/cascadeDeleteService';
import { showError, showWarning } from '../../utils/toast';
import { handleApiError } from '../../utils/errorHandler';
import { trackEvent, AnalyticsEvents } from '../../utils/analytics';
import { BIRTH_YEAR_MIN, BIRTH_YEAR_MAX_FN } from '../../utils/validation';
import type { Player } from '../../types/schema';
import { formatJerseyNumber } from '../../utils/playerUtils';

const BIRTH_YEAR_MAX = BIRTH_YEAR_MAX_FN();

/**
 * D3's standalone Players destination, reached via `/manage/players`.
 * Reproduces today's `'classic'` Players-tab behavior exactly (all
 * accessible players, assigned or not, full create/edit/delete) -- not a
 * narrower "unassigned-only" filter, per Design decision 4.
 */
export function AllPlayersView() {
  const { accessiblePlayers, teams, teamRosters, currentUserId, setPlayerRefreshKey } = useOutletContext<MyTeamOutletContext>();
  const { setHelpContext } = useHelpFab();
  const confirm = useConfirm();
  const [playerForm, playerDispatch] = useReducer(playerFormReducer, initialPlayerForm);

  useEffect(() => {
    setHelpContext('manage-players-new');
    return () => setHelpContext(null);
  }, [setHelpContext]);

  const handleCreatePlayer = async () => {
    if (!currentUserId) { showError('User not authenticated'); return; }
    try {
      await createPlayer(playerForm, currentUserId);
      trackEvent(AnalyticsEvents.PLAYER_ADDED.category, AnalyticsEvents.PLAYER_ADDED.action);
      playerDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof RosterPlayerValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to create player');
    }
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

  const handleDeletePlayer = async (id: string) => {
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
    const confirmed = await confirm({
      title: 'Delete Player',
      message,
      confirmText: totalImpact > 0 ? 'Delete Anyway' : 'Delete',
      variant: totalImpact > 0 ? 'warning' : 'danger',
    });
    if (!confirmed) return;
    try {
      await deletePlayerCascade(id);
      trackEvent(AnalyticsEvents.PLAYER_DELETED.category, AnalyticsEvents.PLAYER_DELETED.action);
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Failed to delete player');
    } finally {
      setPlayerRefreshKey((k) => k + 1);
    }
  };

  return (
    <div className="all-players-view">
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
          <div className="form-actions">
            <button onClick={handleCreatePlayer} className="btn-primary">Add</button>
            <button onClick={() => playerDispatch({ type: 'RESET' })} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      {accessiblePlayers.length === 0 ? (
        <p className="empty-message">No players yet. Add your first player!</p>
      ) : (
        accessiblePlayers.map((player: Player) => {
          const playerRosters = teamRosters.filter((r) => r.playerId === player.id);
          const teamsList = playerRosters.map((r) => {
            const team = teams.find((t) => t.id === r.teamId);
            return team ? `${team.name} ${formatJerseyNumber(r.playerNumber)}`.trim() : '';
          }).filter(Boolean).join(', ');
          const isEditing = playerForm.editing?.id === player.id;

          if (isEditing) {
            return (
              <div key={player.id} className="create-form">
                <h4>Edit Player</h4>
                <input
                  type="text"
                  value={playerForm.firstName}
                  onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'firstName', value: e.target.value })}
                />
                <input
                  type="text"
                  value={playerForm.lastName}
                  onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'lastName', value: e.target.value })}
                />
                <input
                  type="number"
                  value={playerForm.birthYear}
                  onChange={(e) => playerDispatch({ type: 'SET_FIELD', field: 'birthYear', value: e.target.value })}
                  min={BIRTH_YEAR_MIN}
                  max={BIRTH_YEAR_MAX}
                />
                <div className="form-actions">
                  <button onClick={handleUpdatePlayer} className="btn-primary">Save</button>
                  <button onClick={() => playerDispatch({ type: 'RESET' })} className="btn-secondary">Cancel</button>
                </div>
              </div>
            );
          }

          return (
            <div key={player.id} className="manage-list-item">
              <div className="manage-list-item__info">
                <h3>{player.firstName} {player.lastName}{player.birthYear ? ` (${player.birthYear})` : ''}</h3>
                <p className="manage-list-item__meta">{teamsList || 'Not assigned to any team'}</p>
              </div>
              <div className="manage-list-item__actions">
                <button onClick={() => playerDispatch({ type: 'EDIT_PLAYER', player })} className="btn-edit" aria-label="Edit player">✎</button>
                <button onClick={() => { void handleDeletePlayer(player.id); }} className="btn-delete" aria-label="Delete player">✕</button>
              </div>
            </div>
          );
        })
      )}
      <p><Link to="/manage">← Back to My Team</Link></p>
    </div>
  );
}
