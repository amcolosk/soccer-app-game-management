import { getEffectivePreferredPositions } from "../../../utils/playTimeCalculations";
import type {
  FormationPosition,
  PlayerWithRoster,
} from "../types";

export type SupportedShapeStatus = "scheduled" | "in-progress" | "halftime";

interface InteractionAdapterConfig {
  gameStatus: string;
  startersCount: number;
  maxStarters: number;
  onSubstitute: (position: FormationPosition) => void;
  onQuickReplace: (position: FormationPosition) => void;
  onStarterLimitReached: (message: string) => void;
  /** Positions left empty after a red-card send-off. */
  lockedPositionIds?: ReadonlySet<string>;
}

export interface PositionInteraction {
  canTap: boolean;
  title: string;
  onTap: () => void;
  locked?: boolean;
}

function isStatusSupported(status: string): status is SupportedShapeStatus {
  return status === "scheduled" || status === "in-progress" || status === "halftime";
}

export function createLineupInteractionAdapter(config: InteractionAdapterConfig) {
  const {
    gameStatus,
    startersCount,
    maxStarters,
    onSubstitute,
    onQuickReplace,
    onStarterLimitReached,
    lockedPositionIds,
  } = config;

  const getEmptyNodeInteraction = (position: FormationPosition): PositionInteraction => {
    if (!isStatusSupported(gameStatus)) {
      return {
        canTap: false,
        title: "Unavailable",
        onTap: () => undefined,
      };
    }

    if (gameStatus === "in-progress") {
      const locked = lockedPositionIds?.has(position.id) ?? false;
      return {
        canTap: false,
        locked,
        title: locked ? "Sent off. Position stays empty" : "Assign players in scheduled or halftime",
        onTap: () => undefined,
      };
    }

    const locked = lockedPositionIds?.has(position.id) ?? false;
    return {
      canTap: true,
      locked,
      title: locked ? "Locked after a red card. Tap to assign anyway" : "Tap to assign player",
      onTap: () => {
        if (startersCount >= maxStarters) {
          onStarterLimitReached(`Maximum ${maxStarters} starters allowed`);
          return;
        }
        onSubstitute(position);
      },
    };
  };

  const getAssignedNodeInteraction = (position: FormationPosition): PositionInteraction => {
    if (!isStatusSupported(gameStatus)) {
      return {
        canTap: false,
        title: "Unavailable",
        onTap: () => undefined,
      };
    }

    if (gameStatus === "in-progress") {
      return {
        canTap: true,
        title: "Tap to open substitution",
        onTap: () => onSubstitute(position),
      };
    }

    return {
      canTap: true,
      title: "Tap to quick replace",
      onTap: () => onQuickReplace(position),
    };
  };

  return {
    getEmptyNodeInteraction,
    getAssignedNodeInteraction,
  };
}

export function playerHasPreferredPositions(
  player: Pick<PlayerWithRoster, "preferredPositions" | "learnedPositionIds">,
): boolean {
  return getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds).positionIds.length > 0;
}

export function playerPreferredForPosition(
  player: Pick<PlayerWithRoster, "preferredPositions" | "learnedPositionIds">,
  positionId: string,
): boolean {
  return getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds).positionIds.includes(positionId);
}

/**
 * UI-fit classification for a single player/position pair: 'hand-set' when
 * the player's hand-set preferredPositions covers this position, 'learned'
 * when only learned data does, else null. Matches this file's existing
 * id-only comparison semantics (NOT the three-way id/name/abbreviation
 * match SubstitutionPanel.tsx uses) -- LineupShapeView.tsx's "Fit" badge and
 * BenchTab.tsx's bench ordering have only ever compared by id here.
 */
export function getPreferredPositionFit(
  player: Pick<PlayerWithRoster, "preferredPositions" | "learnedPositionIds">,
  positionId: string,
): 'hand-set' | 'learned' | null {
  const { positionIds, source } = getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds);
  if (source === 'none' || !positionIds.includes(positionId)) return null;
  return source;
}

export function sortBenchPlayersByPriority(params: {
  benchPlayers: PlayerWithRoster[];
  currentPositionId?: string;
  getPlayTimeSeconds: (playerId: string) => number;
}): PlayerWithRoster[] {
  const { benchPlayers, currentPositionId, getPlayTimeSeconds } = params;

  const compareBenchPlayers = createDeterministicBenchComparator({
    currentPositionId,
    getPlayTimeSeconds,
  });

  return [...benchPlayers].sort(compareBenchPlayers);
}

export function createDeterministicBenchComparator(params: {
  currentPositionId?: string;
  getPlayTimeSeconds: (playerId: string) => number;
}) {
  const { currentPositionId, getPlayTimeSeconds } = params;

  return (a: Pick<PlayerWithRoster, "id" | "playerNumber" | "preferredPositions" | "learnedPositionIds">, b: Pick<PlayerWithRoster, "id" | "playerNumber" | "preferredPositions" | "learnedPositionIds">): number => {
    const aPlayTime = getPlayTimeSeconds(a.id);
    const bPlayTime = getPlayTimeSeconds(b.id);
    if (aPlayTime !== bPlayTime) {
      return aPlayTime - bPlayTime;
    }

    if (currentPositionId) {
      const aPreferred = playerPreferredForPosition(a, currentPositionId);
      const bPreferred = playerPreferredForPosition(b, currentPositionId);
      if (aPreferred !== bPreferred) {
        return aPreferred ? -1 : 1;
      }
    }

    const aNumber = a.playerNumber ?? Number.MAX_SAFE_INTEGER;
    const bNumber = b.playerNumber ?? Number.MAX_SAFE_INTEGER;
    if (aNumber !== bNumber) {
      return aNumber - bNumber;
    }

    return a.id.localeCompare(b.id);
  };
}
