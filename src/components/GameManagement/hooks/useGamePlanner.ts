/**
 * useGamePlanner Hook
 * 
 * Orchestrates planner state, mutations, and draft-safe hydration for scheduled games.
 * Implements status-gated mutations, dirty-draft hydration guards, and idempotent persistence.
 */

import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import { generateClient } from "aws-amplify/data";
import { getCurrentUser } from "aws-amplify/auth";
import type { Schema } from "../../../../amplify/data/resource";
import type {
  Game,
  Team,
  GamePlan,
  PlannedRotation,
  LineupAssignment,
} from "../types";
import { computeRevisionFingerprint } from "../../../utils/rotationDiffUtils";
import {
  projectHalftimeRotation,
  parseHalftimeLineup,
  serializeHalftimeLineup,
} from "../../../utils/halftimeProjectionUtils";
import { showError } from "../../../utils/toast";

const client = generateClient<Schema>();

export interface PlannerDraft {
  rotationIntervalMinutes: number;
  startingLineup: Map<string, string>;
  halftimeLineup: Map<string, string>;
  selectedTimelineKey: string | null;
}

export interface UseGamePlannerResult {
  draft: PlannerDraft;
  isDirty: boolean;
  remoteFingerprint: string;
  localFingerprint: string;
  isLocked: boolean;
  errors: string[];
  updateRotationInterval: (minutes: number) => Promise<void>;
  /** Immediately saves the new starting lineup to GamePlan. Does not write PlannedRotation records. */
  updateStartingLineup: (lineup: Map<string, string>) => Promise<void>;
  updateHalftimeLineup: (lineup: Map<string, string>) => Promise<void>;
  selectTimelineKey: (key: string | null) => void;
  /**
   * Saves rotationIntervalMinutes + current startingLineup + current halftimeLineup
   * to GamePlan. Does not write PlannedRotation records. `overrides.rotationIntervalMinutes`,
   * when provided, is used instead of `draft.rotationIntervalMinutes` for this call only
   * (fixes the closure-staleness problem where a just-dispatched `updateRotationInterval`
   * hasn't re-rendered yet by the time a caller in the same handler invokes `savePlan`).
   * Resolves `false` (no-op, not an error) when another mutation is already in flight;
   * resolves `true` after a successful create/update; still throws on a genuine failure.
   */
  savePlan: (overrides?: { rotationIntervalMinutes?: number }) => Promise<boolean>;
  computeHalftimeRotation: () => PlannedRotation | null;
  /** Reactive (state-backed, not just a ref) flag — true while updateStartingLineup/
   * updateHalftimeLineup/savePlan has a mutation in flight. Exists alongside
   * mutationInFlightRef (kept for its own synchronous re-entrancy check) because a ref
   * alone can't be depended on to re-trigger an external effect (e.g. PlanTab's mount
   * auto-apply effect). */
  isMutating: boolean;
}

interface PlannerDraftState {
  rotationIntervalMinutes: number;
  startingLineup: Map<string, string>;
  halftimeLineup: Map<string, string>;
  selectedTimelineKey: string | null;
}

function parseStartingLineupFromPlan(startingLineupRaw: string | null | undefined): Map<string, string> {
  const startingLineup = new Map<string, string>();
  if (!startingLineupRaw) {
    return startingLineup;
  }

  try {
    const entries = JSON.parse(startingLineupRaw) as Array<{
      playerId: string;
      positionId: string;
    }>;
    for (const entry of entries) {
      startingLineup.set(entry.positionId, entry.playerId);
    }
  } catch (e) {
    console.error("[useGamePlanner] Failed to parse startingLineup:", e);
  }

  return startingLineup;
}

function lineupFromAssignments(assignments: LineupAssignment[]): Map<string, string> {
  const startingLineup = new Map<string, string>();
  for (const assignment of assignments) {
    if (assignment.positionId && assignment.playerId) {
      startingLineup.set(assignment.positionId, assignment.playerId);
    }
  }
  return startingLineup;
}

function serializeStartingLineup(lineup: Map<string, string>): string {
  return JSON.stringify(
    Array.from(lineup.entries())
      .map(([positionId, playerId]) => ({ playerId, positionId }))
      .sort((a, b) => a.positionId.localeCompare(b.positionId))
  );
}

/**
 * Fingerprint of the server-side plan state, with the planner's defaults applied to
 * nullable GamePlan fields. This is the value PlanTab sends as `expectedFingerprint`
 * on rotation writes, so the writer (GameManagement.handleUpdatePlannedRotations) must
 * use this same function — fingerprinting the raw nullable fields instead made every
 * rotation edit a false conflict whenever e.g. halftimeLineup was null (#210).
 */
export function computePlannerRemoteFingerprint(
  gamePlan: Pick<GamePlan, "startingLineup" | "halftimeLineup" | "rotationIntervalMinutes"> | null | undefined,
  plannedRotations: PlannedRotation[],
  startingLineupAssignments: LineupAssignment[]
): string {
  const startingLineupStr = gamePlan?.startingLineup
    ? (gamePlan.startingLineup as string)
    : serializeStartingLineup(lineupFromAssignments(startingLineupAssignments));

  return computeRevisionFingerprint(
    {
      startingLineup: startingLineupStr,
      halftimeLineup: (gamePlan?.halftimeLineup as string | null | undefined) ?? "[]",
      rotationIntervalMinutes: gamePlan?.rotationIntervalMinutes ?? 10,
    },
    plannedRotations
  );
}

export function useGamePlanner(
  game: Game,
  team: Team,
  gamePlan: GamePlan | null,
  plannedRotations: PlannedRotation[],
  startingLineupAssignments: LineupAssignment[]
): UseGamePlannerResult {
  const [draft, setDraft] = useState<PlannerDraftState>(() => {
    const startingLineup = gamePlan?.startingLineup
      ? parseStartingLineupFromPlan(gamePlan.startingLineup as string)
      : lineupFromAssignments(startingLineupAssignments);

    const halftimeLineup = parseHalftimeLineup(gamePlan?.halftimeLineup as string | null | undefined);

    return {
      rotationIntervalMinutes: gamePlan?.rotationIntervalMinutes || 10,
      startingLineup,
      halftimeLineup,
      selectedTimelineKey: null,
    };
  });

  const [dirtyKeys, setDirtyKeys] = useState<Set<keyof PlannerDraftState>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  const mutationInFlightRef = useRef(false);
  // A coach tapping several lineup dropdowns in quick succession fires
  // updateStartingLineup once per tap; a selection that lands while the
  // previous one is still writing used to be silently dropped (guard below
  // returned early before ever touching dirtyKeys/the backend), leaving the
  // plan permanently dirty with no way for "Save as template"/"Save Plan" to
  // ever re-enable short of a reload. Queue it instead so the in-flight call
  // picks it up once it finishes.
  const pendingStartingLineupRef = useRef<Map<string, string> | null>(null);
  // A3: reactive twin of mutationInFlightRef — set/cleared alongside the ref in
  // all three mutators below so external consumers (e.g. PlanTab's mount
  // auto-apply effect) can depend on it in their own effect deps.
  const [isMutating, setIsMutating] = useState(false);

  const remoteFingerprint = useMemo(
    () => computePlannerRemoteFingerprint(gamePlan, plannedRotations, startingLineupAssignments),
    [gamePlan, plannedRotations, startingLineupAssignments]
  );

  const localFingerprint = useMemo(() => {
    const startingLineupStr = serializeStartingLineup(draft.startingLineup);
    const halftimeLineupStr = serializeHalftimeLineup(draft.halftimeLineup);

    return computeRevisionFingerprint(
      {
        startingLineup: startingLineupStr,
        halftimeLineup: halftimeLineupStr,
        rotationIntervalMinutes: draft.rotationIntervalMinutes,
      },
      plannedRotations
    );
  }, [draft, plannedRotations]);

  const isLocked = game.status !== "scheduled";

  const assertScheduledStatus = useCallback(() => {
    if (game.status !== "scheduled") {
      throw new Error(`[useGamePlanner] Status ${game.status} does not permit mutations`);
    }
  }, [game.status]);

  const updateRotationInterval = useCallback(
    async (minutes: number) => {
      assertScheduledStatus();
      if (mutationInFlightRef.current) return;

      try {
        mutationInFlightRef.current = true;
        const clamped = Math.max(1, Math.min(minutes, 99));
        setDraft(prev => ({
          ...prev,
          rotationIntervalMinutes: clamped,
        }));
        setDirtyKeys(prev => new Set([...prev, "rotationIntervalMinutes"]));
      } finally {
        mutationInFlightRef.current = false;
      }
    },
    [assertScheduledStatus]
  );

  const updateStartingLineup = useCallback(
    async (lineup: Map<string, string>) => {
      assertScheduledStatus();
      if (mutationInFlightRef.current) {
        // A write is already in flight — queue this one rather than dropping
        // it; the in-flight call drains the queue below before it returns.
        pendingStartingLineupRef.current = lineup;
        return;
      }

      try {
        mutationInFlightRef.current = true;
        setIsMutating(true);
        setErrors([]);

        let currentLineup = lineup;
        let planId = gamePlan?.id;

        // Loop so a selection that arrives mid-write (queued above) is still
        // persisted, instead of being silently lost while this call was busy.
        for (;;) {
          // Optimistically update local state.
          setDraft(prev => ({ ...prev, startingLineup: new Map(currentLineup) }));
          setDirtyKeys(prev => new Set([...prev, "startingLineup"]));

          const freshGameResp = await client.models.Game.get({ id: game.id });
          const freshGame = freshGameResp?.data as Game | null;
          if (freshGame?.status !== "scheduled") {
            throw new Error(`Status changed during save: ${freshGame?.status || "unknown"}`);
          }

          const startingLineupStr = JSON.stringify(
            Array.from(currentLineup.entries()).map(([positionId, playerId]) => ({ playerId, positionId }))
          );
          const halftimeLineupStr = serializeHalftimeLineup(draft.halftimeLineup);

          if (!planId) {
            const user = await getCurrentUser();
            const createResult = await client.models.GamePlan.create({
              gameId: game.id,
              rotationIntervalMinutes: draft.rotationIntervalMinutes,
              totalRotations: 0,
              startingLineup: startingLineupStr,
              halftimeLineup: halftimeLineupStr,
              // A5: union with the team's existing coaches, not just this coach's id —
              // a single-id array locks a co-coach out of this GamePlan (CLAUDE.md).
              coaches: Array.from(new Set([...(team.coaches || []), user.userId])),
            } as Parameters<typeof client.models.GamePlan.create>[0]);
            const createdPlan = createResult?.data as GamePlan | null;
            if (!createdPlan?.id) throw new Error("Failed to create GamePlan");
            planId = createdPlan.id;
          } else {
            await client.models.GamePlan.update({
              id: planId,
              startingLineup: startingLineupStr,
              halftimeLineup: halftimeLineupStr,
              rotationIntervalMinutes: draft.rotationIntervalMinutes,
            });
          }

          if (!pendingStartingLineupRef.current) break;
          currentLineup = pendingStartingLineupRef.current;
          pendingStartingLineupRef.current = null;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrors([msg]);
        showError(msg);
        throw err;
      } finally {
        pendingStartingLineupRef.current = null;
        mutationInFlightRef.current = false;
        setIsMutating(false);
      }
    },
    [game, draft, gamePlan, team, assertScheduledStatus]
  );

  const updateHalftimeLineup = useCallback(
    async (lineup: Map<string, string>) => {
      assertScheduledStatus();
      if (mutationInFlightRef.current) return;

      try {
        mutationInFlightRef.current = true;
        setIsMutating(true);
        setErrors([]);

        // Optimistically update local state.
        setDraft(prev => ({
          ...prev,
          halftimeLineup: new Map(lineup),
        }));
        setDirtyKeys(prev => new Set([...prev, "halftimeLineup"]));

        const freshGameResp = await client.models.Game.get({ id: game.id });
        const freshGame = freshGameResp?.data as Game | null;
        if (freshGame?.status !== "scheduled") {
          throw new Error(`Status changed during save: ${freshGame?.status || "unknown"}`);
        }

        const startingLineupStr = JSON.stringify(
          Array.from(draft.startingLineup.entries()).map(([positionId, playerId]) => ({ playerId, positionId }))
        );
        const halftimeLineupStr = serializeHalftimeLineup(lineup);

        let planId = gamePlan?.id;
        if (!planId) {
          const user = await getCurrentUser();
          const createResult = await client.models.GamePlan.create({
            gameId: game.id,
            rotationIntervalMinutes: draft.rotationIntervalMinutes,
            totalRotations: 0,
            startingLineup: startingLineupStr,
            halftimeLineup: halftimeLineupStr,
            // A5: same coaches[] union fix as updateStartingLineup above.
            coaches: Array.from(new Set([...(team.coaches || []), user.userId])),
          } as Parameters<typeof client.models.GamePlan.create>[0]);
          const createdPlan = createResult?.data as GamePlan | null;
          if (!createdPlan?.id) throw new Error("Failed to create GamePlan");
          planId = createdPlan.id;
        } else {
          await client.models.GamePlan.update({
            id: planId,
            startingLineup: startingLineupStr,
            halftimeLineup: halftimeLineupStr,
            rotationIntervalMinutes: draft.rotationIntervalMinutes,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setErrors([msg]);
        showError(msg);
        throw err;
      } finally {
        mutationInFlightRef.current = false;
        setIsMutating(false);
      }
    },
    [game, draft, gamePlan, team, assertScheduledStatus]
  );

  const selectTimelineKey = useCallback((key: string | null) => {
    setDraft(prev => ({ ...prev, selectedTimelineKey: key }));
  }, []);

  const computeHalftimeRotation = useCallback((): PlannedRotation | null => {
    if (draft.startingLineup.size === 0) return null;

    const payload = projectHalftimeRotation(
      draft.startingLineup,
      draft.halftimeLineup
    );
    return {
      ...payload,
      id: "",
      gamePlanId: gamePlan?.id || "",
      coaches: team.coaches || [],
    } as unknown as PlannedRotation;
  }, [draft.startingLineup, draft.halftimeLineup, gamePlan, team]);

  const savePlan = useCallback(async (overrides?: { rotationIntervalMinutes?: number }): Promise<boolean> => {
    assertScheduledStatus();
    // Not an error — a normal "someone else's save/generate is already in
    // flight" signal. Callers (e.g. PlanTab's applyRotationSettingsAndGenerate)
    // treat `false` as "abort cleanly," not a failure.
    if (mutationInFlightRef.current) return false;

    try {
      mutationInFlightRef.current = true;
      setIsMutating(true);
      setErrors([]);

      const freshGameResp = await client.models.Game.get({ id: game.id });
      const freshGame = freshGameResp?.data as Game | null;
      if (freshGame?.status !== "scheduled") {
        throw new Error(
          `Status changed during save: ${freshGame?.status || "unknown"}`
        );
      }

      const rotationIntervalMinutes = overrides?.rotationIntervalMinutes ?? draft.rotationIntervalMinutes;

      if (rotationIntervalMinutes !== draft.rotationIntervalMinutes) {
        // An override (e.g. PlanTab's auto-apply-on-mount effect, or a dial
        // tap) persists a rotationIntervalMinutes that differs from the
        // current draft. Without mirroring it into local state here, the
        // draft stays on the old value forever — localFingerprint can then
        // never match remoteFingerprint once the write lands, which leaves
        // isDirty permanently stuck and "Save as template"/"Save Plan"
        // permanently disabled until a reload.
        setDraft(prev => ({ ...prev, rotationIntervalMinutes }));
        setDirtyKeys(prev => new Set([...prev, "rotationIntervalMinutes"]));
      }

      const startingLineupStr = JSON.stringify(
        Array.from(draft.startingLineup.entries()).map(([posId, playerId]) => ({
          playerId,
          positionId: posId,
        }))
      );
      const halftimeLineupStr = serializeHalftimeLineup(draft.halftimeLineup);

      let planId = gamePlan?.id;

      if (!planId) {
        const user = await getCurrentUser();
        const createResult = await client.models.GamePlan.create({
          gameId: game.id,
          rotationIntervalMinutes,
          totalRotations: 0,
          startingLineup: startingLineupStr,
          halftimeLineup: halftimeLineupStr,
          // A5: union with the team's existing coaches, not just this coach's id.
          coaches: Array.from(new Set([...(team.coaches || []), user.userId])),
        } as Parameters<typeof client.models.GamePlan.create>[0]);
        const createdPlan = createResult?.data as GamePlan | null;
        if (!createdPlan?.id) {
          throw new Error("Failed to create GamePlan");
        }
        planId = createdPlan.id;
      } else {
        await client.models.GamePlan.update({
          id: planId,
          rotationIntervalMinutes,
          startingLineup: startingLineupStr,
          halftimeLineup: halftimeLineupStr,
        });
      }

      const finalGameResp = await client.models.Game.get({ id: game.id });
      const finalGame = finalGameResp?.data as Game | null;
      if (finalGame?.status !== "scheduled") {
        throw new Error(
          `Status changed during save completion: ${finalGame?.status || "unknown"}`
        );
      }

      // Don't clear dirtyKeys here: the subscription hasn't delivered the
      // updated GamePlan yet, so `gamePlan` (and remoteFingerprint) still
      // reflect the pre-save value. Clearing now opens a window where the
      // hydration effect below sees dirtyKeys empty + remoteFingerprint !==
      // localFingerprint and "rehydrates" draft.rotationIntervalMinutes back
      // to the stale remote value — reverting a dial pick made right after a
      // previous one (e.g. Often -> Normally snaps back to Often) before the
      // subscription round-trip completes. Leave dirtyKeys dirty; the effect
      // already clears it itself once remoteFingerprint catches up.
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setErrors([msg]);
      showError(msg);
      throw err;
    } finally {
      mutationInFlightRef.current = false;
      setIsMutating(false);
    }
  }, [game, draft, gamePlan, team, assertScheduledStatus]);

  useEffect(() => {
    if (dirtyKeys.size > 0) {
      // If remote fingerprint has caught up with our local draft, the subscription confirmed
      // our save. Clear the dirty guard so future remote changes can rehydrate normally.
      if (remoteFingerprint === localFingerprint) {
        setDirtyKeys(new Set());
      }
      return;
    }

    if (remoteFingerprint === localFingerprint) {
      return;
    }

    const startingLineup = gamePlan?.startingLineup
      ? parseStartingLineupFromPlan(gamePlan.startingLineup as string)
      : lineupFromAssignments(startingLineupAssignments);

    const halftimeLineup = parseHalftimeLineup(gamePlan?.halftimeLineup as string | null | undefined);

    setDraft((prev) => {
      let hasChanges = false;
      if (prev.rotationIntervalMinutes !== (gamePlan?.rotationIntervalMinutes || 10)) {
        hasChanges = true;
      }

      if (!hasChanges) {
        if (prev.startingLineup.size !== startingLineup.size) {
          hasChanges = true;
        } else {
          for (const [k, v] of startingLineup.entries()) {
            if (prev.startingLineup.get(k) !== v) {
              hasChanges = true;
              break;
            }
          }
        }
      }

      if (!hasChanges) {
        if (prev.halftimeLineup.size !== halftimeLineup.size) {
          hasChanges = true;
        } else {
          for (const [k, v] of halftimeLineup.entries()) {
            if (prev.halftimeLineup.get(k) !== v) {
              hasChanges = true;
              break;
            }
          }
        }
      }

      if (!hasChanges) {
        return prev;
      }

      return {
        ...prev,
        rotationIntervalMinutes: gamePlan?.rotationIntervalMinutes || 10,
        startingLineup,
        halftimeLineup,
      };
    });
  }, [gamePlan, plannedRotations, remoteFingerprint, localFingerprint, dirtyKeys, startingLineupAssignments]);

  return {
    draft: {
      rotationIntervalMinutes: draft.rotationIntervalMinutes,
      startingLineup: draft.startingLineup,
      halftimeLineup: draft.halftimeLineup,
      selectedTimelineKey: draft.selectedTimelineKey,
    },
    isDirty: dirtyKeys.size > 0,
    remoteFingerprint,
    localFingerprint,
    isLocked,
    errors,
    updateRotationInterval,
    updateStartingLineup,
    updateHalftimeLineup,
    selectTimelineKey,
    savePlan,
    computeHalftimeRotation,
    isMutating,
  };
}
