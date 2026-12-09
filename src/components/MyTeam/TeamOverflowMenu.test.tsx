import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TeamOverflowMenu } from './TeamOverflowMenu';
import { teamFixture } from '../../test/fixtures/managementFixtures';
import type { useTeamLifecycleActions } from '../../hooks/useTeamLifecycleActions';

function makeLifecycle(): ReturnType<typeof useTeamLifecycleActions> {
  return {
    archiveTeam: vi.fn(),
    restoreTeam: vi.fn(),
    assignTeamOwner: vi.fn(),
    deleteTeam: vi.fn().mockResolvedValue(true),
    pendingTeamActionId: null,
  };
}

describe('TeamOverflowMenu', () => {
  it('shows only Archive for an owner on an active team', () => {
    const team = teamFixture({ id: 'team-1', ownerId: 'coach-a', coaches: ['coach-a'], status: 'active' as never });
    const triggerRef = { current: document.createElement('button') };
    render(<TeamOverflowMenu team={team} currentUserId="coach-a" lifecycle={makeLifecycle()} onClose={vi.fn()} triggerRef={triggerRef} />);

    expect(screen.getByRole('menuitem', { name: 'Archive' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Restore' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Delete Permanently' })).not.toBeInTheDocument();
  });

  it('shows Restore and Delete Permanently for a non-owner coach on an archived team (m1 -- deliberately asymmetric)', () => {
    const team = teamFixture({ id: 'team-1', ownerId: 'coach-a', coaches: ['coach-a', 'coach-b'], status: 'archived' as never });
    const triggerRef = { current: document.createElement('button') };
    render(<TeamOverflowMenu team={team} currentUserId="coach-b" lifecycle={makeLifecycle()} onClose={vi.fn()} triggerRef={triggerRef} />);

    expect(screen.queryByRole('menuitem', { name: 'Restore' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete Permanently' })).toBeInTheDocument();
  });

  it('clicking Archive calls lifecycle.archiveTeam and closes', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', ownerId: 'coach-a', coaches: ['coach-a'], status: 'active' as never });
    const lifecycle = makeLifecycle();
    const onClose = vi.fn();
    const triggerRef = { current: document.createElement('button') };
    render(<TeamOverflowMenu team={team} currentUserId="coach-a" lifecycle={lifecycle} onClose={onClose} triggerRef={triggerRef} />);

    await user.click(screen.getByRole('menuitem', { name: 'Archive' }));
    expect(lifecycle.archiveTeam).toHaveBeenCalledWith(team);
    expect(onClose).toHaveBeenCalled();
  });

  it('a successful self-delete calls onDeleted instead of onClose', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', ownerId: 'coach-a', coaches: ['coach-a'], status: 'archived' as never });
    const lifecycle = makeLifecycle();
    const onClose = vi.fn();
    const onDeleted = vi.fn();
    const triggerRef = { current: document.createElement('button') };
    render(<TeamOverflowMenu team={team} currentUserId="coach-a" lifecycle={lifecycle} onClose={onClose} onDeleted={onDeleted} triggerRef={triggerRef} />);

    await user.click(screen.getByRole('menuitem', { name: 'Delete Permanently' }));
    expect(onDeleted).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Escape closes the menu', async () => {
    const user = userEvent.setup();
    const team = teamFixture({ id: 'team-1', ownerId: 'coach-a', coaches: ['coach-a'], status: 'active' as never });
    const onClose = vi.fn();
    const triggerRef = { current: document.createElement('button') };
    render(<TeamOverflowMenu team={team} currentUserId="coach-a" lifecycle={makeLifecycle()} onClose={onClose} triggerRef={triggerRef} />);

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
