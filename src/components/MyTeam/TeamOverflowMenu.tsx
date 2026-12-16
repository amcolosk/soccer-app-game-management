import { useEffect, useRef, type RefObject } from 'react';
import { getTeamLifecycleActions } from '../../utils/teamUtils';
import type { Team } from '../../types/schema';
import type { useTeamLifecycleActions } from '../../hooks/useTeamLifecycleActions';

interface TeamOverflowMenuProps {
  team: Team;
  currentUserId: string;
  lifecycle: ReturnType<typeof useTeamLifecycleActions>;
  onClose: () => void;
  triggerRef: RefObject<HTMLElement | null>;
  /** M5 -- called (instead of the generic `onClose`) once a self-initiated delete actually succeeds, so the caller can navigate away with a success message before the refresh/`isSynced` reset fires. */
  onDeleted?: () => void;
}

/**
 * The "⋯" menu on `TeamPage`. Per-action gating is sourced entirely from
 * `getTeamLifecycleActions` (M1) -- never re-derived here, and the `⋯`
 * trigger itself (rendered by `TeamPage`) is never gated on `isTeamOwner` as
 * a whole (m1), since that would incorrectly hide Delete Permanently from a
 * non-owner coach on an archived team.
 *
 * Focus-trap/keyboard contract mirrors `ProfileSlideOver`'s (Escape closes,
 * Tab cycle, return focus to the `⋯` trigger on close) -- the established
 * app-wide contract for this overlay shape, not a new implementation.
 */
export function TeamOverflowMenu({ team, currentUserId, lifecycle, onClose, triggerRef, onDeleted }: TeamOverflowMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const actions = getTeamLifecycleActions(team, currentUserId);

  useEffect(() => {
    const menu = menuRef.current;
    menu?.querySelector<HTMLElement>('button')?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !menu) return;
      const focusable = Array.from(menu.querySelectorAll<HTMLElement>('button:not(:disabled)'));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const trigger = triggerRef.current;
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      trigger?.focus({ preventScroll: true });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="team-overflow-menu__backdrop modal-overlay" onClick={onClose}>
      <div
        ref={menuRef}
        className="team-overflow-menu modal-content"
        role="menu"
        aria-label="Team actions"
        onClick={(event) => event.stopPropagation()}
      >
        {actions.archive && (
          <button type="button" role="menuitem" className="team-overflow-menu__item" onClick={() => { void lifecycle.archiveTeam(team); onClose(); }}>
            Archive
          </button>
        )}
        {actions.restore && (
          <button type="button" role="menuitem" className="team-overflow-menu__item" onClick={() => { void lifecycle.restoreTeam(team); onClose(); }}>
            Restore
          </button>
        )}
        {actions.assignOwner && (
          <button type="button" role="menuitem" className="team-overflow-menu__item" onClick={() => { void lifecycle.assignTeamOwner(team); onClose(); }}>
            Assign Owner
          </button>
        )}
        {actions.deletePermanently && (
          <button
            type="button"
            role="menuitem"
            className="team-overflow-menu__item"
            onClick={async () => {
              const deleted = await lifecycle.deleteTeam(team.id);
              if (deleted && onDeleted) {
                onDeleted();
              } else {
                onClose();
              }
            }}
          >
            Delete Permanently
          </button>
        )}
      </div>
    </div>
  );
}
