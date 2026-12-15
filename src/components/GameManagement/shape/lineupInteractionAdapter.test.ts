import { describe, expect, it, vi } from "vitest";
import {
  createLineupInteractionAdapter,
  getPreferredPositionFit,
  playerHasPreferredPositions,
  playerPreferredForPosition,
  sortBenchPlayersByPriority,
} from "./lineupInteractionAdapter";
import type { FormationPosition, PlayerWithRoster } from "../types";

function makePosition(id: string): FormationPosition {
  return {
    id,
    positionName: id,
    abbreviation: id,
  } as unknown as FormationPosition;
}

function makePlayer(id: string, playerNumber: number, preferredPositions = ""): PlayerWithRoster {
  return {
    id,
    firstName: id,
    lastName: "Player",
    playerNumber,
    preferredPositions,
    isActive: true,
  } as unknown as PlayerWithRoster;
}

describe("lineupInteractionAdapter", () => {
  it("uses substitution flow for scheduled empty-node taps", () => {
    const onSubstitute = vi.fn();
    const onQuickReplace = vi.fn();
    const onStarterLimitReached = vi.fn();
    const adapter = createLineupInteractionAdapter({
      gameStatus: "scheduled",
      startersCount: 2,
      maxStarters: 7,
      onSubstitute,
      onQuickReplace,
      onStarterLimitReached,
    });

    adapter.getEmptyNodeInteraction(makePosition("pos-1")).onTap();
    expect(onSubstitute).toHaveBeenCalledWith(expect.objectContaining({ id: "pos-1" }));
    expect(onQuickReplace).not.toHaveBeenCalled();
    expect(onStarterLimitReached).not.toHaveBeenCalled();
  });

  it("prevents empty-node taps when at max starters", () => {
    const onSubstitute = vi.fn();
    const onQuickReplace = vi.fn();
    const onStarterLimitReached = vi.fn();
    const adapter = createLineupInteractionAdapter({
      gameStatus: "halftime",
      startersCount: 7,
      maxStarters: 7,
      onSubstitute,
      onQuickReplace,
      onStarterLimitReached,
    });

    adapter.getEmptyNodeInteraction(makePosition("pos-2")).onTap();
    expect(onSubstitute).not.toHaveBeenCalled();
    expect(onStarterLimitReached).toHaveBeenCalledWith("Maximum 7 starters allowed");
  });

  it("keeps in-progress assigned taps routed to substitution flow", () => {
    const onSubstitute = vi.fn();
    const onQuickReplace = vi.fn();
    const adapter = createLineupInteractionAdapter({
      gameStatus: "in-progress",
      startersCount: 7,
      maxStarters: 7,
      onSubstitute,
      onQuickReplace,
      onStarterLimitReached: vi.fn(),
    });

    adapter.getAssignedNodeInteraction(makePosition("pos-3")).onTap();
    expect(onSubstitute).toHaveBeenCalledWith(expect.objectContaining({ id: "pos-3" }));
    expect(onQuickReplace).not.toHaveBeenCalled();
  });

  it("routes assigned scheduled taps to quick-replace flow", () => {
    const onSubstitute = vi.fn();
    const onQuickReplace = vi.fn();
    const adapter = createLineupInteractionAdapter({
      gameStatus: "scheduled",
      startersCount: 2,
      maxStarters: 7,
      onSubstitute,
      onQuickReplace,
      onStarterLimitReached: vi.fn(),
    });

    adapter.getAssignedNodeInteraction(makePosition("pos-4")).onTap();
    expect(onQuickReplace).toHaveBeenCalledWith(expect.objectContaining({ id: "pos-4" }));
    expect(onSubstitute).not.toHaveBeenCalled();
  });

  it("sorts bench by play time then positional fit tie-break", () => {
    const players = [
      makePlayer("p1", 11, "pos-cm"),
      makePlayer("p2", 7, "pos-rb"),
      makePlayer("p3", 4, ""),
    ];

    const sorted = sortBenchPlayersByPriority({
      benchPlayers: players,
      currentPositionId: "pos-rb",
      getPlayTimeSeconds: () => 300,
    });

    expect(sorted.map((player) => player.id)).toEqual(["p2", "p3", "p1"]);
  });

  it("sorts ties deterministically by player number then player id", () => {
    const players = [
      makePlayer("p2", 8, ""),
      makePlayer("p1", 8, ""),
      makePlayer("p4", 9, ""),
      makePlayer("p3", 8, ""),
    ];

    const sorted = sortBenchPlayersByPriority({
      benchPlayers: players,
      getPlayTimeSeconds: () => 120,
    });

    expect(sorted.map((player) => player.id)).toEqual(["p1", "p2", "p3", "p4"]);
  });

  it("treats empty or missing preferred positions as not configured", () => {
    expect(playerHasPreferredPositions(makePlayer("p1", 1, ""))).toBe(false);
    expect(playerHasPreferredPositions(makePlayer("p2", 2, "   "))).toBe(false);
    expect(
      playerHasPreferredPositions({ preferredPositions: undefined } as Pick<PlayerWithRoster, "preferredPositions">),
    ).toBe(false);
    expect(
      playerHasPreferredPositions({ preferredPositions: null } as Pick<PlayerWithRoster, "preferredPositions">),
    ).toBe(false);
  });

  it("matches position only when configured preferred positions include the id", () => {
    const player = makePlayer("p1", 1, "pos-rb, pos-cm");
    expect(playerHasPreferredPositions(player)).toBe(true);
    expect(playerPreferredForPosition(player, "pos-rb")).toBe(true);
    expect(playerPreferredForPosition(player, "pos-gk")).toBe(false);
  });

  it("playerPreferredForPosition/bench comparator are unaffected when learnedPositionIds is absent", () => {
    const player = makePlayer("p1", 1, "pos-rb");
    expect(playerPreferredForPosition(player, "pos-rb")).toBe(true);

    const players = [
      makePlayer("p1", 11, "pos-cm"),
      makePlayer("p2", 7, "pos-rb"),
      makePlayer("p3", 4, ""),
    ];
    const sorted = sortBenchPlayersByPriority({
      benchPlayers: players,
      currentPositionId: "pos-rb",
      getPlayTimeSeconds: () => 300,
    });
    expect(sorted.map((player) => player.id)).toEqual(["p2", "p3", "p1"]);
  });

  describe("getPreferredPositionFit", () => {
    it("returns 'hand-set' when the hand-set preferredPositions covers the position", () => {
      const player = { preferredPositions: "pos-rb", learnedPositionIds: ["pos-cm"] } as Pick<
        PlayerWithRoster,
        "preferredPositions" | "learnedPositionIds"
      >;
      expect(getPreferredPositionFit(player, "pos-rb")).toBe("hand-set");
    });

    it("returns 'learned' when only learned data covers the position (no hand-set preference)", () => {
      const player = { preferredPositions: "", learnedPositionIds: ["pos-cm"] } as Pick<
        PlayerWithRoster,
        "preferredPositions" | "learnedPositionIds"
      >;
      expect(getPreferredPositionFit(player, "pos-cm")).toBe("learned");
    });

    it("returns null when neither hand-set nor learned data covers the position", () => {
      const player = { preferredPositions: "pos-rb", learnedPositionIds: ["pos-cm"] } as Pick<
        PlayerWithRoster,
        "preferredPositions" | "learnedPositionIds"
      >;
      expect(getPreferredPositionFit(player, "pos-gk")).toBeNull();
    });

    it("returns null when hand-set is present but doesn't cover the position, even if learned does (hand-set wins verbatim)", () => {
      const player = { preferredPositions: "pos-rb", learnedPositionIds: ["pos-gk"] } as Pick<
        PlayerWithRoster,
        "preferredPositions" | "learnedPositionIds"
      >;
      expect(getPreferredPositionFit(player, "pos-gk")).toBeNull();
    });
  });
  it("flags a locked empty position and keeps the halftime tap routed to substitution", () => {
    const onSubstitute = vi.fn();
    const adapter = createLineupInteractionAdapter({
      gameStatus: "halftime",
      startersCount: 2,
      maxStarters: 7,
      onSubstitute,
      onQuickReplace: vi.fn(),
      onStarterLimitReached: vi.fn(),
      lockedPositionIds: new Set(["cb"]),
    });

    const locked = adapter.getEmptyNodeInteraction(makePosition("cb"));
    expect(locked.locked).toBe(true);
    expect(locked.title).toMatch(/red card/i);
    locked.onTap();
    expect(onSubstitute).toHaveBeenCalledTimes(1);

    expect(adapter.getEmptyNodeInteraction(makePosition("st")).locked).toBe(false);
  });

  it("leaves a locked empty position untappable mid-game", () => {
    const adapter = createLineupInteractionAdapter({
      gameStatus: "in-progress",
      startersCount: 2,
      maxStarters: 7,
      onSubstitute: vi.fn(),
      onQuickReplace: vi.fn(),
      onStarterLimitReached: vi.fn(),
      lockedPositionIds: new Set(["cb"]),
    });
    const locked = adapter.getEmptyNodeInteraction(makePosition("cb"));
    expect(locked.canTap).toBe(false);
    expect(locked.locked).toBe(true);
  });
});
