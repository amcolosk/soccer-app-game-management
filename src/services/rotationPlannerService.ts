import { generateClient } from "aws-amplify/data";
import type { Schema } from "../../amplify/data/resource";
import { GAME_CONFIG } from "../constants/gameConfig";
import type { GamePlan, PlannedRotation, PlannedSubstitution } from "../types/schema";
import { isPlayerInjured } from "../utils/availabilityUtils";
import { getEffectivePreferredPositions } from "../utils/playTimeCalculations";
import { listAll } from "../utils/listAll";

export type { PlannedSubstitution } from "../types/schema";

const client = generateClient<Schema>();

export interface SimpleRoster {
  id: string;
  playerId: string;
  playerNumber?: number;
  preferredPositions?: string;
  /** Learned-position fallback ids (already resolved + capped by the
   * caller via getLearnedPositions/effectivePlayers), used only when this
   * player has no hand-set preferredPositions. Optional -- omitting it
   * reproduces today's hand-set-only behavior exactly, no special-casing
   * needed. */
  learnedPositionIds?: string[];
  availableFromMinute?: number;   // null/undefined = available from game start (0)
  availableUntilMinute?: number;  // null/undefined = available until game end
}

interface RotationOptions {
  rotationIntervalMinutes: number;
  halfLengthMinutes: number;
  positions?: Array<{ id: string; abbreviation?: string | null; role?: string | null }>;
  playerAvailabilities?: Array<{ playerId: string; status: string | null }>;
  initialPlayTimeMinutes?: Map<string, number>; // accumulated play time in minutes per playerId
}

export interface RotationResult {
  rotations: Array<{ substitutions: PlannedSubstitution[] }>;
  warnings: string[];
}

type PositionGroup = 'GOALKEEPER' | 'STRIKER' | 'MIDFIELDER' | 'DEFENDER' | 'UNKNOWN';

function positionGroupFromRole(role?: string | null): PositionGroup {
  switch (role) {
    case 'GOALKEEPER': return 'GOALKEEPER';
    case 'FORWARD': return 'STRIKER';
    case 'MIDFIELDER': return 'MIDFIELDER';
    case 'DEFENDER': return 'DEFENDER';
    default: return 'UNKNOWN';
  }
}

const MAX_CONTINUOUS_ROTATIONS: Record<PositionGroup, number> = {
  GOALKEEPER: Infinity,
  STRIKER: 1,
  MIDFIELDER: 2,
  DEFENDER: 2,
  UNKNOWN: 2,
};

interface PlayerPlayTime {
  playerId: string;
  totalMinutes: number;
  rotations: Array<{ rotationNumber: number; gameMinute: number; onField: boolean; positionId?: string }>;
}

/**
 * Calculate the game minute for a rotation
 * @param rotationNumber - The rotation number (1-indexed)
 * @param rotationsPerHalf - Number of rotations per half
 * @param rotationIntervalMinutes - Minutes between rotations
 * @param halfLengthMinutes - Length of each half in minutes
 * @returns The game minute when this rotation should occur
 */
export function calculateRotationMinute(
  rotationNumber: number,
  rotationsPerHalf: number,
  rotationIntervalMinutes: number,
  halfLengthMinutes: number
): number {
  const half = rotationNumber <= rotationsPerHalf ? 1 : 2;
  
  if (half === 1) {
    // First half: rotation 1 at 10 min, rotation 2 at 20 min, etc.
    return rotationNumber * rotationIntervalMinutes;
  } else {
    // Second half: add half length to the rotation time within second half
    const rotationInSecondHalf = rotationNumber - rotationsPerHalf;
    return halfLengthMinutes + (rotationInSecondHalf * rotationIntervalMinutes);
  }
}

export function calculateFairRotations(
  availablePlayers: SimpleRoster[],
  startingLineup: Array<{ playerId: string; positionId: string }>,
  totalRotations: number,
  rotationsPerHalf: number,
  maxPlayersOnField: number,
  /** Position ID of the goalkeeper slot — never auto-subbed in regular rotations */
  goaliePositionId?: string,
  /** If the coach has already set a halftime lineup, keep it and plan second-half rotations from it */
  halftimeLineup?: Array<{ playerId: string; positionId: string }>,
  options?: RotationOptions
): RotationResult {
  const warnings: string[] = [];
  const rotationIntervalMinutes = options?.rotationIntervalMinutes ?? 5;
  const halfLengthMinutes = options?.halfLengthMinutes ?? 30;
  const totalGameMinutes = halfLengthMinutes * 2;
  const collectDuplicates = (values: string[]): string[] => {
    const counts = new Map<string, number>();
    values.forEach((value) => counts.set(value, (counts.get(value) ?? 0) + 1));
    return Array.from(counts.entries())
      .filter(([, count]) => count > 1)
      .map(([value]) => value);
  };

  const filteredAvailablePlayers = availablePlayers.filter(
    (player) => !isPlayerInjured(player.playerId, options?.playerAvailabilities),
  );

  if (filteredAvailablePlayers.length === 0) {
    warnings.push('No available players-all have been marked injured.');
    return { rotations: [], warnings };
  }

  // Build position group map from options
  const positionGroupMap = new Map<string, PositionGroup>();
  if (options?.positions) {
    for (const pos of options.positions) {
      positionGroupMap.set(pos.id, positionGroupFromRole(pos.role));
    }
  }

  const playerIds = filteredAvailablePlayers.map(p => p.playerId);
  const playerById = new Map<string, SimpleRoster>(filteredAvailablePlayers.map(p => [p.playerId, p]));

  // Build preferred positions lookup: playerId -> Set of positionIds.
  // Each player's set is the EFFECTIVE preference (hand-set wins verbatim;
  // learned data fills in only when hand-set is absent) via
  // getEffectivePreferredPositions -- this feeds ONLY the general outfield
  // `prefersPosition` scoring used by the backtracking search below.
  const preferredPositionsMap = new Map<string, Set<string>>();
  // Hand-set-only lookup, kept separate and NEVER fed by learned data --
  // goalkeeper locking/auto-fill decisions (isGkPreferred/isGkOnlyPlayer)
  // read this one directly. See design decision E4: goalkeeper assignment
  // is safety- and fairness-sensitive in a way outfield rotation slots are
  // not, so a learned GK habit must never auto-swap who plays keeper or
  // suppress the "no eligible goalies" warning.
  const handSetPositionsMap = new Map<string, Set<string>>();
  for (const player of filteredAvailablePlayers) {
    const { positionIds } = getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds);
    if (positionIds.length > 0) {
      preferredPositionsMap.set(player.playerId, new Set(positionIds));
    }
    if (player.preferredPositions) {
      const handSet = player.preferredPositions.split(',').map(s => s.trim()).filter(Boolean);
      if (handSet.length > 0) {
        handSetPositionsMap.set(player.playerId, new Set(handSet));
      }
    }
  }

  const prefersPosition = (playerId: string, positionId: string): boolean => {
    const prefs = preferredPositionsMap.get(playerId);
    return prefs ? prefs.has(positionId) : false;
  };

  // GK preference: player has goaliePositionId in their HAND-SET
  // preferredPositions. Never consults learned data (E4).
  const isGkPreferred = (playerId: string): boolean => {
    if (!goaliePositionId) return false;
    const prefs = handSetPositionsMap.get(playerId);
    return prefs ? prefs.has(goaliePositionId) : false;
  };

  // GK-only: player's SOLE hand-set preferred position is the GK slot (not
  // an outfield player listing GK as one of many). Never consults learned
  // data (E4) -- a player whose only signal is learned-GK history must
  // never be treated as GK-only.
  const isGkOnlyPlayer = (playerId: string): boolean => {
    if (!goaliePositionId) return false;
    const prefs = handSetPositionsMap.get(playerId);
    if (!prefs) return false;
    return prefs.size === 1 && prefs.has(goaliePositionId);
  };

  // Pre-loop validation
  const duplicateStartingPlayers = collectDuplicates(startingLineup.map((entry) => entry.playerId));
  if (duplicateStartingPlayers.length > 0) {
    warnings.push(
      `Starting lineup has duplicate player assignments: ${duplicateStartingPlayers.join(', ')}.`
    );
  }

  const duplicateStartingPositions = collectDuplicates(startingLineup.map((entry) => entry.positionId));
  if (duplicateStartingPositions.length > 0) {
    warnings.push(
      `Starting lineup has duplicate position assignments: ${duplicateStartingPositions.join(', ')}.`
    );
  }

  if (halftimeLineup && halftimeLineup.length > 0) {
    const duplicateHalftimePlayers = collectDuplicates(halftimeLineup.map((entry) => entry.playerId));
    if (duplicateHalftimePlayers.length > 0) {
      warnings.push(
        `Halftime lineup has duplicate player assignments: ${duplicateHalftimePlayers.join(', ')}.`
      );
    }

    const duplicateHalftimePositions = collectDuplicates(halftimeLineup.map((entry) => entry.positionId));
    if (duplicateHalftimePositions.length > 0) {
      warnings.push(
        `Halftime lineup has duplicate position assignments: ${duplicateHalftimePositions.join(', ')}.`
      );
    }
  }

  // TC-09: Check for GK-preferred players
  if (goaliePositionId) {
    const hasGoalieCandidates = filteredAvailablePlayers.some(p => isGkPreferred(p.playerId));
    if (!hasGoalieCandidates) {
      warnings.push('No eligible goalies available. Please assign a goalkeeper manually.');
    }
  }

  // TC-10: Short bench detection — skip fatigue and 50% rules
  const noSubsAvailable = filteredAvailablePlayers.length <= maxPlayersOnField;

  /**
   * Assign bench candidates to positions respecting GK lock and preferences.
   * When gkLocked=true, only GK-preferred players may fill the GK position.
   */
  const assignPlayersToPositions = (
    positionsToFill: string[],
    benchCandidates: Array<{ id: string; time: number }>,
    gkLocked = false
  ): Array<{ playerId: string; positionId: string }> => {
    const canFillPosition = (candidateId: string, posId: string): boolean => {
      if (gkLocked && posId === goaliePositionId && !isGkPreferred(candidateId)) return false;
      return true;
    };

    let bestAssignments: Array<{ playerId: string; positionId: string }> = [];
    let bestFilledCount = -1;
    let bestPreferredCount = -1;
    let bestPriorityScore = -1;
    const usedPlayers = new Set<string>();
    const currentAssignments: Array<{ playerId: string; positionId: string }> = [];

    const search = (
      positionIndex: number,
      filledCount: number,
      preferredCount: number,
      priorityScore: number,
    ) => {
      if (positionIndex >= positionsToFill.length) {
        const isBetter =
          filledCount > bestFilledCount ||
          (filledCount === bestFilledCount && preferredCount > bestPreferredCount) ||
          (filledCount === bestFilledCount && preferredCount === bestPreferredCount && priorityScore > bestPriorityScore);

        if (isBetter) {
          bestAssignments = [...currentAssignments];
          bestFilledCount = filledCount;
          bestPreferredCount = preferredCount;
          bestPriorityScore = priorityScore;
        }
        return;
      }

      const remainingPositions = positionsToFill.length - positionIndex;
      if (filledCount + remainingPositions < bestFilledCount) {
        return;
      }

      const positionId = positionsToFill[positionIndex];

      for (let candidateIndex = 0; candidateIndex < benchCandidates.length; candidateIndex++) {
        const candidate = benchCandidates[candidateIndex];
        if (usedPlayers.has(candidate.id)) continue;
        if (!canFillPosition(candidate.id, positionId)) continue;

        usedPlayers.add(candidate.id);
        currentAssignments.push({ playerId: candidate.id, positionId });
        search(
          positionIndex + 1,
          filledCount + 1,
          preferredCount + (prefersPosition(candidate.id, positionId) ? 1 : 0),
          priorityScore + (benchCandidates.length - candidateIndex),
        );
        currentAssignments.pop();
        usedPlayers.delete(candidate.id);
      }

      search(positionIndex + 1, filledCount, preferredCount, priorityScore);
    };

    search(0, 0, 0, 0);
    return bestAssignments;
  };

  const lineupSeed = rotationsPerHalf < 0 && halftimeLineup && halftimeLineup.length > 0
    ? halftimeLineup
    : startingLineup;

  // Track current field state
  const currentField = new Set(lineupSeed.map(s => s.playerId));
  const positionMap = new Map(lineupSeed.map(s => [s.playerId, s.positionId]));
  let lockedGoaliePlayerId = goaliePositionId
    ? lineupSeed.find((entry) => entry.positionId === goaliePositionId)?.playerId
    : undefined;

  // Play time tracking (minutes)
  const playTimeMinutes = new Map<string, number>();
  playerIds.forEach(id => {
    const accumulated = options?.initialPlayTimeMinutes?.get(id) ?? 0;
    playTimeMinutes.set(id, accumulated);
  });
  // NOTE: continuousRotations is not seeded from live game state.
  // Fatigue-based forced-off (MAX_CONTINUOUS_ROTATIONS) may be delayed by 1 rotation.
  // Rotations are reference-only; coaches may override.

  // Consecutive on-field intervals (reset to 0 when benched or at halftime)
  const continuousRotations = new Map<string, number>();
  playerIds.forEach(id => continuousRotations.set(id, 0));

  // Half field tracking
  const halfOnField = { first: new Set<string>(), second: new Set<string>() };

  const rotations: Array<{ substitutions: PlannedSubstitution[] }> = [];

  for (let rotNum = 1; rotNum <= totalRotations; rotNum++) {
    const isHalftime = rotNum === rotationsPerHalf + 1;
    const isFirstHalf = rotNum <= rotationsPerHalf;
    const isSecondHalf = rotNum > rotationsPerHalf + 1;
    const isLastFirstHalfRotation = rotNum === rotationsPerHalf;
    const isLastRotation = rotNum === totalRotations;
    const substitutions: PlannedSubstitution[] = [];

    // Step 1: Accumulate play time and update continuousRotations BEFORE computing subs
    currentField.forEach(id => {
      playTimeMinutes.set(id, (playTimeMinutes.get(id) ?? 0) + rotationIntervalMinutes);
      continuousRotations.set(id, (continuousRotations.get(id) ?? 0) + 1);
      if (isFirstHalf || isHalftime) halfOnField.first.add(id);
      if (isSecondHalf) halfOnField.second.add(id);
    });

    // Current game minute after this interval has elapsed
    const currentGameMinute = rotNum <= rotationsPerHalf + 1
      ? rotNum * rotationIntervalMinutes
      : halfLengthMinutes + (rotNum - rotationsPerHalf - 1) * rotationIntervalMinutes;

    const minutesRemaining = totalGameMinutes - currentGameMinute;

    // Helper: is a player eligible to be on field at this game minute?
    const isEligible = (id: string): boolean => {
      const p = playerById.get(id);
      if (!p) return false;
      const from = p.availableFromMinute ?? 0;
      const until = p.availableUntilMinute ?? totalGameMinutes;
      return currentGameMinute >= from && currentGameMinute < until;
    };

    if (isHalftime) {
      // --- Halftime handling ---
      if (halftimeLineup && halftimeLineup.length > 0) {
        // Coach-set lineup: diff and apply
        const currentPosToPlayer = new Map<string, string>();
        for (const [playerId, positionId] of positionMap.entries()) {
          if (currentField.has(playerId)) currentPosToPlayer.set(positionId, playerId);
        }

        const prevField = new Set(currentField);
        currentField.clear();

        for (const { positionId, playerId: newPlayerId } of halftimeLineup) {
          const currentPlayerId = currentPosToPlayer.get(positionId);
          if (currentPlayerId && currentPlayerId !== newPlayerId) {
            substitutions.push({ playerOutId: currentPlayerId, playerInId: newPlayerId, positionId });
          }
          currentField.add(newPlayerId);
          positionMap.set(newPlayerId, positionId);
        }

        if (goaliePositionId) {
          lockedGoaliePlayerId = halftimeLineup.find((entry) => entry.positionId === goaliePositionId)?.playerId;
        }

        for (const pid of prevField) {
          if (!currentField.has(pid)) positionMap.delete(pid);
        }
      } else {
        // Auto-compute halftime with GK lock
        const benchPlayers = playerIds.filter(id => !currentField.has(id));
        const eligibleBench = benchPlayers.filter(id => isEligible(id));
        const benchWithTime = eligibleBench
          .map(id => ({ id, time: playTimeMinutes.get(id) ?? 0 }))
          .sort((a, b) => a.time - b.time);

        // Only block the current GK from being swapped when they are a dedicated GK-only player
        // and there is no dedicated GK replacement on the bench. When the current GK is a
        // generalist (lists GK as one of many preferences), any GK-preferred bench player qualifies.
        const currentGkPlayerId = goaliePositionId
          ? lockedGoaliePlayerId ?? Array.from(currentField).find(id => positionMap.get(id) === goaliePositionId)
          : undefined;
        const currentGkIsDedicated = currentGkPlayerId ? isGkOnlyPlayer(currentGkPlayerId) : false;
        const gkBenchChecker = currentGkIsDedicated ? isGkOnlyPlayer : isGkPreferred;
        const hasGkBench = goaliePositionId ? benchWithTime.some(p => gkBenchChecker(p.id)) : false;

        // Fatigue-based forced-off at halftime.
        // Only applied for live-game regeneration (initialPlayTimeMinutes provided).
        // Pre-game planning uses pure play-time fairness at halftime, not fatigue limits.
        // Limit to 1 player per position group to avoid rotating all strikers out simultaneously.
        const halftimeForcedOff: string[] = [];
        if (options?.positions && options.initialPlayTimeMinutes && options.initialPlayTimeMinutes.size > 0) {
          const forcedOffByGroup = new Map<string, number>();
          for (const id of currentField) {
            if (goaliePositionId && positionMap.get(id) === goaliePositionId) continue;
            const pos = positionMap.get(id);
            if (!pos) continue;
            const group = positionGroupMap.get(pos) ?? 'UNKNOWN';
            const maxCont = MAX_CONTINUOUS_ROTATIONS[group as keyof typeof MAX_CONTINUOUS_ROTATIONS] ?? Infinity;
            if (!isFinite(maxCont)) continue;
            if ((continuousRotations.get(id) ?? 0) < maxCont) continue;
            const alreadyInGroup = forcedOffByGroup.get(group) ?? 0;
            if (alreadyInGroup >= 1) continue;
            halftimeForcedOff.push(id);
            forcedOffByGroup.set(group, alreadyInGroup + 1);
          }
        }

        // Also force off injured/removed players at halftime (in currentField but not in playerById)
        for (const id of currentField) {
          if (playerById.has(id)) continue;
          if (goaliePositionId && positionMap.get(id) === goaliePositionId) continue;
          if (!halftimeForcedOff.includes(id)) halftimeForcedOff.push(id);
        }

        const subsNeeded = Math.min(maxPlayersOnField, benchWithTime.length);
        const positionsToFill: string[] = [];
        const playersOut: string[] = [];

        // Forced-off players go first
        for (const id of halftimeForcedOff) {
          if (playersOut.length >= subsNeeded) break;
          playersOut.push(id);
          positionsToFill.push(positionMap.get(id)!);
        }

        // Fill remaining slots with most-time field players (excluding GK unless hasGkBench)
        const fieldWithTime = Array.from(currentField)
          .filter(id => !playersOut.includes(id))
          .map(pid => ({
            id: pid,
            time: playTimeMinutes.get(pid) ?? 0,
            isGk: goaliePositionId ? positionMap.get(pid) === goaliePositionId : false,
          }))
          .sort((a, b) => b.time - a.time);

        for (const fp of fieldWithTime) {
          if (playersOut.length >= subsNeeded) break;
          // GK can only be swapped if there's a dedicated GK bench candidate
          if (fp.isGk && !hasGkBench) continue;
          positionsToFill.push(positionMap.get(fp.id)!);
          playersOut.push(fp.id);
        }

        const assignments = assignPlayersToPositions(positionsToFill, benchWithTime, true);

        for (let i = 0; i < playersOut.length; i++) {
          const playerOut = playersOut[i];
          const position = positionMap.get(playerOut)!;
          const assignment = assignments.find(a => a.positionId === position);
          if (!assignment) continue;

          substitutions.push({ playerOutId: playerOut, playerInId: assignment.playerId, positionId: position });
          currentField.delete(playerOut);
          currentField.add(assignment.playerId);
          positionMap.set(assignment.playerId, position);
          positionMap.delete(playerOut);
        }
      }

      // Reset continuousRotations at halftime
      playerIds.forEach(id => continuousRotations.set(id, 0));

    } else {
      // --- Regular rotation ---
      const benchPlayers = playerIds.filter(id => !currentField.has(id));

      if (!noSubsAvailable && benchPlayers.length > 0) {
        const eligibleBench = benchPlayers.filter(id => isEligible(id));

        // Forced-off: availability window closed
        const forcedOff: string[] = [];
        for (const id of currentField) {
          const p = playerById.get(id);
          const until = p?.availableUntilMinute;
          if (until !== undefined && until !== null && currentGameMinute >= until) {
            // GK cannot be forced off mid-game (Rule 1.4)
            if (goaliePositionId && positionMap.get(id) === goaliePositionId) continue;
            forcedOff.push(id);
          }
        }

        // Force off players removed from the active roster (e.g., injured mid-game).
        // These players are in currentField but not in playerById (filtered out as unavailable).
        for (const id of currentField) {
          if (playerById.has(id)) continue;
          if (goaliePositionId && positionMap.get(id) === goaliePositionId) continue;
          if (!forcedOff.includes(id)) forcedOff.push(id);
        }

        // Fatigue-based forced-off (only when position data available)
        if (options?.positions) {
          for (const id of currentField) {
            if (forcedOff.includes(id)) continue;
            if (goaliePositionId && positionMap.get(id) === goaliePositionId) continue;
            const pos = positionMap.get(id);
            if (!pos) continue;
            const group = positionGroupMap.get(pos) ?? 'UNKNOWN';
            const maxCont = MAX_CONTINUOUS_ROTATIONS[group];
            if (isFinite(maxCont) && (continuousRotations.get(id) ?? 0) >= maxCont) {
              // Don't force off due to fatigue if the player needs the remaining game time to
              // reach their 50% play-time threshold (same condition as the bench mustOn rule).
              // Without this guard a STRIKER rotated off at the last interval may finish below 50%.
              const played = playTimeMinutes.get(id) ?? 0;
              const p = playerById.get(id);
              if (!p) continue; // removed from roster (already in forcedOff above)
              const availTime = (p.availableUntilMinute ?? totalGameMinutes) - (p.availableFromMinute ?? 0);
              const threshold = availTime * 0.5;
              if (played + minutesRemaining <= threshold) continue;
              forcedOff.push(id);
            }
          }
        }

        // Must-on: 50% risk bench players (Rules 1.3, 2.2)
        const mustOn: string[] = [];
        for (const id of eligibleBench) {
          const p = playerById.get(id)!;
          const availTime = (p.availableUntilMinute ?? totalGameMinutes) - (p.availableFromMinute ?? 0);
          const threshold = availTime * 0.5;
          const played = playTimeMinutes.get(id) ?? 0;

          // Standard: player cannot reach 50% even with all remaining time.
          const isAtRisk = played + minutesRemaining <= threshold;

          // Proactive (one-rotation look-ahead): if this player is skipped this rotation
          // AND the next rotation is also a regular rotation (not halftime, not last), they
          // will arrive at the next rotation already unable to meet the threshold.
          // Guard: halftime immediately follows (isLastFirstHalfRotation) → halftime
          // guarantees all bench players come on, so proactive mustOn is not needed there.
          const isProactive =
            !isLastRotation &&
            !isLastFirstHalfRotation &&
            played + minutesRemaining - rotationIntervalMinutes <= threshold;

          if (isAtRisk || isProactive) {
            mustOn.push(id);
          }
        }

        // Per-half coverage: last rotation of each half — prioritize players not yet on field
        const notYetInHalf: string[] = [];
        if (isLastFirstHalfRotation || (isLastRotation && isSecondHalf)) {
          const halfSet = isLastFirstHalfRotation ? halfOnField.first : halfOnField.second;
          for (const id of eligibleBench) {
            if (!halfSet.has(id) && !mustOn.includes(id)) notYetInHalf.push(id);
          }
        }

        // Build prioritized bench list
        const priorityBench = [...mustOn, ...notYetInHalf].filter((id, i, a) => a.indexOf(id) === i);
        const normalBench = eligibleBench.filter(id => !priorityBench.includes(id));

        const sortedBench = [
          ...priorityBench.map(id => ({ id, time: playTimeMinutes.get(id) ?? 0 })).sort((a, b) => a.time - b.time),
          ...normalBench.map(id => ({ id, time: playTimeMinutes.get(id) ?? 0 })).sort((a, b) => a.time - b.time),
        ];

        // How many subs?
        const nonGkField = Array.from(currentField).filter(
          id =>
            (!goaliePositionId || positionMap.get(id) !== goaliePositionId) &&
            (!goaliePositionId || !lockedGoaliePlayerId || id !== lockedGoaliePlayerId)
        );
        const baseSubsNeeded = Math.min(
          Math.ceil(maxPlayersOnField / GAME_CONFIG.ROTATION_CALCULATION.MIN_PLAYERS_PER_GROUP),
          eligibleBench.length,
          nonGkField.length
        );
        const totalSubsNeeded = Math.min(
          Math.max(forcedOff.length, Math.max(mustOn.length, baseSubsNeeded)),
          eligibleBench.length,
          nonGkField.length, // defensive: never request more off-subs than available field players
        );

        if (totalSubsNeeded > 0) {
          // Players going out: forcedOff first, then most-time non-GK
          const additionalNeeded = Math.max(0, totalSubsNeeded - forcedOff.length);
          const candidatesForOut = nonGkField
            .filter(id => !forcedOff.includes(id))
            .map(id => ({ id, time: playTimeMinutes.get(id) ?? 0 }))
            .sort((a, b) => b.time - a.time);

          const allPlayersOut = [...forcedOff, ...candidatesForOut.slice(0, additionalNeeded).map(p => p.id)];
          const positionsToFill = allPlayersOut
            .map(id => positionMap.get(id))
            .filter((pos): pos is string => pos !== undefined);

          if (positionsToFill.length > 0 && sortedBench.length > 0) {
            const assignments = assignPlayersToPositions(positionsToFill, sortedBench, false);

            for (const playerOutId of allPlayersOut) {
              const position = positionMap.get(playerOutId);
              if (!position) continue;
              const assignment = assignments.find(a => a.positionId === position);
              if (!assignment) continue;

              substitutions.push({ playerOutId, playerInId: assignment.playerId, positionId: position });
              currentField.delete(playerOutId);
              currentField.add(assignment.playerId);
              positionMap.set(assignment.playerId, position);
              positionMap.delete(playerOutId); // remove stale entry — mirrors halftime loop
              if (goaliePositionId && position === goaliePositionId) {
                lockedGoaliePlayerId = assignment.playerId;
              }
            }
          }
        }
      }
    }

    // Reset continuousRotations for players who went to bench
    for (const id of playerIds) {
      if (!currentField.has(id)) continuousRotations.set(id, 0);
    }

    for (let i = substitutions.length - 1; i >= 0; i -= 1) {
      if (substitutions[i].playerOutId === substitutions[i].playerInId) {
        substitutions.splice(i, 1);
      }
    }

    rotations.push({ substitutions });
  }

  return { rotations, warnings };
}

/**
 * Calculates projected play time for each player based on rotation plan
 * @param rotations - Array of planned rotations
 * @param startingLineup - Initial lineup
 * @param rotationIntervalMinutes - Minutes between rotations
 * @param totalGameMinutes - Total game length
 * @returns Map of player ID to projected minutes
 */
export function calculatePlayTime(
  rotations: PlannedRotation[],
  startingLineup: Array<{ playerId: string; positionId: string }>,
  _rotationIntervalMinutes: number,
  totalGameMinutes: number
): Map<string, PlayerPlayTime> {
  const playTime = new Map<string, PlayerPlayTime>();
  const allPlayerIds = new Set<string>();
  
  // Initialize with starting lineup
  const currentField = new Set(startingLineup.map(s => s.playerId));
  startingLineup.forEach(s => {
    allPlayerIds.add(s.playerId);
    playTime.set(s.playerId, {
      playerId: s.playerId,
      totalMinutes: 0,
      rotations: [],
    });
  });
  
  // Add first rotation state
  currentField.forEach(id => {
    const pt = playTime.get(id)!;
    pt.rotations.push({
      rotationNumber: 0,
      gameMinute: 0,
      onField: true,
      positionId: startingLineup.find(s => s.playerId === id)?.positionId
    });
  });
  
  // Process each rotation
  const sortedRotations = [...rotations].sort((a, b) => {
    if (a.gameMinute !== b.gameMinute) {
      return a.gameMinute - b.gameMinute;
    }
    return a.rotationNumber - b.rotationNumber;
  });
  
  sortedRotations.forEach((rotation) => {
    let subs: PlannedSubstitution[] = [];
    try {
      subs = JSON.parse(rotation.plannedSubstitutions as string);
    } catch (e) {
      console.error('[calculatePlayTime] Failed to parse plannedSubstitutions for rotation', rotation.rotationNumber, e);
      return;
    }

    // Apply substitutions.
    // A player who appears as playerOutId in one sub AND as playerInId in another
    // sub within the same rotation is undergoing a position change — they remain
    // on the field.  Only perform a genuine removal when the outgoing player is
    // NOT re-entering the field in this same rotation.
    // Filter out empty playerInId values to avoid treating vacant positions as players.
    const incomingPlayerIds = new Set(subs.map(s => s.playerInId).filter(Boolean));
    subs.forEach(sub => {
      if (!incomingPlayerIds.has(sub.playerOutId)) {
        currentField.delete(sub.playerOutId);
      }
      if (sub.playerInId) {
        currentField.add(sub.playerInId);

        allPlayerIds.add(sub.playerInId);
        if (!playTime.has(sub.playerInId)) {
          playTime.set(sub.playerInId, {
            playerId: sub.playerInId,
            totalMinutes: 0,
            rotations: [],
          });
        }
      }
    });
    
    // Record state after this rotation
    allPlayerIds.forEach(id => {
      const pt = playTime.get(id)!;
      pt.rotations.push({
        rotationNumber: rotation.rotationNumber,
        gameMinute: rotation.gameMinute,
        onField: currentField.has(id),
        positionId: subs.find(s => s.playerInId === id)?.positionId,
      });
    });
  });
  
  // Calculate total minutes based on actual game minutes
  allPlayerIds.forEach(playerId => {
    const pt = playTime.get(playerId)!;
    let minutes = 0;
    
    pt.rotations.forEach((rotation, index) => {
      if (rotation.onField) {
        const nextRotation = pt.rotations[index + 1];
        const currentMinute = rotation.gameMinute;
        
        if (nextRotation) {
          // Calculate time until next rotation
          const nextMinute = nextRotation.gameMinute;
          
          if (nextMinute > currentMinute) {
            minutes += nextMinute - currentMinute;
          } else if (rotation.rotationNumber === 0 && nextMinute > 0) {
            // From start to first rotation
            minutes += nextMinute;
          }
        } else {
          // Last segment - play until end
          minutes += totalGameMinutes - currentMinute;
        }
      }
    });
    
    pt.totalMinutes = minutes;
  });
  
  return playTime;
}

/**
 * Validates a rotation plan for common issues
 * @param rotations - Planned rotations to validate
 * @param maxPlayersOnField - Maximum players allowed on field
 * @returns Array of validation errors (empty if valid)
 */
export function validateRotationPlan(
  rotations: PlannedRotation[],
  maxPlayersOnField: number
): string[] {
  const errors: string[] = [];
  
  if (rotations.length === 0) {
    errors.push('No rotations planned');
    return errors;
  }

  // Track field state (planned progression, for sequential-rotation checks)
  const fieldState = new Set<string>();
  
  rotations.forEach((rotation, index) => {
    let subs: PlannedSubstitution[] = [];
    try {
      subs = JSON.parse(rotation.plannedSubstitutions as string);
    } catch {
      errors.push(`Rotation ${rotation.rotationNumber}: Failed to parse substitutions data`);
      return;
    }

    // Check for duplicate subs in same rotation
    const playerOutIds = subs.map(s => s.playerOutId);
    const playerInIds = subs.map(s => s.playerInId);
    
    if (new Set(playerOutIds).size !== playerOutIds.length) {
      errors.push(`Rotation ${rotation.rotationNumber}: Duplicate players being subbed out`);
    }
    
    if (new Set(playerInIds).size !== playerInIds.length) {
      errors.push(`Rotation ${rotation.rotationNumber}: Duplicate players being subbed in`);
    }
    
    // Check that players being subbed out are actually on field
    subs.forEach(sub => {
      if (index === 0) {
        // First rotation - can't validate yet via planned fieldState
      } else if (!fieldState.has(sub.playerOutId)) {
        errors.push(`Rotation ${rotation.rotationNumber}: Player ${sub.playerOutId} not on field`);
      }
      
      // Apply substitution to the planned field state
      fieldState.delete(sub.playerOutId);
      fieldState.add(sub.playerInId);
    });
    
    // Check field doesn't exceed max
    if (fieldState.size > maxPlayersOnField) {
      errors.push(`Rotation ${rotation.rotationNumber}: Too many players on field (${fieldState.size})`);
    }
  });
  
  return errors;
}

/**
 * Copies a game plan from another game
 * @param sourceGameId - Game to copy from
 * @param targetGameId - Game to copy to
 * @param coaches - Coach authorization
 * @returns Created game plan
 */
export async function copyGamePlan(
  sourceGameId: string,
  targetGameId: string,
  coaches: string[]
): Promise<GamePlan | null> {
  // Fetch source game plan
  const sourcePlansResult = await client.models.GamePlan.list({
    filter: { gameId: { eq: sourceGameId } },
  });
  
  const sourcePlan = sourcePlansResult.data[0];
  if (!sourcePlan) {
    console.log('No game plan found for source game');
    return null;
  }
  
  // Fetch source rotations
  const sourceRotations = await listAll<PlannedRotation>(client.models.PlannedRotation, {
    gamePlanId: { eq: sourcePlan.id },
  });
  
  // Create new game plan (including starting lineup)
  const newPlanResult = await client.models.GamePlan.create({
    gameId: targetGameId,
    rotationIntervalMinutes: sourcePlan.rotationIntervalMinutes,
    totalRotations: sourcePlan.totalRotations,
    startingLineup: sourcePlan.startingLineup,
    halftimeLineup: sourcePlan.halftimeLineup,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    coaches,
  });
  
  const newPlan = newPlanResult.data;
  if (!newPlan) {
    throw new Error('Failed to create new game plan');
  }
  
  // Copy rotations
  const rotationPromises = sourceRotations.map(async (sourceRotation) => {
    return client.models.PlannedRotation.create({
      gamePlanId: newPlan.id,
      rotationNumber: sourceRotation.rotationNumber,
      gameMinute: sourceRotation.gameMinute,
      half: sourceRotation.half,
      plannedSubstitutions: sourceRotation.plannedSubstitutions,
      coaches,
    });
  });
  
  await Promise.all(rotationPromises);
  
  console.log(`Copied ${sourceRotations.length} rotations to new plan`);
  
  return newPlan;
}

/**
 * Updates player availability status
 * @param gameId - Game ID
 * @param playerId - Player ID
 * @param status - New availability status
 * @param notes - Optional notes
 * @param coaches - Coach authorization
 */
export async function updatePlayerAvailability(
  gameId: string,
  playerId: string,
  status: 'available' | 'absent' | 'injured' | 'late-arrival',
  notes: string | undefined,
  coaches: string[],
  availableFromMinute?: number | null,
  availableUntilMinute?: number | null
): Promise<void> {
  // Validate availability window values
  if (availableFromMinute !== undefined && availableFromMinute !== null) {
    if (!Number.isInteger(availableFromMinute) || availableFromMinute < 0) {
      throw new Error('availableFromMinute must be a non-negative integer');
    }
  }
  if (availableUntilMinute !== undefined && availableUntilMinute !== null) {
    if (!Number.isInteger(availableUntilMinute) || availableUntilMinute < 0) {
      throw new Error('availableUntilMinute must be a non-negative integer');
    }
  }
  if (
    availableFromMinute !== undefined && availableFromMinute !== null &&
    availableUntilMinute !== undefined && availableUntilMinute !== null &&
    availableFromMinute >= availableUntilMinute
  ) {
    throw new Error('availableFromMinute must be less than availableUntilMinute');
  }

  // Check if availability record exists
  const existingResult = await client.models.PlayerAvailability.list({
    filter: {
      and: [
        { gameId: { eq: gameId } },
        { playerId: { eq: playerId } },
      ],
    },
  });

  if (existingResult.data.length > 0) {
    // Update existing
    await client.models.PlayerAvailability.update({
      id: existingResult.data[0].id,
      status,
      markedAt: new Date().toISOString(),
      notes,
      ...(availableFromMinute !== undefined && { availableFromMinute }),
      ...(availableUntilMinute !== undefined && { availableUntilMinute: availableUntilMinute }),
    });
  } else {
    // Create new
    await client.models.PlayerAvailability.create({
      gameId,
      playerId,
      status,
      markedAt: new Date().toISOString(),
      notes,
      coaches,
      ...(availableFromMinute !== undefined && { availableFromMinute }),
      ...(availableUntilMinute !== undefined && { availableUntilMinute: availableUntilMinute }),
    });
  }
}
