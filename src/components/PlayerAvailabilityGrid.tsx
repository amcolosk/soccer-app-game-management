import { useEffect, useRef, useState } from "react";
import { updatePlayerAvailability } from "../services/rotationPlannerService";
import { useAvailability } from "../contexts/AvailabilityContext";
import { handleApiError } from "../utils/errorHandler";
import { trackEvent, AnalyticsEvents } from "../utils/analytics";
import { formatJerseyNumber, formatJerseyPrefix } from "../utils/playerUtils";

interface Player {
  id: string;
  playerNumber?: number;
  firstName?: string | null;
  lastName?: string | null;
}

interface PlayerAvailabilityGridProps {
  players: Player[];
  gameId: string;
  coaches: string[];
  /** Half length in minutes — used to set availableFromMinute for late arrivals */
  halfLengthMinutes?: number;
  /** Current elapsed game minutes — used to set availableUntilMinute for injuries */
  elapsedGameMinutes?: number;
  /** IDs of players currently in the starting lineup. These players skip the
   * 'injured' status — a player on the field who is injured should be
   * substituted out rather than marked as injured in the availability grid. */
  lineupPlayerIds?: string[];
}

// eslint-disable-next-line react-refresh/only-export-components
export const STATUS_CYCLE: Array<"available" | "absent" | "late-arrival" | "injured"> = [
  "available",
  "absent",
  "late-arrival",
  "injured",
];

// eslint-disable-next-line react-refresh/only-export-components
export function getStatusColor(status: string): string {
  switch (status) {
    case "available":
      return "#4caf50";
    case "absent":
      return "#f44336";
    case "injured":
      return "#ff9800";
    case "late-arrival":
      return "#fdd835";
    default:
      return "#9e9e9e";
  }
}

// eslint-disable-next-line react-refresh/only-export-components
export function getStatusLabel(status: string): string {
  switch (status) {
    case "available":
      return "✓";
    case "absent":
      return "✗";
    case "injured":
      return "🩹";
    case "late-arrival":
      return "⏰";
    default:
      return "?";
  }
}

/** Visible text labels to pair with the emoji-only getStatusLabel strings for accessibility. */
function getStatusTextLabel(status: string): string {
  switch (status) {
    case "available":
      return "Available";
    case "absent":
      return "Absent";
    case "injured":
      return "Injured";
    case "late-arrival":
      return "Late Arrival";
    default:
      return "Unknown";
  }
}

/** Maps a non-available status to its exception-pill modifier class (see App.css:
 * absent -> error, injured -> warning, late-arrival -> info). */
function getStatusPillModifierClass(status: string): string {
  switch (status) {
    case "absent":
      return "availability-exception-pill--absent";
    case "injured":
      return "availability-exception-pill--injured";
    case "late-arrival":
      return "availability-exception-pill--late-arrival";
    default:
      return "";
  }
}

function playerDisplayName(player: Player): string {
  return `${player.firstName ?? ""} ${player.lastName ?? ""}`.trim();
}

type PickerStep = "closed" | "player" | "status";

export function PlayerAvailabilityGrid({
  players,
  gameId,
  coaches,
  halfLengthMinutes,
  elapsedGameMinutes,
  lineupPlayerIds,
}: PlayerAvailabilityGridProps) {
  const { getPlayerAvailability } = useAvailability();
  const [pendingPlayerIds, setPendingPlayerIds] = useState<Set<string>>(new Set());
  const [pickerStep, setPickerStep] = useState<PickerStep>("closed");
  const [pickedPlayerId, setPickedPlayerId] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const setPending = (playerId: string, pending: boolean) => {
    setPendingPlayerIds((prev) => {
      const next = new Set(prev);
      if (pending) {
        next.add(playerId);
      } else {
        next.delete(playerId);
      }
      return next;
    });
  };

  const handleSetStatus = async (playerId: string, newStatus: "available" | "absent" | "late-arrival" | "injured") => {
    if (pendingPlayerIds.has(playerId)) {
      return;
    }

    // Derive availability window for special statuses.
    // Pass null for available/absent to clear any stale window values in the DB.
    const clearsWindow = newStatus === 'available' || newStatus === 'absent';
    const availableFromMinute = clearsWindow
      ? null
      : newStatus === 'late-arrival' && halfLengthMinutes !== undefined
        ? halfLengthMinutes
        : newStatus === 'injured'
          ? null   // clear stale availableFromMinute (e.g., from a prior late-arrival)
          : undefined;
    const availableUntilMinute = clearsWindow
      ? null
      : newStatus === 'injured' && elapsedGameMinutes !== undefined
        ? elapsedGameMinutes
        : undefined;

    setPending(playerId, true);
    try {
      await updatePlayerAvailability(gameId, playerId, newStatus, undefined, coaches, availableFromMinute, availableUntilMinute);
      trackEvent(AnalyticsEvents.AVAILABILITY_MARKED.category, AnalyticsEvents.AVAILABILITY_MARKED.action, newStatus);
      closePicker();
    } catch (error) {
      handleApiError(error, 'Failed to update player availability');
    } finally {
      setPending(playerId, false);
    }
  };

  const revertToAvailable = (playerId: string) => {
    void handleSetStatus(playerId, 'available');
  };

  const openPickerForNewException = (triggerEl: HTMLElement | null) => {
    returnFocusRef.current = triggerEl;
    setPickedPlayerId(null);
    setPickerStep("player");
  };

  const openPickerForExistingException = (playerId: string, triggerEl: HTMLElement | null) => {
    returnFocusRef.current = triggerEl;
    setPickedPlayerId(playerId);
    setPickerStep("status");
  };

  const closePicker = () => {
    setPickerStep("closed");
    setPickedPlayerId(null);
    const opener = returnFocusRef.current;
    if (opener && opener.isConnected) {
      opener.focus();
    }
    returnFocusRef.current = null;
  };

  const choosePlayer = (playerId: string) => {
    setPickedPlayerId(playerId);
    setPickerStep("status");
  };

  // Focus management + Escape/focus-trap, matching LineupShapeView.tsx / GameManagement.tsx's
  // existing modal pattern.
  useEffect(() => {
    if (pickerStep === "closed") {
      return;
    }

    headingRef.current?.focus();
    const modal = modalRef.current;
    if (!modal) {
      return;
    }

    const focusableSelectors = [
      'button:not(:disabled)',
      '[href]',
      'input:not(:disabled)',
      'select:not(:disabled)',
      'textarea:not(:disabled)',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closePicker();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelectors));
      if (focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey) {
        if (document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
        return;
      }

      if (document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    modal.addEventListener("keydown", onKeyDown);
    return () => modal.removeEventListener("keydown", onKeyDown);
  }, [pickerStep]);

  const availablePlayers = players.filter((p) => getPlayerAvailability(p.id) === "available");
  const exceptionPlayers = players.filter((p) => getPlayerAvailability(p.id) !== "available");

  const total = players.length;
  const availableCount = availablePlayers.length;

  const bannerText = availableCount === total
    ? `All ${total} players available`
    : `${availableCount} of ${total} available`;

  const pickerDisabled = availableCount === 0;

  const inLineup = (playerId: string) => (lineupPlayerIds ?? []).includes(playerId);

  const statusOptionsFor = (playerId: string | null) => {
    const base = STATUS_CYCLE.filter((s) => s !== "available");
    if (playerId && inLineup(playerId)) {
      return base.filter((s) => s !== "injured");
    }
    return base;
  };

  const pickedPlayer = pickedPlayerId ? players.find((p) => p.id === pickedPlayerId) ?? null : null;

  return (
    <div className="planner-section">
      <h3>Player Availability</h3>
      <div className="availability-banner" aria-live="polite">
        <span className="availability-banner__count">{bannerText}</span>
      </div>

      {exceptionPlayers.length > 0 && (
        <ul className="availability-exceptions-list">
          {exceptionPlayers.map((player) => {
            const status = getPlayerAvailability(player.id);
            const pillClass = getStatusPillModifierClass(status);
            const isPending = pendingPlayerIds.has(player.id);
            return (
              <li key={player.id} className="availability-exception-row">
                <span className="player-info">
                  <span className="player-number">{formatJerseyNumber(player.playerNumber)}</span>
                  <span className="player-name">{playerDisplayName(player)}</span>
                </span>
                <span className="availability-exception-actions">
                  <button
                    type="button"
                    className={`availability-exception-pill ${pillClass}`.trim()}
                    onClick={(e) => openPickerForExistingException(player.id, e.currentTarget)}
                    disabled={isPending}
                    aria-label={`${playerDisplayName(player)}: ${getStatusTextLabel(status)}. Tap to change status.`}
                  >
                    <span aria-hidden="true">{getStatusLabel(status)}</span>
                    <span>{getStatusTextLabel(status)}</span>
                  </button>
                  <button
                    type="button"
                    className="availability-exception-undo"
                    onClick={() => revertToAvailable(player.id)}
                    disabled={isPending}
                  >
                    Mark Available
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        ref={triggerRef}
        className="availability-mark-unavailable-trigger btn-secondary"
        onClick={(e) => {
          if (pickerDisabled) {
            return;
          }
          openPickerForNewException(e.currentTarget);
        }}
        {...(pickerDisabled
          ? { 'aria-disabled': true as const, title: 'All players already marked' }
          : {})}
      >
        + Mark a player unavailable
      </button>

      {pickerStep !== "closed" && (
        <div className="modal-overlay" onClick={closePicker}>
          <div
            ref={modalRef}
            className="modal-content availability-picker-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="availability-picker-title"
            onClick={(e) => e.stopPropagation()}
          >
            {pickerStep === "player" && (
              <>
                <h3 id="availability-picker-title" tabIndex={-1} ref={headingRef}>
                  Mark a player unavailable
                </h3>
                {availablePlayers.length === 0 ? (
                  <p>All players already marked.</p>
                ) : (
                  <ul className="availability-player-picker">
                    {availablePlayers.map((player) => (
                      <li key={player.id}>
                        <button type="button" onClick={() => choosePlayer(player.id)}>
                          {formatJerseyPrefix(player.playerNumber)}{playerDisplayName(player)}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="form-actions">
                  <button type="button" className="btn-secondary" onClick={closePicker}>
                    Cancel
                  </button>
                </div>
              </>
            )}

            {pickerStep === "status" && pickedPlayer && (
              <>
                <h3 id="availability-picker-title" tabIndex={-1} ref={headingRef}>
                  Set status for {playerDisplayName(pickedPlayer)}
                </h3>
                <ul className="availability-status-picker">
                  {statusOptionsFor(pickedPlayer.id).map((status) => {
                    const isPending = pendingPlayerIds.has(pickedPlayer.id);
                    return (
                      <li key={status}>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleSetStatus(pickedPlayer.id, status)}
                        >
                          <span aria-hidden="true">{getStatusLabel(status)}</span>{" "}
                          {getStatusTextLabel(status)}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <div className="form-actions">
                  <button type="button" className="btn-secondary" onClick={closePicker}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
