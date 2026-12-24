/* eslint-disable @typescript-eslint/no-explicit-any */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanTab, RotationSubstitutionsList } from "./PlanTab";
import { UIVersionProvider } from "../../contexts/UIVersionContext";
import type {
  FormationPosition,
  Game,
  GamePlan,
  LineupAssignment,
  PlannedRotation,
  Team,
} from "./types";

Element.prototype.scrollIntoView = vi.fn();

const { mockConfirm, mockExportRotationPlanLocally } = vi.hoisted(() => ({
  mockConfirm: vi.fn().mockResolvedValue(true),
  mockExportRotationPlanLocally: vi.fn().mockReturnValue({ filename: "game-1.rotation-plan.csv" }),
}));

const { mockShowSuccess, mockShowError } = vi.hoisted(() => ({
  mockShowSuccess: vi.fn(),
  mockShowError: vi.fn(),
}));

vi.mock("../../utils/toast", () => ({
  showSuccess: mockShowSuccess,
  showError: mockShowError,
  showWarning: vi.fn(),
  showInfo: vi.fn(),
}));

vi.mock("./shape/exportRotationPlan", () => ({
  exportRotationPlanLocally: mockExportRotationPlanLocally,
}));

vi.mock("../ConfirmModal", () => ({
  useConfirm: () => mockConfirm,
}));

vi.mock("./hooks/useGamePlanner", () => ({
  useGamePlanner: vi.fn(),
}));

vi.mock("../PlayerAvailabilityGrid", () => ({
  PlayerAvailabilityGrid: () => <div data-testid="player-availability-grid" />,
}));

vi.mock("./LineupPanel", () => ({
  LineupPanel: () => <div data-testid="lineup-panel" />,
}));

vi.mock("./PlannerLineupView", () => ({
  PlannerLineupView: ({ onPositionAssign, displayLineup, positions, players, isReadOnly }: any) => (
    <div data-testid="planner-lineup-view">
      {positions.map((pos: any) => {
        const posLabel = pos.abbreviation || pos.positionName || "Position";
        const assignedPlayerId =
          (displayLineup instanceof Map ? displayLineup.get(pos.id) : displayLineup?.[pos.id]) ?? "";
        if (isReadOnly) {
          const player = players.find((p: any) => p.id === assignedPlayerId);
          return (
            <span key={pos.id}>
              {player
                ? `${player.firstName ?? ""} ${player.lastName ?? ""}`.trim() || player.id
                : "Unassigned"}
            </span>
          );
        }
        return (
          <select
            key={pos.id}
            data-testid={`position-select-${pos.id}`}
            aria-label={`Player for ${posLabel}`}
            value={assignedPlayerId}
            onChange={(e) => onPositionAssign?.(pos.id, e.target.value)}
          >
            <option value="">Unassigned</option>
            {players.map((p: any) => (
              <option key={p.id} value={p.id}>
                {`${p.firstName ?? ""} ${p.lastName ?? ""}`.trim() || p.id}
              </option>
            ))}
          </select>
        );
      })}
    </div>
  ),
}));

import { useGamePlanner } from "./hooks/useGamePlanner";

describe("PlanTab", () => {
  const mockGame: Game = {
    id: "game-1",
    status: "scheduled",
    halfLengthMinutes: 30,
  } as Game;

  const mockTeam: Team = {
    id: "team-1",
    coaches: ["coach-1"],
    halfLengthMinutes: 30,
    formation: {
      positions: [
        { id: "pos-1", name: "Forward", abbreviation: "FW" },
        { id: "pos-2", name: "Midfielder", abbreviation: "MF" },
      ],
    } as any,
  } as Team;

  const mockPlayers = [
    { id: "player-1", firstName: "Player", lastName: "One" },
    { id: "player-2", firstName: "Player", lastName: "Two" },
    { id: "player-3", firstName: "Player", lastName: "Three" },
  ];

  const mockPositions: FormationPosition[] = [
    { id: "pos-1", name: "Forward", abbreviation: "FW" } as FormationPosition,
    { id: "pos-2", name: "Midfielder", abbreviation: "MF" } as FormationPosition,
  ];

  const mockLineup: LineupAssignment[] = [
    { positionId: "pos-1", playerId: "player-1", isStarter: true } as LineupAssignment,
    { positionId: "pos-2", playerId: "player-2", isStarter: true } as LineupAssignment,
  ];

  const mockPlannedRotations: PlannedRotation[] = [
    {
      id: "rot-1",
      half: 1,
      gameMinute: 10,
      rotationNumber: 1,
      plannedSubstitutions: JSON.stringify([
        {
          playerOutId: "player-1",
          playerInId: "player-3",
          positionId: "pos-1",
        },
      ]),
    } as PlannedRotation,
  ];

  const mockGamePlan: GamePlan = {
    id: "plan-1",
    gameId: "game-1",
    startingLineup: JSON.stringify([
      { positionId: "pos-1", playerId: "player-1" },
      { positionId: "pos-2", playerId: "player-2" },
    ]),
    halftimeLineup: JSON.stringify([
      { positionId: "pos-1", playerId: "player-1" },
      { positionId: "pos-2", playerId: "player-3" },
    ]),
    rotationIntervalMinutes: 10,
  } as GamePlan;

  const mockPlannerResult = {
    draft: {
      rotationIntervalMinutes: 10,
      startingLineup: new Map([
        ["pos-1", "player-1"],
        ["pos-2", "player-2"],
      ]),
      halftimeLineup: new Map(), // empty — no explicit HT overrides in default scenario
      selectedTimelineKey: null,
    },
    isDirty: false,
    remoteFingerprint: "remote-fp",
    localFingerprint: "local-fp",
    isLocked: false,
    errors: [],
    updateRotationInterval: vi.fn().mockResolvedValue(undefined),
    updateHalftimeLineup: vi.fn().mockResolvedValue(undefined),
    selectTimelineKey: vi.fn(),
    savePlan: vi.fn().mockResolvedValue(undefined),
    updateStartingLineup: vi.fn().mockResolvedValue(undefined),
    computeHalftimeRotation: vi.fn().mockReturnValue(null),
    isMutating: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirm.mockResolvedValue(true);
    (useGamePlanner as any).mockReturnValue(mockPlannerResult);
  });

  const defaultProps = {
    readOnly: false,
    gamePlan: mockGamePlan,
    plannedRotations: mockPlannedRotations,
    planConflicts: [],
    isRecalculating: false,
    onRecalculateRotations: vi.fn(),
    gameState: mockGame,
    game: mockGame,
    team: mockTeam,
    players: mockPlayers as any,
    positions: mockPositions,
    lineup: mockLineup,
    playTimeRecords: [],
    currentTime: 0,
    onSubstitute: vi.fn(),
    mutations: {} as any,
    currentUserId: "coach-1",
    viewMode: "list" as const,
    onViewModeChange: vi.fn(),
    onResetViewPreference: vi.fn(),
    onUpdatePlannedRotations: vi.fn().mockResolvedValue({
      status: "ok",
      serverFingerprint: "remote-fp-next",
    }),
  };

  it("renders scheduled planner controls", () => {
    render(<PlanTab {...defaultProps} />);

    expect(screen.getByText("Rotation Settings")).toBeInTheDocument();
    expect(screen.getByText("Half length (minutes)")).toBeInTheDocument();
    expect(screen.getByText("Every (min)")).toBeInTheDocument();
    expect(screen.getByText("Rotations / half")).toBeInTheDocument();
  });

  it("offers Add Guest Player beside Starting Formation only when scheduled and editable", () => {
    const onOpen = vi.fn();
    const { rerender } = render(<PlanTab {...defaultProps} guestPlayerAction={{ onOpen }} />);
    expect(screen.getByRole("button", { name: "+ Add Guest Player" })).toBeInTheDocument();

    rerender(<PlanTab {...defaultProps} readOnly guestPlayerAction={{ onOpen }} />);
    expect(screen.queryByRole("button", { name: "+ Add Guest Player" })).not.toBeInTheDocument();

    rerender(<PlanTab {...defaultProps} game={{ ...mockGame, status: "in-progress" } as any} guestPlayerAction={{ onOpen }} />);
    expect(screen.queryByRole("button", { name: "+ Add Guest Player" })).not.toBeInTheDocument();
  });

  it("renders projected play time per player from lineup and planned rotations", () => {
    render(<PlanTab {...defaultProps} />);

    expect(screen.getByRole("heading", { name: "Projected Play Time" })).toBeInTheDocument();
    expect(screen.getByText("Player One", { selector: ".playtime-label" })).toBeInTheDocument();
    expect(screen.getByText("Player Two", { selector: ".playtime-label" })).toBeInTheDocument();
    expect(screen.getByText("Player Three", { selector: ".playtime-label" })).toBeInTheDocument();
    expect(screen.getByText("10m", { selector: ".playtime-minutes" })).toBeInTheDocument();
    expect(screen.getByText("50m", { selector: ".playtime-minutes" })).toBeInTheDocument();
    expect(screen.getByText("60m", { selector: ".playtime-minutes" })).toBeInTheDocument();
  });

  it("renders projected play time with zero minutes when starting lineup and rotations are empty", () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        startingLineup: new Map(),
      },
    });

    render(<PlanTab {...defaultProps} gamePlan={null} plannedRotations={[]} />);

    expect(screen.getByRole("heading", { name: "Projected Play Time" })).toBeInTheDocument();
    expect(screen.getByText("Player One", { selector: ".playtime-label" })).toBeInTheDocument();
    expect(screen.getByText("Player Two", { selector: ".playtime-label" })).toBeInTheDocument();
    expect(screen.getByText("Player Three", { selector: ".playtime-label" })).toBeInTheDocument();
    expect(screen.getAllByText("0m", { selector: ".playtime-minutes" })).toHaveLength(3);
  });

  it("shows unknown player label when projection includes a player not in current players list", () => {
    const plannedRotationsWithUnknown: PlannedRotation[] = [
      {
        ...mockPlannedRotations[0],
        plannedSubstitutions: JSON.stringify([
          {
            playerOutId: "player-1",
            playerInId: "player-999",
            positionId: "pos-1",
          },
        ]),
      } as PlannedRotation,
    ];

    render(<PlanTab {...defaultProps} plannedRotations={plannedRotationsWithUnknown} />);

    expect(screen.getByText("Unknown Player (player-999)")).toBeInTheDocument();
    expect(screen.getByText("50m")).toBeInTheDocument();
  });

  it("projects correct minutes when stored HT rotation has empty subs but halftimeLineup swaps the goalkeeper (issue #119 regression)", () => {
    // Scenario: 30-min halves, 10-min interval → rotationsPerHalf=2, halftimeRotationNumber=3.
    // H1 GK is Ryan (player-gk1). The coach sets Ethan (player-gk2) as H2 GK via the halftime
    // lineup editor AFTER generating rotations, so the stored HT PlannedRotation (rotNum=3,
    // gameMinute=30) still has plannedSubstitutions='[]'. Without the fix, calculatePlayTime
    // sees no HT sub → Ryan stays on field all 60 min (wrong). With the fix, the syntheticHtRotation
    // subs are injected into the projection-only pass and Ryan correctly gets 30m.
    const gkPos: FormationPosition = { id: "pos-gk", name: "Goalkeeper", abbreviation: "GK" } as FormationPosition;
    const fwPos: FormationPosition = { id: "pos-f", name: "Forward", abbreviation: "FW" } as FormationPosition;

    const issueGame: Game = { id: "game-119", status: "scheduled", halfLengthMinutes: 30 } as Game;
    const issueTeam: Team = {
      id: "team-1",
      coaches: ["coach-1"],
      halfLengthMinutes: 30,
      formation: { positions: [gkPos, fwPos] } as any,
    } as Team;

    const issuePlayers = [
      { id: "player-gk1", firstName: "Ryan", lastName: "H1GK" },
      { id: "player-gk2", firstName: "Ethan", lastName: "H2GK" },
      { id: "player-f1", firstName: "Field", lastName: "Player" },
    ];

    // HT rotation (rotNum=3) stored with empty subs — this is the bug trigger.
    const issuePlannedRotations: PlannedRotation[] = [
      { id: "rot-1", half: 1, gameMinute: 10, rotationNumber: 1, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-2", half: 1, gameMinute: 20, rotationNumber: 2, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-3", half: 2, gameMinute: 30, rotationNumber: 3, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-4", half: 2, gameMinute: 40, rotationNumber: 4, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-5", half: 2, gameMinute: 50, rotationNumber: 5, plannedSubstitutions: "[]" } as PlannedRotation,
    ];

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        startingLineup: new Map([
          ["pos-gk", "player-gk1"],
          ["pos-f", "player-f1"],
        ]),
        halftimeLineup: new Map(), // planner draft has no explicit overrides
        rotationIntervalMinutes: 10,
      },
    });

    render(
      <PlanTab
        {...defaultProps}
        game={issueGame}
        gameState={issueGame}
        team={issueTeam}
        players={issuePlayers as any}
        positions={[gkPos, fwPos]}
        lineup={[
          { positionId: "pos-gk", playerId: "player-gk1", isStarter: true } as LineupAssignment,
          { positionId: "pos-f", playerId: "player-f1", isStarter: true } as LineupAssignment,
        ]}
        plannedRotations={issuePlannedRotations}
        gamePlan={{ id: "plan-119", gameId: "game-119", rotationIntervalMinutes: 10, startingLineup: JSON.stringify([{ positionId: "pos-gk", playerId: "player-gk1" }, { positionId: "pos-f", playerId: "player-f1" }]) } as any}
        // H2 GK swap: player-gk2 takes over at pos-gk for the entire second half
        halftimeLineup={new Map([["pos-gk", "player-gk2"]])}
      />
    );

    // Ryan H1GK should show 30m (H1 only — swapped out at HT via the effective halftime lineup)
    const ryanLabel = screen.getByText("Ryan H1GK", { selector: ".playtime-label" });
    const ryanContainer = ryanLabel.closest(".playtime-bar-container")!;
    expect(within(ryanContainer).getByText("30m", { selector: ".playtime-minutes" })).toBeInTheDocument();

    // Ethan H2GK should show 30m (H2 only — enters at HT)
    const ethanLabel = screen.getByText("Ethan H2GK", { selector: ".playtime-label" });
    const ethanContainer = ethanLabel.closest(".playtime-bar-container")!;
    expect(within(ethanContainer).getByText("30m", { selector: ".playtime-minutes" })).toBeInTheDocument();

    // Field Player should show 60m (entire game, no subs)
    const fieldLabel = screen.getByText("Field Player", { selector: ".playtime-label" });
    const fieldContainer = fieldLabel.closest(".playtime-bar-container")!;
    expect(within(fieldContainer).getByText("60m", { selector: ".playtime-minutes" })).toBeInTheDocument();
  });

  it("uses canonical rotations-per-half formula floor(halfLength/interval)-1", () => {
    render(<PlanTab {...defaultProps} />);

    const rotationsLabel = screen.getByText("Rotations / half");
    const rotationsCard = rotationsLabel.closest(".rotation-stepper");
    expect(rotationsCard?.textContent).toContain("2");
  });

  it("updates rotation interval from scheduled controls", () => {
    render(<PlanTab {...defaultProps} />);

    const intervalInput = screen.getByLabelText("Every (min)");
    fireEvent.change(intervalInput, { target: { value: "12" } });

    expect(mockPlannerResult.updateRotationInterval).toHaveBeenCalledWith(12);
  });

  it("persists halftime lineup edits through planner callback", async () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "halftime",
      },
    });

    render(<PlanTab {...defaultProps} />);

    const selects = screen.getAllByRole("combobox");
    await userEvent.selectOptions(selects[0], "player-3");

    expect(mockPlannerResult.updateHalftimeLineup).toHaveBeenCalled();
  });

  it("swaps players when assigning an already-selected starter to another position", async () => {
    render(<PlanTab {...defaultProps} />);

    const pos1Select = screen.getByTestId("position-select-pos-1");
    await userEvent.selectOptions(pos1Select, "player-2");

    expect(mockPlannerResult.updateStartingLineup).toHaveBeenCalledTimes(1);
    const updatedMap = mockPlannerResult.updateStartingLineup.mock.calls[0][0] as Map<string, string>;

    expect(updatedMap.get("pos-1")).toBe("player-2");
    expect(updatedMap.get("pos-2")).toBe("player-1");
  });

  it("keeps halftime lineup selection on rerender and prop refresh", () => {
    const selectTimelineKey = vi.fn();

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      selectTimelineKey,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "halftime",
        startingLineup: new Map([
          ["pos-1", "player-1"],
          ["pos-2", "player-2"],
        ]),
        halftimeLineup: new Map([
          ["pos-1", "player-1"],
          ["pos-2", "player-3"],
        ]),
      },
    });

    const { rerender } = render(<PlanTab {...defaultProps} />);

    const halftimeSelect = screen.getByTestId("position-select-pos-2");
    expect(halftimeSelect).toHaveValue("player-3");

    const refreshedLineup: LineupAssignment[] = [
      { positionId: "pos-1", playerId: "player-2", isStarter: true } as LineupAssignment,
      { positionId: "pos-2", playerId: "player-1", isStarter: true } as LineupAssignment,
    ];

    rerender(
      <PlanTab
        {...defaultProps}
        lineup={refreshedLineup}
        plannedRotations={[...mockPlannedRotations]}
      />
    );

    expect(screen.getByTestId("position-select-pos-2")).toHaveValue("player-3");
    expect(selectTimelineKey).not.toHaveBeenCalledWith("starting");
  });

  it("keeps second-half rotations fully assigned when halftime overrides are partial", () => {
    const partialHalftimeDraft = {
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-4-rot-4",
        // Only one halftime override is stored; other positions must inherit end-of-H1 lineup.
        halftimeLineup: new Map([[
          "pos-2",
          "player-3",
        ]]),
      },
    };

    (useGamePlanner as any).mockReturnValue(partialHalftimeDraft);

    const fiveRotationPlan: PlannedRotation[] = [
      { id: "rot-1", half: 1, gameMinute: 8, rotationNumber: 1, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-2", half: 1, gameMinute: 16, rotationNumber: 2, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-3", half: 2, gameMinute: 25, rotationNumber: 3, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-4", half: 2, gameMinute: 33, rotationNumber: 4, plannedSubstitutions: "[]" } as PlannedRotation,
      { id: "rot-5", half: 2, gameMinute: 41, rotationNumber: 5, plannedSubstitutions: "[]" } as PlannedRotation,
    ];

    render(
      <PlanTab
        {...defaultProps}
        plannedRotations={fiveRotationPlan}
      />
    );

    expect(screen.getByTestId("position-select-pos-1")).toHaveValue("player-1");
    expect(screen.getByTestId("position-select-pos-2")).toHaveValue("player-3");
  });

  it("shows correct player names for first H2 rotation when server returns rotations out of order", () => {
    // Regression: when plannedRotations arrive from the server in non-rotationNumber order,
    // effectivePlannedRotations must still be sorted so that buildRotationTimelineItems assigns
    // correct labels and h1RotationRows drives the correct end-of-H1 lineup.
    //
    // Setup: interval=10, halfLength=30 → rotationsPerHalf=2, halftimeRotationNumber=3
    //   R1(H1): player-1→player-3 at pos-1
    //   R2(H1): (no pos-1 change)
    //   R3(HT): stale playerOutId="player-1" at pos-1 (should be overridden by beforeLineup)
    //   R4("R3" pill): sub at pos-1
    //
    // With unsorted input [R3,R4,R1,R2] the old code would mislabel rotations.
    // After the sort fix, R3 is HT, R4 is "R3", and beforeLineup is computed correctly.

    const r1Subs = JSON.stringify([
      { playerOutId: "player-1", playerInId: "player-3", positionId: "pos-1" },
    ]);
    const r3Subs = JSON.stringify([
      // Stale playerOutId — stored before R1 ran.
      { playerOutId: "player-1", playerInId: "player-2", positionId: "pos-1" },
    ]);
    const r4Subs = JSON.stringify([
      { playerOutId: "player-3", playerInId: "player-1", positionId: "pos-1" },
    ]);

    // Server returns rotations out-of-order (H2 first, then H1).
    const unsortedRotations: PlannedRotation[] = [
      { id: "rot-3", half: 2, gameMinute: 25, rotationNumber: 3, plannedSubstitutions: r3Subs } as PlannedRotation,
      { id: "rot-4", half: 2, gameMinute: 33, rotationNumber: 4, plannedSubstitutions: r4Subs } as PlannedRotation,
      { id: "rot-1", half: 1, gameMinute: 10, rotationNumber: 1, plannedSubstitutions: r1Subs } as PlannedRotation,
      { id: "rot-2", half: 1, gameMinute: 20, rotationNumber: 2, plannedSubstitutions: "[]" } as PlannedRotation,
    ];

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        halftimeLineup: new Map(),
        // "R3" pill corresponds to rotationNumber=4 after sort
        selectedTimelineKey: "rotation-4-rot-4",
      },
    });

    render(
      <PlanTab
        {...defaultProps}
        gamePlan={{ ...mockGamePlan, rotationIntervalMinutes: 10 }}
        plannedRotations={unsortedRotations}
      />
    );

    // The "R3" pill shows R4's subs. beforeLineup for R4 = endOfH1 + R3 applied.
    // After R1: pos-1 = player-3. After R2: pos-1 = player-3. After R3(HT): pos-1 = player-2.
    // So beforeLineup.get("pos-1") = "player-2" → Player Two goes off, Player One comes on.
    // Without the sort fix, h1RotationRows could be computed from an unsorted list causing
    // label mismatches, so we verify the substitution summary reflects the correct before-lineup.
    const subsSummary = screen.getByLabelText("Rotation substitutions summary");
    // Player Two should appear as the outgoing player (resolved from correct beforeLineup).
    expect(within(subsSummary).getByText("Player Two")).toBeInTheDocument();
    // Player One should appear as the incoming player (R4's playerInId).
    expect(within(subsSummary).getByText("Player One")).toBeInTheDocument();
  });

  it("allows editing a rotation and submits through parent-owned update callback", async () => {
    const onUpdatePlannedRotations = vi.fn().mockResolvedValue({
      status: "ok",
      serverFingerprint: "remote-fp-next",
    });

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    render(
      <PlanTab
        {...defaultProps}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
        gamePlan={{ ...mockGamePlan, rotationIntervalMinutes: 15 } as GamePlan}
      />
    );

    // Rotation panel shows PlannerLineupView: pos-1 select shows player-3 (lineup after rotation 1 applied)
    const posSelect = screen.getByTestId("position-select-pos-1");
    await userEvent.selectOptions(posSelect, "player-2");

    // Wait for the 300ms debounce to fire
    await waitFor(
      () => expect(onUpdatePlannedRotations).toHaveBeenCalledTimes(1),
      { timeout: 1000 }
    );

    const payload = onUpdatePlannedRotations.mock.calls[0][0];
    expect(payload.expectedFingerprint).toBe("remote-fp");
    expect(payload.plannedRotations).toHaveLength(1);
    const parsedSubs = JSON.parse(payload.plannedRotations[0].plannedSubstitutions);
    expect(parsedSubs).toEqual([
      {
        playerOutId: "player-1",
        playerInId: "player-2",
        positionId: "pos-1",
      },
      {
        playerOutId: "player-2",
        playerInId: "player-3",
        positionId: "pos-2",
      },
    ]);
  });

  it("shows who goes off/on in rotation details", () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    render(<PlanTab {...defaultProps} />);

    expect(screen.getByText("Who goes off/on")).toBeInTheDocument();
    const subsSummary = screen.getByLabelText("Rotation substitutions summary");
    expect(within(subsSummary).getByText("OFF")).toBeInTheDocument();
    expect(within(subsSummary).getByText("ON")).toBeInTheDocument();
    expect(within(subsSummary).getByText("Player One")).toBeInTheDocument();
    expect(within(subsSummary).getByText("Player Three")).toBeInTheDocument();
  });

  it("explains Reset to saved behavior in rotation details", () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    render(<PlanTab {...defaultProps} />);

    expect(screen.getByRole("button", { name: /reset to saved/i })).toHaveAttribute(
      "title",
      "Revert this rotation to the last saved version from the server"
    );
    expect(screen.getByText("Reverts this rotation to your last saved plan.")).toBeInTheDocument();
  });

  it("persists explicit clear when selecting Unassigned in rotation editor", async () => {
    const onUpdatePlannedRotations = vi.fn().mockResolvedValue({
      status: "ok",
      serverFingerprint: "remote-fp-next",
    });

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    render(
      <PlanTab
        {...defaultProps}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    const posSelect = screen.getByTestId("position-select-pos-1");
    await userEvent.selectOptions(posSelect, "");

    await waitFor(
      () => expect(onUpdatePlannedRotations).toHaveBeenCalledTimes(1),
      { timeout: 1000 }
    );

    const payload = onUpdatePlannedRotations.mock.calls[0][0];
    const parsedSubs = JSON.parse(payload.plannedRotations[0].plannedSubstitutions);
    expect(parsedSubs).toEqual([
      {
        playerOutId: "player-1",
        playerInId: "",
        positionId: "pos-1",
      },
    ]);
  });

  it("shows conflict feedback when parent update reports conflict", async () => {
    const onUpdatePlannedRotations = vi.fn().mockResolvedValue({
      status: "conflict",
      serverFingerprint: "remote-fp-server",
      conflictReason: "Plan changed remotely.",
    });

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    render(
      <PlanTab
        {...defaultProps}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    const posSelect = screen.getByTestId("position-select-pos-1");
    await userEvent.selectOptions(posSelect, "player-2");

    await waitFor(
      () => expect(onUpdatePlannedRotations).toHaveBeenCalledTimes(1),
      { timeout: 1000 }
    );

    expect(screen.getByText("Plan Updated Elsewhere")).toBeInTheDocument();
    expect(screen.getByText("Plan changed remotely.")).toBeInTheDocument();
    // Rotation panel (PlannerLineupView) is still visible after conflict
    expect(screen.getByTestId("planner-lineup-view")).toBeInTheDocument();
  });

  it("clears staged local override after subscription update matches and allows later server divergence", async () => {
    const onUpdatePlannedRotations = vi.fn().mockResolvedValue({
      status: "ok",
      serverFingerprint: "remote-fp-next",
    });

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    const initialRotations: PlannedRotation[] = [
      {
        ...mockPlannedRotations[0],
        plannedSubstitutions: JSON.stringify([
          {
            playerOutId: "player-1",
            playerInId: "player-3",
            positionId: "pos-1",
          },
        ]),
      } as PlannedRotation,
    ];

    const { rerender } = render(
      <PlanTab
        {...defaultProps}
        plannedRotations={initialRotations}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    // Change pos-1 from player-3 to player-2 (immediate-save)
    const posSelect = screen.getByTestId("position-select-pos-1");
    await userEvent.selectOptions(posSelect, "player-2");

    await waitFor(
      () => expect(onUpdatePlannedRotations).toHaveBeenCalledTimes(1),
      { timeout: 1000 }
    );

    // Local override in effect: pos-1 select now shows player-2
    expect(screen.getByTestId("position-select-pos-1")).toHaveValue("player-2");

    const matchedServerRotations: PlannedRotation[] = [
      {
        ...mockPlannedRotations[0],
        plannedSubstitutions: JSON.stringify([
          {
            playerOutId: "player-1",
            playerInId: "player-2",
            positionId: "pos-1",
          },
          {
            playerOutId: "player-2",
            playerInId: "player-3",
            positionId: "pos-2",
          },
        ]),
      } as PlannedRotation,
    ];

    rerender(
      <PlanTab
        {...defaultProps}
        plannedRotations={matchedServerRotations}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    // Override cleared but server data matches: still shows player-2
    expect(screen.getByTestId("position-select-pos-1")).toHaveValue("player-2");

    const divergedServerRotations: PlannedRotation[] = [
      {
        ...mockPlannedRotations[0],
        plannedSubstitutions: JSON.stringify([
          {
            playerOutId: "player-1",
            playerInId: "player-3",
            positionId: "pos-1",
          },
        ]),
      } as PlannedRotation,
    ];

    rerender(
      <PlanTab
        {...defaultProps}
        plannedRotations={divergedServerRotations}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    // Server data wins: back to player-3
    expect(screen.getByTestId("position-select-pos-1")).toHaveValue("player-3");
  });

  it("clears staged local override when keyed server row is removed", async () => {
    const onUpdatePlannedRotations = vi.fn().mockResolvedValue({
      status: "ok",
      serverFingerprint: "remote-fp-next",
    });

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    const { rerender } = render(
      <PlanTab
        {...defaultProps}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    // Make a change (creates local override)
    const posSelect = screen.getByTestId("position-select-pos-1");
    await userEvent.selectOptions(posSelect, "player-2");

    await waitFor(
      () => expect(onUpdatePlannedRotations).toHaveBeenCalledTimes(1),
      { timeout: 1000 }
    );

    rerender(
      <PlanTab
        {...defaultProps}
        plannedRotations={[]}
        onUpdatePlannedRotations={onUpdatePlannedRotations}
      />
    );

    // Override cleared, no R1 rotation pill remains
    expect(screen.queryByRole("tab", { name: /r1/i })).not.toBeInTheDocument();
  });

  it("keyboard timeline navigation does not block in immediate-save mode", async () => {
    const confirmSpy = vi.spyOn(window, "confirm");

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    render(<PlanTab {...defaultProps} />);

    // Navigate away with keyboard — no confirm dialog expected in immediate-save mode
    mockPlannerResult.selectTimelineKey.mockClear();
    const timeline = screen.getByRole("tablist", { name: /plan timeline/i });
    fireEvent.keyDown(timeline, { key: "ArrowLeft" });

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(mockPlannerResult.selectTimelineKey).toHaveBeenCalled();

    confirmSpy.mockRestore();
  });

  it("handles non-array plannedSubstitutions payloads without crashing", () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        selectedTimelineKey: "rotation-1-rot-1",
      },
    });

    const nonArrayRotations: PlannedRotation[] = [
      {
        ...mockPlannedRotations[0],
        plannedSubstitutions: JSON.stringify({ invalid: true }),
      } as PlannedRotation,
    ];

    render(<PlanTab {...defaultProps} plannedRotations={nonArrayRotations} />);

    // Component renders without crashing — PlannerLineupView shown for rotation state
    expect(screen.getByTestId("planner-lineup-view")).toBeInTheDocument();
  });

  it("keeps live plan tab read-only while allowing timeline inspection selection", () => {
    render(
      <PlanTab
        {...defaultProps}
        readOnly={true}
        game={{ ...mockGame, status: "in-progress" } as Game}
      />
    );

    expect(screen.getByText(/read-only during live play/i)).toBeInTheDocument();
    expect(screen.queryByText("Rotation Settings")).not.toBeInTheDocument();
    expect(screen.queryByTestId("player-availability-grid")).not.toBeInTheDocument();

    const timelinePills = screen.getAllByRole("tab");
    fireEvent.click(timelinePills[0]);
    expect(mockPlannerResult.selectTimelineKey).toHaveBeenCalled();
  });

  it("keeps timeline keyboard inspection active in read-only mode", async () => {
    render(
      <PlanTab
        {...defaultProps}
        readOnly={true}
        game={{ ...mockGame, status: "halftime" } as Game}
      />
    );

    const timeline = screen.getByRole("tablist", { name: /plan timeline/i });
    fireEvent.keyDown(timeline, { key: "ArrowRight" });

    await waitFor(() => {
      expect(mockPlannerResult.selectTimelineKey).toHaveBeenCalled();
    });
  });

  it("shows scheduled empty state copy when no saved plan exists", () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      draft: {
        ...mockPlannerResult.draft,
        startingLineup: new Map(),
      },
    });

    render(<PlanTab {...defaultProps} gamePlan={null} plannedRotations={[]} />);

    expect(
      screen.getByText("No plan yet. Set rotation settings and lineup to create your plan.")
    ).toBeInTheDocument();
  });

  it("shows Generate Rotations button in scheduled state and calls onGenerateRotations on click", () => {
    const onGenerateRotations = vi.fn().mockResolvedValue(undefined);
    render(<PlanTab {...defaultProps} onGenerateRotations={onGenerateRotations} />);

    const generateBtn = screen.getByRole("button", { name: /generate rotations/i });
    expect(generateBtn).toBeInTheDocument();

    fireEvent.click(generateBtn);
    expect(onGenerateRotations).toHaveBeenCalledOnce();
  });

  // ── Regression: Save Plan enabled / functional when no gamePlan exists yet ──

  it("Save Plan button is enabled when gamePlan is null even if planner is clean and half-length is unchanged", () => {
    render(
      <PlanTab
        {...defaultProps}
        gamePlan={null}
        plannedRotations={[]}
      />
    );

    const saveBtn = screen.getByRole("button", { name: /save plan/i });
    expect(saveBtn).toBeEnabled();
  });

  it("Save Plan with no existing gamePlan calls savePlan() and onEnsureRotationSchedule with default settings", async () => {
    const onEnsureRotationSchedule = vi.fn().mockResolvedValue(undefined);

    render(
      <PlanTab
        {...defaultProps}
        gamePlan={null}
        plannedRotations={[]}
        onEnsureRotationSchedule={onEnsureRotationSchedule}
      />
    );

    const saveBtn = screen.getByRole("button", { name: /save plan/i });
    await userEvent.click(saveBtn);

    await waitFor(() => {
      expect(mockPlannerResult.savePlan).toHaveBeenCalledOnce();
    });
    expect(onEnsureRotationSchedule).toHaveBeenCalledWith({
      halfLengthMinutes: 30,
      rotationIntervalMinutes: 10,
    });
  });

  it("Save Plan with no existing gamePlan still calls savePlan() when onEnsureRotationSchedule is not provided", async () => {
    render(
      <PlanTab
        {...defaultProps}
        gamePlan={null}
        plannedRotations={[]}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: /save plan/i }));

    await waitFor(() => {
      expect(mockPlannerResult.savePlan).toHaveBeenCalledOnce();
    });
  });

  it("Save Plan with existing gamePlan and clean state remains disabled (existing guard intact)", () => {
    render(<PlanTab {...defaultProps} />);

    const saveBtn = screen.getByRole("button", { name: /save plan/i });
    expect(saveBtn).toBeDisabled();
  });

  it("Save Plan persists half-length edits even when planner draft is otherwise clean", async () => {
    const onHalfLengthChange = vi.fn().mockResolvedValue(undefined);
    const onEnsureRotationSchedule = vi.fn().mockResolvedValue(undefined);
    const onGenerateRotations = vi.fn().mockResolvedValue(undefined);
    render(
      <PlanTab
        {...defaultProps}
        onHalfLengthChange={onHalfLengthChange}
        onEnsureRotationSchedule={onEnsureRotationSchedule}
        onGenerateRotations={onGenerateRotations}
      />
    );

    const saveBtn = screen.getByRole("button", { name: /save plan/i });
    expect(saveBtn).toBeDisabled();

    const halfLengthInput = screen.getByLabelText("Half length (minutes)");
    fireEvent.change(halfLengthInput, { target: { value: "35" } });

    expect(saveBtn).toBeEnabled();
    await userEvent.click(saveBtn);

    await waitFor(() => {
      expect(onHalfLengthChange).toHaveBeenCalledWith(35);
    });
    expect(mockPlannerResult.savePlan).not.toHaveBeenCalled();
    // Save calls onEnsureRotationSchedule, NOT onGenerateRotations
    expect(onEnsureRotationSchedule).toHaveBeenCalledWith({ halfLengthMinutes: 35, rotationIntervalMinutes: 10 });
    expect(onGenerateRotations).not.toHaveBeenCalled();
  });

  it("Save Plan calls onEnsureRotationSchedule when rotation interval is dirty", async () => {
    const onEnsureRotationSchedule = vi.fn().mockResolvedValue(undefined);
    const onGenerateRotations = vi.fn().mockResolvedValue(undefined);

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      isDirty: true,
      draft: {
        ...mockPlannerResult.draft,
        rotationIntervalMinutes: 15, // different from gamePlan.rotationIntervalMinutes (10)
      },
    });

    render(
      <PlanTab
        {...defaultProps}
        onEnsureRotationSchedule={onEnsureRotationSchedule}
        onGenerateRotations={onGenerateRotations}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: /save plan/i }));

    await waitFor(() => {
      expect(mockPlannerResult.savePlan).toHaveBeenCalled();
    });
    expect(onEnsureRotationSchedule).toHaveBeenCalledWith({ halfLengthMinutes: 30, rotationIntervalMinutes: 15 });
    expect(onGenerateRotations).not.toHaveBeenCalled();
  });

  it("Save Plan does NOT call onEnsureRotationSchedule when only lineup is dirty (no schedule change)", async () => {
    const onEnsureRotationSchedule = vi.fn().mockResolvedValue(undefined);

    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      isDirty: true,
      // rotationIntervalMinutes matches gamePlan (10)
    });

    render(
      <PlanTab
        {...defaultProps}
        onEnsureRotationSchedule={onEnsureRotationSchedule}
      />
    );

    await userEvent.click(screen.getByRole("button", { name: /save plan/i }));

    await waitFor(() => {
      expect(mockPlannerResult.savePlan).toHaveBeenCalled();
    });
    expect(onEnsureRotationSchedule).not.toHaveBeenCalled();
  });

  it("Generate Rotations button passes plannerSnapshot with current draft state", async () => {
    const onGenerateRotations = vi.fn().mockResolvedValue(undefined);

    render(
      <PlanTab
        {...defaultProps}
        onGenerateRotations={onGenerateRotations}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /generate rotations/i }));

    expect(onGenerateRotations).toHaveBeenCalledTimes(1);
    const opts = onGenerateRotations.mock.calls[0][0];
    expect(opts).toHaveProperty("plannerSnapshot");
    expect(opts.plannerSnapshot.halfLengthMinutes).toBe(30); // matches mockGame.halfLengthMinutes
    expect(opts.plannerSnapshot.rotationIntervalMinutes).toBe(10); // matches mockPlannerResult draft
    expect(opts.plannerSnapshot.startingLineup).toBeInstanceOf(Map);
    expect(opts.plannerSnapshot.startingLineup.get("pos-1")).toBe("player-1");
  });

  it("shows updated empty-state copy when plan exists but rotations are empty", () => {
    render(
      <PlanTab
        {...defaultProps}
        gamePlan={mockGamePlan}
        plannedRotations={[]}
      />
    );

    expect(
      screen.getByText("Configure schedule settings and save to create your timeline.")
    ).toBeInTheDocument();
    // Old copy must not appear
    expect(
      screen.queryByText(/Use Auto-Generate to create a timeline/)
    ).not.toBeInTheDocument();
  });

  it("disables Save Plan when live gameState half-length matches saved value even if game prop is stale", async () => {
    const onHalfLengthChange = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<PlanTab {...defaultProps} onHalfLengthChange={onHalfLengthChange} />);

    const halfLengthInput = screen.getByLabelText("Half length (minutes)");
    fireEvent.change(halfLengthInput, { target: { value: "35" } });

    const saveBtn = screen.getByRole("button", { name: /save plan/i });
    expect(saveBtn).toBeEnabled();

    await userEvent.click(saveBtn);
    await waitFor(() => {
      expect(onHalfLengthChange).toHaveBeenCalledWith(35);
    });

    rerender(
      <PlanTab
        {...defaultProps}
        onHalfLengthChange={onHalfLengthChange}
        game={{ ...mockGame, halfLengthMinutes: 30 } as Game}
        gameState={{ ...mockGame, halfLengthMinutes: 35 } as Game}
      />
    );

    expect(screen.getByRole("button", { name: /save plan/i })).toBeDisabled();
  });

  it("disables Save Plan button while isRecalculating is true", async () => {
    (useGamePlanner as any).mockReturnValue({
      ...mockPlannerResult,
      isDirty: true,
    });

    render(<PlanTab {...defaultProps} isRecalculating={true} />);

    const saveBtn = screen.getByRole("button", { name: /save plan/i });
    expect(saveBtn).toBeDisabled();
  });

  it("hides halftime lineup editor and rotation settings in readOnly mode", () => {
    render(
      <PlanTab
        {...defaultProps}
        readOnly={true}
        game={{ ...mockGame, status: "in-progress" } as Game}
      />
    );

    expect(screen.queryByText("Rotation Settings")).not.toBeInTheDocument();
    expect(screen.queryByText("Halftime Lineup (2nd Half Start)")).not.toBeInTheDocument();
  });

  it("status-gate: mutation handlers are not reachable when game is not scheduled", () => {
    const onIntervalChange = vi.fn();
    const onHalftimeLineupChange = vi.fn();
    const onGenerateRotations = vi.fn();

    render(
      <PlanTab
        {...defaultProps}
        readOnly={true}
        game={{ ...mockGame, status: "in-progress" } as Game}
        onIntervalChange={onIntervalChange}
        onHalftimeLineupChange={onHalftimeLineupChange as any}
        onGenerateRotations={onGenerateRotations}
      />
    );

    // Controls are hidden in non-scheduled state; no mutations should be possible
    expect(screen.queryByLabelText("Every (min)")).not.toBeInTheDocument();
    expect(screen.queryByText("Halftime Lineup (2nd Half Start)")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /generate rotations/i })).not.toBeInTheDocument();

    expect(onIntervalChange).not.toHaveBeenCalled();
    expect(onHalftimeLineupChange).not.toHaveBeenCalled();
    expect(onGenerateRotations).not.toHaveBeenCalled();
  });

  describe("Halftime lineup explicit-override contract", () => {
    it("clearing a halftime slot inherited from end-of-H1 persists explicit empty-string override", async () => {
      const updateHalftimeLineup = vi.fn().mockResolvedValue(undefined);
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
          halftimeLineup: new Map(), // no explicit overrides — all positions inherited
        },
        updateHalftimeLineup,
      });

      // Use plannedRotations: [] so endOfH1 = startingLineup (no H1 rotations changing pos-1)
      render(<PlanTab {...defaultProps} plannedRotations={[]} />);

      // pos-1 is inherited from end-of-H1 (= startingLineup) and shows player-1
      const pos1Select = screen.getByTestId("position-select-pos-1");
      expect(pos1Select).toHaveValue("player-1");

      // Clear pos-1
      await userEvent.selectOptions(pos1Select, "");

      expect(updateHalftimeLineup).toHaveBeenCalledOnce();
      const persistedMap = updateHalftimeLineup.mock.calls[0][0] as Map<string, string>;
      // The persisted map must carry an explicit "" sentinel for pos-1
      expect(persistedMap.get("pos-1")).toBe("");
      // pos-2 was not touched and still matches end-of-H1 — no override needed
      expect(persistedMap.has("pos-2")).toBe(false);
    });

    it("rerender with empty-string sentinel keeps the halftime slot empty", () => {
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
          halftimeLineup: new Map([["pos-1", ""]]), // explicit clear for pos-1
        },
      });

      render(<PlanTab {...defaultProps} />);

      // pos-1 must be empty — explicit clear overrides the end-of-H1 player
      const pos1Select = screen.getByTestId("position-select-pos-1");
      expect(pos1Select).toHaveValue("");
      // pos-2 still inherits from end-of-H1
      expect(screen.getByTestId("position-select-pos-2")).toHaveValue("player-2");
    });

    it("clear-all button visible when halftime lineup has assigned players and editor is interactive", () => {
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
        },
      });

      render(<PlanTab {...defaultProps} />);
      expect(screen.getByRole("button", { name: /clear all positions/i })).toBeInTheDocument();
    });

    it("clear-all button is hidden when readOnly", () => {
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
        },
      });

      render(
        <PlanTab
          {...defaultProps}
          readOnly={true}
          game={{ ...mockGame, status: "halftime" } as Game}
        />
      );
      expect(screen.queryByRole("button", { name: /clear all positions/i })).not.toBeInTheDocument();
    });

    it("clear-all button is hidden when all halftime positions are already empty", () => {
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
          startingLineup: new Map(), // empty end-of-H1
          halftimeLineup: new Map(),
        },
      });

      // Use plannedRotations: [] so endOfH1 = startingLineup = new Map() (truly empty)
      render(<PlanTab {...defaultProps} plannedRotations={[]} />);
      expect(screen.queryByRole("button", { name: /clear all positions/i })).not.toBeInTheDocument();
    });

    it("clear-all confirm accepted clears all halftime positions via explicit overrides", async () => {
      const updateHalftimeLineup = vi.fn().mockResolvedValue(undefined);
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
        },
        updateHalftimeLineup,
      });

      render(<PlanTab {...defaultProps} />);

      const clearBtn = screen.getByRole("button", { name: /clear all positions/i });
      await userEvent.click(clearBtn);

      expect(mockConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Clear Halftime Lineup",
          confirmText: "Clear All",
          variant: "warning",
        })
      );
      expect(updateHalftimeLineup).toHaveBeenCalledOnce();
      const persistedMap = updateHalftimeLineup.mock.calls[0][0] as Map<string, string>;
      // All positions from endOfH1 (= startingLineup here) must have "" clear sentinels
      expect(persistedMap.get("pos-1")).toBe("");
      expect(persistedMap.get("pos-2")).toBe("");
    });

    it("clear-all confirm cancelled does not persist changes", async () => {
      const updateHalftimeLineup = vi.fn().mockResolvedValue(undefined);
      mockConfirm.mockResolvedValueOnce(false);
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          selectedTimelineKey: "halftime",
        },
        updateHalftimeLineup,
      });

      render(<PlanTab {...defaultProps} />);

      const clearBtn = screen.getByRole("button", { name: /clear all positions/i });
      await userEvent.click(clearBtn);

      expect(mockConfirm).toHaveBeenCalledOnce();
      expect(updateHalftimeLineup).not.toHaveBeenCalled();
    });
  });

  describe("Load plan button", () => {
    it("renders 'Load plan' button when onOpenCopyModal is provided and not readOnly", () => {
      const onOpenCopyModal = vi.fn();
      render(
        <PlanTab
          {...defaultProps}
          onOpenCopyModal={onOpenCopyModal}
        />
      );
      expect(screen.getByRole("button", { name: /load plan/i })).toBeInTheDocument();
    });

    it("does not render 'Load plan' button when readOnly is true", () => {
      render(
        <PlanTab
          {...defaultProps}
          readOnly={true}
          game={{ ...mockGame, status: "in-progress" } as Game}
          onOpenCopyModal={vi.fn()}
        />
      );
      expect(screen.queryByRole("button", { name: /load plan/i })).not.toBeInTheDocument();
    });

    it("does not render 'Load plan' button when onOpenCopyModal is not provided", () => {
      render(<PlanTab {...defaultProps} />);
      expect(screen.queryByRole("button", { name: /load plan/i })).not.toBeInTheDocument();
    });

    it("'Load plan' button is disabled when isCopyingPlan is true", () => {
      render(
        <PlanTab
          {...defaultProps}
          onOpenCopyModal={vi.fn()}
          isCopyingPlan={true}
        />
      );
      expect(screen.getByRole("button", { name: /load plan/i })).toBeDisabled();
    });
  });

  describe("Lineup templates", () => {
    const template = (overrides: Record<string, unknown> = {}) => ({
      id: "tpl-1",
      name: "Standard",
      formationId: "form-1",
      startingLineup: [
        { positionId: "pos-1", playerId: "player-1" },
        { positionId: "pos-2", playerId: "player-2" },
      ],
      halftimeLineup: [
        { positionId: "pos-1", playerId: "player-3" },
        { positionId: "pos-2", playerId: "" },
      ],
      savedAt: "2026-10-22T00:00:00.000Z",
      updatedAt: "2026-10-22T00:00:00.000Z",
      ...overrides,
    });

    const templateProps = (extra: Record<string, unknown> = {}) => ({
      ...defaultProps,
      team: { ...mockTeam, formationId: "form-1" } as Team,
      onOpenCopyModal: vi.fn(),
      onCloseCopyModal: vi.fn(),
      isCopyModalOpen: true,
      lineupTemplates: [template()],
      onSaveLineupTemplate: vi.fn().mockResolvedValue(undefined),
      onRenameLineupTemplate: vi.fn().mockResolvedValue(undefined),
      onDeleteLineupTemplate: vi.fn().mockResolvedValue(undefined),
      onApplyLineupTemplate: vi.fn().mockResolvedValue(undefined),
      ...extra,
    });

    const openTemplatesTab = () => fireEvent.click(screen.getByRole("button", { name: /^templates$/i }));

    it("saves the starting lineup and the full effective halftime lineup under the typed name", async () => {
      const props = templateProps({ isCopyModalOpen: false });
      render(<PlanTab {...props} />);
      fireEvent.click(screen.getByRole("button", { name: /save as template/i }));
      fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "My lineup" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(props.onSaveLineupTemplate).toHaveBeenCalledTimes(1));
      const input = props.onSaveLineupTemplate.mock.calls[0][0];
      expect(input.name).toBe("My lineup");
      expect(input.formationId).toBe("form-1");
      expect(input.startingLineup).toEqual([
        { positionId: "pos-1", playerId: "player-1" },
        { positionId: "pos-2", playerId: "player-2" },
      ]);
      // Player 3 rotates in at pos-1 during the first half, so the saved halftime lineup must include them.
      expect(input.halftimeLineup).toEqual([
        { positionId: "pos-1", playerId: "player-3" },
        { positionId: "pos-2", playerId: "player-2" },
      ]);
    });

    it("disables Save as template while the planner has unsaved edits", () => {
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, isDirty: true });
      render(<PlanTab {...templateProps({ isCopyModalOpen: false })} />);
      expect(screen.getByRole("button", { name: /save as template/i })).toBeDisabled();
    });

    it("disables Save as template when no plan exists yet", () => {
      render(<PlanTab {...templateProps({ isCopyModalOpen: false, gamePlan: null, plannedRotations: [] })} />);
      expect(screen.getByRole("button", { name: /save as template/i })).toBeDisabled();
    });

    it("hides template actions when readOnly", () => {
      render(
        <PlanTab
          {...templateProps({ isCopyModalOpen: false, readOnly: true, game: { ...mockGame, status: "in-progress" } })}
        />
      );
      expect(screen.queryByRole("button", { name: /save as template/i })).not.toBeInTheDocument();
    });

    it("shows the empty state on the Templates tab", () => {
      render(<PlanTab {...templateProps({ lineupTemplates: [] })} />);
      openTemplatesTab();
      expect(screen.getByText(/no saved templates yet/i)).toBeInTheDocument();
    });

    it("loads previous games and templates independently (games failure does not hide templates)", () => {
      render(<PlanTab {...templateProps({ previousGamesWithPlans: [] })} />);
      expect(screen.getByText(/no other games with plans/i)).toBeInTheDocument();
      openTemplatesTab();
      expect(screen.getByText("Standard")).toBeInTheDocument();
    });

    it("confirms before replacing an existing plan, then applies mapped lineups", async () => {
      const props = templateProps();
      render(<PlanTab {...props} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      fireEvent.click(screen.getByRole("button", { name: /apply template/i }));

      await waitFor(() => expect(props.onApplyLineupTemplate).toHaveBeenCalledTimes(1));
      expect(mockConfirm).toHaveBeenCalledOnce();
      const applied = props.onApplyLineupTemplate.mock.calls[0][0];
      expect([...applied.startingLineup.entries()]).toEqual([
        ["pos-1", "player-1"],
        ["pos-2", "player-2"],
      ]);
      expect(applied.halftimeLineup.get("pos-1")).toBe("player-3");
      expect(applied.halftimeLineup.get("pos-2")).toBe("");
    });

    it("does not call apply when the replace confirmation is declined", async () => {
      mockConfirm.mockResolvedValueOnce(false);
      const props = templateProps();
      render(<PlanTab {...props} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      fireEvent.click(screen.getByRole("button", { name: /apply template/i }));
      await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
      expect(props.onApplyLineupTemplate).not.toHaveBeenCalled();
    });

    it("applies without a confirmation when no plan exists", async () => {
      const props = templateProps({ gamePlan: null, plannedRotations: [] });
      render(<PlanTab {...props} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      fireEvent.click(screen.getByRole("button", { name: /apply template/i }));
      await waitFor(() => expect(props.onApplyLineupTemplate).toHaveBeenCalled());
      expect(mockConfirm).not.toHaveBeenCalled();
    });

    it("blocks Apply while the planner has unsaved edits", () => {
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, isDirty: true });
      render(<PlanTab {...templateProps()} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      expect(screen.getByRole("button", { name: /apply template/i })).toBeDisabled();
      expect(screen.getByText(/unsaved plan changes/i)).toBeInTheDocument();
    });

    it("blocks Apply while offline", () => {
      render(<PlanTab {...templateProps({ isOnline: false })} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      expect(screen.getByRole("button", { name: /apply template/i })).toBeDisabled();
    });

    it("blocks Apply for a template saved under a different formation", () => {
      render(<PlanTab {...templateProps({ lineupTemplates: [template({ formationId: "other-form" })] })} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      expect(screen.getByRole("button", { name: /apply template/i })).toBeDisabled();
      expect(screen.getByText(/different formation/i, { selector: "p" })).toBeInTheDocument();
    });

    it("blocks Apply until roster and positions have loaded", () => {
      render(<PlanTab {...templateProps({ players: [] })} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      expect(screen.getByRole("button", { name: /apply template/i })).toBeDisabled();
    });

    it("lists skipped slots after applying a template with a removed player", async () => {
      const props = templateProps({
        lineupTemplates: [
          template({
            startingLineup: [
              { positionId: "pos-1", playerId: "player-1" },
              { positionId: "pos-2", playerId: "gone-player" },
            ],
          }),
        ],
        isCopyModalOpen: true,
      });
      const { rerender } = render(<PlanTab {...props} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^standard/i }));
      fireEvent.click(screen.getByRole("button", { name: /apply template/i }));
      await waitFor(() => expect(props.onApplyLineupTemplate).toHaveBeenCalled());
      rerender(<PlanTab {...props} isCopyModalOpen={false} />);
      expect(await screen.findByText(/player is no longer on the roster/i)).toBeInTheDocument();
      expect(screen.getByText(/former player/i)).toBeInTheDocument();
    });

    it("renames and deletes from the inline row actions", async () => {
      const props = templateProps();
      render(<PlanTab {...props} />);
      openTemplatesTab();
      fireEvent.click(screen.getByRole("button", { name: /^delete standard/i }));
      await waitFor(() => expect(props.onDeleteLineupTemplate).toHaveBeenCalledWith("tpl-1"));

      fireEvent.click(screen.getByRole("button", { name: /^rename standard/i }));
      fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Renamed" } });
      fireEvent.click(screen.getByRole("button", { name: "Rename" }));
      await waitFor(() => expect(props.onRenameLineupTemplate).toHaveBeenCalledWith("tpl-1", "Renamed"));
    });
  });

  // ── Export Plan as CSV ──────────────────────────────────────────────────────

  describe("Export Plan as CSV button", () => {
    beforeEach(() => {
      mockExportRotationPlanLocally.mockClear();
    });

    it("renders the export button when gamePlan exists", () => {
      render(<PlanTab {...defaultProps} />);
      expect(screen.getByRole("button", { name: /export plan as csv/i })).toBeInTheDocument();
    });

    it("does not render the export button when gamePlan is null", () => {
      render(<PlanTab {...defaultProps} gamePlan={null} plannedRotations={[]} />);
      expect(
        screen.queryByRole("button", { name: /export plan as csv/i })
      ).not.toBeInTheDocument();
    });

    it("disables the export button when there are no effective planned rotations", () => {
      render(<PlanTab {...defaultProps} gamePlan={mockGamePlan} plannedRotations={[]} />);
      const btn = screen.getByRole("button", { name: /export plan as csv/i });
      expect(btn).toBeDisabled();
      expect(btn).toHaveAttribute("title", "No rotations to export yet");
    });

    it("enables the export button when effective planned rotations exist", () => {
      render(<PlanTab {...defaultProps} />);
      const btn = screen.getByRole("button", { name: /export plan as csv/i });
      expect(btn).toBeEnabled();
      expect(btn).not.toHaveAttribute("title");
    });

    it("calls exportRotationPlanLocally when the button is clicked", () => {
      render(<PlanTab {...defaultProps} />);
      fireEvent.click(screen.getByRole("button", { name: /export plan as csv/i }));
      expect(mockExportRotationPlanLocally).toHaveBeenCalledTimes(1);
    });

    it("passes the correct fileStem to exportRotationPlanLocally", () => {
      render(<PlanTab {...defaultProps} />);
      fireEvent.click(screen.getByRole("button", { name: /export plan as csv/i }));
      const callArgs = mockExportRotationPlanLocally.mock.calls[0][0];
      expect(callArgs.fileStem).toBe(`game-${mockGame.id}`);
    });

    it("passes a Start column plus rotation columns to exportRotationPlanLocally", () => {
      render(<PlanTab {...defaultProps} />);
      fireEvent.click(screen.getByRole("button", { name: /export plan as csv/i }));
      const callArgs = mockExportRotationPlanLocally.mock.calls[0][0];
      // Should have at least a Start column and a HT column
      const labels: string[] = callArgs.columns.map((c: { label: string }) => c.label);
      expect(labels[0]).toBe("Start");
      expect(labels.some((label) => label.startsWith("HT "))).toBe(true);
    });

    it("omits halftime-boundary row from visible H2 columns and renumbers labels (issue #144)", () => {
      const issueGame: Game = {
        id: "game-144",
        status: "scheduled",
        halfLengthMinutes: 25,
      } as Game;

      const issueTeam: Team = {
        ...mockTeam,
        halfLengthMinutes: 25,
      } as Team;

      const issuePlannedRotations: PlannedRotation[] = [
        {
          id: "rot-1",
          half: 1,
          gameMinute: 8,
          rotationNumber: 1,
          plannedSubstitutions: "[]",
        } as PlannedRotation,
        {
          id: "rot-2",
          half: 1,
          gameMinute: 16,
          rotationNumber: 2,
          plannedSubstitutions: "[]",
        } as PlannedRotation,
        {
          id: "rot-3",
          half: 2,
          gameMinute: 25,
          rotationNumber: 3,
          plannedSubstitutions: "[]",
        } as PlannedRotation,
        {
          id: "rot-4",
          half: 2,
          gameMinute: 33,
          rotationNumber: 4,
          plannedSubstitutions: "[]",
        } as PlannedRotation,
        {
          id: "rot-5",
          half: 2,
          gameMinute: 41,
          rotationNumber: 5,
          plannedSubstitutions: "[]",
        } as PlannedRotation,
      ];

      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: {
          ...mockPlannerResult.draft,
          rotationIntervalMinutes: 8,
        },
      });

      render(
        <PlanTab
          {...defaultProps}
          game={issueGame}
          gameState={issueGame}
          team={issueTeam}
          plannedRotations={issuePlannedRotations}
        />
      );

      fireEvent.click(screen.getByRole("button", { name: /export plan as csv/i }));
      const callArgs = mockExportRotationPlanLocally.mock.calls[0][0];
      const labels: string[] = callArgs.columns.map((c: { label: string }) => c.label);

      expect(labels).toEqual([
        "Start",
        "R1 8′",
        "R2 16′",
        "HT 25′",
        "R3 33′",
        "R4 41′",
      ]);
      expect(labels).not.toContain("R5 41′");
    });

    it("is still visible in read-only mode when gamePlan exists", () => {
      render(
        <PlanTab
          {...defaultProps}
          readOnly={true}
          game={{ ...mockGame, status: "in-progress" } as Game}
        />
      );
      expect(screen.getByRole("button", { name: /export plan as csv/i })).toBeInTheDocument();
    });
  });

  // ── §6: Game Planner CTA reorder + post-generate summary (Interface Mode toggle) ──
  describe("Interface Mode ('new'): Planner CTA reorder + advanced disclosure + summary", () => {
    beforeEach(() => {
      localStorage.setItem("teamtrack-ui-version", "new");
    });

    afterEach(() => {
      localStorage.removeItem("teamtrack-ui-version");
    });

    it("renders Generate Rotations as a sibling after the availability grid, not inside the Rotation Settings card", () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      const { container } = render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      const grid = screen.getByTestId("player-availability-grid");
      const generateBtn = screen.getByRole("button", { name: /generate rotations/i });

      expect(grid.contains(generateBtn)).toBe(false);
      expect(generateBtn.closest(".rotation-settings-card")).toBeNull();

      const domOrder = Array.from(container.querySelectorAll("[data-testid], button"));
      const gridIndex = domOrder.findIndex((el) => el.getAttribute("data-testid") === "player-availability-grid");
      const btnIndex = domOrder.indexOf(generateBtn);
      expect(btnIndex).toBeGreaterThan(gridIndex);
    });

    it("still gates Generate Rotations on isScheduled && !readOnly and its own onGenerateRotations guard", () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      render(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            readOnly={true}
            game={{ ...mockGame, status: "in-progress" } as Game}
            onGenerateRotations={onGenerateRotations}
          />
        </UIVersionProvider>
      );
      expect(screen.queryByRole("button", { name: /generate rotations/i })).not.toBeInTheDocument();
    });

    it("does not render Generate Rotations when onGenerateRotations is not provided, even though players exist", () => {
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} onGenerateRotations={undefined} />
        </UIVersionProvider>
      );
      expect(screen.queryByRole("button", { name: /generate rotations/i })).not.toBeInTheDocument();
    });

    it("collapses Half length / Every (min) into a 'Rotation timing (advanced)' disclosure, closed by default", () => {
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} />
        </UIVersionProvider>
      );

      expect(screen.queryByLabelText("Half length (minutes)")).not.toBeInTheDocument();
      expect(screen.queryByText("Every (min)")).not.toBeInTheDocument();

      const toggle = screen.getByRole("button", { name: /rotation timing \(advanced\)/i });
      expect(toggle).toHaveAttribute("aria-expanded", "false");

      fireEvent.click(toggle);

      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByLabelText("Half length (minutes)")).toBeInTheDocument();
      expect(screen.getByText("Every (min)")).toBeInTheDocument();
    });

    it("renders the Lightly/Normally/Often dial above the 'Rotation timing (advanced)' disclosure", () => {
      const { container } = render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} />
        </UIVersionProvider>
      );

      const dial = screen.getByRole("group", { name: /rotation frequency/i });
      const disclosureToggle = screen.getByRole("button", { name: /rotation timing \(advanced\)/i });

      const domOrder = Array.from(container.querySelectorAll("[role], button"));
      const dialIndex = domOrder.indexOf(dial);
      const disclosureIndex = domOrder.indexOf(disclosureToggle);
      expect(dialIndex).toBeGreaterThanOrEqual(0);
      expect(disclosureIndex).toBeGreaterThan(dialIndex);

      expect(screen.getByRole("button", { name: "Lightly" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Normally" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Often" })).toBeInTheDocument();
    });

    it("highlights the correct preset for each exact-match rotationIntervalMinutes/halfLength combination", () => {
      // halfLengthInput derives from mockGame.halfLengthMinutes (30) by default.
      // light: floor(30/2)=15 -> 1 rotation/half. normal: floor(30/3)=10 -> 2. often: floor(30/4)=7 -> 3.
      const cases: { rotationIntervalMinutes: number; expectedActive: string }[] = [
        { rotationIntervalMinutes: 15, expectedActive: "Lightly" },
        { rotationIntervalMinutes: 10, expectedActive: "Normally" },
        { rotationIntervalMinutes: 7, expectedActive: "Often" },
      ];

      for (const { rotationIntervalMinutes, expectedActive } of cases) {
        (useGamePlanner as any).mockReturnValue({
          ...mockPlannerResult,
          draft: { ...mockPlannerResult.draft, rotationIntervalMinutes },
        });

        const { unmount } = render(
          <UIVersionProvider>
            <PlanTab {...defaultProps} gamePlan={{ ...mockGamePlan, rotationIntervalMinutes }} />
          </UIVersionProvider>
        );

        const activeButton = screen.getByRole("button", { name: expectedActive });
        expect(activeButton).toHaveAttribute("aria-pressed", "true");
        expect(activeButton.className).toContain("rotation-intensity-dial__option--active");

        for (const other of ["Lightly", "Normally", "Often"]) {
          if (other === expectedActive) continue;
          expect(screen.getByRole("button", { name: other })).toHaveAttribute("aria-pressed", "false");
        }

        expect(screen.queryByText(/Custom —/)).not.toBeInTheDocument();
        unmount();
      }
    });

    it("tapping a dial option calls handleRotationIntervalChange's existing write path (updateRotationInterval)", async () => {
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: "Lightly" }));

      // halfLengthInput=30, "Lightly" -> floor(30/2) = 15.
      expect(mockPlannerResult.updateRotationInterval).toHaveBeenCalledWith(15);
    });

    it("shows the 'Custom' note when settings don't derive to exactly 1/2/3 rotations/half, and hides it otherwise", () => {
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: { ...mockPlannerResult.draft, rotationIntervalMinutes: 99 },
      });

      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} gamePlan={{ ...mockGamePlan, rotationIntervalMinutes: 99 }} />
        </UIVersionProvider>
      );

      expect(
        screen.getByText("Custom — see Advanced settings below for your exact values.")
      ).toBeInTheDocument();
      for (const label of ["Lightly", "Normally", "Often"]) {
        expect(screen.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "false");
      }

      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        draft: { ...mockPlannerResult.draft, rotationIntervalMinutes: 10 },
      });

      rerender(
        <UIVersionProvider>
          <PlanTab {...defaultProps} gamePlan={{ ...mockGamePlan, rotationIntervalMinutes: 10 }} />
        </UIVersionProvider>
      );

      expect(
        screen.queryByText("Custom — see Advanced settings below for your exact values.")
      ).not.toBeInTheDocument();
    });

    it("renders nothing for Rotation Settings (including the advanced disclosure) in readOnly mode", () => {
      render(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            readOnly={true}
            game={{ ...mockGame, status: "in-progress" } as Game}
          />
        </UIVersionProvider>
      );
      expect(screen.queryByText("Rotation Settings")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /rotation timing \(advanced\)/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("group", { name: /rotation frequency/i })).not.toBeInTheDocument();
    });

    it("styles Save Plan as secondary", () => {
      // U3: Save Plan only renders for version "new" while advancedTimingOpen or
      // planner.isDirty is true — isDirty here stands in for an actual unsaved change.
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, isDirty: true });
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} gamePlan={null} plannedRotations={[]} />
        </UIVersionProvider>
      );
      const saveBtn = screen.getByRole("button", { name: /save plan/i });
      expect(saveBtn.className).toContain("btn-secondary");
      expect(saveBtn.className).not.toContain("btn-primary");
    });

    it("does not arm the post-generate summary when onGenerateRotations resolves false (cancel/early-return)", async () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(false);
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: /generate rotations/i }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalled());

      expect(screen.queryByText("Rotations generated")).not.toBeInTheDocument();
    });

    it("shows the summary only once armed by a true resolution AND plannedRotations' fingerprint has moved on from the click-time snapshot", async () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={mockPlannedRotations}
          />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: /generate rotations/i }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalled());

      // Armed (resolved true), but plannedRotations hasn't changed yet -> no summary rendered.
      expect(screen.queryByText("Rotations generated")).not.toBeInTheDocument();

      const updatedRotations: PlannedRotation[] = [
        {
          ...mockPlannedRotations[0],
          plannedSubstitutions: JSON.stringify([
            { playerOutId: "player-2", playerInId: "player-3", positionId: "pos-2" },
            { playerOutId: "player-1", playerInId: "player-3", positionId: "pos-1" },
          ]),
        } as PlannedRotation,
      ];

      rerender(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={updatedRotations}
          />
        </UIVersionProvider>
      );

      expect(screen.getByText("Rotations generated")).toBeInTheDocument();
      expect(screen.getByText(/2 subs/)).toBeInTheDocument();
    });

    it("hides the summary once an unrelated manual edit changes plannedRotations further, instead of staying stuck", async () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={mockPlannedRotations}
          />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: /generate rotations/i }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalled());

      const generatedRotations: PlannedRotation[] = [
        {
          ...mockPlannedRotations[0],
          plannedSubstitutions: JSON.stringify([
            { playerOutId: "player-2", playerInId: "player-3", positionId: "pos-2" },
            { playerOutId: "player-1", playerInId: "player-3", positionId: "pos-1" },
          ]),
        } as PlannedRotation,
      ];

      rerender(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={generatedRotations}
          />
        </UIVersionProvider>
      );

      // Summary shows right after the generated data lands.
      expect(screen.getByText("Rotations generated")).toBeInTheDocument();

      // A later, unrelated manual edit changes the content further.
      const editedRotations: PlannedRotation[] = [
        {
          ...generatedRotations[0],
          plannedSubstitutions: JSON.stringify([
            { playerOutId: "player-2", playerInId: "player-3", positionId: "pos-2" },
          ]),
        } as PlannedRotation,
      ];

      rerender(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={editedRotations}
          />
        </UIVersionProvider>
      );

      // Summary must disappear — it should not misattribute this later edit as "just generated".
      expect(screen.queryByText("Rotations generated")).not.toBeInTheDocument();
    });

    it("tapping a summary row jumps to that rotation's existing Details Panel (via the same timeline-selection path as pill taps)", async () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={mockPlannedRotations}
          />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: /generate rotations/i }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalled());

      const updatedRotations: PlannedRotation[] = [
        {
          ...mockPlannedRotations[0],
          plannedSubstitutions: JSON.stringify([
            { playerOutId: "player-2", playerInId: "player-3", positionId: "pos-2" },
          ]),
        } as PlannedRotation,
      ];

      rerender(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={updatedRotations}
          />
        </UIVersionProvider>
      );

      const summaryRow = screen.getByRole("button", { name: /minute 10/i });
      await userEvent.click(summaryRow);

      expect(mockPlannerResult.selectTimelineKey).toHaveBeenCalled();
    });
  });

  describe("Interface Mode ('classic'): unchanged layout — UI-VERSION-CLASSIC", () => {
    beforeEach(() => {
      localStorage.setItem("teamtrack-ui-version", "classic");
    });

    afterEach(() => {
      localStorage.removeItem("teamtrack-ui-version");
    });

    it("keeps Generate Rotations and Copy from game inside the Rotation Settings card, in the original order", () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      const generateBtn = screen.getByRole("button", { name: /generate rotations/i });
      expect(generateBtn.closest(".rotation-settings-card")).not.toBeNull();
    });

    it("keeps Half length / Every (min) always visible, with no disclosure toggle", () => {
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} />
        </UIVersionProvider>
      );

      expect(screen.getByLabelText("Half length (minutes)")).toBeInTheDocument();
      expect(screen.getByText("Every (min)")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /rotation timing \(advanced\)/i })).not.toBeInTheDocument();
    });

    it("never renders the rotation-intensity dial", () => {
      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} />
        </UIVersionProvider>
      );

      expect(screen.queryByRole("group", { name: /rotation frequency/i })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Lightly" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Normally" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Often" })).not.toBeInTheDocument();
    });

    it("never shows the post-generate summary, even after a successful generate", async () => {
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={mockPlannedRotations}
          />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: /generate rotations/i }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalled());

      const updatedRotations: PlannedRotation[] = [
        { ...mockPlannedRotations[0], plannedSubstitutions: JSON.stringify([]) } as PlannedRotation,
      ];
      rerender(
        <UIVersionProvider>
          <PlanTab
            {...defaultProps}
            onGenerateRotations={onGenerateRotations}
            plannedRotations={updatedRotations}
          />
        </UIVersionProvider>
      );

      expect(screen.queryByText("Rotations generated")).not.toBeInTheDocument();
    });
  });

  // ── Auto-apply rotation settings (A1/A3/A6-m1/U1/U2/U3) ──────────────────
  describe("Auto-apply rotation settings (mount + dial)", () => {
    const eligibleAutoApplyProps = {
      ...defaultProps,
      gamePlan: mockGamePlan,
      plannedRotations: [] as PlannedRotation[],
      isGamePlanSynced: true,
      isLineupSynced: true,
      arePlannedRotationsLoaded: true,
    };

    it("mounts eligible (A1: non-null gamePlan, synced, zero rotations, complete lineup) and auto-applies 'Normally' with trigger 'auto-mount', no toast, aria-live announces", async () => {
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await waitFor(() => expect(savePlanMock).toHaveBeenCalledWith({ rotationIntervalMinutes: 10 }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalledTimes(1));
      expect(onGenerateRotations).toHaveBeenCalledWith(
        expect.objectContaining({
          skipConfirm: true,
          trigger: "auto-mount",
          plannerSnapshot: expect.objectContaining({ rotationIntervalMinutes: 10 }),
        })
      );
      expect(mockShowSuccess).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(screen.getByText(/generated/i)).toBeInTheDocument();
      });
    });

    it("A1: does NOT auto-apply when gamePlan is null, even with everything else eligible — the effect never creates a GamePlan", async () => {
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} gamePlan={null} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await new Promise((r) => setTimeout(r, 0));
      expect(savePlanMock).not.toHaveBeenCalled();
      expect(onGenerateRotations).not.toHaveBeenCalled();
    });

    it.each([
      ["isGamePlanSynced", { isGamePlanSynced: false }],
      ["isLineupSynced", { isLineupSynced: false }],
      ["arePlannedRotationsLoaded", { arePlannedRotationsLoaded: false }],
    ])("does not auto-apply when %s is false", async (_label, override) => {
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} {...override} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await new Promise((r) => setTimeout(r, 0));
      expect(savePlanMock).not.toHaveBeenCalled();
      expect(onGenerateRotations).not.toHaveBeenCalled();
    });

    it("does not auto-apply when plannedRotations is non-empty, even with a non-null gamePlan", async () => {
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab
            {...eligibleAutoApplyProps}
            plannedRotations={mockPlannedRotations}
            onGenerateRotations={onGenerateRotations}
          />
        </UIVersionProvider>
      );

      await new Promise((r) => setTimeout(r, 0));
      expect(savePlanMock).not.toHaveBeenCalled();
      expect(onGenerateRotations).not.toHaveBeenCalled();
    });

    it("does not auto-apply with an incomplete starting lineup, then fires exactly once after a rerender completes it", async () => {
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        savePlan: savePlanMock,
        draft: { ...mockPlannerResult.draft, startingLineup: new Map([["pos-1", "player-1"]]) }, // size 1 < fieldSize 2
      });

      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await new Promise((r) => setTimeout(r, 0));
      expect(savePlanMock).not.toHaveBeenCalled();

      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock }); // now complete (2 entries)
      rerender(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await waitFor(() => expect(savePlanMock).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalledTimes(1));
    });

    it("does not call onGenerateRotations when savePlan resolves false (in-flight guard)", async () => {
      const savePlanMock = vi.fn().mockResolvedValue(false);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await waitFor(() => expect(savePlanMock).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(onGenerateRotations).not.toHaveBeenCalled();
    });

    it("A3: does not auto-apply while planner.isMutating is true, and re-fires exactly once after it clears", async () => {
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock, isMutating: true });

      const { rerender } = render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await new Promise((r) => setTimeout(r, 0));
      expect(savePlanMock).not.toHaveBeenCalled();

      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock, isMutating: false });
      rerender(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await waitFor(() => expect(savePlanMock).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalledTimes(1));
    });

    it("A6/m1: a rejecting savePlan inside applyRotationSettingsAndGenerate does not trigger a second showError call from PlanTab itself", async () => {
      const savePlanMock = vi.fn().mockImplementation(async () => {
        // Simulates savePlan's own existing error path (useGamePlanner.ts) already
        // showing the error toast before rethrowing.
        mockShowError("Save failed");
        throw new Error("Save failed");
      });
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab {...eligibleAutoApplyProps} onGenerateRotations={vi.fn().mockResolvedValue(true)} />
        </UIVersionProvider>
      );

      await waitFor(() => expect(savePlanMock).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(mockShowError).toHaveBeenCalledTimes(1);
    });

    it("Req 2 — dial click persists + regenerates: calls updateRotationInterval, savePlan, onGenerateRotations with trigger 'auto-dial', shows a distinct success toast naming the intensity, and updates the aria-live message", async () => {
      const updateRotationIntervalMock = vi.fn().mockResolvedValue(undefined);
      const savePlanMock = vi.fn().mockResolvedValue(true);
      const onGenerateRotations = vi.fn().mockResolvedValue(true);
      (useGamePlanner as any).mockReturnValue({
        ...mockPlannerResult,
        updateRotationInterval: updateRotationIntervalMock,
        savePlan: savePlanMock,
      });

      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} onGenerateRotations={onGenerateRotations} />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: "Often" }));

      await waitFor(() => expect(updateRotationIntervalMock).toHaveBeenCalled());
      await waitFor(() => expect(savePlanMock).toHaveBeenCalledWith({ rotationIntervalMinutes: expect.any(Number) }));
      await waitFor(() => expect(onGenerateRotations).toHaveBeenCalledWith(
        expect.objectContaining({ skipConfirm: true, trigger: "auto-dial" })
      ));
      expect(mockShowSuccess).toHaveBeenCalledTimes(1);
      expect(mockShowSuccess.mock.calls[0][0]).toMatch(/Often/);
      await waitFor(() => {
        const liveRegion = document.querySelector('[role="status"][aria-live="polite"].sr-only');
        expect(liveRegion?.textContent).toMatch(/Often/);
      });
    });

    it("a second dial click while the first is still in flight is a no-op (isApplyingIntensity guard) and shows 'Applying…' only on the tapped button", async () => {
      let resolveSave: ((value: boolean) => void) | null = null;
      const savePlanMock = vi.fn().mockImplementation(
        () => new Promise<boolean>((resolve) => { resolveSave = resolve; })
      );
      (useGamePlanner as any).mockReturnValue({ ...mockPlannerResult, savePlan: savePlanMock });

      render(
        <UIVersionProvider>
          <PlanTab {...defaultProps} onGenerateRotations={vi.fn().mockResolvedValue(true)} />
        </UIVersionProvider>
      );

      await userEvent.click(screen.getByRole("button", { name: "Often" }));
      await waitFor(() => expect(savePlanMock).toHaveBeenCalledTimes(1));

      expect(screen.getByRole("button", { name: "Applying…" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Lightly" })).toBeDisabled();

      await userEvent.click(screen.getByRole("button", { name: "Lightly" }));
      expect(savePlanMock).toHaveBeenCalledTimes(1); // still just one — the second click was a no-op

      resolveSave?.(true);
    });
  });
});

describe("RotationSubstitutionsList — empty playerOutId", () => {
  it("prefers beforeLineup over stale non-empty playerOutId for chained substitutions", () => {
    const sub = JSON.stringify([
      { playerOutId: "player-asher", playerInId: "player-fischer", positionId: "pos-1" },
    ]);

    render(
      <RotationSubstitutionsList
        substitutions={sub}
        players={[
          { id: "player-asher", firstName: "Asher", lastName: "" } as any,
          { id: "player-garrett", firstName: "Garrett", lastName: "" } as any,
          { id: "player-fischer", firstName: "Fischer", lastName: "" } as any,
        ]}
        positions={[{ id: "pos-1", abbreviation: "OM", positionName: "Outside Mid" } as any]}
        beforeLineup={new Map([["pos-1", "player-garrett"]])}
      />
    );

    expect(screen.getByText("Garrett")).toBeInTheDocument();
    expect(screen.queryByText("Asher")).not.toBeInTheDocument();
  });

  it('shows "(unfilled)" when playerOutId is empty string', () => {
    const sub = JSON.stringify([{ playerOutId: "", playerInId: "player-1", positionId: "pos-1" }]);
    render(
      <RotationSubstitutionsList
        substitutions={sub}
        players={[{ id: "player-1", firstName: "Player", lastName: "One" } as any]}
        positions={[{ id: "pos-1", abbreviation: "FW", positionName: "Forward" } as any]}
      />
    );
    expect(screen.getByText("(unfilled)")).toBeInTheDocument();
    expect(screen.queryByText("Unknown")).not.toBeInTheDocument();
  });

  it('shows "Unknown" for a non-empty playerOutId not in the player list', () => {
    const sub = JSON.stringify([{ playerOutId: "ghost-id", playerInId: "player-1", positionId: "pos-1" }]);
    render(
      <RotationSubstitutionsList
        substitutions={sub}
        players={[{ id: "player-1", firstName: "Player", lastName: "One" } as any]}
        positions={[{ id: "pos-1", abbreviation: "FW", positionName: "Forward" } as any]}
      />
    );
    expect(screen.getByText("Unknown")).toBeInTheDocument();
  });
});
