import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGamePlanner } from "./useGamePlanner";
import type { Game, GamePlan, LineupAssignment, Team } from "../types";

const { mockGameGet, mockGamePlanCreate, mockGamePlanUpdate } = vi.hoisted(() => ({
  mockGameGet: vi.fn(),
  mockGamePlanCreate: vi.fn(),
  mockGamePlanUpdate: vi.fn(),
}));

vi.mock("aws-amplify/data", () => ({
  generateClient: vi.fn(() => ({
    models: {
      Game: { get: mockGameGet },
      GamePlan: {
        create: mockGamePlanCreate,
        update: mockGamePlanUpdate,
      },
    },
  })),
}));

vi.mock("aws-amplify/auth", () => ({
  getCurrentUser: vi.fn(async () => ({ userId: "coach-1" })),
}));

vi.mock("../../../utils/toast", () => ({
  showError: vi.fn(),
}));

function createGamePlan(startingPlayerId: string, interval = 10): GamePlan {
  return {
    id: "plan-1",
    gameId: "game-1",
    rotationIntervalMinutes: interval,
    startingLineup: JSON.stringify([{ positionId: "pos-1", playerId: startingPlayerId }]),
    halftimeLineup: JSON.stringify([{ positionId: "pos-1", playerId: "player-9" }]),
  } as GamePlan;
}

function createAssignments(playerId: string): LineupAssignment[] {
  return [
    {
      id: `assignment-${playerId}`,
      gameId: "game-1",
      positionId: "pos-1",
      playerId,
      isStarter: true,
    } as LineupAssignment,
  ];
}

describe("useGamePlanner", () => {
  const game = {
    id: "game-1",
    status: "scheduled",
  } as Game;

  const team = {
    id: "team-1",
    coaches: ["coach-1"],
  } as Team;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGameGet.mockResolvedValue({ data: { id: "game-1", status: "scheduled" } });
    mockGamePlanCreate.mockResolvedValue({ data: { id: "plan-1" } });
    mockGamePlanUpdate.mockResolvedValue({ data: { id: "plan-1" } });
  });

  it("preserves selectedTimelineKey across rehydrate", () => {
    const { result, rerender } = renderHook(
      ({ gamePlan, assignments }) => useGamePlanner(game, team, gamePlan, [], assignments),
      {
        initialProps: {
          gamePlan: createGamePlan("player-1", 10),
          assignments: createAssignments("player-1"),
        },
      }
    );

    act(() => {
      result.current.selectTimelineKey("halftime");
    });

    expect(result.current.draft.selectedTimelineKey).toBe("halftime");

    rerender({
      gamePlan: createGamePlan("player-2", 12),
      assignments: createAssignments("player-2"),
    });

    expect(result.current.draft.selectedTimelineKey).toBe("halftime");
    expect(result.current.draft.startingLineup.get("pos-1")).toBe("player-2");
  });

  it("rehydrates clean no-plan draft from latest startingLineupAssignments", () => {
    const { result, rerender } = renderHook(
      ({ assignments }) => useGamePlanner(game, team, null, [], assignments),
      {
        initialProps: {
          assignments: createAssignments("player-1"),
        },
      }
    );

    expect(result.current.draft.startingLineup.get("pos-1")).toBe("player-1");

    rerender({ assignments: createAssignments("player-2") });

    expect(result.current.draft.startingLineup.get("pos-1")).toBe("player-2");
  });

  it("does not clobber dirty local edits during rehydrate attempts", async () => {
    const { result, rerender } = renderHook(
      ({ assignments }) => useGamePlanner(game, team, null, [], assignments),
      {
        initialProps: {
          assignments: createAssignments("player-1"),
        },
      }
    );

    await act(async () => {
      await result.current.updateRotationInterval(12);
    });

    expect(result.current.isDirty).toBe(true);
    expect(result.current.draft.rotationIntervalMinutes).toBe(12);

    rerender({ assignments: createAssignments("player-2") });

    expect(result.current.draft.rotationIntervalMinutes).toBe(12);
    expect(result.current.draft.startingLineup.get("pos-1")).toBe("player-1");
  });

  it("updateHalftimeLineup creates a GamePlan when none exists and preserves selectedTimelineKey", async () => {
    const { result } = renderHook(
      ({ assignments }) => useGamePlanner(game, team, null, [], assignments),
      { initialProps: { assignments: createAssignments("player-1") } }
    );

    act(() => {
      result.current.selectTimelineKey("halftime");
    });

    expect(result.current.draft.selectedTimelineKey).toBe("halftime");

    const newLineup = new Map([["pos-1", "player-2"]]);
    await act(async () => {
      await result.current.updateHalftimeLineup(newLineup);
    });

    expect(mockGamePlanCreate).toHaveBeenCalledTimes(1);
    expect(mockGamePlanUpdate).not.toHaveBeenCalled();
    expect(result.current.draft.halftimeLineup.get("pos-1")).toBe("player-2");
    expect(result.current.draft.selectedTimelineKey).toBe("halftime");
  });

  it("does not overwrite draft when gamePlan prop is stale after a save", async () => {
    const { result, rerender } = renderHook(
      ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
        useGamePlanner(game, team, gamePlan, [], assignments),
      {
        initialProps: {
          gamePlan: createGamePlan("player-1", 10),
          assignments: createAssignments("player-1"),
        },
      }
    );

    const newLineup = new Map([["pos-1", "player-2"]]);
    await act(async () => {
      await result.current.updateHalftimeLineup(newLineup);
    });

    expect(result.current.draft.halftimeLineup.get("pos-1")).toBe("player-2");

    rerender({
      gamePlan: createGamePlan("player-1", 10),
      assignments: createAssignments("player-1"),
    });

    expect(result.current.draft.halftimeLineup.get("pos-1")).toBe("player-2");
  });

  // A3/A5: savePlan override contract, isMutating reactive state, coaches[] union fix.
  describe("savePlan overrides / isMutating / coaches[] union (A3/A5)", () => {
    it("savePlan({ rotationIntervalMinutes: N }) persists N, not draft.rotationIntervalMinutes, and resolves true", async () => {
      const { result } = renderHook(
        ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
          useGamePlanner(game, team, gamePlan, [], assignments),
        {
          initialProps: {
            gamePlan: createGamePlan("player-1", 10),
            assignments: createAssignments("player-1"),
          },
        }
      );

      // draft.rotationIntervalMinutes is 10 (from the GamePlan); override with 7.
      let saveResult: boolean | undefined;
      await act(async () => {
        saveResult = await result.current.savePlan({ rotationIntervalMinutes: 7 });
      });

      expect(saveResult).toBe(true);
      expect(mockGamePlanUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ rotationIntervalMinutes: 7 })
      );
    });

    it("savePlan({ rotationIntervalMinutes: N }) called directly (no prior updateRotationInterval) mirrors N into draft, so isDirty can still clear once the subscription catches up", async () => {
      // Reproduces PlanTab's auto-apply-on-mount effect, which calls
      // planner.savePlan({ rotationIntervalMinutes }) directly with a computed
      // value, never going through updateRotationInterval first. Before this
      // fix, savePlan never touched draft.rotationIntervalMinutes itself, so
      // the draft stayed on the old value forever — localFingerprint could
      // then never match remoteFingerprint once the write landed, leaving
      // isDirty (and "Save as template"/"Save Plan") permanently stuck.
      const { result, rerender } = renderHook(
        ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
          useGamePlanner(game, team, gamePlan, [], assignments),
        {
          initialProps: {
            gamePlan: createGamePlan("player-1", 10),
            assignments: createAssignments("player-1"),
          },
        }
      );

      await act(async () => {
        await result.current.savePlan({ rotationIntervalMinutes: 7 });
      });

      expect(result.current.draft.rotationIntervalMinutes).toBe(7);

      // Subscription catches up with the persisted value.
      rerender({
        gamePlan: createGamePlan("player-1", 7),
        assignments: createAssignments("player-1"),
      });

      expect(result.current.isDirty).toBe(false);
    });

    it("savePlan() with no argument keeps today's behavior (persists draft.rotationIntervalMinutes) and resolves true", async () => {
      const { result } = renderHook(
        ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
          useGamePlanner(game, team, gamePlan, [], assignments),
        {
          initialProps: {
            gamePlan: createGamePlan("player-1", 10),
            assignments: createAssignments("player-1"),
          },
        }
      );

      let saveResult: boolean | undefined;
      await act(async () => {
        saveResult = await result.current.savePlan();
      });

      expect(saveResult).toBe(true);
      expect(mockGamePlanUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ rotationIntervalMinutes: 10 })
      );
    });

    it("does not revert rotationIntervalMinutes to a stale gamePlan prop after savePlan (dial-tap regression)", async () => {
      // Reproduces "selecting Often saves, then selecting Normally snaps back
      // to Often": savePlan used to clear dirtyKeys unconditionally on
      // success, before the gamePlan subscription prop actually caught up.
      // If the rerender below (simulating that lag) overwrites draft back to
      // the pre-save value, the regression is back.
      const { result, rerender } = renderHook(
        ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
          useGamePlanner(game, team, gamePlan, [], assignments),
        {
          initialProps: {
            gamePlan: createGamePlan("player-1", 10),
            assignments: createAssignments("player-1"),
          },
        }
      );

      // Mirrors handleIntensitySelect: updateRotationInterval syncs the local
      // draft first, then savePlan persists it.
      await act(async () => {
        await result.current.updateRotationInterval(7);
        await result.current.savePlan({ rotationIntervalMinutes: 7 });
      });

      expect(result.current.draft.rotationIntervalMinutes).toBe(7);

      // Subscription hasn't delivered the updated GamePlan yet — same stale
      // rotationIntervalMinutes: 10 as before the save.
      rerender({
        gamePlan: createGamePlan("player-1", 10),
        assignments: createAssignments("player-1"),
      });

      expect(result.current.draft.rotationIntervalMinutes).toBe(7);

      // Once the subscription actually catches up, the draft should still
      // read 7 (now backed by remote, not just the dirty guard).
      rerender({
        gamePlan: createGamePlan("player-1", 7),
        assignments: createAssignments("player-1"),
      });

      expect(result.current.draft.rotationIntervalMinutes).toBe(7);
      expect(result.current.isDirty).toBe(false);
    });

    it("savePlan() resolves false and performs no mutation when a mutation is already in flight", async () => {
      // Make the Game.get call hang so updateStartingLineup's mutation stays in flight.
      let resolveGameGet: ((value: { data: { id: string; status: string } }) => void) | null = null;
      mockGameGet.mockImplementation(
        () => new Promise((resolve) => { resolveGameGet = resolve; })
      );

      const { result } = renderHook(
        ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
          useGamePlanner(game, team, gamePlan, [], assignments),
        {
          initialProps: {
            gamePlan: createGamePlan("player-1", 10),
            assignments: createAssignments("player-1"),
          },
        }
      );

      let firstCallResolved = false;
      let secondResult: boolean | undefined;
      act(() => {
        void result.current.updateStartingLineup(new Map([["pos-1", "player-1"]])).then(() => {
          firstCallResolved = true;
        });
      });

      await act(async () => {
        secondResult = await result.current.savePlan();
      });

      expect(secondResult).toBe(false);
      expect(mockGamePlanUpdate).not.toHaveBeenCalled();
      expect(mockGamePlanCreate).not.toHaveBeenCalled();

      // Clean up the still-pending first call so it doesn't leak into other tests.
      await act(async () => {
        resolveGameGet?.({ data: { id: "game-1", status: "scheduled" } });
      });
      expect(firstCallResolved).toBe(true);
    });

    it("updateStartingLineup queues (rather than silently drops) a selection that arrives while a previous one is still writing", async () => {
      // A coach tapping several lineup dropdowns in quick succession fires
      // updateStartingLineup once per tap. Before this fix, a call that landed
      // while the previous one's Game.get was still pending was silently
      // dropped (no state change, no error, no retry), leaving the plan
      // permanently dirty since the backend never saw that position's pick.
      let resolveGameGet: ((value: { data: { id: string; status: string } }) => void) | null = null;
      mockGameGet.mockImplementation(
        () => new Promise((resolve) => { resolveGameGet = resolve; })
      );

      const { result } = renderHook(
        ({ assignments }) => useGamePlanner(game, team, null, [], assignments),
        { initialProps: { assignments: createAssignments("player-1") } }
      );

      let firstCallResolved = false;
      act(() => {
        void result.current.updateStartingLineup(new Map([["pos-1", "player-1"]])).then(() => {
          firstCallResolved = true;
        });
      });

      // Fires while the first call's Game.get is still pending — must be
      // queued, not dropped.
      act(() => {
        void result.current.updateStartingLineup(new Map([["pos-1", "player-1"], ["pos-2", "player-2"]]));
      });

      await act(async () => {
        resolveGameGet?.({ data: { id: "game-1", status: "scheduled" } });
        // The queued second write makes its own Game.get call once dequeued —
        // let every later call resolve immediately.
        mockGameGet.mockResolvedValue({ data: { id: "game-1", status: "scheduled" } });
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
      });

      expect(firstCallResolved).toBe(true);
      // First write (no gamePlan yet) creates the GamePlan; the queued second
      // write, dequeued once the first finishes, updates that same plan —
      // if it had been silently dropped, this update would never happen.
      expect(mockGamePlanCreate).toHaveBeenCalledTimes(1);
      expect(mockGamePlanUpdate).toHaveBeenCalledTimes(1);
      const lastPayload = mockGamePlanUpdate.mock.calls[mockGamePlanUpdate.mock.calls.length - 1][0] as {
        startingLineup: string;
      };
      expect(JSON.parse(lastPayload.startingLineup)).toEqual(
        expect.arrayContaining([
          { playerId: "player-1", positionId: "pos-1" },
          { playerId: "player-2", positionId: "pos-2" },
        ])
      );
      expect(result.current.isMutating).toBe(false);
    });

    it("savePlan's create branch writes coaches as the union of team.coaches and the current user's id, not [user.userId] alone", async () => {
      const multiCoachTeam = { id: "team-1", coaches: ["coach-1", "coach-2"] } as Team;
      const { result } = renderHook(
        ({ assignments }) => useGamePlanner(game, multiCoachTeam, null, [], assignments),
        { initialProps: { assignments: createAssignments("player-1") } }
      );

      await act(async () => {
        await result.current.savePlan();
      });

      expect(mockGamePlanCreate).toHaveBeenCalledWith(
        expect.objectContaining({ coaches: expect.arrayContaining(["coach-1", "coach-2"]) })
      );
      const payload = mockGamePlanCreate.mock.calls[0][0] as { coaches: string[] };
      expect(new Set(payload.coaches)).toEqual(new Set(["coach-1", "coach-2"]));
    });

    it("isMutating is false at rest, becomes true synchronously once a mutator is invoked, and returns to false after it settles", async () => {
      // Only the FIRST Game.get call hangs — savePlan calls Game.get twice
      // (fresh-status check + final-status check), so subsequent calls must
      // resolve normally or the second call would hang forever.
      let resolveFirstGameGet: ((value: { data: { id: string; status: string } }) => void) | null = null;
      mockGameGet.mockImplementationOnce(
        () => new Promise((resolve) => { resolveFirstGameGet = resolve; })
      );

      const { result } = renderHook(
        ({ gamePlan, assignments }: { gamePlan: GamePlan | null; assignments: LineupAssignment[] }) =>
          useGamePlanner(game, team, gamePlan, [], assignments),
        {
          initialProps: {
            gamePlan: createGamePlan("player-1", 10),
            assignments: createAssignments("player-1"),
          },
        }
      );

      expect(result.current.isMutating).toBe(false);

      let pending: Promise<void>;
      act(() => {
        pending = result.current.savePlan().then(() => undefined);
      });

      expect(result.current.isMutating).toBe(true);

      await act(async () => {
        resolveFirstGameGet?.({ data: { id: "game-1", status: "scheduled" } });
        await pending;
      });

      expect(result.current.isMutating).toBe(false);
    });

    it("updateStartingLineup's GamePlan.create call writes coaches as the union of team.coaches and the current user's id", async () => {
      const multiCoachTeam = { id: "team-1", coaches: ["coach-1", "coach-2"] } as Team;
      const { result } = renderHook(
        ({ assignments }) => useGamePlanner(game, multiCoachTeam, null, [], assignments),
        { initialProps: { assignments: createAssignments("player-1") } }
      );

      await act(async () => {
        await result.current.updateStartingLineup(new Map([["pos-1", "player-2"]]));
      });

      expect(mockGamePlanCreate).toHaveBeenCalledTimes(1);
      const payload = mockGamePlanCreate.mock.calls[0][0] as { coaches: string[] };
      expect(new Set(payload.coaches)).toEqual(new Set(["coach-1", "coach-2"]));
    });

    it("updateHalftimeLineup's GamePlan.create call writes coaches as the union of team.coaches and the current user's id", async () => {
      const multiCoachTeam = { id: "team-1", coaches: ["coach-1", "coach-2"] } as Team;
      const { result } = renderHook(
        ({ assignments }) => useGamePlanner(game, multiCoachTeam, null, [], assignments),
        { initialProps: { assignments: createAssignments("player-1") } }
      );

      await act(async () => {
        await result.current.updateHalftimeLineup(new Map([["pos-1", "player-2"]]));
      });

      expect(mockGamePlanCreate).toHaveBeenCalledTimes(1);
      const payload = mockGamePlanCreate.mock.calls[0][0] as { coaches: string[] };
      expect(new Set(payload.coaches)).toEqual(new Set(["coach-1", "coach-2"]));
    });
  });
});
