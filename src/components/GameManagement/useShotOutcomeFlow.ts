import { useState } from "react";
import { showSuccess } from "../../utils/toast";
import { trackEvent, AnalyticsEvents } from "../../utils/analytics";
import { handleApiError } from "../../utils/errorHandler";
import { isPlayerCurrentlyPlaying, getCurrentGoalkeeperId } from "../../utils/playTimeCalculations";
import { isPlayerInLineup } from "../../utils/lineupUtils";
import { deriveShotOutcomeWrites, type ShotOutcome } from "../../utils/shotOutcomeMapping";
import type { GameMutationInput, GoalCreateFields, SaveCreateFields } from "../../hooks/useOfflineMutations";
import type { Game, Team, PlayerWithRoster, PlayTimeRecord, LineupAssignment, FormationPosition } from "./types";

export interface ShotOutcomeEntryProps {
  gameState: Game;
  game: Game;
  team: Team;
  players: PlayerWithRoster[];
  positions: FormationPosition[];
  playTimeRecords: PlayTimeRecord[];
  lineup: LineupAssignment[];
  currentTime: number;
  mutations: GameMutationInput;
}

export type FlowStep =
  | 'closed'
  | 'shooter'
  | 'outcome'
  | 'assist'
  | 'keeperPicker';

export interface FlowState {
  step: FlowStep;
  forUs: boolean;
  shooterId: string;
  outcome: ShotOutcome | null;
  assistId: string;
  keeperId: string;
}

const CLOSED_FLOW: FlowState = {
  step: 'closed',
  forUs: true,
  shooterId: '',
  outcome: null,
  assistId: '',
  keeperId: '',
};

export interface PendingRetry {
  kind: 'goal' | 'save';
  payload: GoalCreateFields | SaveCreateFields;
}

export interface UseShotOutcomeFlowResult {
  gameState: Game;
  players: PlayerWithRoster[];
  opponentName: string;
  flow: FlowState;
  setFlow: (next: FlowState) => void;
  isSubmitting: boolean;
  pendingRetry: PendingRetry | null;
  onFieldPlayerIds: string[];
  openUs: () => void;
  openThem: () => void;
  handleClose: () => void;
  handleBackdropClick: () => void;
  continueFromShooter: () => void;
  pickOutcome: (outcome: ShotOutcome) => void;
  continueFromAssist: () => void;
  continueFromKeeperPicker: () => void;
  handleRetry: () => Promise<void>;
}

// Shared flow state/handlers behind the "Log Shot – Us"/"Log Shot – Them"
// entry points plus the multi-step modal flow, replacing GoalTracker's and
// ShotSaveTracker's separate creation modals. One submission always writes a
// Shot, and conditionally a Goal (outcome GOAL) or a Save (outcome SAVED) --
// see src/utils/shotOutcomeMapping.ts for the shared outcome -> records
// mapping, reused verbatim on the public helper page's StatTrackerView.tsx.
//
// Extracted from ShotOutcomeEntry.tsx (Phase 2 PR A) so the trigger buttons
// and the modal can be mounted in two different DOM locations (the pinned
// `.game-stat-bar` vs. a sibling at the page root, kept out of that bar's
// stacking context) while sharing exactly one copy of this state. Call this
// hook exactly ONCE per shot-outcome flow -- never once per render location
// -- and pass its return value to both `ShotOutcomeTriggerButtons` and
// `ShotOutcomeModal`. Two independent hook calls would desync tapping a
// trigger from the modal that's supposed to open.
export function useShotOutcomeFlow({
  gameState,
  game,
  team,
  players,
  positions,
  playTimeRecords,
  lineup,
  currentTime,
  mutations,
}: ShotOutcomeEntryProps): UseShotOutcomeFlowResult {
  const [flow, setFlow] = useState<FlowState>(CLOSED_FLOW);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingRetry, setPendingRetry] = useState<PendingRetry | null>(null);

  const onFieldPlayerIds = players
    .filter(p =>
      isPlayerCurrentlyPlaying(p.id, playTimeRecords) ||
      isPlayerInLineup(p.id, lineup)
    )
    .map(p => p.id);

  function openUs() {
    if (isSubmitting) return;
    setFlow({ ...CLOSED_FLOW, step: 'shooter', forUs: true });
  }

  function openThem() {
    if (isSubmitting) return;
    setFlow({ ...CLOSED_FLOW, step: 'outcome', forUs: false });
  }

  function handleClose() {
    setFlow(CLOSED_FLOW);
    setPendingRetry(null);
    setIsSubmitting(false);
  }

  // Backdrop-tap-to-dismiss mirrors every other entry modal in this codebase
  // (GoalTracker.tsx, ShotSaveTracker.tsx) EXCEPT while a retry is pending
  // (UI review Major) -- a stray tap on a live sideline screen must not
  // silently discard the only path to complete the already-in-flight second
  // write. The explicit Cancel/Close button stays available either way (a
  // deliberate tap, not an accidental one).
  function handleBackdropClick() {
    if (pendingRetry) return;
    handleClose();
  }

  function continueFromShooter() {
    setFlow({ ...flow, step: 'outcome' });
  }

  function pickOutcome(outcome: ShotOutcome) {
    if (isSubmitting) return;
    if (outcome === 'BLOCKED' || outcome === 'WIDE') {
      // Q1: fast, low-stakes, immediate-submit-on-tap -- already correctable
      // in place via the M1 edit-modal path.
      void performSubmit({ ...flow, outcome });
      return;
    }

    if (outcome === 'GOAL') {
      if (flow.forUs) {
        setFlow({ ...flow, outcome, step: 'assist' });
      } else {
        // Opponent goals carry no scorer/assist attribution -- nothing left
        // to confirm, so submit immediately like BLOCKED/WIDE.
        void performSubmit({ ...flow, outcome });
      }
      return;
    }

    // outcome === 'SAVED'
    if (flow.forUs) {
      // "Us" + Saved: no keeper attribution possible (no opponent roster) --
      // nothing to confirm, submit immediately like BLOCKED/WIDE.
      void performSubmit({ ...flow, outcome });
      return;
    }

    // "Them" + Saved: submit immediately with the current on-field goalkeeper
    // when unambiguous (read at tap time). A wrong attribution is fixable from
    // the Saves list's Edit action, and the success toast names the keeper.
    const autoKeeperId = getCurrentGoalkeeperId(playTimeRecords, positions);
    const autoKeeper = autoKeeperId ? players.find(p => p.id === autoKeeperId) : null;
    if (autoKeeper) {
      // Persist the frozen outcome/keeper into flow too: handleRetry reads
      // flow.outcome if the Save write fails after the Shot succeeds.
      const next = { ...flow, outcome, keeperId: autoKeeper.id };
      setFlow(next);
      void performSubmit(next);
    } else {
      setFlow({ ...flow, outcome, step: 'keeperPicker' });
    }
  }

  // Both of these used to route to a separate 'confirm' screen before
  // submitting; there's nothing left to review there once the picker on
  // this step is filled in, so the "Continue" tap submits directly now.
  function continueFromAssist() {
    void performSubmit(flow);
  }

  function continueFromKeeperPicker() {
    void performSubmit(flow);
  }

  function handleWriteSuccess(outcome: ShotOutcome, forUs: boolean, keeperId?: string) {
    if (outcome === 'GOAL') {
      trackEvent(AnalyticsEvents.GOAL_RECORDED.category, AnalyticsEvents.GOAL_RECORDED.action, forUs ? 'own' : 'opponent');
      // In completed state, GameManagement will auto-reconcile score from
      // goals; gameState.ourScore/opponentScore is the authoritative,
      // persisted score in that state (only written at creation/completion,
      // per CLAUDE.md). In active states, score is derived from the goals
      // array (no manual write here).
      if (gameState.status === 'completed') {
        const newOurScore = forUs ? (gameState.ourScore || 0) + 1 : (gameState.ourScore || 0);
        const newOpponentScore = !forUs ? (gameState.opponentScore || 0) + 1 : (gameState.opponentScore || 0);
        showSuccess(`Goal added. Final score updated to ${newOurScore}–${newOpponentScore}.`);
      } else {
        showSuccess('Goal recorded.');
      }
    } else if (outcome === 'SAVED') {
      const keeper = !forUs && keeperId ? players.find(p => p.id === keeperId) : null;
      showSuccess(keeper ? `Save recorded for ${keeper.firstName} ${keeper.lastName}.` : 'Save recorded.');
    } else {
      showSuccess('Shot recorded.');
    }
    handleClose();
  }

  async function performSubmit(f: FlowState) {
    if (!f.outcome) return;
    setIsSubmitting(true);

    const gameSeconds = currentTime;
    const half = gameState.currentHalf || 1;
    // Computed once (i4) and reused for both writes -- a second
    // `new Date().toISOString()` call for the second write would silently
    // break the shared gameId/timestamp/gameSeconds correlation.
    const timestamp = new Date().toISOString();
    const commonFields = {
      gameId: game.id,
      gameSeconds,
      half,
      timestamp,
      loggedVia: 'COACH' as const,
      coaches: team.coaches,
    };

    const derived = deriveShotOutcomeWrites({
      forUs: f.forUs,
      outcome: f.outcome,
      playerId: f.shooterId || null,
      assistPlayerId: f.assistId || null,
      keeperPlayerId: f.keeperId || null,
    });

    try {
      await mutations.createShot({ ...commonFields, ...derived.shot });
    } catch (err) {
      // m6/M1: a first-write (Shot) failure never triggers a second write --
      // nothing was recorded, so the modal stays open at its current step
      // for a clean retry of the WHOLE submission (there's nothing partial
      // to resume from yet).
      handleApiError(err, 'Failed to record shot');
      setIsSubmitting(false);
      return;
    }

    if (!derived.goal && !derived.save) {
      // BLOCKED/WIDE -- nothing more to write.
      handleWriteSuccess(f.outcome, f.forUs, f.keeperId);
      return;
    }

    const secondWrite: PendingRetry = derived.goal
      ? { kind: 'goal', payload: { ...commonFields, ...derived.goal } }
      : { kind: 'save', payload: { ...commonFields, ...derived.save! } };

    try {
      if (secondWrite.kind === 'goal') {
        await mutations.createGoal(secondWrite.payload as GoalCreateFields);
      } else {
        await mutations.createSave(secondWrite.payload as SaveCreateFields);
      }
      handleWriteSuccess(f.outcome, f.forUs, f.keeperId);
    } catch (err) {
      // m5: the Shot already succeeded and must not be re-sent -- keep the
      // modal open with a "Retry saving goal/save" action that re-sends only
      // this already-derived payload, never "re-log the whole event".
      handleApiError(err, `Failed to record ${secondWrite.kind}`);
      setPendingRetry(secondWrite);
      setIsSubmitting(false);
    }
  }

  async function handleRetry() {
    if (!pendingRetry || !flow.outcome) return;
    setIsSubmitting(true);
    try {
      if (pendingRetry.kind === 'goal') {
        await mutations.createGoal(pendingRetry.payload as GoalCreateFields);
      } else {
        await mutations.createSave(pendingRetry.payload as SaveCreateFields);
      }
      handleWriteSuccess(flow.outcome, flow.forUs, flow.keeperId);
    } catch (err) {
      handleApiError(err, `Failed to record ${pendingRetry.kind}`);
      setIsSubmitting(false);
    }
  }

  const opponentName = gameState.opponent ?? 'Opponent';

  return {
    gameState,
    players,
    opponentName,
    flow,
    setFlow,
    isSubmitting,
    pendingRetry,
    onFieldPlayerIds,
    openUs,
    openThem,
    handleClose,
    handleBackdropClick,
    continueFromShooter,
    pickOutcome,
    continueFromAssist,
    continueFromKeeperPicker,
    handleRetry,
  };
}
