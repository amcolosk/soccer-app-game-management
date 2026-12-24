import { useState } from "react";
import {
  formatPlayTime,
} from "../../utils/playTimeCalculations";
import { PlayerAvailabilityGrid } from "../PlayerAvailabilityGrid";
import type { PlannedSubstitution } from "../../services/rotationPlannerService";
import { useAvailability } from "../../contexts/AvailabilityContext";
import type {
  Game,
  Team,
  PlayerWithRoster,
  FormationPosition,
  GamePlan,
  PlannedRotation,
  LineupAssignment,
} from "./types";
import { formatJerseyNumber } from "../../utils/playerUtils";

interface GameTimerProps {
  gameState: Game;
  game: Game;
  team: Team;
  players: PlayerWithRoster[];
  positions: FormationPosition[];
  currentTime: number;
  isRunning: boolean;
  halfLengthSeconds: number;
  gamePlan: GamePlan | null;
  plannedRotations: PlannedRotation[];
  lineup: LineupAssignment[];
  isRecalculating: boolean;
  hidePrimaryCta?: boolean;
  onStartGame: () => void;
  onPauseTimer: () => void;
  onResumeTimer: () => void;
  onHalftime: () => void;
  onStartSecondHalf: () => void;
  onEndGame: () => void;
  onAddTestTime: (minutes: number) => void;
  onRecalculateRotations: () => void;
  onApplyHalftimeSubs: (subs: PlannedSubstitution[]) => Promise<void>;
  getPlanConflicts: () => Array<{
    type: 'starter' | 'rotation' | 'on-field' | 'halftime';
    playerId: string;
    playerName: string;
    status: string;
    rotationNumbers: number[];
  }>;
}

export function GameTimer({
  gameState,
  game,
  team,
  players,
  positions,
  currentTime,
  isRunning,
  halfLengthSeconds,
  gamePlan,
  plannedRotations,
  lineup,
  isRecalculating,
  hidePrimaryCta = false,
  onStartGame,
  onPauseTimer,
  onResumeTimer,
  onHalftime,
  onStartSecondHalf,
  onEndGame,
  onAddTestTime,
  onRecalculateRotations,
  onApplyHalftimeSubs,
  getPlanConflicts,
}: GameTimerProps) {
  const { getPlayerAvailability } = useAvailability();
  const [isApplyingSubs, setIsApplyingSubs] = useState(false);

  const parsePlannedSubstitutions = (value: unknown): PlannedSubstitution[] => {
    if (Array.isArray(value)) {
      return value as PlannedSubstitution[];
    }
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? (parsed as PlannedSubstitution[]) : [];
      } catch {
        return [];
      }
    }
    return [];
  };

  const deriveHalftimeSubsFromPlanLineup = (): PlannedSubstitution[] => {
    if (!gamePlan?.halftimeLineup) return [];

    let plannedHalftimeLineup: Array<{ playerId?: string | null; positionId?: string | null }> = [];
    try {
      const parsed = JSON.parse(gamePlan.halftimeLineup as string);
      if (Array.isArray(parsed)) {
        plannedHalftimeLineup = parsed;
      }
    } catch {
      return [];
    }

    const currentStarterByPosition = new Map<string, string>();
    for (const assignment of lineup) {
      if (assignment.isStarter && assignment.positionId && assignment.playerId) {
        currentStarterByPosition.set(assignment.positionId, assignment.playerId);
      }
    }

    const derived: PlannedSubstitution[] = [];
    for (const entry of plannedHalftimeLineup) {
      const positionId = entry.positionId ?? '';
      const playerInId = entry.playerId ?? '';
      if (!positionId || !playerInId) continue;

      const currentPlayerId = currentStarterByPosition.get(positionId);
      if (currentPlayerId && currentPlayerId !== playerInId) {
        derived.push({
          playerOutId: currentPlayerId,
          playerInId,
          positionId,
        });
      }
    }

    return derived;
  };

  // Planned subs for the start of the second half
  const halftimeSubs = (() => {
    const rotation = plannedRotations.find(r => r.half === 2);
    const fromRotation = rotation
      ? parsePlannedSubstitutions(rotation.plannedSubstitutions)
      : [];

    // Fallback: if halftime rotation exists but has no substitutions, derive from
    // persisted halftime lineup overrides so coaches can still apply swaps at halftime.
    if (fromRotation.length > 0) {
      return fromRotation;
    }

    return deriveHalftimeSubsFromPlanLineup();
  })();

  const getHalftimeSubState = (sub: PlannedSubstitution) => {
    const inAvailability = getPlayerAvailability(sub.playerInId);
    const isApplied = lineup.find(l => l.positionId === sub.positionId && l.isStarter)?.playerId === sub.playerInId;
    const canApply = !isApplied && inAvailability !== 'absent' && inAvailability !== 'injured';
    return { isApplied, canApply, inAvailability };
  };

  const canApplyAll = halftimeSubs.some(sub => getHalftimeSubState(sub).canApply);

  // Subs are applied as one batch so position changes within the plan (a player
  // who is both coming off one position and going on at another) resolve
  // together; see planHalftimeLineupChanges.
  const applySubs = async (subs: PlannedSubstitution[]) => {
    if (isApplyingSubs || subs.length === 0) return;
    setIsApplyingSubs(true);
    try {
      await onApplyHalftimeSubs(subs);
    } finally {
      setIsApplyingSubs(false);
    }
  };

  const handleApplyAll = () => applySubs(halftimeSubs.filter(sub => getHalftimeSubState(sub).canApply));

  return (
    <div className="game-timer-card">
      <div className="timer-display">
        <div className="half-indicator">
          {gameState.currentHalf === 1 ? 'First Half' : 'Second Half'}
        </div>
        <div className="time-display">
          {formatPlayTime(currentTime, 'short')}
        </div>
        <div className="time-limit">
          / {formatPlayTime(halfLengthSeconds, 'short')}
        </div>
      </div>

      {/* Testing Controls — dev only */}
      {import.meta.env.DEV && gameState.status === 'in-progress' && (
        <div className="testing-controls">
          <span className="testing-label">Testing:</span>
          <button
            onClick={() => onAddTestTime(1)}
            className="btn-test-time"
            title="Add 1 minute for testing"
          >
            +1 min
          </button>
          <button
            onClick={() => onAddTestTime(5)}
            className="btn-test-time"
            title="Add 5 minutes for testing"
          >
            +5 min
          </button>
        </div>
      )}

      {gameState.status === 'scheduled' && gamePlan && (() => {
        const conflicts = getPlanConflicts();
        if (conflicts.length === 0) return null;
        return (
          <div className="plan-conflict-banner">
            <h4>⚠️ Plan Conflicts</h4>
            <p>The following players are in the game plan but currently unavailable:</p>
            <ul>
              {conflicts.map(c => (
                <li key={c.playerId}>
                  <strong>{c.playerName}</strong> — {c.status}
                  {c.type === 'starter' && ' (starting lineup)'}
                  {c.type === 'on-field' && ' (already on field)'}
                  {c.type === 'halftime' && ' (halftime lineup)'}
                  {c.rotationNumbers.length > 0 && ` · Rotation${c.rotationNumbers.length > 1 ? 's' : ''} ${c.rotationNumbers.join(', ')}`}
                </li>
              ))}
            </ul>
            <p className="conflict-hint">Update availability or adjust the game plan before starting.</p>
            <button
              onClick={onRecalculateRotations}
              disabled={isRecalculating}
              className="btn-secondary"
              style={{ marginTop: '8px' }}
            >
              {isRecalculating ? '⏳ Recalculating...' : '🔄 Recalculate Rotations'}
            </button>
          </div>
        );
      })()}

      {gameState.status === 'scheduled' && gamePlan && players.length > 0 && (
        <PlayerAvailabilityGrid
          players={players}
          gameId={game.id}
          coaches={team.coaches || []}
        />
      )}

      <div className="timer-controls">
        {gameState.status === 'scheduled' && (
          <button onClick={onStartGame} className="btn-primary btn-large">
            Start Game
          </button>
        )}

        {gameState.status === 'in-progress' && (
          <>
            {isRunning ? (
              <button onClick={onPauseTimer} className="btn-secondary">
                ⏸ Pause
              </button>
            ) : (
              <button onClick={onResumeTimer} className="btn-primary">
                ▶ Resume
              </button>
            )}
            {gameState.currentHalf === 1 && (
              <button onClick={onHalftime} className="btn-secondary">
                End First Half
              </button>
            )}
            {gameState.currentHalf === 2 && (
              <button onClick={onEndGame} className="btn-secondary">
                End Game
              </button>
            )}
          </>
        )}

        {gameState.status === 'halftime' && (
          <div className="halftime-controls">
            <div className="halftime-message">
              <h3>⏸️ Halftime</h3>
              <p>Apply 2nd half lineup changes, then start the second half</p>
            </div>

            {halftimeSubs.length > 0 && (
              <div className="halftime-planned-subs">
                <div className="halftime-subs-header">
                  <h4>🔄 2nd Half Lineup Changes</h4>
                  <button
                    onClick={handleApplyAll}
                    disabled={!canApplyAll || isApplyingSubs}
                    className="btn-secondary"
                  >
                    {isApplyingSubs ? 'Applying...' : 'Apply All'}
                  </button>
                </div>
                <div className="planned-subs-list">
                  {halftimeSubs.map((sub, idx) => {
                    const playerOut = players.find(p => p.id === sub.playerOutId);
                    const playerIn = players.find(p => p.id === sub.playerInId);
                    const position = positions.find(p => p.id === sub.positionId);
                    const { isApplied, canApply, inAvailability } = getHalftimeSubState(sub);

                    return (
                      <div key={idx} className="planned-sub-item">
                        <div className="sub-position-label">{position?.abbreviation}</div>
                        <div className="sub-players">
                          <div className="sub-player sub-out">
                            <span className="player-number">{formatJerseyNumber(playerOut?.playerNumber)}</span>
                            <span className="player-name">
                              {playerOut?.firstName} {playerOut?.lastName}
                            </span>
                          </div>
                          <div className="sub-arrow">→</div>
                          <div className="sub-player sub-in">
                            <span className="player-number">{formatJerseyNumber(playerIn?.playerNumber)}</span>
                            <span className="player-name">
                              {playerIn?.firstName} {playerIn?.lastName}
                            </span>
                            {(inAvailability === 'absent' || inAvailability === 'injured') && (
                              <span className="availability-badge unavailable">⚠️ {inAvailability}</span>
                            )}
                          </div>
                        </div>
                        <button
                          onClick={() => applySubs([sub])}
                          className={`btn-queue-sub ${isApplied ? 'queued' : ''}`}
                          disabled={!canApply || isApplyingSubs}
                          title={
                            isApplied ? 'Already applied' :
                            canApply ? 'Apply this substitution to the lineup' :
                            `${playerIn?.firstName} is ${inAvailability}`
                          }
                        >
                          {isApplied ? '✓ Applied' : 'Apply'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {!hidePrimaryCta && (
              <button onClick={onStartSecondHalf} className="btn-primary btn-large">
                Start Second Half
              </button>
            )}
          </div>
        )}

        {gameState.status === 'completed' && (
          <div className="game-completed">
            ✓ Game Completed
          </div>
        )}
      </div>
    </div>
  );
}
