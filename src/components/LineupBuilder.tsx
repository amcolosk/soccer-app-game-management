import { useState } from 'react';
import { getStatusColor, getStatusLabel } from './PlayerAvailabilityGrid';
import { useAvailability } from '../contexts/AvailabilityContext';
import { formatJerseyPrefix, formatJerseyNumber, NO_JERSEY_SORT_VALUE } from "../utils/playerUtils";
import { getEffectivePreferredPositions } from '../utils/playTimeCalculations';
import { PREFERRED_POSITION_MARK, formatPreferredPositionLabel } from '../utils/preferredPositionDisplay';

interface Player {
  id: string;
  firstName: string;
  lastName: string;
  playerNumber?: number;
  preferredPositions?: string;
  learnedPositionIds?: string[];
}

interface Position {
  id: string;
  positionName: string;
  abbreviation: string;
}

interface LineupBuilderProps {
  positions: Position[];
  availablePlayers: Player[];
  lineup: Map<string, string>; // positionId -> playerId
  onLineupChange: (positionId: string, playerId: string) => void;
  disabled?: boolean;
  showPreferredPositions?: boolean;
  /** When provided, the ✕ remove button is only shown for positions in this set */
  removablePositionIds?: Set<string>;
}

export function LineupBuilder({
  positions,
  availablePlayers,
  lineup,
  onLineupChange,
  disabled = false,
  showPreferredPositions = true,
  removablePositionIds,
}: LineupBuilderProps) {
  const { getPlayerAvailability } = useAvailability();
  const [draggedPlayer, setDraggedPlayer] = useState<Player | null>(null);

  const handleDragStart = (player: Player) => {
    setDraggedPlayer(player);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDropOnPosition = (positionId: string) => {
    if (draggedPlayer) {
      onLineupChange(positionId, draggedPlayer.id);
      setDraggedPlayer(null);
    }
  };

  const handleDropOnBench = () => {
    if (draggedPlayer) {
      // Remove player from lineup if they were assigned
      const positionId = Array.from(lineup.entries()).find(
        ([, playerId]) => playerId === draggedPlayer.id
      )?.[0];
      if (positionId) {
        onLineupChange(positionId, '');
      }
      setDraggedPlayer(null);
    }
  };

  // <option> elements can't carry a CSS class, color, or a reliably-honored
  // aria-label/aria-hidden -- so the shared PreferredPositionBadge component
  // (used by every other consumer of this feature) can't be used here (UI-
  // review Finding A). Instead, this file uses only the plain-text half of
  // the shared convention: formatPreferredPositionLabel/PREFERRED_POSITION_MARK.
  const getPreferredPositionInfo = (
    player: Player,
  ): { text: string; source: 'hand-set' | 'learned' } | null => {
    if (!showPreferredPositions) return null;

    const { positionIds, source } = getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds);
    if (positionIds.length === 0 || source === 'none') return null;

    const preferredAbbr = positions
      .filter((pos) => positionIds.includes(pos.id))
      .map((pos) => pos.abbreviation)
      .join(', ');

    if (!preferredAbbr) return null;

    return { text: formatPreferredPositionLabel(preferredAbbr, source), source };
  };

  return (
    <div className="starting-lineup-container">
      <div className="position-lineup-grid">
        {positions.map((position) => {
          const assignedPlayerId = lineup.get(position.id);
          const assignedPlayer = availablePlayers.find((p) => p.id === assignedPlayerId);

          return (
            <div
              key={position.id}
              className="position-slot"
              onDragOver={handleDragOver}
              onDrop={() => !disabled && handleDropOnPosition(position.id)}
            >
              <div className="position-label">{position.abbreviation}</div>
              {assignedPlayer ? (
                <>
                  <div
                    className={`assigned-player ${
                      (getPlayerAvailability(assignedPlayer.id) === 'absent' || getPlayerAvailability(assignedPlayer.id) === 'injured')
                        ? 'unavailable'
                        : ''
                    }`}
                    draggable={!disabled}
                    onDragStart={() => !disabled && handleDragStart(assignedPlayer)}
                  >
                    <span className="player-number">{formatJerseyNumber(assignedPlayer.playerNumber)}</span>
                    <span className="player-name-short">
                      {assignedPlayer.firstName} {assignedPlayer.lastName}
                    </span>
                    {!disabled && (!removablePositionIds || removablePositionIds.has(position.id)) && (
                      <button
                        className="remove-player"
                        onClick={(e) => {
                          e.stopPropagation();
                          onLineupChange(position.id, '');
                        }}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  {(() => {
                    const status = getPlayerAvailability(assignedPlayer.id);
                    if (status === 'absent' || status === 'injured') {
                      return (
                        <div className="lineup-availability-warning" style={{ borderLeftColor: getStatusColor(status) }}>
                          {getStatusLabel(status)} {status === 'absent' ? 'Absent' : 'Injured'}
                        </div>
                      );
                    }
                    return null;
                  })()}
                </>
              ) : (
                <select
                  className="player-select"
                  value=""
                  onChange={(e) => onLineupChange(position.id, e.target.value)}
                  disabled={disabled}
                >
                  <option value="">Select player...</option>
                  {availablePlayers
                    .filter((p) => !Array.from(lineup.values()).includes(p.id))
                    .slice()
                    .sort((a, b) => {
                      // Sort players with this position as preferred (hand-set or learned) to the top
                      const aPreferred = getEffectivePreferredPositions(a.preferredPositions, a.learnedPositionIds).positionIds.includes(position.id);
                      const bPreferred = getEffectivePreferredPositions(b.preferredPositions, b.learnedPositionIds).positionIds.includes(position.id);
                      if (aPreferred && !bPreferred) return -1;
                      if (!aPreferred && bPreferred) return 1;
                      // Then sort by player number
                      return (a.playerNumber ?? NO_JERSEY_SORT_VALUE) - (b.playerNumber ?? NO_JERSEY_SORT_VALUE);
                    })
                    .map((player) => {
                      const preferredInfo = getPreferredPositionInfo(player);
                      const { positionIds: effectivePositionIds } = getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds);
                      const isPreferredForPosition = effectivePositionIds.includes(position.id);
                      const mark = isPreferredForPosition && preferredInfo
                        ? PREFERRED_POSITION_MARK[preferredInfo.source]
                        : null;
                      return (
                        <option
                          key={player.id}
                          value={player.id}
                          title={preferredInfo?.source === 'learned' ? 'Based on recent play history, not a set preference' : undefined}
                        >
                          {mark ? `${mark} ` : ''}{formatJerseyPrefix(player.playerNumber)}{player.firstName} {player.lastName}
                          {preferredInfo ? ` ${preferredInfo.text}` : ''}
                        </option>
                      );
                    })}
                </select>
              )}
            </div>
          );
        })}
      </div>

      <div
        className="bench-area"
        onDragOver={handleDragOver}
        onDrop={() => !disabled && handleDropOnBench()}
      >
        <h4>Bench (Drag players here or to positions)</h4>
        <div className="bench-players">
          {availablePlayers
            .filter((p) => !Array.from(lineup.values()).includes(p.id))
            .map((player) => {
              const status = getPlayerAvailability(player.id);
              const isUnavailable = status === 'absent' || status === 'injured';
              return (
                <div
                  key={player.id}
                  className={`bench-player ${isUnavailable ? 'unavailable' : ''}`}
                  draggable={!disabled}
                  onDragStart={() => !disabled && handleDragStart(player)}
                  style={isUnavailable ? { borderColor: getStatusColor(status) } : undefined}
                >
                  {isUnavailable && (
                    <span className="bench-status" style={{ color: getStatusColor(status) }}>
                      {getStatusLabel(status)}
                    </span>
                  )}
                  <span className="player-number">{formatJerseyNumber(player.playerNumber)}</span>
                  <span className="player-name">
                    {player.firstName} {player.lastName}
                  </span>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}
