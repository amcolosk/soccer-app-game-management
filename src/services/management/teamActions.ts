import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../../amplify/data/resource';
import type { Formation, Team } from '../../types/schema';
import { validateTeamFormData } from '../../utils/validation';
import { assertFormationMatchesMaxPlayers } from './formationMismatch';
import { resolveFormationIdForTeam } from './formationActions';

const client = generateClient<Schema>();

/** Thrown by `createTeam`/`updateTeam` when the form fails validation. Carries the same message `showWarning` has always shown. */
export class TeamValidationError extends Error {}

interface TeamFormValues {
  name: string;
  maxPlayers: string;
  halfLength: string;
  sport: string;
  gameFormat: string;
  selectedFormation: string;
}

/**
 * Validates and creates a new `Team`, resolving `selectedFormation` into a
 * real `formationId` first (creating a new `Formation` for a `template-N`
 * selection). Throws `TeamValidationError` on basic form validation failure
 * and `FormationMismatchError` (from `./formationMismatch`) when the
 * selected formation's player count doesn't match Max Players -- both
 * extracted verbatim from `Management.tsx`'s `handleCreateTeam`, minus the
 * toast/dispatch/analytics side effects, which stay at the call site.
 */
export async function createTeam(
  form: TeamFormValues,
  currentUserId: string,
  accessibleFormations: Pick<Formation, 'id' | 'playerCount'>[],
): Promise<Team> {
  const validated = validateTeamFormData(form);
  if ('error' in validated) throw new TeamValidationError(validated.error);

  assertFormationMatchesMaxPlayers(form.selectedFormation, validated.maxPlayersNum, accessibleFormations);

  const formationId = await resolveFormationIdForTeam(form.selectedFormation, currentUserId, [currentUserId]);
  const result = await client.models.Team.create({
    name: form.name,
    coaches: [currentUserId],
    ownerId: currentUserId,
    formationId,
    maxPlayersOnField: validated.maxPlayersNum,
    halfLengthMinutes: validated.halfLengthNum,
    sport: form.sport,
    gameFormat: form.gameFormat,
  });
  if (!result.data) throw new Error('Failed to create team');
  return result.data;
}

/**
 * Validates and updates an existing `Team`, same mismatch/formation
 * resolution behavior as `createTeam`. Extracted verbatim from
 * `Management.tsx`'s `handleUpdateTeam`.
 */
export async function updateTeam(
  team: Team,
  form: TeamFormValues,
  currentUserId: string,
  accessibleFormations: Pick<Formation, 'id' | 'playerCount'>[],
): Promise<Team> {
  const validated = validateTeamFormData(form);
  if ('error' in validated) throw new TeamValidationError(validated.error);

  assertFormationMatchesMaxPlayers(form.selectedFormation, validated.maxPlayersNum, accessibleFormations);

  const teamCoaches = team.coaches && team.coaches.length > 0 ? team.coaches : [currentUserId];
  const formationId = await resolveFormationIdForTeam(form.selectedFormation, currentUserId, teamCoaches);
  const result = await client.models.Team.update({
    id: team.id,
    name: form.name,
    formationId,
    maxPlayersOnField: validated.maxPlayersNum,
    halfLengthMinutes: validated.halfLengthNum,
    sport: form.sport,
    gameFormat: form.gameFormat,
  });
  if (!result.data) throw new Error('Failed to update team');
  return result.data;
}

/**
 * M2 -- a narrow action for changing just a team's formation (TeamPage's
 * "Change formation" select), carrying the same mismatch guard forward
 * without requiring a full team-edit submission. Resolves `selectedFormation`
 * (creating a new Formation for a template selection) and persists the
 * result as `Team.formationId`.
 */
export async function updateTeamFormation(
  team: Team,
  selectedFormation: string,
  currentUserId: string,
  accessibleFormations: Pick<Formation, 'id' | 'playerCount'>[],
): Promise<Team> {
  assertFormationMatchesMaxPlayers(selectedFormation, team.maxPlayersOnField, accessibleFormations);

  const teamCoaches = team.coaches && team.coaches.length > 0 ? team.coaches : [currentUserId];
  const formationId = await resolveFormationIdForTeam(selectedFormation, currentUserId, teamCoaches);
  const result = await client.models.Team.update({
    id: team.id,
    formationId,
  });
  if (!result.data) throw new Error('Failed to update team formation');
  return result.data;
}
