import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import '../test/mockAmplifyClient';
import { managementUiMocks, resetManagementHarness } from '../test/mockAmplifyClient';
import { useTeamLifecycleActions } from './useTeamLifecycleActions';
import { teamFixture } from '../test/fixtures/managementFixtures';

describe('useTeamLifecycleActions', () => {
  beforeEach(() => resetManagementHarness());

  function setup(onTeamMutated?: (teamId: string) => void) {
    const applyLifecycleOverride = vi.fn();
    const bumpTeamRefreshKey = vi.fn();
    const { result } = renderHook(() =>
      useTeamLifecycleActions({ applyLifecycleOverride, bumpTeamRefreshKey, onTeamMutated }),
    );
    return { result, applyLifecycleOverride, bumpTeamRefreshKey };
  }

  it('archiveTeam: confirms, calls the service, applies the override, bumps refresh, and notifies onTeamMutated', async () => {
    const onTeamMutated = vi.fn();
    const { result, applyLifecycleOverride, bumpTeamRefreshKey } = setup(onTeamMutated);
    const team = teamFixture({ id: 'team-1' });

    await act(async () => {
      await result.current.archiveTeam(team);
    });

    expect(managementUiMocks.teamLifecycle.archiveTeam).toHaveBeenCalledWith('team-1');
    expect(applyLifecycleOverride).toHaveBeenCalled();
    expect(onTeamMutated).toHaveBeenCalledWith('team-1');
    expect(bumpTeamRefreshKey).toHaveBeenCalled();
  });

  it('archiveTeam: does nothing when the confirm dialog is declined', async () => {
    managementUiMocks.confirm.mockResolvedValueOnce(false);
    const { result, applyLifecycleOverride } = setup();
    const team = teamFixture({ id: 'team-1' });

    await act(async () => {
      await result.current.archiveTeam(team);
    });

    expect(managementUiMocks.teamLifecycle.archiveTeam).not.toHaveBeenCalled();
    expect(applyLifecycleOverride).not.toHaveBeenCalled();
  });

  it('restoreTeam: calls the service and applies the override', async () => {
    const { result, applyLifecycleOverride } = setup();
    await act(async () => {
      await result.current.restoreTeam(teamFixture({ id: 'team-1' }));
    });
    expect(managementUiMocks.teamLifecycle.restoreTeam).toHaveBeenCalledWith('team-1');
    expect(applyLifecycleOverride).toHaveBeenCalled();
  });

  it('assignTeamOwner: calls the service and applies the override', async () => {
    const { result, applyLifecycleOverride } = setup();
    await act(async () => {
      await result.current.assignTeamOwner(teamFixture({ id: 'team-1' }));
    });
    expect(managementUiMocks.teamLifecycle.assignTeamOwner).toHaveBeenCalledWith('team-1');
    expect(applyLifecycleOverride).toHaveBeenCalled();
  });

  it('deleteTeam: calls the cascade delete and returns true on success', async () => {
    const { result, bumpTeamRefreshKey } = setup();
    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.deleteTeam('team-1');
    });
    expect(managementUiMocks.cascade.deleteTeamCascade).toHaveBeenCalledWith('team-1');
    expect(success).toBe(true);
    expect(bumpTeamRefreshKey).toHaveBeenCalled();
  });

  it('deleteTeam: returns false and shows an error toast when the cascade delete fails', async () => {
    managementUiMocks.cascade.deleteTeamCascade.mockRejectedValueOnce(new Error('boom'));
    const { result } = setup();
    let success: boolean | undefined;
    await act(async () => {
      success = await result.current.deleteTeam('team-1');
    });
    expect(success).toBe(false);
    expect(managementUiMocks.toast.showError).toHaveBeenCalledWith('boom');
  });

  it('archiveTeam: shows an error toast and still bumps refresh when the service call fails', async () => {
    managementUiMocks.teamLifecycle.archiveTeam.mockRejectedValueOnce(new Error('archive failed'));
    const { result, bumpTeamRefreshKey } = setup();
    await act(async () => {
      await result.current.archiveTeam(teamFixture({ id: 'team-1' }));
    });
    expect(managementUiMocks.toast.showError).toHaveBeenCalledWith('archive failed');
    expect(bumpTeamRefreshKey).toHaveBeenCalled();
  });
});
