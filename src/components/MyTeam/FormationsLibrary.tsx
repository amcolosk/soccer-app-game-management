import { useEffect, useReducer, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import type { MyTeamOutletContext } from './MyTeamHub';
import { useHelpFab } from '../../contexts/HelpFabContext';
import { useConfirm } from '../ConfirmModal';
import { formationFormReducer, initialFormationForm } from '../managementReducers';
import {
  createFormation, updateFormationWithPositions, FormationValidationError,
} from '../../services/management/formationActions';
import { deleteFormationCascade } from '../../services/cascadeDeleteService';
import { showError, showWarning } from '../../utils/toast';
import { handleApiError } from '../../utils/errorHandler';
import { trackEvent, AnalyticsEvents } from '../../utils/analytics';
import { FormationVisualEditor } from '../FormationVisualEditor';
import type { DraftPosition } from '../FormationVisualEditor';
import type { Formation } from '../../types/schema';

/**
 * M6 -- the standalone Formations library, reached via `/manage/formations`,
 * mirroring `AllPlayersView`'s structure. Gives `deleteFormationCascade` a
 * real caller and a destination for from-scratch creation and orphaned
 * formations, resolving the "formations become undeletable/unreachable"
 * regression Revision-1 of this plan would otherwise have introduced.
 */
export function FormationsLibrary() {
  const { accessibleFormations, formationPositions, teamsForDisplay, currentUserId, setFormationRefreshKey } = useOutletContext<MyTeamOutletContext>();
  const { setHelpContext } = useHelpFab();
  const confirm = useConfirm();
  const [formationForm, formationDispatch] = useReducer(formationFormReducer, initialFormationForm);
  const [visualEditorFormationId, setVisualEditorFormationId] = useState<string | null>(null);
  const [savedPositions, setSavedPositions] = useState<Record<string, DraftPosition[]>>({});

  useEffect(() => {
    setHelpContext('manage-formations-library');
    return () => setHelpContext(null);
  }, [setHelpContext]);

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

  const handleUpdateFormation = async () => {
    if (!formationForm.editing) return;
    try {
      const existingPositions = formationPositions.filter((p) => p.formationId === formationForm.editing!.id);
      const teamIdsUsingFormation = new Set(teamsForDisplay.filter((t) => t.formationId === formationForm.editing!.id).map((t) => t.id));
      await updateFormationWithPositions(formationForm.editing, formationForm, existingPositions, teamIdsUsingFormation);
      formationDispatch({ type: 'RESET' });
    } catch (error) {
      if (error instanceof FormationValidationError) { showWarning(error.message); return; }
      handleApiError(error, 'Failed to update formation');
    }
  };

  const handleDeleteFormation = async (id: string) => {
    const usingTeams = teamsForDisplay.filter((t) => t.formationId === id);
    if (usingTeams.length > 0) {
      const teamNames = usingTeams.map((t) => t.name).join(', ');
      showError(`This formation is used by ${usingTeams.length === 1 ? '1 team' : `${usingTeams.length} teams`}: ${teamNames}. Remove or reassign the formation from those teams before deleting.`);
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
      showError(error instanceof Error ? error.message : 'Failed to delete formation');
    } finally {
      setFormationRefreshKey((k) => k + 1);
    }
  };

  return (
    <div className="formations-library">
      {!formationForm.isCreating && !formationForm.editing && (
        <button onClick={() => formationDispatch({ type: 'START_CREATE' })} className="btn-primary">
          + Create Formation
        </button>
      )}

      {(formationForm.isCreating || formationForm.editing) && (
        <div className="create-form">
          <h3>{formationForm.editing ? 'Edit Formation' : 'Create New Formation'}</h3>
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
          {formationForm.positions.map((pos, index) => (
            <div key={index} className="position-row">
              <span className="position-number">{index + 1}.</span>
              <input
                type="text"
                placeholder="Position Name"
                value={pos.positionName}
                onChange={(e) => formationDispatch({ type: 'UPDATE_POSITION', index, field: 'positionName', value: e.target.value })}
              />
              <input
                type="text"
                placeholder="Abbr"
                value={pos.abbreviation}
                onChange={(e) => formationDispatch({ type: 'UPDATE_POSITION', index, field: 'abbreviation', value: e.target.value })}
              />
              <select
                value={pos.role ?? ''}
                onChange={(e) => formationDispatch({ type: 'UPDATE_POSITION', index, field: 'role', value: e.target.value })}
                aria-label={`Role for position ${index + 1}`}
              >
                <option value="">Role *</option>
                <option value="GOALKEEPER">Goalkeeper</option>
                <option value="DEFENDER">Defender</option>
                <option value="MIDFIELDER">Midfielder</option>
                <option value="FORWARD">Forward</option>
              </select>
            </div>
          ))}
          <div className="form-actions">
            <button onClick={formationForm.editing ? handleUpdateFormation : handleCreateFormation} className="btn-primary">
              {formationForm.editing ? 'Update' : 'Create'}
            </button>
            <button onClick={() => formationDispatch({ type: 'RESET' })} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}

      {accessibleFormations.length === 0 ? (
        <p className="empty-message">No formations yet. Create your first formation!</p>
      ) : (
        accessibleFormations.map((formation: Formation) => {
          const usingTeams = teamsForDisplay.filter((t) => t.formationId === formation.id);
          const positionCount = formationPositions.filter((p) => p.formationId === formation.id).length;
          return (
            <div key={formation.id} className="manage-list-item">
              <div className="manage-list-item__info">
                <h3>{formation.name}</h3>
                <p className="manage-list-item__meta">{formation.playerCount} players | {positionCount} positions</p>
                <p className="manage-list-item__meta">
                  {usingTeams.length > 0 ? `Used by: ${usingTeams.map((t) => t.name).join(', ')}` : 'Not used by any team'}
                </p>
              </div>
              <div className="manage-list-item__actions">
                <button
                  onClick={() => {
                    const existingPositions = formationPositions
                      .filter((p) => p.formationId === formation.id)
                      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
                      .map((p) => ({ positionName: p.positionName, abbreviation: p.abbreviation, role: p.role ?? null, xPct: p.xPct ?? null, yPct: p.yPct ?? null }));
                    formationDispatch({ type: 'EDIT_FORMATION', formation, positions: existingPositions });
                  }}
                  className="btn-edit"
                  aria-label="Edit formation"
                >
                  ✎
                </button>
                <button onClick={() => setVisualEditorFormationId(formation.id)} className="btn-edit" aria-label="Edit layout" title="Edit layout">⊞</button>
                <button onClick={() => { void handleDeleteFormation(formation.id); }} className="btn-delete" aria-label="Delete formation">✕</button>
              </div>
            </div>
          );
        })
      )}

      {visualEditorFormationId !== null && (() => {
        const formation = accessibleFormations.find((f) => f.id === visualEditorFormationId);
        return formation ? (
          <FormationVisualEditor
            formationId={visualEditorFormationId}
            formationName={formation.name}
            initialPositions={savedPositions[visualEditorFormationId] ?? undefined}
            parentHelpKey="manage-formations-library"
            onClose={() => setVisualEditorFormationId(null)}
            onSaved={(positions: DraftPosition[]) => {
              setSavedPositions((prev) => ({ ...prev, [visualEditorFormationId!]: positions }));
              setFormationRefreshKey((k) => k + 1);
              setVisualEditorFormationId(null);
            }}
          />
        ) : null;
      })()}

      <p><Link to="/manage">← Back to My Team</Link></p>
    </div>
  );
}
