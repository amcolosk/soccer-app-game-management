import type { Team } from '../types/schema';

/**
 * Legacy teams predating the archive feature have no `status` attribute at all
 * — Amplify's `.default('active')` only applies to newly created records, and
 * nothing backfills existing rows. Every consumer must treat status == null as
 * active. See docs/plans/TEAM-ARCHIVE-PLAN.md, Correction 2.
 */
export function isTeamArchived(team: Pick<Team, 'status'>): boolean {
  return team.status === 'archived';
}

export function isTeamActive(team: Pick<Team, 'status'>): boolean {
  return !isTeamArchived(team);
}

/**
 * True only when `ownerId` is set AND that id is still present in `coaches`.
 * An owner can become orphaned — removed from `coaches` via
 * `revokeCoachAccess` (which has no owner guard) without `ownerId` ever being
 * cleared (it has no update grant). `assignTeamOwner`'s backend condition
 * already treats an orphaned owner as reclaimable by any current coach
 * (TEAM-ARCHIVE-STEP1-BACKEND-WIRING.md, Decision 5) — this helper must match
 * that condition so the "Owner Unassigned" / "Assign Owner" UI stays reachable
 * for orphaned teams, not just never-owned ones. Confirmed (round 2 review)
 * to exactly match the deployed backend condition on both archiveTeam and
 * assignTeamOwner.
 */
export function isTeamOwnershipAssigned(team: Pick<Team, 'ownerId' | 'coaches'>): boolean {
  return !!team.ownerId && !!team.coaches?.includes(team.ownerId);
}

/** True only for the current user, and only when they are the *valid* owner (see isTeamOwnershipAssigned). */
export function isTeamOwner(
  team: Pick<Team, 'ownerId' | 'coaches'>,
  userId: string | null | undefined,
): boolean {
  if (!userId) return false;
  return isTeamOwnershipAssigned(team) && team.ownerId === userId;
}

/** Formats an ISO datetime for the archived-team card, e.g. "Aug 19, 2026". Returns null for missing/invalid input. */
export function formatArchivedOn(archivedAt: string | null | undefined): string | null {
  if (!archivedAt) return null;
  const date = new Date(archivedAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * M1 -- the single source of truth for which of the four team-lifecycle
 * actions (Archive/Restore/Assign-Owner/Delete-Permanently) are *available*
 * to show for a given team + caller, matching today's current gating
 * exactly (not harmonized to a uniform rule):
 * - `archive`: owner-only, active teams only.
 * - `restore`: owner-only, archived teams only.
 * - `assignOwner`: available whenever ownership isn't assigned, regardless
 *   of the caller's own role or the team's active/archived status -- by
 *   definition no owner exists yet, so there's no owner to gate against.
 * - `deletePermanently`: archived teams only, deliberately with NO owner
 *   check -- preserves today's asymmetric gating (Design decision 8). The
 *   real (and only verified) enforcement is server-side `coaches[]`
 *   membership in `delete-team-safe`'s Lambda, not ownership -- do not
 *   "tighten" this helper, or that Lambda, to match Archive/Restore's
 *   owner gating.
 */
export function getTeamLifecycleActions(
  team: Pick<Team, 'ownerId' | 'coaches' | 'status'>,
  currentUserId: string | null | undefined,
): { archive: boolean; restore: boolean; assignOwner: boolean; deletePermanently: boolean } {
  const owner = isTeamOwner(team, currentUserId);
  const active = isTeamActive(team);
  const archived = isTeamArchived(team);
  return {
    archive: owner && active,
    restore: owner && archived,
    assignOwner: !isTeamOwnershipAssigned(team),
    deletePermanently: archived,
  };
}
