import { useState, useEffect, useRef } from "react";
import { showWarning } from "../../utils/toast";
import { trackEvent, AnalyticsEvents } from "../../utils/analytics";
import { handleApiError } from "../../utils/errorHandler";
import { useConfirm } from "../ConfirmModal";
import {
  calculatePlayerPlayTime,
  getEffectivePreferredPositions,
} from "../../utils/playTimeCalculations";
import { PreferredPositionBadge } from "../shared/PreferredPositionBadge";
import {
  isPlayerInLineup,
} from "../../utils/lineupUtils";
import { formatMinutesSeconds } from "../../utils/gameTimeUtils";
import { executeSubstitution } from "../../services/substitutionService";
import { useAvailability } from "../../contexts/AvailabilityContext";
import type { GameMutationInput } from "../../hooks/useOfflineMutations";
import { buildDeterministicStartPlayTimeRecordId } from "../../utils/playTimeRecordId";
import type {
  Game,
  Team,
  PlayerWithRoster,
  FormationPosition,
  LineupAssignment,
  PlayTimeRecord,
  SubQueue,
} from "./types";
import { formatJerseyPrefix } from "../../utils/playerUtils";

interface SubstitutionPanelProps {
  gameState: Game;
  game: Game;
  team: Team;
  players: PlayerWithRoster[];
  positions: FormationPosition[];
  lineup: LineupAssignment[];
  playTimeRecords: PlayTimeRecord[];
  currentTime: number;
  substitutionQueue: SubQueue[];
  onQueueAdd: (playerId: string, positionId: string) => void;
  onQueueRemove: (queueId: string) => void;
  substitutionRequest: FormationPosition | null;
  onSubstitutionRequestHandled: () => void;
  benchPlayerRequest: string | null;
  onBenchPlayerRequestHandled: () => void;
  lockedPositionIds?: Set<string>;
  mutations: GameMutationInput;
}

const DUPLICATE_ON_FIELD_WARNING = "This player is already on the field in another position";
const QUEUED_DUPLICATE_ON_FIELD_WARNING =
  "Queued substitution removed: player is already on the field in another position.";

export function SubstitutionPanel({
  gameState,
  game,
  team,
  players,
  positions,
  lineup,
  playTimeRecords,
  currentTime,
  substitutionQueue,
  onQueueAdd,
  onQueueRemove,
  substitutionRequest,
  onSubstitutionRequestHandled,
  benchPlayerRequest,
  onBenchPlayerRequestHandled,
  lockedPositionIds = new Set(),
  mutations,
}: SubstitutionPanelProps) {
  const confirm = useConfirm();
  const { getPlayerAvailability } = useAvailability();
  const [showSubstitution, setShowSubstitution] = useState(false);
  const [substitutionPosition, setSubstitutionPosition] = useState<FormationPosition | null>(null);
  const [substitutionPlayerId, setSubstitutionPlayerId] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  // Prevent double-tap execution per queue item
  const executingIdsRef = useRef<Set<string>>(new Set());
  const [isExecutingAll, setIsExecutingAll] = useState(false);
  // Guards the substitution/assign modal as a whole (handleMakeSubstitution
  // and handleAssignPosition are mutually exclusive per position — occupied
  // vs. empty — but share one modal open on one substitutionPosition at a
  // time), separate from executingIdsRef above, which tracks queue-item ids
  // for the batch path, not single-shot modal actions. isSubmittingModalActionRef
  // is checked/set synchronously before the first await so a rapid re-tap in
  // the same instant is caught even before the state update renders.
  const isSubmittingModalActionRef = useRef(false);
  const [isSubmittingModalAction, setIsSubmittingModalAction] = useState(false);
  const shouldFilterInjured = gameState.status === 'in-progress' || gameState.status === 'halftime';

  // Pick up substitution requests from the orchestrator (triggered by LineupPanel)
  useEffect(() => {
    if (substitutionRequest) {
      setSubstitutionPosition(substitutionRequest);
      setSubstitutionPlayerId(null);
      setShowSubstitution(true);
      onSubstitutionRequestHandled();
    }
  }, [substitutionRequest, onSubstitutionRequestHandled]);

  // Bench-tap flow: coach tapped a specific bench player rather than a field
  // position, so the player is already fixed and the modal below asks which
  // on-field position/player they replace instead of the other way around.
  useEffect(() => {
    if (benchPlayerRequest) {
      setSubstitutionPlayerId(benchPlayerRequest);
      setSubstitutionPosition(null);
      setShowSubstitution(true);
      onBenchPlayerRequestHandled();
    }
  }, [benchPlayerRequest, onBenchPlayerRequestHandled]);

  useEffect(() => {
    if (!shouldFilterInjured || substitutionQueue.length === 0) {
      return;
    }

    const injuredItems = substitutionQueue.filter(
      (queuedSubstitution) => getPlayerAvailability(queuedSubstitution.playerId) === 'injured',
    );

    if (injuredItems.length > 0) {
      for (const item of injuredItems) {
        onQueueRemove(item.id);
      }
      setLiveAnnouncement('Removed from queue: player marked injured.');
      showWarning('Removed from queue: player marked injured.');
    }
  }, [getPlayerAvailability, onQueueRemove, shouldFilterInjured, substitutionQueue]);

  const isInLineup = (playerId: string) => isPlayerInLineup(playerId, lineup);
  const getPlayerPlayTimeSeconds = (playerId: string) => calculatePlayerPlayTime(playerId, playTimeRecords, currentTime);
  const isStarterInAnotherPosition = (playerId: string, positionId: string) =>
    lineup.some(
      (assignment) =>
        assignment.isStarter &&
        assignment.playerId === playerId &&
        assignment.positionId !== positionId,
    );

  const handleQueueSubstitution = (playerId: string, positionId: string) => {
    if (isStarterInAnotherPosition(playerId, positionId)) {
      showWarning(DUPLICATE_ON_FIELD_WARNING);
      return;
    }

    const alreadyQueued = substitutionQueue.some(
      q => q.playerId === playerId && q.positionId === positionId
    );
    if (alreadyQueued) {
      showWarning("This player is already queued for this position");
      return;
    }

    const queuedElsewhere = substitutionQueue.find(q => q.playerId === playerId);
    if (queuedElsewhere) {
      showWarning("This player is already queued for another position");
      return;
    }

    onQueueAdd(playerId, positionId);
    setShowSubstitution(false);
    setSubstitutionPosition(null);
    setSubstitutionPlayerId(null);
  };

  const handleRemoveFromQueue = (queueItem: SubQueue) => {
    onQueueRemove(queueItem.id);
  };

  const handleExecuteAllSubstitutions = async () => {
    if (substitutionQueue.length === 0) return;
    if (isExecutingAll) return;

    const confirmMessage = `Execute all ${substitutionQueue.length} queued substitutions?`;
    const confirmed = await confirm({
      title: 'Execute Substitutions',
      message: confirmMessage,
      confirmText: 'Execute All',
      variant: 'warning',
    });
    if (!confirmed) return;

    setIsExecutingAll(true);
    // `lineup` is the snapshot from when Sub All was tapped and doesn't update
    // between iterations, so track what this batch has already changed. A second
    // item for a position (or player) already subbed in this batch would otherwise
    // replace the stale occupant and leave two players in that position.
    const positionsChangedThisBatch = new Set<string>();
    const playersMovedThisBatch = new Set<string>();
    let deferredCount = 0;
    try {
      for (const queueItem of substitutionQueue) {
        const { playerId: newPlayerId, positionId } = queueItem;

        if (positionsChangedThisBatch.has(positionId) || playersMovedThisBatch.has(newPlayerId)) {
          deferredCount += 1;
          continue;
        }

        const currentAssignment = lineup.find(
          l => l.positionId === positionId && l.isStarter
        );
        if (!currentAssignment) {
          // Stale lineup: position changed since queueing — remove item and warn
          onQueueRemove(queueItem.id);
          showWarning(`Queued substitution removed: no player currently in ${positionId} position.`);
          continue;
        }

        // Skip if already the queued player (sub already applied)
        if (currentAssignment.playerId === newPlayerId) {
          onQueueRemove(queueItem.id);
          continue;
        }

        if (isStarterInAnotherPosition(newPlayerId, positionId)) {
          onQueueRemove(queueItem.id);
          showWarning(QUEUED_DUPLICATE_ON_FIELD_WARNING);
          continue;
        }

        const oldPlayerId = currentAssignment.playerId;

        await executeSubstitution(
          game.id,
          oldPlayerId,
          newPlayerId,
          positionId,
          currentTime,
          gameState.currentHalf || 1,
          playTimeRecords,
          currentAssignment.id,
          team.coaches || [],
          mutations
        );
        positionsChangedThisBatch.add(positionId);
        playersMovedThisBatch.add(oldPlayerId);
        playersMovedThisBatch.add(newPlayerId);
        onQueueRemove(queueItem.id);
      }

      if (deferredCount > 0) {
        showWarning(
          `${deferredCount} queued substitution${deferredCount === 1 ? '' : 's'} left in the queue: `
          + 'that position or player was already changed in this batch. Review and sub individually.',
        );
      }

      trackEvent(AnalyticsEvents.ALL_SUBSTITUTIONS_EXECUTED.category, AnalyticsEvents.ALL_SUBSTITUTIONS_EXECUTED.action);
    } catch (error) {
      handleApiError(error, 'Failed to execute all substitutions. Some may have been completed.');
    } finally {
      setIsExecutingAll(false);
    }
  };

  const handleExecuteSubstitution = async (queueItem: SubQueue) => {
    // Double-tap guard
    if (executingIdsRef.current.has(queueItem.id)) return;
    executingIdsRef.current.add(queueItem.id);

    const { playerId: newPlayerId, positionId } = queueItem;

    const currentAssignment = lineup.find(
      l => l.positionId === positionId && l.isStarter
    );
    if (!currentAssignment) {
      // Stale lineup guard: position changed since queueing
      executingIdsRef.current.delete(queueItem.id);
      onQueueRemove(queueItem.id);
      showWarning("Queued substitution removed: position lineup was changed by another coach.");
      return;
    }

    // Skip if already the queued player (sub already applied by another coach)
    if (currentAssignment.playerId === newPlayerId) {
      executingIdsRef.current.delete(queueItem.id);
      onQueueRemove(queueItem.id);
      return;
    }

    if (isStarterInAnotherPosition(newPlayerId, positionId)) {
      executingIdsRef.current.delete(queueItem.id);
      onQueueRemove(queueItem.id);
      showWarning(QUEUED_DUPLICATE_ON_FIELD_WARNING);
      return;
    }

    const oldPlayerId = currentAssignment.playerId;

    try {
      await executeSubstitution(
        game.id,
        oldPlayerId,
        newPlayerId,
        positionId,
        currentTime,
        gameState.currentHalf || 1,
        playTimeRecords,
        currentAssignment.id,
        team.coaches || [],
        mutations
      );

      onQueueRemove(queueItem.id);
      trackEvent(AnalyticsEvents.SUBSTITUTION_MADE.category, AnalyticsEvents.SUBSTITUTION_MADE.action);
    } catch (error) {
      handleApiError(error, 'Failed to make substitution');
    } finally {
      executingIdsRef.current.delete(queueItem.id);
    }
  };

  const handleMakeSubstitution = async (positionId: string, newPlayerId: string) => {
    if (isSubmittingModalActionRef.current) return;

    const currentAssignment = lineup.find(
      l => l.positionId === positionId && l.isStarter
    );
    if (!currentAssignment) return;

    if (isStarterInAnotherPosition(newPlayerId, positionId)) {
      showWarning(DUPLICATE_ON_FIELD_WARNING);
      return;
    }

    const oldPlayerId = currentAssignment.playerId;

    isSubmittingModalActionRef.current = true;
    setIsSubmittingModalAction(true);
    try {
      await executeSubstitution(
        game.id,
        oldPlayerId,
        newPlayerId,
        positionId,
        currentTime,
        gameState.currentHalf || 1,
        playTimeRecords,
        currentAssignment.id,
        team.coaches || [],
        mutations
      );

      setShowSubstitution(false);
      setSubstitutionPosition(null);
      setSubstitutionPlayerId(null);
      trackEvent(AnalyticsEvents.SUBSTITUTION_MADE.category, AnalyticsEvents.SUBSTITUTION_MADE.action);
    } catch (error) {
      handleApiError(error, 'Failed to make substitution');
    } finally {
      isSubmittingModalActionRef.current = false;
      setIsSubmittingModalAction(false);
    }
  };

  const closeSubstitutionModal = () => {
    setShowSubstitution(false);
    setSubstitutionPosition(null);
    setSubstitutionPlayerId(null);
  };

  const handleAssignPosition = async (positionId: string, playerId: string) => {
    if (isSubmittingModalActionRef.current) return;

    if (isStarterInAnotherPosition(playerId, positionId)) {
      showWarning(DUPLICATE_ON_FIELD_WARNING);
      return;
    }

    isSubmittingModalActionRef.current = true;
    setIsSubmittingModalAction(true);
    try {
      await mutations.createLineupAssignment({
        gameId: game.id,
        playerId,
        positionId,
        isStarter: true,
        coaches: team.coaches,
      });

      if (gameState.status === 'in-progress') {
        await mutations.createPlayTimeRecord({
          id: buildDeterministicStartPlayTimeRecordId({
            gameId: game.id,
            playerId,
            half: gameState.currentHalf === 2 ? 2 : 1,
            startGameSeconds: currentTime,
          }),
          gameId: game.id,
          playerId,
          positionId,
          startGameSeconds: currentTime,
          coaches: team.coaches,
        });
      }

      setShowSubstitution(false);
      setSubstitutionPosition(null);
      setSubstitutionPlayerId(null);
    } catch (error) {
      handleApiError(error, 'Failed to add player to lineup');
    } finally {
      isSubmittingModalActionRef.current = false;
      setIsSubmittingModalAction(false);
    }
  };

  return (
    <>
      <div className="sr-only" aria-live="polite">{liveAnnouncement}</div>
      {/* Substitution Queue */}
      {substitutionQueue.length > 0 && gameState.status === 'in-progress' && (
        <div className="sub-queue-section">
          <div className="sub-queue-header">
            <h3>Substitution Queue ({substitutionQueue.length})</h3>
            <button
              onClick={handleExecuteAllSubstitutions}
              className="btn-sub-all"
              disabled={isExecutingAll}
              title="Execute all queued substitutions at once"
            >
              ⚽ Sub All Now
            </button>
          </div>
          <p className="sub-queue-hint">Players ready to substitute in when referee allows</p>
          <div className="sub-queue-list">
            {substitutionQueue.map((queueItem) => {
              const player = players.find(p => p.id === queueItem.playerId);
              const position = positions.find(p => p.id === queueItem.positionId);
              const currentAssignment = lineup.find(l => l.positionId === queueItem.positionId && l.isStarter);
              const currentPlayer = currentAssignment ? players.find(p => p.id === currentAssignment.playerId) : null;

              if (!player || !position) return null;

              return (
                <div
                  key={queueItem.id}
                  className="sub-queue-item"
                  aria-label={`Queued sub: ${position.abbreviation}, ${currentPlayer?.firstName ?? 'open'} off, ${player.firstName} ${player.lastName} on`}
                >
                  <div className="sub-queue-info">
                    <div className="sub-queue-position-chip">
                      <span className="sub-queue-position-abbr">{position.abbreviation}</span>
                      <span className="sub-queue-position-full">{position.positionName}</span>
                    </div>
                    <div className="sub-players-stacked">
                      <div className="sub-player-row sub-player-row--out">
                        <span className="sub-direction-pill sub-direction-pill--out" aria-label="coming off">OFF</span>
                        <span>
                          {currentPlayer
                            ? `${formatJerseyPrefix(currentPlayer.playerNumber)}${currentPlayer.firstName}`
                            : 'Open Position'}
                        </span>
                      </div>
                      <div className="sub-player-row sub-player-row--in">
                        <span className="sub-direction-pill sub-direction-pill--in" aria-label="coming in">IN</span>
                        <span>{formatJerseyPrefix(player.playerNumber)}{player.firstName} {player.lastName}</span>
                      </div>
                    </div>
                  </div>
                  <div className="sub-queue-actions">
                    <button
                      onClick={() => handleExecuteSubstitution(queueItem)}
                      className="btn-execute-sub"
                      disabled={isExecutingAll}
                      aria-label={`Execute sub now: ${currentPlayer?.firstName ?? 'open'} off, ${player.firstName} on for ${position.abbreviation}`}
                      title="Execute substitution now"
                    >
                      ✓ Sub Now
                    </button>
                    <button
                      onClick={() => handleRemoveFromQueue(queueItem)}
                      className="btn-remove-queue"
                      disabled={isExecutingAll}
                      aria-label={`Remove ${player.firstName} from queue`}
                      title="Remove from queue"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Substitution Modal */}
      {showSubstitution && (substitutionPosition || substitutionPlayerId) && (
        <div className="modal-overlay" onClick={closeSubstitutionModal}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            {substitutionPlayerId && !substitutionPosition && (() => {
              const player = players.find(p => p.id === substitutionPlayerId);
              if (!player) return null;

              const { positionIds: preferredPositionIds, source: preferredSource } =
                getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds);

              const isPreferredPosition = (position: FormationPosition) =>
                preferredPositionIds.some((pref: string) =>
                  pref === position.id || pref === position.positionName || pref === position.abbreviation
                );

              const eligiblePositions = positions.filter(p => !lockedPositionIds.has(p.id));
              const preferredPositionsList = eligiblePositions.filter(isPreferredPosition);
              const otherPositionsList = eligiblePositions.filter(p => !isPreferredPosition(p));

              const renderPositionRow = (position: FormationPosition) => {
                const currentAssignment = lineup.find(a => a.positionId === position.id && a.isStarter);
                const isEmptyPosition = !currentAssignment;
                const currentPlayer = currentAssignment ? players.find(p => p.id === currentAssignment.playerId) : null;

                return (
                  <div key={position.id} className="sub-player-item">
                    <div className="sub-player-info">
                      <span>
                        {position.abbreviation} - {position.positionName}
                        {isPreferredPosition(position) && preferredSource !== 'none' && (
                          <>
                            {' '}
                            <PreferredPositionBadge abbr={position.abbreviation} source={preferredSource} />
                          </>
                        )}
                      </span>
                      <span className="player-play-time">
                        {currentPlayer
                          ? `${formatJerseyPrefix(currentPlayer.playerNumber)}${currentPlayer.firstName} on field`
                          : 'Open position'}
                      </span>
                    </div>
                    <div className="sub-player-actions">
                      {isEmptyPosition ? (
                        <button
                          onClick={() => handleAssignPosition(position.id, player.id)}
                          className="btn-primary"
                          title="Assign to position"
                          disabled={isSubmittingModalAction}
                        >
                          Assign
                        </button>
                      ) : (
                        <>
                          <button
                            onClick={() => handleQueueSubstitution(player.id, position.id)}
                            className="btn-queue"
                            title="Add to substitution queue"
                          >
                            Queue
                          </button>
                          <button
                            onClick={() => handleMakeSubstitution(position.id, player.id)}
                            className="btn-sub-now"
                            title="Substitute immediately"
                            disabled={isSubmittingModalAction}
                          >
                            Sub Now
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              };

              return (
                <>
                  <h2>Substitute In</h2>
                  <p className="modal-subtitle">
                    Player: {formatJerseyPrefix(player.playerNumber)}{player.firstName} {player.lastName}
                  </p>
                  <p style={{ fontSize: '0.9em', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                    Select who comes off, or an open position to fill
                  </p>
                  <div className="position-picker-list">
                    {preferredPositionsList.length > 0 && (
                      <>
                        <div className="player-section-header">
                          <span className="section-label">⭐ Recommended Positions</span>
                          <span className="section-hint">Player prefers this position</span>
                        </div>
                        {preferredPositionsList.map(renderPositionRow)}
                      </>
                    )}
                    {otherPositionsList.length > 0 && (
                      <>
                        {preferredPositionsList.length > 0 && (
                          <div className="player-section-header">
                            <span className="section-label">Other Positions</span>
                          </div>
                        )}
                        {otherPositionsList.map(renderPositionRow)}
                      </>
                    )}
                    {eligiblePositions.length === 0 && (
                      <p className="empty-state">No positions available.</p>
                    )}
                  </div>
                </>
              );
            })()}

            {substitutionPosition && (() => {
              const currentAssignment = lineup.find((a: LineupAssignment) => a.positionId === substitutionPosition.id);
              const isEmptyPosition = !currentAssignment;
              const currentPlayer = currentAssignment ? players.find(p => p.id === currentAssignment.playerId) : null;

              return (
                <>
                  <h2>{isEmptyPosition ? 'Assign Player to Position' : 'Substitution'}</h2>
                  <p className="modal-subtitle">
                    Position: {positions.find(p => p.id === substitutionPosition.id)?.positionName || 'Unknown'}
                  </p>
                  {currentPlayer && (
                    <p className="modal-subtitle">
                      Coming Off: {formatJerseyPrefix(currentPlayer.playerNumber)}{currentPlayer.firstName}
                    </p>
                  )}
                  {!isEmptyPosition && (
                    <p style={{ fontSize: '0.9em', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                      Queue players when ready, execute when referee allows
                    </p>
                  )}
                  {isEmptyPosition && (
                    <p style={{ fontSize: '0.9em', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                      Select a player to assign to this position
                    </p>
                  )}
                  <div className="position-picker-list">
                    {(() => {
                      const currentPosition = positions.find(p => p.id === substitutionPosition.id);
                      const positionName = currentPosition?.positionName || '';
                      const positionAbbr = currentPosition?.abbreviation || '';

                      const availablePlayers = players
                        .filter(p => !isInLineup(p.id))
                        .filter(p => !substitutionQueue.some(q => q.playerId === p.id))
                        .filter(p => {
                          const status = getPlayerAvailability(p.id);
                          if (status === 'absent') return false;
                          if (shouldFilterInjured && status === 'injured') return false;
                          return true;
                        });

                      const candidatePlayers = players
                        .filter(p => !isInLineup(p.id))
                        .filter(p => !substitutionQueue.some(q => q.playerId === p.id))
                        .filter(p => getPlayerAvailability(p.id) !== 'absent');
                      const hasInjuredOnly = shouldFilterInjured
                        && candidatePlayers.length > 0
                        && availablePlayers.length === 0
                        && candidatePlayers.every((candidatePlayer) => getPlayerAvailability(candidatePlayer.id) === 'injured');

                      // Source of positionIds changed from a raw `, `-split read to the
                      // shared getEffectivePreferredPositions resolver (verbatim hand-set
                      // pass-through, falling back to learned data only when hand-set is
                      // absent); the three-way id/name/abbreviation predicate itself is
                      // unchanged. Documented, benign side effect: this resolver splits on
                      // `,` then trims (vs. today's `, ` comma+space split), so a hand-set
                      // string stored without a space after a comma now matches correctly
                      // here, which it previously would not have.
                      const recommendedPlayers = availablePlayers.filter(p => {
                        const { positionIds } = getEffectivePreferredPositions(p.preferredPositions, p.learnedPositionIds);
                        return positionIds.some((pref: string) =>
                          pref === substitutionPosition.id ||
                          pref === positionName ||
                          pref === positionAbbr
                        );
                      });
                      const sortedRecommendedPlayers = [...recommendedPlayers].sort((a, b) =>
                        (a.playerNumber || 999) - (b.playerNumber || 999)
                      );

                      const otherPlayers = availablePlayers
                        .filter(p => !recommendedPlayers.includes(p))
                        .sort((a, b) => (a.playerNumber || 999) - (b.playerNumber || 999));

                      return (
                        <>
                          {sortedRecommendedPlayers.length > 0 && (
                            <>
                              <div className="player-section-header">
                                <span className="section-label">⭐ Recommended Players</span>
                                <span className="section-hint">Prefer this position</span>
                              </div>
                              {sortedRecommendedPlayers.map((player: PlayerWithRoster) => {
                                const playTimeSeconds = getPlayerPlayTimeSeconds(player.id);
                                // Finding B: each row needs its own resolved source so a
                                // learned-only recommendation is visually distinguished from a
                                // hand-set one within the single shared list.
                                const { source: recommendedSource } = getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds);
                                return (
                                  <div key={player.id} className="sub-player-item recommended">
                                    <div className="sub-player-info">
                                      <span>
                                        {formatJerseyPrefix(player.playerNumber)}{player.firstName} {player.lastName}
                                        {recommendedSource !== 'none' && (
                                          <>
                                            {' '}
                                            <PreferredPositionBadge abbr={positionAbbr || positionName} source={recommendedSource} />
                                          </>
                                        )}
                                      </span>
                                      <span className="player-play-time">
                                        {formatMinutesSeconds(playTimeSeconds)}
                                      </span>
                                    </div>
                                    <div className="sub-player-actions">
                                      {isEmptyPosition ? (
                                        <button
                                          onClick={() => handleAssignPosition(substitutionPosition.id, player.id)}
                                          className="btn-primary"
                                          title="Assign to position"
                                          disabled={isSubmittingModalAction}
                                        >
                                          Assign
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            onClick={() => handleQueueSubstitution(player.id, substitutionPosition.id)}
                                            className="btn-queue"
                                            title="Add to substitution queue"
                                          >
                                            Queue
                                          </button>
                                          <button
                                            onClick={() => handleMakeSubstitution(substitutionPosition.id, player.id)}
                                            className="btn-sub-now"
                                            title="Substitute immediately"
                                            disabled={isSubmittingModalAction}
                                          >
                                            Sub Now
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </>
                          )}

                          {otherPlayers.length > 0 && (
                            <>
                              {recommendedPlayers.length > 0 && (
                                <div className="player-section-header">
                                  <span className="section-label">Other Players</span>
                                </div>
                              )}
                              {otherPlayers.map((player: PlayerWithRoster) => {
                                const playTimeSeconds = getPlayerPlayTimeSeconds(player.id);
                                return (
                                  <div key={player.id} className="sub-player-item">
                                    <div className="sub-player-info">
                                      <span>{formatJerseyPrefix(player.playerNumber)}{player.firstName} {player.lastName}</span>
                                      <span className="player-play-time">
                                        {formatMinutesSeconds(playTimeSeconds)}
                                      </span>
                                    </div>
                                    <div className="sub-player-actions">
                                      {isEmptyPosition ? (
                                        <button
                                          onClick={() => handleAssignPosition(substitutionPosition.id, player.id)}
                                          className="btn-primary"
                                          title="Assign to position"
                                          disabled={isSubmittingModalAction}
                                        >
                                          Assign
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            onClick={() => handleQueueSubstitution(player.id, substitutionPosition.id)}
                                            className="btn-queue"
                                            title="Add to substitution queue"
                                          >
                                            Queue
                                          </button>
                                          <button
                                            onClick={() => handleMakeSubstitution(substitutionPosition.id, player.id)}
                                            className="btn-sub-now"
                                            title="Substitute immediately"
                                            disabled={isSubmittingModalAction}
                                          >
                                            Sub Now
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </>
                          )}

                          {availablePlayers.length === 0 && hasInjuredOnly && (
                            <p className="empty-state">
                              No eligible substitutes. All bench players are marked injured. Recover a player to enable substitutions.
                            </p>
                          )}
                        </>
                      );
                    })()}
                  </div>
                </>
              );
            })()}

            <button
              onClick={closeSubstitutionModal}
              className="btn-secondary"
              style={{ marginTop: '1rem', width: '100%' }}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
}
