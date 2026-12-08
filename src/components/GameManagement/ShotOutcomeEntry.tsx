import { useShotOutcomeFlow, type ShotOutcomeEntryProps } from "./useShotOutcomeFlow";
import { ShotOutcomeTriggerButtons } from "./ShotOutcomeTriggerButtons";
import { ShotOutcomeModal } from "./ShotOutcomeModal";

export type { ShotOutcomeEntryProps };

// The two "Log Shot – Us"/"Log Shot – Them" entry points plus the multi-step
// modal flow, replacing GoalTracker's and ShotSaveTracker's separate
// creation modals.
//
// This component is a thin composition of `useShotOutcomeFlow()` +
// `ShotOutcomeTriggerButtons` + `ShotOutcomeModal` -- the single-component
// shape every pre-Phase-2 call site (pregame/completed layouts, and the
// 'classic' in-progress layout) still uses unchanged. The in-progress
// 'new'-mode pinned `.game-stat-bar` case (Phase 2 PR A) instead calls
// `useShotOutcomeFlow()` once itself and mounts `ShotOutcomeTriggerButtons`/
// `ShotOutcomeModal` separately, in two different DOM locations, sharing
// that one hook call -- see GameManagement.tsx.
export function ShotOutcomeEntry(props: ShotOutcomeEntryProps) {
  const flow = useShotOutcomeFlow(props);

  return (
    <>
      <ShotOutcomeTriggerButtons flow={flow} />
      <ShotOutcomeModal flow={flow} />
    </>
  );
}
