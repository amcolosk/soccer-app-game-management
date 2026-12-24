import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../../../amplify/data/resource';
import type { Player, Team, TeamRoster } from '../../types/schema';
import { togglePreferredPosition } from '../../utils/gameCalculations';
import { parseBirthYear, BIRTH_YEAR_MIN, BIRTH_YEAR_MAX_FN, parseJerseyNumber, isPlayerNumberUnique } from '../../utils/validation';
import { logError } from '../../utils/errorHandler';

const client = generateClient<Schema>();

/** Thrown by these actions on a basic form-validation failure. Carries the same message `showWarning`/`showError` has always shown. */
export class RosterPlayerValidationError extends Error {}

interface RosterAddFormValues {
  selectedPlayer: string;
  playerNumber: string;
  preferredPositions: string[];
  /** Existing player being added as a guest: jersey number becomes optional. */
  markExistingAsGuest?: boolean;
}

/**
 * Adds a player to a team's roster, including the `Player.coaches` merge
 * (so a shared player gains the team's co-coaches) with rollback-on-partial-
 * failure if the `Player.update` fails after the `TeamRoster.create`
 * succeeds. Extracted verbatim from `Management.tsx`'s
 * `handleAddPlayerToRoster`, minus the toast/dispatch/analytics side
 * effects, which stay at the call site.
 */
export async function addPlayerToRoster(
  teamId: string,
  form: RosterAddFormValues,
  context: { players: Player[]; teamRosters: TeamRoster[]; teams: Team[] },
): Promise<TeamRoster> {
  const isGuest = form.markExistingAsGuest === true;
  if (!form.selectedPlayer || (!isGuest && !form.playerNumber.trim())) {
    throw new RosterPlayerValidationError(
      isGuest ? 'Please select a player' : 'Please select a player and enter a player number',
    );
  }

  // undefined = blank (allowed for guests only), null = invalid
  const num = parseJerseyNumber(form.playerNumber);
  if (num === null) {
    throw new RosterPlayerValidationError('Please enter a valid player number (1-99)');
  }

  if (context.teamRosters.some(r => r.teamId === teamId && r.playerId === form.selectedPlayer)) {
    throw new RosterPlayerValidationError('This player is already on the team roster');
  }

  if (!isPlayerNumberUnique(num, teamId, context.teamRosters)) {
    throw new RosterPlayerValidationError('This player number is already in use on this team');
  }

  const team = context.teams.find(t => t.id === teamId);
  if (!team) {
    throw new Error('Team not found');
  }

  const selectedPlayer = context.players.find(p => p.id === form.selectedPlayer);
  const createRosterResponse = await client.models.TeamRoster.create({
    teamId,
    playerId: form.selectedPlayer,
    // Omit rather than send null when a guest has no number.
    ...(num !== undefined ? { playerNumber: num } : {}),
    ...(isGuest ? { isGuest: true } : {}),
    preferredPositions: form.preferredPositions.length > 0
      ? form.preferredPositions.join(', ')
      : undefined,
    coaches: team.coaches, // Copy coaches array from team
  });

  const mergedPlayerCoaches = Array.from(new Set([
    ...(selectedPlayer?.coaches ?? []),
    ...(team.coaches ?? []),
  ]));

  if (selectedPlayer && mergedPlayerCoaches.length !== (selectedPlayer.coaches?.length ?? 0)) {
    try {
      await client.models.Player.update({
        id: selectedPlayer.id,
        coaches: mergedPlayerCoaches,
      });
    } catch (playerUpdateError) {
      // Compensate for partial success so roster/player permissions stay consistent.
      const createdRosterId = createRosterResponse.data?.id;
      if (createdRosterId) {
        try {
          await client.models.TeamRoster.delete({ id: createdRosterId });
        } catch (rollbackError) {
          logError('TeamRoster.delete rollback after Player.update failure', rollbackError);
        }
      }
      throw playerUpdateError;
    }
  }

  if (!createRosterResponse.data) throw new Error('Failed to add player to roster');
  return createRosterResponse.data;
}

/** Removes a player from a team's roster. Extracted from `Management.tsx`'s `handleRemovePlayerFromRoster` (minus the confirm-dialog, which stays at the call site). */
export async function removePlayerFromRoster(rosterId: string): Promise<void> {
  await client.models.TeamRoster.delete({ id: rosterId });
}

interface RosterEditFormValues {
  playerNumber: string;
  preferredPositions: string[];
  editFirstName: string;
  editLastName: string;
}

/**
 * Updates a roster entry's player number/preferred positions, and the
 * underlying player's name. Extracted verbatim from `Management.tsx`'s
 * `handleUpdateRoster`.
 */
export async function updateRosterEntry(
  roster: TeamRoster,
  form: RosterEditFormValues,
  teamRosters: TeamRoster[],
): Promise<void> {
  // A guest's number is optional; everyone else still needs one.
  if (roster.isGuest !== true && !form.playerNumber.trim()) {
    throw new RosterPlayerValidationError('Please enter a player number');
  }

  // undefined = blank (guest clearing the number), null = invalid
  const num = parseJerseyNumber(form.playerNumber);
  if (num === null) {
    throw new RosterPlayerValidationError('Player number must be between 1 and 99');
  }

  if (!isPlayerNumberUnique(num, roster.teamId, teamRosters, roster.id)) {
    throw new RosterPlayerValidationError('This player number is already in use on this team');
  }

  if (!form.editFirstName.trim() || !form.editLastName.trim()) {
    throw new RosterPlayerValidationError('Please enter first name and last name');
  }

  await client.models.Player.update({
    id: roster.playerId,
    firstName: form.editFirstName,
    lastName: form.editLastName,
  });

  await client.models.TeamRoster.update({
    id: roster.id,
    playerNumber: num ?? null,
    preferredPositions: form.preferredPositions.length > 0
      ? form.preferredPositions.join(', ')
      : undefined,
  });
}

/** Toggles whether a roster entry prefers a given position. Extracted verbatim from `Management.tsx`'s `handleTogglePlayerPosition`. */
export async function togglePlayerPreferredPosition(
  roster: TeamRoster,
  positionId: string,
  add: boolean,
): Promise<void> {
  await client.models.TeamRoster.update({
    id: roster.id,
    preferredPositions: togglePreferredPosition(roster.preferredPositions, positionId, add),
  });
}

interface PlayerFormValues {
  firstName: string;
  lastName: string;
  birthYear: string;
}

/** Validates and creates a new `Player`. Extracted verbatim from `Management.tsx`'s `handleCreatePlayer`. */
export async function createPlayer(form: PlayerFormValues, currentUserId: string): Promise<Player> {
  if (!form.firstName.trim() || !form.lastName.trim()) {
    throw new RosterPlayerValidationError('Please enter first name and last name');
  }

  const birthYear = parseBirthYear(form.birthYear);
  if (birthYear === null) {
    throw new RosterPlayerValidationError(`Birth year must be between ${BIRTH_YEAR_MIN} and ${BIRTH_YEAR_MAX_FN()}`);
  }

  const result = await client.models.Player.create({
    firstName: form.firstName,
    lastName: form.lastName,
    birthYear,
    coaches: [currentUserId],
  });
  if (!result.data) throw new Error('Failed to create player');
  return result.data;
}

/** Validates and updates an existing `Player`. Extracted verbatim from `Management.tsx`'s `handleUpdatePlayer`. */
export async function updatePlayer(player: Player, form: PlayerFormValues): Promise<Player> {
  if (!form.firstName.trim() || !form.lastName.trim()) {
    throw new RosterPlayerValidationError('Please enter first name and last name');
  }

  const birthYear = parseBirthYear(form.birthYear);
  if (birthYear === null) {
    throw new RosterPlayerValidationError(`Birth year must be between ${BIRTH_YEAR_MIN} and ${BIRTH_YEAR_MAX_FN()}`);
  }

  const result = await client.models.Player.update({
    id: player.id,
    firstName: form.firstName,
    lastName: form.lastName,
    birthYear,
  });
  if (!result.data) throw new Error('Failed to update player');
  return result.data;
}
