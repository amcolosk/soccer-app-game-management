import { formatPlayTime } from "../../utils/playTimeCalculations";
import { parsePlannedSubstitutions } from "../../utils/gamePlannerTimeline";
import { useUIVersion } from "../../contexts/UIVersionContext";
import type { Game, GamePlan, PlannedRotation, PlayerWithRoster } from "./types";
import { formatJerseyNumber } from "../../utils/playerUtils";

interface CommandBandProps {
  gameState: Game;
  onBack: () => void;
  currentTime: number;
  isRunning: boolean;
  halfLengthSeconds: number;
  gamePlan: GamePlan | null;
  plannedRotations: PlannedRotation[];
  players?: PlayerWithRoster[];
  onPauseTimer: () => void;
  onResumeTimer: () => void;
  onShowRotationModal: () => void;
  /** Positions left empty by red cards; shown as a "N down" badge. */
  playersDown?: number;
  onAddNote?: (trigger: HTMLElement | null) => void;
  onStartGame?: () => void;
  isStartPending?: boolean;
}

// Chips show at most this many incoming players before collapsing the rest
// into a "+N" overflow chip.
const MAX_ROTATION_CHIPS = 2;

export function CommandBand({
  gameState,
  onBack,
  currentTime,
  isRunning,
  halfLengthSeconds,
  gamePlan,
  plannedRotations,
  players = [],
  onPauseTimer,
  onResumeTimer,
  onShowRotationModal,
  playersDown = 0,
  onAddNote,
  onStartGame,
  isStartPending = false,
}: CommandBandProps) {
  // Every other gated component in this codebase (PlanTab, InvitationManagement,
  // GameManagement itself) calls useUIVersion() directly rather than receiving
  // it as a prop -- matching that convention here.
  const { version } = useUIVersion();
  const getNextRotation = (): PlannedRotation | null => {
    if (!gamePlan || plannedRotations.length === 0) return null;
    const currentMinutes = Math.floor(currentTime / 60);
    return (
      plannedRotations.find(
        (r) =>
          r.half === gameState.currentHalf && r.gameMinute >= currentMinutes - 2
      ) ?? null
    );
  };

  const nextRotation = getNextRotation();
  const minutesUntilRotation = nextRotation
    ? nextRotation.gameMinute - Math.floor(currentTime / 60)
    : null;

  // Jersey-number chips for players due to rotate in next — sourced from
  // this component's own existing `nextRotation` (already in scope, no new
  // query/subscription), reusing the `#{playerNumber}` convention already
  // used in RotationWidget's planned-sub rows rather than inventing an
  // initials/avatar scheme. 'classic' mode never computes these (unused,
  // kept cheap and simple rather than skipped via a hook-rules workaround).
  const incomingChipPlayers: PlayerWithRoster[] = (() => {
    if (version !== 'new' || !gamePlan || !nextRotation) return [];
    const subs = parsePlannedSubstitutions(nextRotation.plannedSubstitutions);
    const seenIds = new Set<string>();
    const incoming: PlayerWithRoster[] = [];
    for (const sub of subs) {
      if (seenIds.has(sub.playerInId)) continue;
      seenIds.add(sub.playerInId);
      // Stale/removed player (not found in `players`): skip that chip
      // rather than rendering a blank one, same defensive pattern
      // RotationWidget already uses.
      const player = players.find((p) => p.id === sub.playerInId);
      if (player) incoming.push(player);
    }
    return incoming;
  })();
  const visibleChipPlayers = incomingChipPlayers.slice(0, MAX_ROTATION_CHIPS);
  const overflowChipCount = incomingChipPlayers.length - visibleChipPlayers.length;

  const renderRightCell = () => {
    if (gameState.status === "scheduled") {
      return (
        <button
          className="command-band__start-game-btn"
          onClick={onStartGame}
          disabled={isStartPending}
          title="Start game"
          aria-label="Start game"
        >
          {isStartPending ? "Starting..." : "▶ Start"}
        </button>
      );
    }
    if (gameState.status === "in-progress") {
      const noteButton = (
        <button
          className="command-band__note-trigger"
          onClick={(event) => onAddNote?.(event.currentTarget)}
          aria-label="Add note"
          title="Add note"
        >
          <span className="command-band__note-icon" aria-hidden="true">📝</span>
          <span className="command-band__note-label">Note</span>
        </button>
      );

      const downBadge = playersDown > 0 ? (
        <span
          className="command-band__down-badge"
          title={`${playersDown} player${playersDown === 1 ? "" : "s"} down after a red card`}
        >
          🟥 {playersDown} down
        </span>
      ) : null;

      if (gamePlan && nextRotation) {
        return (
          <>
            {downBadge}
            {noteButton}
            {version === 'new' && visibleChipPlayers.length > 0 && (
              <div className="command-band__rotation-chips">
                {visibleChipPlayers.map((player) => (
                  <button
                    key={player.id}
                    className="command-band__rotation-chip"
                    onClick={onShowRotationModal}
                    title={`${formatJerseyNumber(player.playerNumber) || player.firstName} due to rotate in`}
                  >
                    {formatJerseyNumber(player.playerNumber) || player.firstName}
                  </button>
                ))}
                {overflowChipCount > 0 && (
                  <button
                    className="command-band__rotation-chip command-band__rotation-chip--overflow"
                    onClick={onShowRotationModal}
                    title={`${overflowChipCount} more player${overflowChipCount === 1 ? '' : 's'} due to rotate in`}
                  >
                    +{overflowChipCount}
                  </button>
                )}
              </div>
            )}
            <button
              className="command-band__rotation-badge"
              onClick={onShowRotationModal}
              title="View rotation plan"
            >
              <div className="command-band__rotation-countdown">
                {minutesUntilRotation !== null && minutesUntilRotation <= 0
                  ? "Sub now!"
                  : `${minutesUntilRotation}' to sub`}
              </div>
              <div className="command-band__rotation-at">
                Rot @ {nextRotation.gameMinute}'
              </div>
            </button>
          </>
        );
      }
      return (
        <>
          {downBadge}
          {noteButton}
          <span className="command-band__status-badge command-band__status-live">
            ● Live
          </span>
        </>
      );
    }
    if (gameState.status === "halftime") {
      return (
        <span className="command-band__status-badge command-band__status-halftime">
          Halftime
        </span>
      );
    }
    if (gameState.status === "completed") {
      return (
        <span className="command-band__status-badge command-band__status-final">
          Final
        </span>
      );
    }
    return (
      <span className="command-band__status-badge command-band__status-pregame">
        Pre-Game
      </span>
    );
  };

  const halfLabel =
    gameState.currentHalf === 2 ? "2nd Half" : "1st Half";

  const renderScheduledLayout = () => (
    <>
      {/* Left: back + Scheduled badge */}
      <div className="command-band__left">
        <button
          onClick={onBack}
          className="command-band__btn-back"
          title="Back to games"
        >
          ←
        </button>
        <span className="command-band__status-badge command-band__status-scheduled">
          📅 Scheduled
        </span>
      </div>

      {/* Center: empty */}
      <div className="command-band__center" />

      {/* Right: opponent name + Start button */}
      <div className="command-band__right">
        <span
          className="command-band__opponent-name"
          title={gameState.opponent}
        >
          vs {gameState.opponent}
        </span>
        <button
          className="command-band__start-game-btn"
          onClick={onStartGame}
          disabled={isStartPending}
          title="Start game"
          aria-label="Start game"
        >
          {isStartPending ? "Starting..." : "▶ Start"}
        </button>
      </div>
    </>
  );

  const renderActiveGameLayout = () => (
    <>
      {/* Left: back + score */}
      <div className="command-band__left">
        <button
          onClick={onBack}
          className="command-band__btn-back"
          title="Back to games"
        >
          ←
        </button>
        <div className="command-band__score-block" aria-live="polite" aria-atomic="true">
          <div className="command-band__score">
            {gameState.ourScore ?? 0}{" "}
            <span className="command-band__score-dash">–</span>{" "}
            {gameState.opponentScore ?? 0}
          </div>
          <div className="command-band__score-label">
            vs {gameState.opponent}
          </div>
        </div>
      </div>

      {/* Center: timer */}
      <div className="command-band__center">
        <div className="command-band__timer">
          {formatPlayTime(currentTime, "short")}
        </div>
        <div className="command-band__timer-meta">
          <span className="command-band__half">{halfLabel}</span>
          {gameState.status === "in-progress" && (
            <button
              onClick={isRunning ? onPauseTimer : onResumeTimer}
              className="command-band__btn-pause"
              title={isRunning ? "Pause timer" : "Resume timer"}
            >
              {isRunning ? "⏸" : "▶"}
            </button>
          )}
        </div>
        <div className="command-band__time-limit">
          / {formatPlayTime(halfLengthSeconds, "short")}
        </div>
      </div>

      {/* Right: status / rotation info */}
      <div className="command-band__right">{renderRightCell()}</div>
    </>
  );

  return (
    <div className={`command-band${gameState.status === "scheduled" ? " command-band--scheduled" : ""}`}>
      {gameState.status === "scheduled"
        ? renderScheduledLayout()
        : renderActiveGameLayout()}
    </div>
  );
}

