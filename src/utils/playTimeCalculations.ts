/**
 * Shared Play Time Calculation Utilities
 * 
 * This module provides a single source of truth for calculating player play time
 * from PlayTimeRecords. Used by both GameManagement and SeasonReport to ensure
 * consistent calculations across the application.
 */

import type { Game, Goal, PlayTimeRecord } from "../types/schema";

/**
 * Row shape for goals / assists attributed to a field position.
 */
export interface PositionGoalAssistRow {
  position: string;
  goals: number;
  assists: number;
}

/**
 * Calculate total play time for a player from their PlayTimeRecords
 * 
 * Now uses game time (elapsed seconds) instead of real-world timestamps.
 * This means player time automatically pauses when game is paused.
 * 
 * Logic:
 * 1. If record has endGameSeconds, duration = endGameSeconds - startGameSeconds
 * 2. If record is active (no endGameSeconds), duration = currentGameTime - startGameSeconds
 * 
 * @param playerId - The player's ID
 * @param playTimeRecords - Array of PlayTimeRecords to analyze
 * @param currentGameTime - Current game time in seconds (optional, for active records)
 * @returns Total play time in seconds
 */
export function calculatePlayerPlayTime(
  playerId: string,
  playTimeRecords: PlayTimeRecord[],
  currentGameTime?: number,
  halftimeOffsetSeconds?: number
): number {
  const playerRecords = playTimeRecords.filter(r => r.playerId === playerId);
  let totalSeconds = 0;

  playerRecords.forEach(record => {
    let recordDuration = 0;

    if (record.endGameSeconds !== null && record.endGameSeconds !== undefined) {
      // Record has an end time - calculate completed duration
      recordDuration = record.endGameSeconds - record.startGameSeconds;
    } else if (currentGameTime !== undefined) {
      // Record is active - calculate from start to current game time
      recordDuration = currentGameTime - record.startGameSeconds;
      // Deduct halftime pause for records that started before the halftime break occurred
      if (halftimeOffsetSeconds !== undefined && halftimeOffsetSeconds > 0 && record.startGameSeconds < halftimeOffsetSeconds) {
        recordDuration -= halftimeOffsetSeconds;
      }
    }
    // If no endGameSeconds and no currentGameTime provided, duration is 0

    totalSeconds += recordDuration;
  });

  return totalSeconds;
}

/**
 * Calculate play time grouped by position
 * 
 * @param playerId - The player's ID
 * @param playTimeRecords - Array of PlayTimeRecords
 * @param positions - Map of position IDs to position objects
 * @param currentGameTime - Current game time in seconds (optional, for active records)
 * @returns Map of position name to total seconds played
 */
export function calculatePlayTimeByPosition(
  playerId: string,
  playTimeRecords: PlayTimeRecord[],
  positions: Map<string, { positionName: string }>,
  currentGameTime?: number
): Map<string, number> {
  const playerRecords = playTimeRecords.filter(r => r.playerId === playerId);
  const playTimeByPosition = new Map<string, number>();

  playerRecords.forEach(record => {
    // Get position name
    const position = record.positionId ? positions.get(record.positionId) : null;
    const positionName = position?.positionName || 'Unknown';

    // Calculate duration using game time
    let recordDuration = 0;

    if (record.endGameSeconds !== null && record.endGameSeconds !== undefined) {
      recordDuration = record.endGameSeconds - record.startGameSeconds;
    } else if (currentGameTime !== undefined) {
      recordDuration = currentGameTime - record.startGameSeconds;
    }

    // Add to position total
    const currentTotal = playTimeByPosition.get(positionName) || 0;
    playTimeByPosition.set(positionName, currentTotal + recordDuration);
  });

  return playTimeByPosition;
}

/**
 * Format seconds into a readable time string
 * 
 * @param seconds - Total seconds
 * @param format - Output format: 'short' (MM:SS), 'long' (Hh MMm), 'verbose' (H hours M minutes)
 * @returns Formatted time string
 */
export function formatPlayTime(
  seconds: number,
  format: 'short' | 'long' | 'verbose' = 'short'
): string {
  const hours = Math.floor(seconds / 3600);
  const minutesInHour = Math.floor((seconds % 3600) / 60);
  const totalMinutes = Math.floor(seconds / 60);
  const secs = seconds % 60;

  switch (format) {
    case 'short':
      // MM:SS format (used in most places) - shows total minutes
      return `${totalMinutes}:${secs.toString().padStart(2, '0')}`;
    
    case 'long':
      // "1h 23m" format (compact but readable)
      if (hours > 0) {
        return `${hours}h ${minutesInHour}m`;
      }
      return `${totalMinutes}m`;
    
    case 'verbose': {
      // "1 hour 23 minutes" format (fully spelled out)
      const parts: string[] = [];
      if (hours > 0) {
        parts.push(`${hours} ${hours === 1 ? 'hour' : 'hours'}`);
      }
      if (minutesInHour > 0) {
        parts.push(`${minutesInHour} ${minutesInHour === 1 ? 'minute' : 'minutes'}`);
      }
      if (seconds < 60 || (hours === 0 && minutesInHour === 0)) {
        parts.push(`${secs} ${secs === 1 ? 'second' : 'seconds'}`);
      }
      return parts.join(' ');
    }
    
    default:
      return `${totalMinutes}:${secs.toString().padStart(2, '0')}`;
  }
}

/**
 * Count unique games a player has participated in
 * 
 * @param playerId - The player's ID
 * @param playTimeRecords - Array of PlayTimeRecords
 * @returns Number of unique games
 */
export function countGamesPlayed(
  playerId: string,
  playTimeRecords: PlayTimeRecord[]
): number {
  const playerRecords = playTimeRecords.filter(r => r.playerId === playerId);
  const uniqueGames = new Set(playerRecords.map(r => r.gameId));
  return uniqueGames.size;
}

/**
 * Verify if a player is currently on the field
 * 
 * @param playerId - The player's ID
 * @param playTimeRecords - Array of PlayTimeRecords
 * @returns True if player has an active (unclosed) record
 */
export function isPlayerCurrentlyPlaying(
  playerId: string,
  playTimeRecords: PlayTimeRecord[]
): boolean {
  return playTimeRecords.some(
    r => r.playerId === playerId && (r.endGameSeconds === null || r.endGameSeconds === undefined)
  );
}

/**
 * Normalize play-time records for a completed single game:
 * any record without an endGameSeconds is treated as ending at gameEndSeconds.
 *
 * This is the shared helper used by CompletedPlayTimeSummary and any other
 * caller that needs closed intervals for a single game.
 *
 * @param records - Raw PlayTimeRecords (may contain unclosed records)
 * @param gameEndSeconds - The game's final elapsed seconds
 * @returns New array where all records have a defined endGameSeconds
 */
export function normalizeCompletedRecords(
  records: PlayTimeRecord[],
  gameEndSeconds: number
): PlayTimeRecord[] {
  return records.map(r =>
    r.endGameSeconds == null ? { ...r, endGameSeconds: gameEndSeconds } : r
  );
}

export interface PositionRoleLookup {
  id: string;
  role?: string | null;
}

/**
 * Determine the single player currently occupying a GOALKEEPER-role
 * position, based on currently-open (no endGameSeconds) PlayTimeRecords.
 *
 * `positions` must be FormationPosition-shaped (id + role) -- despite
 * PlayTimeRecord.positionId's schema-level `belongsTo('FieldPosition', ...)`,
 * every current-era write path (GameManagement.tsx's createPlayTimeRecord
 * calls, sourced from LineupPanel's FormationPosition-typed `positions` prop)
 * actually populates positionId with FormationPosition ids -- same precedent
 * as GameManagement.tsx:981's `positions.find(p => p.role === 'GOALKEEPER')`
 * and SeasonReport.tsx's dual FieldPosition/FormationPosition position-map
 * merge (its own comment: "Support both legacy team FieldPosition ids and
 * formation-scoped FormationPosition ids persisted in lineup/play-time
 * records"). Do not swap this to FieldPosition without re-verifying that
 * precedent.
 *
 * Mirrors amplify/functions/shared/goalkeeper.ts's computeActiveGoalkeeperId
 * (Lambda-side pure twin, can't import from src/, so it's a separate
 * implementation of the same concept, parity-tested in goalkeeper.test.ts)
 * -- keep both in sync.
 *
 * Returns null whenever the goalkeeper is NOT unambiguous: no
 * GOALKEEPER-role position at all, no open record at one, or more than one
 * *distinct* player with an open record at a GOALKEEPER-role position
 * simultaneously. Callers fall back to their existing empty/optional picker
 * behavior in every one of those cases rather than guessing.
 *
 * PRECONDITION: `playTimeRecords` must already be scoped to a single game.
 * This function does no gameId filtering itself -- it is safe today only
 * because every current caller (useGameSubscriptions, and this feature's new
 * ShotSaveTracker call site) already passes single-game-scoped records. Its
 * Lambda-side twin (computeActiveGoalkeeperId /
 * amplify/functions/shared/goalkeeper.ts) is game-scoped by construction
 * (its records come from a per-gameId GSI query) and is not at risk of this;
 * a future coach-side caller passing multi-game records would silently get
 * permanent ambiguity/null instead of a crash, so don't relax this
 * precondition without adding an explicit gameId filter.
 */
export function getCurrentGoalkeeperId(
  playTimeRecords: PlayTimeRecord[],
  positions: PositionRoleLookup[]
): string | null {
  const goalkeeperPositionIds = new Set(
    positions.filter(p => p.role === 'GOALKEEPER').map(p => p.id)
  );
  if (goalkeeperPositionIds.size === 0) return null;

  const openGoalkeeperPlayerIds = new Set(
    playTimeRecords
      .filter(r =>
        (r.endGameSeconds === null || r.endGameSeconds === undefined) &&
        r.positionId != null &&
        goalkeeperPositionIds.has(r.positionId)
      )
      .map(r => r.playerId)
  );

  if (openGoalkeeperPlayerIds.size !== 1) return null;
  return [...openGoalkeeperPlayerIds][0];
}

/**
 * Deterministic tie-break pick among candidate PlayTimeRecords that all
 * cover the same instant: latest startGameSeconds wins, then earliest
 * endGameSeconds (null/open treated as +Infinity), then lexicographically
 * smallest id. Extracted from getAttributedPlayTimeRecord's inline sort so
 * getGoalkeeperIdAtTime can reuse the exact same tie-break behavior.
 */
function pickAttributedRecord(candidates: PlayTimeRecord[]): PlayTimeRecord | null {
  if (candidates.length === 0) return null;
  return candidates.sort((a, b) => {
    if (a.startGameSeconds !== b.startGameSeconds) return b.startGameSeconds - a.startGameSeconds;
    const aEnd = a.endGameSeconds ?? Number.POSITIVE_INFINITY;
    const bEnd = b.endGameSeconds ?? Number.POSITIVE_INFINITY;
    if (aEnd !== bEnd) return aEnd - bEnd;
    return a.id.localeCompare(b.id);
  })[0];
}

function getAttributedPlayTimeRecord(
  playTimeRecords: PlayTimeRecord[],
  playerId: string,
  gameId: string,
  gameSeconds: number
): PlayTimeRecord | null {
  const candidates = playTimeRecords.filter(record => {
    if (record.playerId !== playerId || record.gameId !== gameId) {
      return false;
    }

    const recordEnd = record.endGameSeconds ?? Number.POSITIVE_INFINITY;
    return record.startGameSeconds <= gameSeconds && gameSeconds <= recordEnd;
  });

  return pickAttributedRecord(candidates);
}

/**
 * Determine which single player occupied a GOALKEEPER-role position at a
 * specific instant (gameId, gameSeconds), via time-window join against
 * PlayTimeRecord. Filters to gameId itself (does its OWN gameId filtering,
 * unlike getCurrentGoalkeeperId, whose precondition requires pre-scoped
 * records) + GOALKEEPER-role positionId + a covering interval
 * (startGameSeconds <= gameSeconds <= endGameSeconds, open-ended records
 * treated as covering to +Infinity), then delegates tie-break to
 * pickAttributedRecord.
 *
 * Unlike sibling getCurrentGoalkeeperId, this function does NOT null out on
 * multi-candidate ambiguity -- it always picks a candidate when any covers
 * the instant. Reason: normalizer-stretched unclosed records (see
 * normalizeCompletedGamesRecords) can legitimately overlap the real current
 * keeper's record at a boundary instant, and "latest start wins" resolves
 * that correctly, whereas returning null on any overlap would make every
 * keeper-handover-boundary-second goal/save unattributable by construction.
 *
 * This is explicitly NOT a Lambda-parity-tested twin (no amplify/functions/
 * shared counterpart) -- it's report-only, coach-side-only logic; nothing
 * on the guest-auth path needs it.
 */
export function getGoalkeeperIdAtTime(
  playTimeRecords: PlayTimeRecord[],
  positions: PositionRoleLookup[],
  gameId: string,
  gameSeconds: number
): string | null {
  const goalkeeperPositionIds = new Set(
    positions.filter(p => p.role === 'GOALKEEPER').map(p => p.id)
  );
  if (goalkeeperPositionIds.size === 0) return null;

  const candidates = playTimeRecords.filter(r => {
    if (r.gameId !== gameId || r.positionId == null || !goalkeeperPositionIds.has(r.positionId)) {
      return false;
    }
    const end = r.endGameSeconds ?? Number.POSITIVE_INFINITY;
    return r.startGameSeconds <= gameSeconds && gameSeconds <= end;
  });

  const picked = pickAttributedRecord(candidates);
  return picked ? picked.playerId : null;
}

/**
 * Map of playerId -> count of opponent goals (scoredByUs === false)
 * attributed to that player via getGoalkeeperIdAtTime. Goals with a null
 * gameSeconds, or that resolve to no covering GOALKEEPER-role record, are
 * silently omitted (not counted against anyone) -- same "omit, don't guess"
 * convention as calculateGoalsByPosition in gameCalculations.ts.
 */
export function calculateGoalsAgainst(
  goals: Array<Pick<Goal, 'scoredByUs' | 'gameId' | 'gameSeconds'>>,
  playTimeRecords: PlayTimeRecord[],
  positions: PositionRoleLookup[]
): Map<string, number> {
  const result = new Map<string, number>();
  for (const goal of goals) {
    if (goal.scoredByUs !== false || goal.gameSeconds == null) continue;
    const keeperId = getGoalkeeperIdAtTime(playTimeRecords, positions, goal.gameId, goal.gameSeconds);
    if (keeperId == null) continue;
    result.set(keeperId, (result.get(keeperId) ?? 0) + 1);
  }
  return result;
}

/**
 * Multi-game wrapper around the existing single-game normalizeCompletedRecords:
 * groups records by gameId and normalizes each completed game's group against
 * its own end time; any game not present in completedGameEndSeconds (still
 * scheduled/in-progress/halftime, or simply unknown) passes through untouched.
 * Does not mutate the input array; returns a new array in no particular order
 * (callers that need original ordering must re-sort).
 */
export function normalizeCompletedGamesRecords(
  records: PlayTimeRecord[],
  completedGameEndSeconds: Map<string, number>
): PlayTimeRecord[] {
  const byGame = new Map<string, PlayTimeRecord[]>();
  for (const r of records) {
    const group = byGame.get(r.gameId);
    if (group) group.push(r); else byGame.set(r.gameId, [r]);
  }
  const result: PlayTimeRecord[] = [];
  for (const [gameId, group] of byGame) {
    const endSeconds = completedGameEndSeconds.get(gameId);
    result.push(...(endSeconds != null ? normalizeCompletedRecords(group, endSeconds) : group));
  }
  return result;
}

/**
 * True if this player has logged any play time at a GOALKEEPER-role
 * FormationPosition, anywhere in the given (already team-scoped) records.
 * Used to decide Goalkeeper-tab row inclusion and the player-detail keeper
 * breakout card -- a player with zero GOALKEEPER-role play time this season
 * gets neither, regardless of any stray Save.playerId pointing at them.
 */
export function hasGoalkeeperPlayTime(
  playerId: string,
  playTimeRecords: PlayTimeRecord[],
  positions: PositionRoleLookup[]
): boolean {
  const goalkeeperPositionIds = new Set(
    positions.filter(p => p.role === 'GOALKEEPER').map(p => p.id)
  );
  if (goalkeeperPositionIds.size === 0) return false;
  return playTimeRecords.some(
    r => r.playerId === playerId && r.positionId != null && goalkeeperPositionIds.has(r.positionId)
  );
}

function resolvePositionName(
  record: PlayTimeRecord | null,
  positions: Map<string, { positionName: string }>
): string | null {
  if (!record?.positionId) {
    return null;
  }

  const position = positions.get(record.positionId);
  return position ? position.positionName : null;
}

/**
 * Calculate goals and assists attributed to field positions at the team level.
 *
 * Only goals where `scoredByUs === true` are counted.
 * Scorer and assister positions are resolved independently using the active
 * PlayTimeRecord at `goal.gameSeconds`. Records with null/undefined
 * `endGameSeconds` are treated as open-ended active intervals.
 *
 * If multiple records match the same player/game/second, the record with the
 * greatest `startGameSeconds` is chosen (deterministic overlap rule).
 *
 * Events with no matching PlayTimeRecord or an unmapped `positionId` are
 * silently omitted — no "Unknown" row is produced for this table.
 *
 * Rows are sorted by goals descending, then assists descending.
 *
 * @param goalEvents      - Goal records (all games / team-scoped)
 * @param playTimeRecords - All relevant PlayTimeRecords (team-scoped)
 * @param positions       - Map of positionId → { positionName }
 * @returns Sorted array of PositionGoalAssistRow
 */
export function calculateTeamGoalsAssistsByPosition(
  goalEvents: Array<{
    scoredByUs?: boolean | null;
    scorerId?: string | null;
    assistId?: string | null;
    gameSeconds?: number | null;
    gameId: string;
  }>,
  playTimeRecords: PlayTimeRecord[],
  positions: Map<string, { positionName: string }>
): PositionGoalAssistRow[] {
  // Only count goals scored by our team.
  const ourGoals = goalEvents.filter(g => g.scoredByUs === true);

  // Accumulator: positionName → { goals, assists }
  const rowMap = new Map<string, { goals: number; assists: number }>();

  for (const goal of ourGoals) {
    // Goals with no gameSeconds cannot be attributed to a position.
    if (goal.gameSeconds == null) continue;

    // Attribute the scorer.
    if (goal.scorerId) {
      const record = getAttributedPlayTimeRecord(
        playTimeRecords,
        goal.scorerId,
        goal.gameId,
        goal.gameSeconds
      );
      const posName = resolvePositionName(record, positions);
      if (posName !== null) {
        const row = rowMap.get(posName) ?? { goals: 0, assists: 0 };
        rowMap.set(posName, { goals: row.goals + 1, assists: row.assists });
      }
    }

    // Attribute the assister independently.
    if (goal.assistId) {
      const record = getAttributedPlayTimeRecord(
        playTimeRecords,
        goal.assistId,
        goal.gameId,
        goal.gameSeconds
      );
      const posName = resolvePositionName(record, positions);
      if (posName !== null) {
        const row = rowMap.get(posName) ?? { goals: 0, assists: 0 };
        rowMap.set(posName, { goals: row.goals, assists: row.assists + 1 });
      }
    }
  }

  // Sort by goals descending, then assists descending.
  return Array.from(rowMap.entries())
    .sort(([, dataA], [, dataB]) => {
      if (dataB.goals !== dataA.goals) return dataB.goals - dataA.goals;
      return dataB.assists - dataA.assists;
    })
    .map(([position, data]) => ({ position, goals: data.goals, assists: data.assists }));
}

/**
 * Attribute goals and assists to field positions using play-time intervals.
 *
 * For each goal / assist event the player was involved in, the function
 * finds the play-time record whose interval [startGameSeconds, endGameSeconds]
 * covers the event's gameSeconds and maps it to the recorded position name.
 * Events whose game-second falls outside any known interval (or whose
 * gameSeconds is null) are attributed to the sentinel "Unknown position".
 *
 * All positions that appear in the player's play-time records are included
 * in the result (with 0 goals / 0 assists where applicable) so the caller
 * always sees a stable, complete table.
 *
 * Rows are sorted by:
 *  1. sortOrder ascending (nulls after known orders)
 *  2. positionName ascending
 *  3. "Unknown position" always last
 *
 * @param playerId      - The player's ID
 * @param playTimeRecords - Normalized records (all endGameSeconds defined)
 * @param goalEvents    - Goal records to attribute
 * @param positions     - Map of positionId → { positionName, sortOrder }
 * @returns Sorted array of PositionGoalAssistRow
 */
export function calculateGoalsAssistsByPosition(
  playerId: string,
  playTimeRecords: PlayTimeRecord[],
  goalEvents: Array<{
    scorerId?: string | null;
    assistId?: string | null;
    gameSeconds?: number | null;
    gameId: string;
  }>,
  positions: Map<string, { positionName: string; sortOrder?: number | null }>
): PositionGoalAssistRow[] {
  const playerRecords = playTimeRecords.filter(r => r.playerId === playerId);

  // Accumulator: positionName → { goals, assists, sortOrder }
  const rowMap = new Map<string, { goals: number; assists: number; sortOrder: number | null }>();

  // Seed all positions from the player's play-time records so every
  // played position appears in the result even with 0 goals / 0 assists.
  playerRecords.forEach(r => {
    const pos = r.positionId ? positions.get(r.positionId) : null;
    const posName = pos?.positionName ?? 'Unknown position';
    if (!rowMap.has(posName)) {
      rowMap.set(posName, {
        goals: 0,
        assists: 0,
        sortOrder: pos?.sortOrder ?? null,
      });
    }
  });

  // Find the position name for a given (gameId, gameSeconds) pair.
  const findPosition = (gameId: string, gameSeconds: number | null | undefined): string => {
    if (gameSeconds == null) return 'Unknown position';
    const record = getAttributedPlayTimeRecord(playerRecords, playerId, gameId, gameSeconds);
    if (!record) return 'Unknown position';
    const pos = record.positionId ? positions.get(record.positionId) : null;
    return pos?.positionName ?? 'Unknown position';
  };

  // Attribute goals and assists.
  goalEvents.forEach(g => {
    if (g.scorerId === playerId) {
      const posName = findPosition(g.gameId, g.gameSeconds);
      const row = rowMap.get(posName) ?? { goals: 0, assists: 0, sortOrder: null };
      rowMap.set(posName, { ...row, goals: row.goals + 1 });
    }
    if (g.assistId === playerId) {
      const posName = findPosition(g.gameId, g.gameSeconds);
      const row = rowMap.get(posName) ?? { goals: 0, assists: 0, sortOrder: null };
      rowMap.set(posName, { ...row, assists: row.assists + 1 });
    }
  });

  // Sort and flatten.
  return Array.from(rowMap.entries())
    .sort(([nameA, dataA], [nameB, dataB]) => {
      const isUnknownA = nameA === 'Unknown position';
      const isUnknownB = nameB === 'Unknown position';
      if (isUnknownA && !isUnknownB) return 1;
      if (!isUnknownA && isUnknownB) return -1;
      const orderA = dataA.sortOrder != null ? dataA.sortOrder : Number.MAX_SAFE_INTEGER;
      const orderB = dataB.sortOrder != null ? dataB.sortOrder : Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return nameA.localeCompare(nameB);
    })
    .map(([position, data]) => ({ position, goals: data.goals, assists: data.assists }));
}

/** Minimum distinct games a player must have logged play time at a given
 * FormationPosition before that position counts as "learned" for them.
 * Named/exported so product can tune it without hunting for a magic number;
 * 2 was chosen because a single game is indistinguishable from "coach just
 * tried them there once" — the whole point of this feature is to reinforce
 * an established habit, not a one-off experiment. */
export const MIN_LEARNED_POSITION_GAMES = 2;

/** Maximum number of learned positions returned per player, after the
 * minimum-sample filter. Without a cap, a true utility player who has
 * logged qualifying minutes at four or five positions would surface as
 * "preferred" everywhere at once, which dilutes the whole point of the hint
 * (reinforcing a player's *main* habit, not listing everywhere they've ever
 * played). 2 mirrors MIN_LEARNED_POSITION_GAMES's own reasoning: a short,
 * confident list is more useful than an exhaustive one. */
export const MAX_LEARNED_POSITIONS = 2;

/** Half-life, in games-ago rank (not calendar days), used to decay older
 * games' influence on the learned-position score. Games-ago rather than
 * calendar-day decay is deliberate: game cadence varies wildly (weekly in
 * season, months during a break), and a calendar-day half-life would make a
 * team's very first recent game after an off-season count for almost
 * nothing, which is exactly backwards for "what does this player usually
 * play." Ranking by gameDate descending and decaying by that rank keeps the
 * signal tied to "how many games has it been," which matches how coaches
 * actually think about a player's recent habit. */
export const LEARNED_POSITION_HALF_LIFE_GAMES = 7;

/** Floor applied to the decay multiplier so a player's very old games still
 * count a little rather than rounding to exactly zero -- e.g. a player with
 * heavy early-season minutes at RB who hasn't played there in the last ~15
 * games should still show some residual signal rather than exactly zero.
 * Teams are scoped to one season (a new team is created each season, so
 * there is no cross-season history to decay against), so with a 7-game
 * half-life this floor is effectively inert for most within-season spans --
 * most players' games-ago rank within a single season won't get far enough
 * out for the floor to matter. That's fine and expected: the floor exists
 * for the long tail, not as the main lever. */
const LEARNED_POSITION_DECAY_FLOOR = 0.05;

export interface LearnedPositionScore {
  positionId: string;
  score: number;
}

/**
 * Derive each player's learned FormationPosition ranking from PlayTimeRecord
 * history already provided by the caller, weighted by (minutes played) *
 * (recency decay).
 *
 * Scope is entirely caller-controlled: this function ranks exactly the
 * `games` it is given and nothing else. The caller is responsible for
 * passing only completed games (and for excluding the currently in-progress
 * game) -- see GameManagement.tsx's wiring (Item 12) for where that
 * filtering happens. There is no `asOfDate`/date-boundary parameter here;
 * "what's in scope" is entirely defined by which games the caller includes.
 *
 * Normalization is also the caller's responsibility: `records` must already
 * be run through the existing `normalizeCompletedGamesRecords(records,
 * completedGameEndSecondsMap)` helper (the same one `SeasonReport.tsx`
 * already uses) before being passed in here, so a PlayTimeRecord that was
 * still open at game-end (e.g. a keeper who played the full match without
 * an explicit substitution-out record) is converted to a closed record with
 * the game's actual end time first. This function itself never special-cases
 * "this record happens to still be open" -- a record that is still open
 * after normalization (which, given completed-games-only input, should only
 * happen for a genuinely live/in-progress game's record slipping through) is
 * simply skipped, same as today.
 *
 * Dual-id tolerance: PlayTimeRecord.positionId is schema-typed as
 * belongsTo('FieldPosition', ...) but every current-era write path actually
 * stores FormationPosition ids there (see getCurrentGoalkeeperId's comment
 * block above, and formationUtils.ts). `formationPositionIds` is the
 * caller's current team's FormationPosition id set; any record whose
 * positionId isn't in that set is silently skipped rather than crashing --
 * this is what lets old teams' stale FieldPosition ids (and, deliberately,
 * last season's now-defunct FormationPosition ids after a formation change)
 * fall out of the ranking instead of polluting it. This is also the
 * mechanism by which a formation change (e.g. 7v7 -> 9v9 next season) cold-
 * starts learned positions: old positionIds simply never match the new set.
 * This is an accepted tradeoff (teams are scoped to one season), not a bug
 * -- do not add cross-formation/role-level fallback to work around it.
 *
 * Recency: games are ranked by gameDate descending (most recent = rank 0);
 * a null gameDate sorts as oldest (same convention used elsewhere in this
 * file), with ties broken by `id` for determinism. Each record's weight is
 * multiplied by
 * max(LEARNED_POSITION_DECAY_FLOOR, 0.5 ^ (rank / LEARNED_POSITION_HALF_LIFE_GAMES)).
 * A record whose gameId isn't found among the passed-in `games` is skipped
 * (can't rank it).
 *
 * Minutes: (endGameSeconds - startGameSeconds) / 60, computed only after the
 * caller's normalization step above has resolved any open records.
 *
 * Minimum-sample threshold: a (player, position) pair only appears in the
 * returned ranking once it has play time from at least
 * MIN_LEARNED_POSITION_GAMES distinct games at that position (counted
 * before any decay weighting is applied -- decay affects score/ordering,
 * not whether the sample qualifies at all).
 *
 * Top-N cap: after the minimum-sample filter, each player's array is
 * truncated to the top MAX_LEARNED_POSITIONS entries by score (see constant
 * doc above) -- a player's returned array is never longer than that.
 *
 * Deliberately NOT implemented: nothing here ever prefers a position
 * because a player hasn't played it recently, or penalizes a position
 * because the player HAS played it recently elsewhere -- there is no
 * variety-seeking signal anywhere in this function. Each position's score
 * depends only on that position's own records; recency decay never causes
 * one position's score to move because of a different position's records.
 * Recency only ever increases confidence in what a player already does
 * most; it never redirects them toward something else. See the dedicated
 * guard test in playTimeCalculations.test.ts, which pins exact numeric
 * output rather than a comparative assertion.
 *
 * @returns Map of playerId -> array of {positionId, score}, sorted score
 * descending, length at most MAX_LEARNED_POSITIONS. Players with no
 * qualifying history get no entry (cold start; callers must handle an
 * absent key, not assume an empty array).
 */
export function getLearnedPositions(
  records: PlayTimeRecord[],
  games: Array<Pick<Game, 'id' | 'gameDate'>>,
  formationPositionIds: Set<string>,
): Map<string, LearnedPositionScore[]> {
  // Rank games by gameDate descending (null sorts oldest); ties broken by id
  // for determinism. Build gameId -> decayMultiplier once, up front.
  const sortedGames = [...games].sort((a, b) => {
    const aTime = a.gameDate ? new Date(a.gameDate).getTime() : -Infinity;
    const bTime = b.gameDate ? new Date(b.gameDate).getTime() : -Infinity;
    if (aTime !== bTime) return bTime - aTime;
    return a.id.localeCompare(b.id);
  });

  const decayByGameId = new Map<string, number>();
  sortedGames.forEach((game, rank) => {
    const decay = Math.max(
      LEARNED_POSITION_DECAY_FLOOR,
      Math.pow(0.5, rank / LEARNED_POSITION_HALF_LIFE_GAMES)
    );
    decayByGameId.set(game.id, decay);
  });

  // Accumulate per (playerId, positionId): distinct-game set (for the
  // minimum-sample threshold) and decayed score sum.
  interface Accumulator {
    gameIds: Set<string>;
    scoreSum: number;
  }
  const accumulators = new Map<string, Accumulator>();
  const keyFor = (playerId: string, positionId: string) => `${playerId}\u0000${positionId}`;

  for (const record of records) {
    if (record.positionId == null || !formationPositionIds.has(record.positionId)) continue;
    if (record.endGameSeconds == null) continue;
    const decay = decayByGameId.get(record.gameId);
    if (decay === undefined) continue;

    const minutes = (record.endGameSeconds - record.startGameSeconds) / 60;
    const key = keyFor(record.playerId, record.positionId);
    let acc = accumulators.get(key);
    if (!acc) {
      acc = { gameIds: new Set(), scoreSum: 0 };
      accumulators.set(key, acc);
    }
    acc.gameIds.add(record.gameId);
    acc.scoreSum += minutes * decay;
  }

  // Drop pairs below the minimum-sample threshold, then group by player.
  const byPlayer = new Map<string, LearnedPositionScore[]>();
  for (const [key, acc] of accumulators) {
    if (acc.gameIds.size < MIN_LEARNED_POSITION_GAMES) continue;
    const sep = key.indexOf('\u0000');
    const playerId = key.slice(0, sep);
    const positionId = key.slice(sep + 1);
    const list = byPlayer.get(playerId) ?? [];
    list.push({ positionId, score: acc.scoreSum });
    byPlayer.set(playerId, list);
  }

  // Sort each player's list by score descending (tie-break by positionId),
  // truncate to MAX_LEARNED_POSITIONS.
  const result = new Map<string, LearnedPositionScore[]>();
  for (const [playerId, list] of byPlayer) {
    list.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score;
      return a.positionId.localeCompare(b.positionId);
    });
    result.set(playerId, list.slice(0, MAX_LEARNED_POSITIONS));
  }

  return result;
}

/**
 * The single source of truth for "which FormationPosition ids should this
 * player be treated as preferring" -- every current and future UI/algorithm
 * call site should call this instead of reading TeamRoster.preferredPositions
 * directly. Hand-set preference always wins, verbatim, when present: if
 * `preferredPositions` is a non-empty string, it is parsed with
 * `.split(',').map(s => s.trim()).filter(Boolean)` -- NOT filtered against
 * the current FormationPosition id set -- and the resulting tokens are
 * returned unmodified; `learnedPositionIds` is not consulted at all (not
 * even as a tie-break). Returning hand-set tokens verbatim (including
 * legacy name/abbreviation tokens, not just current-era FormationPosition
 * ids) is required so existing callers that match hand-set preferences
 * against a position's id, name, OR abbreviation (e.g.
 * SubstitutionPanel.tsx) keep matching exactly as they do today -- filtering
 * against the FormationPosition id set here would silently break that.
 *
 * Only when a player has NO hand-set preference does this fall back to
 * `learnedPositionIds` (already resolved to a plain string[] by the caller,
 * in score-descending order, capped at MAX_LEARNED_POSITIONS -- see
 * getLearnedPositions). Returns an empty array for a player with neither.
 */
export function getEffectivePreferredPositions(
  preferredPositions: string | null | undefined,
  learnedPositionIds: string[] | undefined,
): { positionIds: string[]; source: 'hand-set' | 'learned' | 'none' } {
  if (preferredPositions) {
    const tokens = preferredPositions.split(',').map(s => s.trim()).filter(Boolean);
    if (tokens.length > 0) {
      return { positionIds: tokens, source: 'hand-set' };
    }
  }

  if (learnedPositionIds && learnedPositionIds.length > 0) {
    return { positionIds: learnedPositionIds, source: 'learned' };
  }

  return { positionIds: [], source: 'none' };
}

export interface GoalsByPositionRow {
  positionId: string;
  positionName: string;
  goals: number;
  assists: number;
}

/**
 * Calculate goals grouped by field position using play-time interval attribution.
 *
 * Attribution rules:
 * - Count only goals where scoredByUs is true.
 * - Goal must have scorerId and gameSeconds.
 * - Match the scorer's play-time records by game and interval.
 * - If multiple records match, select deterministically by:
 *   1) latest startGameSeconds
 *   2) earliest endGameSeconds (null treated as Infinity)
 *   3) lexicographic record id
 * - Omit goals when no matching interval, no positionId, or unmapped positionId.
 *
 * Output is sorted deterministically by:
 * - goals desc
 * - assists desc
 * - positionName asc
 * - positionId asc
 */
export function calculateGoalsByPosition(
  goals: Goal[],
  playTimeRecords: PlayTimeRecord[],
  positions: Map<string, { positionName: string }>
): GoalsByPositionRow[] {
  const goalsByPosition = new Map<string, GoalsByPositionRow>();

  const attributeStatToPosition = (
    goal: Goal,
    playerId: string | null | undefined,
    statKey: 'goals' | 'assists'
  ) => {
    if (!playerId) {
      return;
    }

    const attributedRecord = getAttributedPlayTimeRecord(
      playTimeRecords,
      playerId,
      goal.gameId,
      goal.gameSeconds!
    );

    if (!attributedRecord?.positionId) {
      return;
    }

    const position = positions.get(attributedRecord.positionId);
    if (!position) {
      return;
    }

    const existing = goalsByPosition.get(attributedRecord.positionId);
    if (existing) {
      existing[statKey] += 1;
      return;
    }

    goalsByPosition.set(attributedRecord.positionId, {
      positionId: attributedRecord.positionId,
      positionName: position.positionName,
      goals: statKey === 'goals' ? 1 : 0,
      assists: statKey === 'assists' ? 1 : 0,
    });
  };

  goals.forEach(goal => {
    if (!goal.scoredByUs || !goal.scorerId || goal.gameSeconds === null || goal.gameSeconds === undefined) {
      return;
    }

    attributeStatToPosition(goal, goal.scorerId, 'goals');
    attributeStatToPosition(goal, goal.assistId, 'assists');
  });

  return Array.from(goalsByPosition.values()).sort((a, b) => {
    if (a.goals !== b.goals) {
      return b.goals - a.goals;
    }
    if (a.assists !== b.assists) {
      return b.assists - a.assists;
    }
    const byName = a.positionName.localeCompare(b.positionName);
    if (byName !== 0) {
      return byName;
    }
    return a.positionId.localeCompare(b.positionId);
  });
}
