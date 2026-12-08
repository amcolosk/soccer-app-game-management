import { PlayerSelect } from "../PlayerSelect";
import type { UseShotOutcomeFlowResult } from "./useShotOutcomeFlow";

interface ShotOutcomeModalProps {
  flow: UseShotOutcomeFlowResult;
}

// The multi-step `.modal-overlay` flow only -- no trigger buttons here. Must
// stay a DOM sibling of (never a descendant of) `.game-stat-bar`: that
// element is `position: fixed; z-index: 150`, and nesting this modal inside
// it would trap it beneath `.game-tab-nav` (190)/`.command-band` (200).
export function ShotOutcomeModal({ flow }: ShotOutcomeModalProps) {
  const {
    players,
    opponentName,
    flow: flowState,
    setFlow,
    isSubmitting,
    pendingRetry,
    onFieldPlayerIds,
    handleClose,
    handleBackdropClick,
    continueFromShooter,
    pickOutcome,
    continueFromAssist,
    continueFromKeeperPicker,
    handleRetry,
  } = flow;

  if (flowState.step === 'closed') {
    return null;
  }

  return (
    <div
      className="modal-overlay"
      onClick={handleBackdropClick}
      role="dialog"
      aria-modal="true"
      aria-labelledby="shot-outcome-modal-title"
    >
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <h2 id="shot-outcome-modal-title">
          {flowState.forUs ? 'Log Shot – Us' : `Log Shot – ${opponentName}`}
        </h2>

        {pendingRetry ? (
          <div className="shot-outcome-retry">
            <p className="error-message" role="alert">
              The shot itself was saved — if this doesn't complete, delete it from the Shots list and log the whole thing again.
            </p>
            <div className="form-actions">
              <button type="button" className="btn-primary" onClick={() => void handleRetry()} disabled={isSubmitting}>
                {isSubmitting ? 'Retrying…' : `Retry saving ${pendingRetry.kind}`}
              </button>
            </div>
          </div>
        ) : (
          <>
            {flowState.step === 'shooter' && (
              <div className="form-group">
                <label htmlFor="shotShooter">Who Took the Shot? (optional)</label>
                <PlayerSelect
                  id="shotShooter"
                  players={players}
                  value={flowState.shooterId}
                  onChange={(v) => setFlow({ ...flowState, shooterId: v })}
                  placeholder="Skip / unknown player"
                  className="w-full"
                  onFieldPlayerIds={onFieldPlayerIds}
                />
                <div className="form-actions">
                  <button type="button" className="btn-primary" onClick={continueFromShooter}>
                    Continue
                  </button>
                </div>
              </div>
            )}

            {flowState.step === 'outcome' && (
              <div className="shot-outcome-picker">
                <button type="button" className="shot-outcome-btn shot-outcome-btn--goal" onClick={() => pickOutcome('GOAL')} disabled={isSubmitting}>
                  Goal
                </button>
                <button type="button" className="shot-outcome-btn shot-outcome-btn--saved" onClick={() => pickOutcome('SAVED')} disabled={isSubmitting}>
                  Saved
                </button>
                <button type="button" className="shot-outcome-btn shot-outcome-btn--blocked" onClick={() => pickOutcome('BLOCKED')} disabled={isSubmitting}>
                  Blocked
                </button>
                <button type="button" className="shot-outcome-btn shot-outcome-btn--wide" onClick={() => pickOutcome('WIDE')} disabled={isSubmitting}>
                  Wide
                </button>
              </div>
            )}

            {flowState.step === 'assist' && (
              <div className="form-group">
                <label htmlFor="shotAssist">Assisted By (optional)</label>
                <PlayerSelect
                  id="shotAssist"
                  players={players}
                  value={flowState.assistId}
                  onChange={(v) => setFlow({ ...flowState, assistId: v })}
                  excludeId={flowState.shooterId}
                  placeholder="No assist / Select player..."
                  className="w-full"
                  onFieldPlayerIds={onFieldPlayerIds}
                />
                <div className="form-actions">
                  <button type="button" className="btn-primary" onClick={continueFromAssist} disabled={isSubmitting}>
                    {isSubmitting ? 'Logging…' : 'Log Goal'}
                  </button>
                </div>
              </div>
            )}

            {flowState.step === 'keeperPicker' && (
              <div className="form-group">
                <label htmlFor="shotKeeper">Which keeper?</label>
                <PlayerSelect
                  id="shotKeeper"
                  players={players}
                  value={flowState.keeperId}
                  onChange={(v) => setFlow({ ...flowState, keeperId: v })}
                  placeholder="Skip / unknown player"
                  className="w-full"
                  onFieldPlayerIds={onFieldPlayerIds}
                />
                <div className="form-actions">
                  <button type="button" className="btn-primary" onClick={continueFromKeeperPicker} disabled={isSubmitting}>
                    {isSubmitting ? 'Logging…' : 'Log Save'}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        <button type="button" className="btn-secondary" onClick={handleClose} disabled={isSubmitting}>
          {pendingRetry ? 'Close' : 'Cancel'}
        </button>
      </div>
    </div>
  );
}
