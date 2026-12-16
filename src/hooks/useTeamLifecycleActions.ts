import { useState } from 'react';
import type { Team } from '../types/schema';
import { useConfirm } from '../components/ConfirmModal';
import { showError } from '../utils/toast';
import { trackEvent, AnalyticsEvents } from '../utils/analytics';
import { archiveTeam as archiveTeamService, restoreTeam as restoreTeamService, assignTeamOwner as assignTeamOwnerService } from '../services/teamLifecycleService';
import { deleteTeamCascade } from '../services/cascadeDeleteService';

type TeamLifecycleFields = Pick<Team, 'status' | 'ownerId' | 'archivedAt' | 'archivedBy'>;

interface UseTeamLifecycleActionsOptions {
  /** Layers a just-completed mutation's own returned Team shape on top of the raw query list until it converges (see `useTeamManagementData`'s `applyLifecycleOverride`). */
  applyLifecycleOverride: (updated: { id: string } & Partial<TeamLifecycleFields>) => void;
  /** Bumps the refresh key driving the `Team` `useAmplifyQuery` subscription. */
  bumpTeamRefreshKey: () => void;
  /** Optional: notified with the mutated team's id after a successful action, so a caller holding its own open edit form for that team (e.g. `Management.tsx`'s `teamForm`) can close it if it's the team just archived/deleted. No-op by default. */
  onTeamMutated?: (teamId: string) => void;
}

/**
 * M1 -- the single implementation of Archive/Restore/Assign-Owner/Delete-
 * Permanently orchestration: confirm dialog + `pendingTeamActionId` tracking
 * + the underlying `teamLifecycleService`/`cascadeDeleteService` call +
 * `applyLifecycleOverride` + the caller-notification hook + analytics +
 * refresh-key bump -- extracted verbatim from `Management.tsx`'s
 * `handleArchiveTeam`/`handleRestoreTeam`/`handleAssignTeamOwner`/
 * `handleDeleteTeam`.
 */
export function useTeamLifecycleActions(options: UseTeamLifecycleActionsOptions) {
  const confirm = useConfirm();
  const [pendingTeamActionId, setPendingTeamActionId] = useState<string | null>(null);
  const { applyLifecycleOverride, bumpTeamRefreshKey, onTeamMutated } = options;

  const archiveTeam = async (team: Team) => {
    const confirmed = await confirm({
      title: 'Archive Team',
      message: 'Archiving is reversible — you can restore this team anytime from the Archived Teams view. All players, games, and other data are preserved. Any pending team invitations will be expired.',
      confirmText: 'Archive Team',
      variant: 'warning',
    });
    if (!confirmed) return;
    setPendingTeamActionId(team.id);
    try {
      const updated = await archiveTeamService(team.id);
      applyLifecycleOverride(updated);
      trackEvent(AnalyticsEvents.TEAM_ARCHIVED.category, AnalyticsEvents.TEAM_ARCHIVED.action);
      onTeamMutated?.(team.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to archive team';
      showError(message);
    } finally {
      setPendingTeamActionId(null);
      bumpTeamRefreshKey();
    }
  };

  const restoreTeam = async (team: Team) => {
    const confirmed = await confirm({
      title: 'Restore Team',
      message: 'This team will become active again. Invitations that expired while archived are not automatically revived — re-send them if needed.',
      confirmText: 'Restore Team',
      variant: 'default',
    });
    if (!confirmed) return;
    setPendingTeamActionId(team.id);
    try {
      const updated = await restoreTeamService(team.id);
      applyLifecycleOverride(updated);
      trackEvent(AnalyticsEvents.TEAM_RESTORED.category, AnalyticsEvents.TEAM_RESTORED.action);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to restore team';
      showError(message);
    } finally {
      setPendingTeamActionId(null);
      bumpTeamRefreshKey();
    }
  };

  const assignTeamOwner = async (team: Team) => {
    const confirmed = await confirm({
      title: 'Assign Team Owner',
      message: "You will become the owner of this team. Ownership cannot be transferred directly — it can only change later if the owner is removed from the team's coaches.",
      confirmText: 'Assign Owner',
      variant: 'warning',
    });
    if (!confirmed) return;
    setPendingTeamActionId(team.id);
    try {
      const updated = await assignTeamOwnerService(team.id);
      applyLifecycleOverride(updated);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to assign team owner';
      showError(message);
    } finally {
      setPendingTeamActionId(null);
      bumpTeamRefreshKey();
    }
  };

  const deleteTeam = async (id: string, confirmOptions?: { title?: string; message?: string }) => {
    const confirmed = await confirm({
      title: confirmOptions?.title ?? 'Delete Team',
      message: confirmOptions?.message ?? 'Are you sure you want to delete this team? This will also delete all players, positions, and games.',
      confirmText: 'Delete Permanently',
      variant: 'danger',
    });
    if (!confirmed) return false;
    setPendingTeamActionId(id);
    try {
      await deleteTeamCascade(id);
      trackEvent(AnalyticsEvents.TEAM_DELETED.category, AnalyticsEvents.TEAM_DELETED.action);
      return true;
    } catch (error) {
      console.error('Failed to delete team', error);
      showError(error instanceof Error ? error.message : 'Failed to delete team');
      return false;
    } finally {
      setPendingTeamActionId(null);
      bumpTeamRefreshKey();
    }
  };

  return { archiveTeam, restoreTeam, assignTeamOwner, deleteTeam, pendingTeamActionId };
}
