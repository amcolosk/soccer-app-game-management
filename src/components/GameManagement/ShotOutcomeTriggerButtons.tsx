import type { UseShotOutcomeFlowResult } from "./useShotOutcomeFlow";

interface ShotOutcomeTriggerButtonsProps {
  flow: UseShotOutcomeFlowResult;
}

// The "Log Shot – Us"/"Log Shot – {opponent}" entry points only -- no modal
// JSX here. Must be fed the SAME `flow` object (from a single
// `useShotOutcomeFlow()` call) that `ShotOutcomeModal` below consumes, so
// tapping a trigger here opens that modal, not a desynced copy.
export function ShotOutcomeTriggerButtons({ flow }: ShotOutcomeTriggerButtonsProps) {
  const { gameState, opponentName, openUs, openThem } = flow;

  // Carried over from ShotOutcomeEntry (m6): hidden while the game hasn't
  // started yet.
  if (gameState.status === 'scheduled') {
    return null;
  }

  return (
    <div className="stat-buttons">
      <button onClick={openUs} className="btn-stat btn-stat-us">
        <span aria-hidden="true">🎯</span> Log Shot – Us
      </button>
      <button onClick={openThem} className="btn-stat btn-stat-opponent">
        <span aria-hidden="true">🎯</span> Log Shot – {opponentName}
      </button>
    </div>
  );
}
