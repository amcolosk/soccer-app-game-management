import { useEffect, useReducer, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { MyTeamOutletContext } from './MyTeamHub';
import { useHelpFab } from '../../contexts/HelpFabContext';
import { useConfirm } from '../ConfirmModal';
import { teamFormReducer, initialTeamForm } from '../managementReducers';
import { createTeam, TeamValidationError } from '../../services/management/teamActions';
import { FormationMismatchError } from '../../services/management/formationMismatch';
import { showError, showWarning } from '../../utils/toast';
import { trackEvent, AnalyticsEvents } from '../../utils/analytics';
import { handleApiError } from '../../utils/errorHandler';
import { getTeamLifecycleActions, isTeamOwnershipAssigned, formatArchivedOn } from '../../utils/teamUtils';
import {
  AGE_GROUP_PRESETS,
  findExactAgeGroupKey,
  inferAgeGroupKeyFromTeam,
} from '../../utils/teamDefaultsUtils';
import { FORMATION_TEMPLATES } from '../../../amplify/data/formation-templates';
import type { Team } from '../../types/schema';

function isTeamFormDirty(form: { isCreating: boolean; name: string }): boolean {
  if (!form.isCreating) return false;
  return form.name.trim() !== '';
}

/** 'new'-only "My Team" landing page (`index` child route of `/manage`). */
export function TeamList() {
  const {
    activeTeams, archivedTeams, accessibleFormations,
    currentUserId, setTeamRefreshKey, lifecycle,
  } = useOutletContext<MyTeamOutletContext>();
  const { setHelpContext } = useHelpFab();
  const confirm = useConfirm();

  useEffect(() => {
    setHelpContext('manage-team-list');
    return () => setHelpContext(null);
  }, [setHelpContext]);

  const [teamsView, setTeamsView] = useState<'active' | 'archived'>('active');
  const [teamForm, teamDispatch] = useReducer(teamFormReducer, initialTeamForm);
  const [ageGroupTouched, setAgeGroupTouched] = useState(false);
  const [ageGroupSeeded, setAgeGroupSeeded] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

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

  const resolveSelectedFormationPlayerCount = (selectedFormation: string): number | undefined => {
    if (!selectedFormation) return undefined;
    if (selectedFormation.startsWith('template-')) {
      const templateIndex = parseInt(selectedFormation.replace('template-', ''));
      return FORMATION_TEMPLATES[templateIndex]?.playerCount;
    }
    return accessibleFormations.find((f) => f.id === selectedFormation)?.playerCount;
  };

  const getFilteredTemplates = () => {
    const maxPlayersNum = parseInt(teamForm.maxPlayers);
    const indexed = FORMATION_TEMPLATES.map((template, globalIndex) => ({ ...template, globalIndex }));
    if (isNaN(maxPlayersNum) || maxPlayersNum < 1) return indexed;
    return indexed.filter((template) => template.playerCount === maxPlayersNum);
  };

  const handleStartCreate = () => {
    setAgeGroupTouched(false);
    setAdvancedOpen(false);
    const mostRecentTeam = activeTeams.length > 0
      ? [...activeTeams].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
      : undefined;
    const preselectAgeGroupKey = mostRecentTeam ? inferAgeGroupKeyFromTeam(mostRecentTeam) : undefined;
    setAgeGroupSeeded(preselectAgeGroupKey !== undefined);
    teamDispatch({ type: 'START_CREATE', preselectAgeGroupKey });
  };

  const handleCreateTeam = async () => {
    if (!currentUserId) { showError('User not authenticated'); return; }
    try {
      await createTeam(teamForm, currentUserId, accessibleFormations);
      teamDispatch({ type: 'RESET' });
      trackEvent(AnalyticsEvents.TEAM_CREATED.category, AnalyticsEvents.TEAM_CREATED.action);
    } catch (error) {
      if (error instanceof TeamValidationError) { showWarning(error.message); return; }
      if (error instanceof FormationMismatchError) { showError(error.message); return; }
      handleApiError(error, 'Failed to create team');
    }
  };

  return (
    <div className="team-list">
      {!teamForm.isCreating && teamsView === 'active' && (
        <button className="btn-primary" onClick={handleStartCreate}>
          + Create New Team
        </button>
      )}

      <div className="view-toggle" style={{ margin: '0.75rem 0' }}>
        <button className={teamsView === 'active' ? 'active' : ''} onClick={() => handleTeamsViewChange('active')}>
          Active Teams ({activeTeams.length})
        </button>
        <button className={teamsView === 'archived' ? 'active' : ''} onClick={() => handleTeamsViewChange('archived')}>
          Archived Teams ({archivedTeams.length})
        </button>
      </div>

      {teamForm.isCreating && (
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
          <label htmlFor="team-list-create-age-group">
            Age group / format
            <select
              id="team-list-create-age-group"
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
                <option key={preset.key} value={preset.key}>{preset.label}</option>
              ))}
            </select>
          </label>
          <p className="team-create-age-group-hint">Auto-filled from age group — tap Advanced to adjust.</p>
          <div className="team-create-advanced-disclosure">
            <button
              type="button"
              className="btn-secondary team-create-advanced-toggle"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((prev) => !prev)}
            >
              Advanced settings {advancedOpen ? '▲' : '▼'}
            </button>
            {advancedOpen && (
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
            <button onClick={handleCreateTeam} className="btn-primary">Create</button>
            <button onClick={() => teamDispatch({ type: 'RESET' })} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      {teamsView === 'active' && activeTeams.length === 0 && (
        <p className="empty-message">No teams yet. Create your first team!</p>
      )}
      {teamsView === 'active' && activeTeams.map((team: Team) => (
        <Link key={team.id} to={`/manage/${team.id}`} className="manage-list-item" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div className="manage-list-item__info">
            <h3>{team.name}</h3>
            <p className="manage-list-item__meta">
              {team.maxPlayersOnField} players | {team.halfLengthMinutes} min halves
            </p>
            <p className="manage-list-item__meta">
              {!isTeamOwnershipAssigned(team) && <span className="archive-badge">Owner Unassigned</span>}
            </p>
          </div>
        </Link>
      ))}

      {teamsView === 'archived' && archivedTeams.length === 0 && (
        <p className="empty-message">No archived teams. Teams you archive will appear here for historical reference and can be restored anytime.</p>
      )}
      {teamsView === 'archived' && archivedTeams.map((team: Team) => {
        const actions = getTeamLifecycleActions(team, currentUserId);
        return (
          <div key={team.id} className="manage-list-item">
            <div className="manage-list-item__info">
              <h3>{team.name} <span className="archive-badge">Archived</span></h3>
              <p className="manage-list-item__meta">
                {formatArchivedOn(team.archivedAt) ? `Archived ${formatArchivedOn(team.archivedAt)}` : 'Archived'}
                {team.archivedBy && (team.archivedBy === currentUserId ? ' by you' : ' by another coach')}
              </p>
            </div>
            <div className="manage-list-item__actions team-lifecycle-actions">
              {actions.restore && (
                <button className="btn-secondary" disabled={lifecycle.pendingTeamActionId === team.id} onClick={() => lifecycle.restoreTeam(team)}>
                  Restore Team
                </button>
              )}
              {actions.assignOwner && (
                <>
                  <span className="archive-badge">Owner Unassigned</span>
                  <button className="btn-secondary" disabled={lifecycle.pendingTeamActionId === team.id} onClick={() => lifecycle.assignTeamOwner(team)}>
                    Assign Owner
                  </button>
                </>
              )}
              {actions.deletePermanently && (
                <button
                  className="btn-danger"
                  disabled={lifecycle.pendingTeamActionId === team.id}
                  aria-label="Delete team permanently"
                  onClick={async () => {
                    const deleted = await lifecycle.deleteTeam(team.id);
                    if (deleted) setTeamRefreshKey((k) => k + 1);
                  }}
                >
                  Delete Permanently
                </button>
              )}
            </div>
          </div>
        );
      })}

      <p className="manage-list-item__meta">
        <Link to="/manage/players">Manage Players →</Link>
        {' '}
        <Link to="/manage/formations">Manage Formations →</Link>
      </p>
    </div>
  );
}
