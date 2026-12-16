import type { Formation } from '../../types/schema';
import { FORMATION_TEMPLATES } from '../../../amplify/data/formation-templates';

/**
 * Thrown by `assertFormationMatchesMaxPlayers` when a selected formation's
 * player count doesn't match the team's Max Players on Field. Carries the
 * mismatch detail so call sites can render the exact same error copy
 * `Management.tsx` has always shown, without re-deriving it.
 */
export class FormationMismatchError extends Error {
  readonly resolvedCount: number;
  readonly maxPlayers: number;

  constructor(resolvedCount: number, maxPlayers: number) {
    super(
      `Selected formation has ${resolvedCount} players, but Max Players on Field is set to ${maxPlayers}. Please update one to match.`,
    );
    this.name = 'FormationMismatchError';
    this.resolvedCount = resolvedCount;
    this.maxPlayers = maxPlayers;
  }
}

/**
 * Resolves the real player count of a selected formation value -- either a
 * `template-N` synthetic key (a global index into FORMATION_TEMPLATES) or a
 * coach's own real `Formation.id` from `accessibleFormations` -- exactly as
 * `Management.tsx`'s `resolveSelectedFormationPlayerCount` always has.
 */
export function resolveSelectedFormationPlayerCount(
  selectedFormation: string,
  accessibleFormations: Pick<Formation, 'id' | 'playerCount'>[],
): number | undefined {
  if (!selectedFormation) return undefined;
  if (selectedFormation.startsWith('template-')) {
    const templateIndex = parseInt(selectedFormation.replace('template-', ''));
    return FORMATION_TEMPLATES[templateIndex]?.playerCount;
  }
  return accessibleFormations.find(f => f.id === selectedFormation)?.playerCount;
}

/**
 * Throws `FormationMismatchError` when a selected formation's resolved
 * player count doesn't match `maxPlayers`. No-ops (returns normally) when
 * there's no selected formation, or when the selected formation's player
 * count can't be resolved (today's behavior -- an unresolvable formation
 * never blocked submission, since `resolvedCount !== undefined` guarded the
 * check in `Management.tsx`'s original inline closures).
 */
export function assertFormationMatchesMaxPlayers(
  selectedFormation: string,
  maxPlayers: number,
  accessibleFormations: Pick<Formation, 'id' | 'playerCount'>[],
): void {
  if (!selectedFormation) return;
  const resolvedCount = resolveSelectedFormationPlayerCount(selectedFormation, accessibleFormations);
  if (resolvedCount !== undefined && resolvedCount !== maxPlayers) {
    throw new FormationMismatchError(resolvedCount, maxPlayers);
  }
}
