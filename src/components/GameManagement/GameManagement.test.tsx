/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, renderHook, act, waitFor, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { GameManagement } from "./GameManagement";
import type { PlannedSubstitution } from "../../services/rotationPlannerService";
import { computeRevisionFingerprint } from "../../utils/rotationDiffUtils";
import { useGamePlanner, computePlannerRemoteFingerprint } from "./hooks/useGamePlanner";
import { useWakeLock } from "../../hooks/useWakeLock";
import { useGameNotification } from "../../hooks/useGameNotification";
import { useOfflineMutations } from "../../hooks/useOfflineMutations";

// ---------------------------------------------------------------------------
// Hoisted Amplify mock functions – must use vi.hoisted so they are available
// inside the vi.mock factory (which is hoisted above all imports).
// ---------------------------------------------------------------------------
const {
  mockLineupDelete,
  mockLineupCreate,
  mockLineupList,
  mockSubstitutionCreate,
  mockGameGet,
  mockGameUpdate,
  mockPlayTimeCreate,
  mockPlayTimeList,
  mockCloseAllOpenPlayTimeRecords,
  mockCreateGameNote,
  mockUpdateGameNote,
  mockDeleteGameNote,
  mockCreatePlayerAvailability,
  mockUpdatePlayerAvailability,
  mockSetHelpContext,
  mockSetDebugContext,
  mockRefetchCoachProfiles,
  mockPlannedRotationCreate,
  mockPlannedRotationUpdate,
  mockPlannedRotationDelete,
  mockPlannedRotationList,
  mockGamePlanList,
  mockGamePlanUpdate,
  mockGamePlanCreate,
  mockDeleteQueuedSubstitution,
} = vi.hoisted(() => ({
  mockLineupDelete:      vi.fn().mockResolvedValue({}),
  mockLineupCreate:      vi.fn().mockResolvedValue({ data: { id: "la-new" } }),
  mockLineupList:        vi.fn().mockResolvedValue({ data: [] }),
  mockSubstitutionCreate: vi.fn().mockResolvedValue({ data: {} }),
  mockGameGet:           vi.fn().mockResolvedValue({ data: { id: 'game-1', status: 'scheduled' } }),
  mockGameUpdate:        vi.fn().mockResolvedValue({ data: {} }),
  mockPlayTimeCreate:    vi.fn().mockResolvedValue({ data: {} }),
  mockPlayTimeList:      vi.fn().mockResolvedValue({ data: [] }),
  mockCloseAllOpenPlayTimeRecords: vi.fn().mockResolvedValue(true),
  mockCreateGameNote:    vi.fn().mockResolvedValue(undefined),
  mockUpdateGameNote:    vi.fn().mockResolvedValue(undefined),
  mockDeleteGameNote:    vi.fn().mockResolvedValue(undefined),
  mockCreatePlayerAvailability: vi.fn().mockResolvedValue(undefined),
  mockUpdatePlayerAvailability: vi.fn().mockResolvedValue(undefined),
  mockSetHelpContext:    vi.fn(),
  mockSetDebugContext:   vi.fn(),
  mockRefetchCoachProfiles: vi.fn().mockResolvedValue(undefined),
  mockPlannedRotationCreate: vi.fn().mockResolvedValue({ data: {} }),
  mockPlannedRotationUpdate: vi.fn().mockResolvedValue({ data: {} }),
  mockPlannedRotationDelete: vi.fn().mockResolvedValue({ data: {} }),
  mockPlannedRotationList: vi.fn().mockResolvedValue({ data: [] }),
  mockGamePlanList:   vi.fn().mockResolvedValue({ data: [] }),
  mockGamePlanUpdate: vi.fn().mockResolvedValue({ data: {} }),
  mockGamePlanCreate: vi.fn().mockResolvedValue({ data: {} }),
  mockDeleteQueuedSubstitution: vi.fn().mockResolvedValue(undefined),
}));

const { mockConfirm } = vi.hoisted(() => ({
  mockConfirm: vi.fn().mockResolvedValue(true),
}));

vi.mock("aws-amplify/data", () => ({
  generateClient: () => ({
    models: {
      LineupAssignment: {
        delete: mockLineupDelete,
        create: mockLineupCreate,
        list: mockLineupList,
      },
      Substitution:  { create: mockSubstitutionCreate },
      Game:          { get: mockGameGet, update: mockGameUpdate },
      PlayTimeRecord: {
        create: mockPlayTimeCreate,
        list:   mockPlayTimeList,
      },
      PlannedRotation: {
        create: mockPlannedRotationCreate,
        update: mockPlannedRotationUpdate,
        delete: mockPlannedRotationDelete,
        list: mockPlannedRotationList,
      },
      GamePlan: {
        list: mockGamePlanList,
        update: mockGamePlanUpdate,
        create: mockGamePlanCreate,
      },
    },
  }),
}));

// ---------------------------------------------------------------------------
// Capture callback props that GameManagement passes to child components
// ---------------------------------------------------------------------------
const mockCaptures: {
  onApplyHalftimeSubs?: (subs: PlannedSubstitution[]) => Promise<void>;
  onQueueSubstitution?: (playerId: string, positionId: string) => void;
  latestSubstitutionQueue?: { playerId: string; positionId: string }[];
  gameTimerProps?: any;
  preGameNotesPanelProps?: any;
  playerNotesPanelProps?: any;
  rotationWidgetProps?: any;
  planTabProps?: any;
  shotSaveTrackerProps?: any;
  shotOutcomeEntryProps?: any;
  lineupPanelProps?: any;
} = {};

vi.mock("./GameTimer", () => ({
  GameTimer: vi.fn((props: any) => {
    mockCaptures.onApplyHalftimeSubs = props.onApplyHalftimeSubs;
    mockCaptures.gameTimerProps = props;
    return <div data-testid="game-timer" />;
  }),
}));

// Mock all other child components so GameManagement renders without needing
// real implementations of its dependents.
vi.mock("./GameHeader",       () => ({ GameHeader:       () => <div /> }));
vi.mock("./GoalTracker",      () => ({ GoalTracker:      () => <div data-testid="goal-tracker" /> }));
vi.mock("./ShotSaveTracker",  () => ({
  ShotSaveTracker: vi.fn((props: any) => {
    mockCaptures.shotSaveTrackerProps = props;
    return <div data-testid={`shot-save-tracker-${props.statView}`} />;
  }),
}));
vi.mock("./ShotOutcomeEntry", () => ({
  ShotOutcomeEntry: vi.fn((props: any) => {
    mockCaptures.shotOutcomeEntryProps = props;
    return <div data-testid="shot-outcome-entry" />;
  }),
}));
vi.mock("./PlayerNotesPanel", () => ({
  PlayerNotesPanel: vi.fn((props: any) => {
    mockCaptures.playerNotesPanelProps = props;
    return <div data-testid="player-notes-panel" />;
  }),
}));
vi.mock("./PreGameNotesPanel", () => ({
  PreGameNotesPanel: vi.fn((props: any) => {
    mockCaptures.preGameNotesPanelProps = props;
    return <div data-testid="pre-game-notes-panel" />;
  }),
}));
vi.mock("./RotationWidget", () => ({
  RotationWidget: vi.fn((props: any) => {
    mockCaptures.onQueueSubstitution = props.onQueueSubstitution;
    mockCaptures.latestSubstitutionQueue = props.substitutionQueue;
    mockCaptures.rotationWidgetProps = props;
    return <div />;
  }),
}));
vi.mock("./SubstitutionPanel",() => ({ SubstitutionPanel:() => <div /> }));
vi.mock("./LineupPanel", () => ({
  LineupPanel: vi.fn((props: any) => {
    mockCaptures.lineupPanelProps = props;
    return <div />;
  }),
}));

vi.mock("./PlanTab", () => ({
  PlanTab: vi.fn((props: any) => {
    mockCaptures.planTabProps = props;
    return <div data-testid="plan-tab" />;
  }),
}));

vi.mock("./CompletedPlayTimeSummary", () => ({
  CompletedPlayTimeSummary: () => <div data-testid="completed-play-time-summary" />,
}));

const mockCgtCaptures: { goalsProp?: unknown[] } = {};
vi.mock("./CompletedGameTimeline", () => ({
  CompletedGameTimeline: vi.fn((props: any) => {
    mockCgtCaptures.goalsProp = props.goals;
    return <div data-testid="completed-game-timeline" />;
  }),
}));

const mockCompletedGameStatsCaptures: { shotsProp?: unknown[]; opponentNameProp?: string } = {};
vi.mock("./CompletedGameStats", () => ({
  CompletedGameStats: vi.fn((props: any) => {
    mockCompletedGameStatsCaptures.shotsProp = props.shots;
    mockCompletedGameStatsCaptures.opponentNameProp = props.opponentName;
    return <div data-testid="completed-game-stats" />;
  }),
}));

// ---------------------------------------------------------------------------
// Router wrapper helper
// ---------------------------------------------------------------------------
const renderWithRouter = (ui: ReactElement) => render(ui, { wrapper: MemoryRouter });

// ---------------------------------------------------------------------------
// Hook mocks
// ---------------------------------------------------------------------------
const { mockUseGameSubscriptions } = vi.hoisted(() => ({
  mockUseGameSubscriptions: vi.fn(),
}));

const { mockUseTeamData } = vi.hoisted(() => ({
  mockUseTeamData: vi.fn(),
}));

vi.mock("./hooks/useGameSubscriptions", () => ({
  useGameSubscriptions: mockUseGameSubscriptions,
}));
vi.mock("./hooks/useGameTimer", () => ({ useGameTimer: vi.fn().mockReturnValue({ resetAnchor: vi.fn() }) }));
vi.mock("../../hooks/useOfflineMutations", () => ({
  useOfflineMutations: vi.fn().mockReturnValue({
    mutations: {
      updateGame:             (...args: unknown[]) => mockGameUpdate(...args),
      createPlayTimeRecord:   (...args: unknown[]) => mockPlayTimeCreate(...args),
      updatePlayTimeRecord:   vi.fn().mockResolvedValue(undefined),
      closeAllOpenPlayTimeRecords: (...args: unknown[]) => mockCloseAllOpenPlayTimeRecords(...args),
      createSubstitution:     (...args: unknown[]) => mockSubstitutionCreate(...args),
      createLineupAssignment: (...args: unknown[]) => mockLineupCreate(...args),
      deleteLineupAssignment: (id: string) => mockLineupDelete({ id }),
      updateLineupAssignment: vi.fn().mockResolvedValue(undefined),
      createGoal:             vi.fn().mockResolvedValue(undefined),
      deleteGoal:             vi.fn().mockResolvedValue(undefined),
      updateGoal:             vi.fn().mockResolvedValue(undefined),
      createShot:             vi.fn().mockResolvedValue(undefined),
      deleteShot:             vi.fn().mockResolvedValue(undefined),
      updateShot:             vi.fn().mockResolvedValue(undefined),
      createSave:             vi.fn().mockResolvedValue(undefined),
      deleteSave:             vi.fn().mockResolvedValue(undefined),
      updateSave:             vi.fn().mockResolvedValue(undefined),
      createGameNote:         (...args: unknown[]) => mockCreateGameNote(...args),
      updateGameNote:         (...args: unknown[]) => mockUpdateGameNote(...args),
      deleteGameNote:         (...args: unknown[]) => mockDeleteGameNote(...args),
      createPlayerAvailability: (...args: unknown[]) => mockCreatePlayerAvailability(...args),
      updatePlayerAvailability: (...args: unknown[]) => mockUpdatePlayerAvailability(...args),
      createQueuedSubstitution: vi.fn().mockResolvedValue(undefined),
      deleteQueuedSubstitution: (...args: unknown[]) => mockDeleteQueuedSubstitution(...args),
    },
    isOnline:     true,
    pendingCount: 0,
    isSyncing:    false,
  }),
}));
vi.mock("../../hooks/useTeamData", () => ({
  useTeamData: mockUseTeamData,
}));
vi.mock("../../hooks/useTeamCoachProfiles", () => ({
  useTeamCoachProfiles: vi.fn(() => ({
    profileMap: new Map(),
    refetch: mockRefetchCoachProfiles,
  })),
}));
vi.mock("../../hooks/useWakeLock", () => ({ useWakeLock: vi.fn() }));
vi.mock("../../hooks/useGameNotification", () => ({ useGameNotification: vi.fn() }));

// ---------------------------------------------------------------------------
// Service / utility mocks
// ---------------------------------------------------------------------------
vi.mock("../../utils/analytics", () => ({
  trackEvent: vi.fn(),
  AnalyticsEvents: {
    GAME_UPDATED:   { category: "game", action: "updated" },
    GAME_STARTED:   { category: "game", action: "started" },
    GAME_HALFTIME:  { category: "game", action: "halftime" },
    GAME_SECOND_HALF_STARTED: { category: "game", action: "second-half-started" },
    GAME_COMPLETED: { category: "game", action: "completed" },
    GAME_DELETED: { category: "game", action: "deleted" },
    PLAYER_MARKED_INJURED: { category: "GameDay", action: "Player Marked Injured" },
    PLAYER_RECOVERED_FROM_INJURY: { category: "GameDay", action: "Player Recovered From Injury" },
    TIMER_GAP_ACCEPTED: { category: "GameDay", action: "Timer Gap Accepted" },
    TIMER_GAP_ADJUSTED: { category: "GameDay", action: "Timer Gap Adjusted" },
    ROTATION_RECALCULATED: { category: "GameDay", action: "Rotation Recalculated" },
    ROTATION_WIDGET_OPENED: { category: "GameDay", action: "Rotation Widget Opened" },
    LOAD_LINEUP_TEMPLATE: { category: "GamePlanner", action: "Load Lineup Template" },
  },
}));
vi.mock("../../utils/toast", () => ({
  showSuccess: vi.fn(),
  showWarning: vi.fn(),
  showInfo:    vi.fn(),
  showError:   vi.fn(),
}));
vi.mock("../../utils/errorHandler",  () => ({ handleApiError: vi.fn() }));
vi.mock("../../utils/gameTimeUtils", () => ({
  formatGameTimeDisplay: vi.fn().mockReturnValue("30:00"),
}));
vi.mock("../ConfirmModal", () => ({
  useConfirm: () => mockConfirm,
}));
vi.mock("../../services/substitutionService", () => ({
  closeActivePlayTimeRecords: vi.fn().mockResolvedValue(undefined),
  executeSubstitution:        vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../services/cascadeDeleteService", () => ({
  deleteGameCascade: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../services/rotationPlannerService", () => ({
  updatePlayerAvailability: vi.fn().mockResolvedValue(undefined),
  calculateFairRotations:   vi.fn().mockReturnValue({ rotations: [], warnings: [] }),
  calculatePlayTime:        vi.fn().mockReturnValue(new Map()),
}));
vi.mock("../../contexts/AvailabilityContext", () => ({
  AvailabilityProvider: ({ children }: any) => children,
  useAvailability: () => ({ getPlayerAvailability: vi.fn().mockReturnValue("available") }),
}));

const { mockUseUIVersion } = vi.hoisted(() => ({
  // Matches useUIVersion()'s own real no-provider fallback, so every existing
  // test (none of which opt into 'new') keeps exercising classic behavior.
  mockUseUIVersion: vi.fn().mockReturnValue({ version: "classic", setVersion: vi.fn() }),
}));
vi.mock("../../contexts/UIVersionContext", () => ({
  useUIVersion: mockUseUIVersion,
}));

// Mocking is fine here (unlike AppLayout.test.tsx) since these tests are
// about GameManagement's own effect logic (does it call setHideChrome with
// the right value at the right time), not the provider wiring — that's
// AppLayout.test.tsx's job.
const { mockSetHideChrome } = vi.hoisted(() => ({
  mockSetHideChrome: vi.fn(),
}));
vi.mock("../../contexts/GameChromeContext", () => ({
  useGameChrome: () => ({ hideChrome: false, setHideChrome: mockSetHideChrome }),
}));

vi.mock("../../contexts/HelpFabContext", () => ({
  useHelpFab: () => ({
    setHelpContext: mockSetHelpContext,
    helpContext: null,
    debugContext: null,
    setDebugContext: mockSetDebugContext,
  }),
}));

// ---------------------------------------------------------------------------
// Shared test data
// ---------------------------------------------------------------------------
const mockGame = {
  id: "game-1",
  status: "halftime",
  currentHalf: 1,
  ourScore: 0,
  opponentScore: 0,
  elapsedSeconds: 1800,
} as any;

const mockTeam = {
  id: "team-1",
  coaches: ["coach-1"],
  halfLengthMinutes: 30,
  maxPlayersOnField: 7,
  formationId: "form-1",
} as any;

const makeLineup = (playerId = "p1", positionId = "pos1") => [
  { id: "la-1", gameId: "game-1", playerId, positionId, isStarter: true },
];

const defaultSubscription = {
  gameState:            mockGame,
  setGameState:         vi.fn(),
  lineup:               makeLineup(),
  playTimeRecords:      [],
  goals:                [],
  shots:                [],
  saves:                [],
  gameNotes:            [],
  gamePlan:             null,
  plannedRotations:     [],
  playerAvailabilities: [],
  manuallyPausedRef:    { current: false },
  queuedSubstitutions:  [],
  pendingGapCorrection: null,
  resolveGapCorrection: vi.fn(),
};

const renderComponent = () =>
  renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);

const makeBenchPlayer = (id = "bench-1") => ({
  id,
  playerNumber: 9,
  firstName: "Alex",
  lastName: "Bench",
  isActive: true,
  preferredPositions: "",
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe("GameManagement – handleApplyHalftimeSubs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.onApplyHalftimeSubs = undefined;
    mockCaptures.gameTimerProps = undefined;
    mockCaptures.playerNotesPanelProps = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription);
  });

  it("wires onApplyHalftimeSubs into GameTimer props", () => {
    renderComponent();
    expect(typeof mockCaptures.onApplyHalftimeSubs).toBe("function");
  });

  it("deletes the outgoing LineupAssignment", async () => {
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockLineupDelete).toHaveBeenCalledWith({ id: "la-1" });
  });

  it("creates a new LineupAssignment for the incoming player with isStarter: true", async () => {
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockLineupCreate).toHaveBeenCalledWith({
      id:         expect.any(String),
      gameId:     "game-1",
      playerId:   "p2",
      positionId: "pos1",
      isStarter:  true,
      coaches:    ["coach-1"],
    });
  });

  it("records a Substitution with half=1", async () => {
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockSubstitutionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        gameId:      "game-1",
        positionId:  "pos1",
        playerOutId: "p1",
        playerInId:  "p2",
        half:        1,
      })
    );
  });

  it("does NOT create any PlayTimeRecords (deferred to handleStartSecondHalf)", async () => {
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockPlayTimeCreate).not.toHaveBeenCalled();
  });

  it("does nothing when incoming player is already at that position (already applied)", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      lineup: makeLineup("p2", "pos1"), // p2 is already the starter at pos1
    });
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockLineupDelete).not.toHaveBeenCalled();
    expect(mockLineupCreate).not.toHaveBeenCalled();
    expect(mockSubstitutionCreate).not.toHaveBeenCalled();
  });

  it("fills an empty position (no delete) and records the planned substitution", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      lineup: [], // nothing assigned
    });
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockLineupDelete).not.toHaveBeenCalled();
    expect(mockLineupCreate).toHaveBeenCalledWith(expect.objectContaining({ playerId: "p2", positionId: "pos1" }));
    expect(mockSubstitutionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ positionId: "pos1", playerOutId: "p1", playerInId: "p2" }),
    );
  });

  it("treats an already-deleted outgoing assignment as success", async () => {
    mockLineupDelete.mockRejectedValueOnce(new Error("Record not found"));
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(mockLineupCreate).toHaveBeenCalledWith(expect.objectContaining({ playerId: "p2", positionId: "pos1" }));
  });

  it("calls handleApiError when an API call fails", async () => {
    const { handleApiError } = await import("../../utils/errorHandler");
    mockLineupDelete.mockRejectedValueOnce(new Error("Network error"));
    renderComponent();
    await mockCaptures.onApplyHalftimeSubs!([{
      playerOutId: "p1", playerInId: "p2", positionId: "pos1",
    }]);
    expect(handleApiError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.stringMatching(/halftime/i)
    );
  });
});

// ---------------------------------------------------------------------------
// Reproduction: halftime planned subs leaving a player in two positions (or a
// position with two players). Uses an in-memory LineupAssignment "table" fed
// by the create/delete mocks so the assertions are on the resulting DB state.
// ---------------------------------------------------------------------------
describe("GameManagement – halftime subs never duplicate players on the field", () => {
  type Row = { id: string; playerId: string; positionId: string; isStarter: boolean };
  let table: Row[];
  let nextId: number;

  const seed = (rows: Array<[id: string, playerId: string, positionId: string]>) => {
    table = rows.map(([id, playerId, positionId]) => ({ id, playerId, positionId, isStarter: true }));
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...mockGame, status: "halftime" },
      lineup: table.map((row) => ({ ...row, gameId: "game-1" })),
    });
  };

  const applyHalftimeSubs = (subs: PlannedSubstitution[]) =>
    mockCaptures.gameTimerProps.onApplyHalftimeSubs(subs);

  const expectNoDuplicates = () => {
    const players = table.map((row) => row.playerId);
    const positions = table.map((row) => row.positionId);
    expect(new Set(players).size).toBe(players.length);
    expect(new Set(positions).size).toBe(positions.length);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    nextId = 1;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockLineupDelete.mockImplementation(async ({ id }: { id: string }) => {
      const before = table.length;
      table = table.filter((row) => row.id !== id);
      if (table.length === before) throw new Error("Record not found");
      return {};
    });
    mockLineupCreate.mockImplementation(async (fields: Row & { id?: string }) => {
      table.push({ ...fields, id: fields.id ?? `new-${nextId++}` });
      return { data: {} };
    });
  });

  afterEach(() => {
    mockLineupDelete.mockReset().mockResolvedValue({});
    mockLineupCreate.mockReset().mockResolvedValue({ data: { id: "la-new" } });
  });

  it("moving an on-field player to another position vacates their old position", async () => {
    // First half: A at LB, B at RB. Plan: A moves LB -> RB, B comes off,
    // bench player C fills LB. The coach applies only the RB sub.
    seed([["la-a", "A", "LB"], ["la-b", "B", "RB"]]);
    renderComponent();

    await applyHalftimeSubs([
      { playerOutId: "B", playerInId: "A", positionId: "RB" },
    ]);

    expect(table).toEqual(expect.arrayContaining([expect.objectContaining({ playerId: "A", positionId: "RB" })]));
    expectNoDuplicates();
  });

  it("Apply All for a plan containing a position swap ends with each player once", async () => {
    seed([["la-a", "A", "LB"], ["la-b", "B", "RB"]]);
    renderComponent();

    await applyHalftimeSubs([
      { playerOutId: "B", playerInId: "A", positionId: "RB" },
      { playerOutId: "A", playerInId: "B", positionId: "LB" },
    ]);

    expect(table).toHaveLength(2);
    expect(table).toEqual(expect.arrayContaining([
      expect.objectContaining({ playerId: "A", positionId: "RB" }),
      expect.objectContaining({ playerId: "B", positionId: "LB" }),
    ]));
  });

  it("a double-tapped Apply does not seat the incoming player twice", async () => {
    seed([["la-1", "p1", "pos1"]]);
    // Offline, deletes are queued rather than applied, so deleting an
    // already-deleted row never throws.
    mockLineupDelete.mockImplementation(async ({ id }: { id: string }) => {
      table = table.filter((row) => row.id !== id);
      return {};
    });
    renderComponent();

    const sub = { playerOutId: "p1", playerInId: "p2", positionId: "pos1" };
    await Promise.all([
      applyHalftimeSubs([sub]),
      applyHalftimeSubs([sub]),
    ]);

    expect(table).toEqual([expect.objectContaining({ playerId: "p2", positionId: "pos1" })]);
    expect(mockSubstitutionCreate).toHaveBeenCalledTimes(1);
  });

  it("re-applying before the subscription catches up (offline) does not re-seat anyone", async () => {
    // Offline: writes are queued and the subscription never echoes them, so
    // the subscribed lineup stays at the pre-Apply state for the whole halftime.
    seed([["la-a", "A", "LB"], ["la-b", "B", "RB"]]);
    mockLineupDelete.mockImplementation(async ({ id }: { id: string }) => {
      table = table.filter((row) => row.id !== id);
      return {};
    });
    renderComponent();

    const plan = [
      { playerOutId: "B", playerInId: "A", positionId: "RB" },
      { playerOutId: "A", playerInId: "C", positionId: "LB" },
    ];
    await act(async () => { await applyHalftimeSubs(plan); });
    await act(async () => { await applyHalftimeSubs(plan); });

    expect(mockLineupCreate).toHaveBeenCalledTimes(2);
    expect(mockSubstitutionCreate).toHaveBeenCalledTimes(2);
    expectNoDuplicates();
    // GameTimer is shown the lineup with the pending writes applied.
    const shown = mockCaptures.gameTimerProps.lineup.map((row: Row) => `${row.positionId}:${row.playerId}`);
    expect(shown.sort()).toEqual(["LB:C", "RB:A"]);
  });

  it("Start Second Half opens PlayTimeRecords for the applied lineup, not the stale one", async () => {
    const user = userEvent.setup();
    seed([["la-a", "A", "LB"], ["la-b", "B", "RB"]]);
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "halftime" }} team={{ ...mockTeam, maxPlayersOnField: 2 }} onBack={vi.fn()} />,
    );

    await act(async () => {
      await applyHalftimeSubs([
        { playerOutId: "B", playerInId: "A", positionId: "RB" },
        { playerOutId: "A", playerInId: "C", positionId: "LB" },
      ]);
    });
    await user.click(screen.getByRole("button", { name: /start second half/i }));

    await waitFor(() => expect(mockPlayTimeCreate).toHaveBeenCalledTimes(2));
    const opened = mockPlayTimeCreate.mock.calls.map(([fields]) => `${fields.positionId}:${fields.playerId}`);
    expect(opened.sort()).toEqual(["LB:C", "RB:A"]);
  });

  it("offline, the second half keeps showing the applied lineup its PlayTimeRecords were opened for", async () => {
    const user = userEvent.setup();
    const online = vi.mocked(useOfflineMutations)();
    vi.mocked(useOfflineMutations).mockReturnValue({ ...online, isOnline: false, pendingCount: 3 });
    try {
      seed([["la-a", "A", "LB"], ["la-b", "B", "RB"]]);
      const { rerender } = renderWithRouter(
        <GameManagement game={{ ...mockGame, status: "halftime" }} team={{ ...mockTeam, maxPlayersOnField: 2 }} onBack={vi.fn()} />,
      );
      await act(async () => {
        await applyHalftimeSubs([
          { playerOutId: "B", playerInId: "A", positionId: "RB" },
          { playerOutId: "A", playerInId: "C", positionId: "LB" },
        ]);
      });
      await user.click(screen.getByRole("button", { name: /start second half/i }));
      await waitFor(() => expect(mockPlayTimeCreate).toHaveBeenCalledTimes(2));

      // Status flips to in-progress; offline, the subscription still holds the pre-halftime rows.
      mockUseGameSubscriptions.mockReturnValue({
        ...mockUseGameSubscriptions(),
        gameState: { ...mockGame, status: "in-progress", currentHalf: 2 },
      });
      rerender(
        <GameManagement game={{ ...mockGame, status: "in-progress" }} team={{ ...mockTeam, maxPlayersOnField: 2 }} onBack={vi.fn()} />,
      );

      const shown = mockCaptures.rotationWidgetProps.lineup.map((row: Row) => `${row.positionId}:${row.playerId}`);
      expect(shown.sort()).toEqual(["LB:C", "RB:A"]);
    } finally {
      vi.mocked(useOfflineMutations).mockReturnValue(online);
    }
  });

  it("fills a position that a previous move left vacant", async () => {
    // A already moved LB -> RB (previous Apply); LB is empty.
    seed([["la-a2", "A", "RB"]]);
    renderComponent();

    await applyHalftimeSubs([
      { playerOutId: "A", playerInId: "C", positionId: "LB" },
    ]);

    expect(table).toEqual(expect.arrayContaining([
      expect.objectContaining({ playerId: "A", positionId: "RB" }),
      expect.objectContaining({ playerId: "C", positionId: "LB" }),
    ]));
    expectNoDuplicates();
  });
});

describe("GameManagement – direct live note entry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.playerNotesPanelProps = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("opens the shared note modal from CommandBand while staying on the field tab", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "in-progress" }} team={mockTeam} onBack={vi.fn()} />);

    expect(mockCaptures.playerNotesPanelProps?.isNoteModalOpen).toBe(false);
    await user.click(screen.getByRole("button", { name: /add note/i }));

    expect(screen.getByRole("tab", { name: /field/i })).toHaveAttribute("aria-selected", "true");
    expect(mockCaptures.playerNotesPanelProps?.isNoteModalOpen).toBe(true);
    expect(mockCaptures.playerNotesPanelProps?.noteModalIntent).toMatchObject({
      source: "command-band",
      defaultType: "other",
    });
  });

  it("opens the shared note modal from halftime Add note action", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "halftime" },
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "halftime" }} team={mockTeam} onBack={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Add note" }));

    expect(mockCaptures.playerNotesPanelProps?.isNoteModalOpen).toBe(true);
    expect(mockCaptures.playerNotesPanelProps?.noteModalIntent).toMatchObject({
      source: "halftime-action",
      defaultType: "other",
    });
  });
});

describe("GameManagement – scheduled notes and start transition safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.preGameNotesPanelProps = undefined;
    mockCaptures.playerNotesPanelProps = undefined;
    mockUseTeamData.mockReturnValue({
      players: [
        {
          id: "p1",
          playerNumber: 1,
          firstName: "Taylor",
          lastName: "One",
          isActive: true,
          preferredPositions: "",
        },
      ],
      positions: [{ id: "pos1", name: "GK", abbreviation: "GK", role: "GOALKEEPER" }],
    });
    mockPlayTimeList.mockResolvedValue({ data: [] });
    mockGameGet.mockResolvedValue({ data: { id: "game-1", status: "scheduled" } });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      lineup: [{ id: "la-1", gameId: "game-1", playerId: "p1", positionId: "pos1", isStarter: true }],
    });
  });

  it("renders pre-game notes above live player notes in scheduled Notes tab", async () => {
    const user = userEvent.setup();
    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={{ ...mockTeam, maxPlayersOnField: 1 }} onBack={vi.fn()} />);

    await user.click(screen.getByRole("tab", { name: /notes/i }));

    const preGamePanel = screen.getByTestId("pre-game-notes-panel");
    const playerNotesPanel = screen.getByTestId("player-notes-panel");
    const position = preGamePanel.compareDocumentPosition(playerNotesPanel);

    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockCaptures.playerNotesPanelProps?.showPanelContent).toBe(true);
  });

  it("prevents duplicate start transition writes from rapid dual start clicks", async () => {
    const user = userEvent.setup();
    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={{ ...mockTeam, maxPlayersOnField: 1 }} onBack={vi.fn()} />);

    const startButtons = screen.getAllByRole("button", { name: /start game/i });
    await Promise.all([
      user.click(startButtons[0]),
      user.click(startButtons[1]),
    ]);

    await waitFor(() => {
      expect(mockGameUpdate).toHaveBeenCalledTimes(1);
    });
    expect(mockPlayTimeCreate).toHaveBeenCalledTimes(1);
  });

  it("skips start transition when backend status precondition is no longer scheduled", async () => {
    const user = userEvent.setup();
    mockGameGet.mockResolvedValueOnce({ data: { id: "game-1", status: "in-progress" } });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={{ ...mockTeam, maxPlayersOnField: 1 }} onBack={vi.fn()} />);

    const startButton = screen.getAllByRole("button", { name: /start game/i })[0];
    await user.click(startButton);

    await waitFor(() => {
      expect(mockGameGet).toHaveBeenCalled();
    });
    expect(mockGameUpdate).not.toHaveBeenCalled();
    expect(mockPlayTimeCreate).not.toHaveBeenCalled();
  });

  it("does not create starter play-time records when another client wins the start transition", async () => {
    const { showWarning } = await import("../../utils/toast");
    const user = userEvent.setup();
    mockGameGet
      .mockResolvedValueOnce({ data: { id: "game-1", status: "scheduled" } })
      .mockResolvedValueOnce({
        data: {
          id: "game-1",
          status: "in-progress",
          lastStartTime: "2026-04-27T12:34:56.999Z",
        },
      });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={{ ...mockTeam, maxPlayersOnField: 1 }} onBack={vi.fn()} />);

    const startButton = screen.getAllByRole("button", { name: /start game/i })[0];
    await user.click(startButton);

    await waitFor(() => {
      expect(mockGameUpdate).toHaveBeenCalledTimes(1);
      expect(mockGameGet).toHaveBeenCalledTimes(2);
    });

    expect(mockPlayTimeCreate).not.toHaveBeenCalled();
    expect(showWarning).toHaveBeenCalledWith('This game was started from another client. Refreshing live state.');
  });
});

// ---------------------------------------------------------------------------
// Help context wiring
// ---------------------------------------------------------------------------
describe("GameManagement – help context wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.onApplyHalftimeSubs = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    // Reset subscription mock to a working default after clearAllMocks
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription);
  });

  it("calls setHelpContext with 'game-halftime' when game status is 'halftime'", () => {
    renderComponent();
    expect(mockSetHelpContext).toHaveBeenCalledWith('game-halftime');
  });

  it("calls setHelpContext with 'game-in-progress' when game status is 'in-progress'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockSetHelpContext).toHaveBeenCalledWith('game-in-progress');
  });

  it("calls setHelpContext with 'game-scheduled' when game status is 'scheduled'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockSetHelpContext).toHaveBeenCalledWith('game-scheduled');
  });

  it("calls setHelpContext with 'game-completed' when game status is 'completed'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockSetHelpContext).toHaveBeenCalledWith('game-completed');
  });

  it("does not call setHelpContext for an unknown game status", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'unknown-status' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'unknown-status' as any }} team={mockTeam} onBack={vi.fn()} />);
    // setHelpContext should NOT be called with any game key for unknown status
    expect(mockSetHelpContext).not.toHaveBeenCalledWith(expect.stringMatching(/^game-/));
  });

  it("refetches coach profiles when entering the Notes tab", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const baselineCalls = mockRefetchCoachProfiles.mock.calls.length;
    await user.click(screen.getByRole('tab', { name: /notes/i }));

    await waitFor(() => {
      expect(mockRefetchCoachProfiles.mock.calls.length).toBeGreaterThan(baselineCalls);
    });
  });
});

describe("GameManagement – debug snapshot details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  const getDebugSnapshot = () =>
    mockSetDebugContext.mock.calls
      .map(args => args[0])
      .find((value): value is string => typeof value === 'string' && value.includes('Game Management Debug Snapshot'));

  it("includes compact lineup and all rotation details in debug context", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      plannedRotations: [
        {
          id: 'rot-past',
          gameId: 'game-1',
          rotationNumber: 1,
          gameMinute: 20,
          half: 1,
          plannedSubstitutions: JSON.stringify([
            { playerOutId: 'p-old', playerInId: 'p-new', positionId: 'pos9' },
          ]),
          coaches: ['coach-1'],
        },
        {
          id: 'rot-next',
          gameId: 'game-1',
          rotationNumber: 3,
          gameMinute: 40,
          half: 2,
          plannedSubstitutions: JSON.stringify([
            { playerOutId: 'p2', playerInId: 'p8', positionId: 'pos2' },
            { playerOutId: 'p1', playerInId: 'p7', positionId: 'pos1' },
          ]),
          coaches: ['coach-1'],
        },
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(mockSetDebugContext).toHaveBeenCalled();
    });

    const snapshot = getDebugSnapshot();

    expect(snapshot).toBeDefined();
    expect(snapshot).toContain('lineupDetail: p1@pos1|p2@pos2');
    // All rotations are shown, sorted by (half, minute, rotationNumber)
    expect(snapshot).toContain('allPlannedRotationDetails: R1,min=20,H=1:p-old>p-new@pos9||R3,min=40,H=2:p1>p7@pos1|p2>p8@pos2');
  });

  it("shows invalid-json marker in allPlannedRotationDetails when plannedSubstitutions is invalid JSON", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      plannedRotations: [
        {
          id: 'rot-next-invalid-json',
          gameId: 'game-1',
          rotationNumber: 2,
          gameMinute: 40,
          half: 2,
          plannedSubstitutions: '{not-valid-json}',
          coaches: ['coach-1'],
        },
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(mockSetDebugContext).toHaveBeenCalled();
    });

    const snapshot = getDebugSnapshot();
    expect(snapshot).toBeDefined();
    expect(snapshot).toContain('allPlannedRotationDetails: R2,min=40,H=2:(invalid-json)');
  });

  it("shows invalid-json-shape marker in allPlannedRotationDetails when plannedSubstitutions parses to a non-array", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      plannedRotations: [
        {
          id: 'rot-next-invalid-shape',
          gameId: 'game-1',
          rotationNumber: 2,
          gameMinute: 40,
          half: 2,
          plannedSubstitutions: JSON.stringify({ playerOutId: 'p1', playerInId: 'p2', positionId: 'pos1' }),
          coaches: ['coach-1'],
        },
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(mockSetDebugContext).toHaveBeenCalled();
    });

    const snapshot = getDebugSnapshot();
    expect(snapshot).toBeDefined();
    expect(snapshot).toContain('allPlannedRotationDetails: R2,min=40,H=2:(invalid-json-shape)');
  });

  it("shows none marker in allPlannedRotationDetails when plannedSubstitutions is an empty string", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      plannedRotations: [
        {
          id: 'rot-next-blank',
          gameId: 'game-1',
          rotationNumber: 2,
          gameMinute: 40,
          half: 2,
          plannedSubstitutions: '',
          coaches: ['coach-1'],
        },
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(mockSetDebugContext).toHaveBeenCalled();
    });

    const snapshot = getDebugSnapshot();
    expect(snapshot).toBeDefined();
    expect(snapshot).toContain('allPlannedRotationDetails: R2,min=40,H=2:(none)');
  });
});

// ---------------------------------------------------------------------------
// Wake Lock + Notification hook integration
// ---------------------------------------------------------------------------
describe("GameManagement – useWakeLock and useGameNotification", () => {
  const mockUseWakeLock = vi.mocked(useWakeLock);
  const mockUseGameNotification = vi.mocked(useGameNotification);

  beforeEach(() => {
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription);
    mockUseWakeLock.mockClear();
    mockUseGameNotification.mockClear();
  });

  it("passes isActive=true to both hooks when status is 'in-progress'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockUseWakeLock).toHaveBeenCalledWith(true);
    expect(mockUseGameNotification).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }));
  });

  it("passes isActive=true to both hooks when status is 'halftime'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'halftime' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'halftime' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockUseWakeLock).toHaveBeenCalledWith(true);
    expect(mockUseGameNotification).toHaveBeenCalledWith(expect.objectContaining({ isActive: true }));
  });

  it("passes isActive=false to both hooks when status is 'scheduled'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockUseWakeLock).toHaveBeenCalledWith(false);
    expect(mockUseGameNotification).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
  });

  it("passes isActive=false to both hooks when status is 'completed'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockUseWakeLock).toHaveBeenCalledWith(false);
    expect(mockUseGameNotification).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
  });

  it("passes pre-game notes to PreGameNotesPanel in completed state", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
      gameNotes: [
        {
          id: 'n-pre',
          noteType: 'coaching-point',
          playerId: null,
          gameSeconds: null,
          half: null,
          notes: 'Win the midfield',
          timestamp: new Date().toISOString(),
          authorId: 'coach-a',
          gameId: 'game-1',
          coaches: ['coach-1'],
        },
        {
          id: 'n-in',
          noteType: 'gold-star',
          playerId: 'p1',
          gameSeconds: 120,
          half: 1,
          notes: 'Great tackle',
          timestamp: new Date().toISOString(),
          authorId: 'coach-a',
          gameId: 'game-1',
          coaches: ['coach-1'],
        },
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);

    expect(mockCaptures.preGameNotesPanelProps.notes).toHaveLength(1);
    expect(mockCaptures.preGameNotesPanelProps.notes[0].id).toBe('n-pre');
    expect(mockCaptures.preGameNotesPanelProps.gameStatus).toBe('completed');
    expect(mockCaptures.preGameNotesPanelProps.isReadOnly).toBe(false);
  });

  it("creates a completed-state pre-game note through the real add callback flow", async () => {
    const user = userEvent.setup();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
      gameNotes: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);

    act(() => {
      mockCaptures.preGameNotesPanelProps.onAdd();
    });

    await user.type(screen.getByLabelText('Coaching note text'), 'Post-game cleanup reminder');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => {
      expect(mockCreateGameNote).toHaveBeenCalledWith(
        expect.objectContaining({
          gameId: 'game-1',
          noteType: 'coaching-point',
          notes: 'Post-game cleanup reminder',
          gameSeconds: null,
          half: null,
          coaches: ['coach-1'],
        })
      );
    });
  });

  it("updates and deletes completed-state pre-game notes through panel callbacks", async () => {
    const user = userEvent.setup();
    const noteToEdit = {
      id: 'n-pre',
      noteType: 'coaching-point',
      playerId: null,
      gameSeconds: null,
      half: null,
      notes: 'Initial coaching point',
      timestamp: new Date().toISOString(),
      authorId: 'coach-a',
      gameId: 'game-1',
      coaches: ['coach-1'],
    };

    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
      gameNotes: [noteToEdit],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);

    act(() => {
      mockCaptures.preGameNotesPanelProps.onEdit(noteToEdit);
    });

    const noteInput = screen.getByLabelText('Coaching note text');
    await user.clear(noteInput);
    await user.type(noteInput, 'Edited coaching point');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockUpdateGameNote).toHaveBeenCalledWith('n-pre', {
        notes: 'Edited coaching point',
        playerId: null,
      });
    });

    await act(async () => {
      await mockCaptures.preGameNotesPanelProps.onDelete(noteToEdit);
    });

    expect(mockDeleteGameNote).toHaveBeenCalledWith('n-pre');
  });

  it("passes requestPermissionNow=false when status is 'completed'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockUseGameNotification).toHaveBeenCalledWith(
      expect.objectContaining({ requestPermissionNow: false })
    );
  });

  it("passes requestPermissionNow=true when status is 'in-progress'", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockUseGameNotification).toHaveBeenCalledWith(
      expect.objectContaining({ requestPermissionNow: true })
    );
  });

  it("passes team name and opponent to useGameNotification", () => {
    const teamWithName = { ...mockTeam, name: 'Eagles' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress', opponent: 'Lions', ourScore: 2, opponentScore: 1 },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={teamWithName} onBack={vi.fn()} />);
    expect(mockUseGameNotification).toHaveBeenCalledWith(
      expect.objectContaining({ teamName: 'Eagles', opponent: 'Lions', ourScore: 2, opponentScore: 1 })
    );
  });
});

// ---------------------------------------------------------------------------
// Halftime injury modal CTA coverage
// ---------------------------------------------------------------------------
describe("GameManagement – halftime bench availability CTA", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'halftime' },
    });
  });

  it("shows the Manage Injuries CTA in halftime", () => {
    renderComponent();

    expect(screen.getByRole("button", { name: "Manage Injuries" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start Second Half" })).toBeInTheDocument();
  });

  it("opens and closes the bench availability modal from halftime CTA", async () => {
    const user = userEvent.setup();
    renderComponent();

    await user.click(screen.getByRole("button", { name: "Manage Injuries" }));

    expect(screen.getByRole("dialog", { name: "Manage Injuries" })).toBeInTheDocument();
    expect(screen.getByText(/Mark injured players unavailable for substitutions and rotations until recovered\./i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Manage Injuries" })).not.toBeInTheDocument();
    });
  });

  it("returns focus to the invoking CTA when closing the injury modal", async () => {
    const user = userEvent.setup();
    renderComponent();

    const trigger = screen.getByRole("button", { name: "Manage Injuries" });
    trigger.focus();

    await user.click(trigger);
    await user.click(screen.getByRole("button", { name: "Done" }));

    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });

  it("closes the injury modal on Escape when no injury mutation is pending", async () => {
    const user = userEvent.setup();
    renderComponent();

    await user.click(screen.getByRole("button", { name: "Manage Injuries" }));
    expect(screen.getByRole("dialog", { name: "Manage Injuries" })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Manage Injuries" })).not.toBeInTheDocument();
    });
  });

  it("keeps focus trapped in the injury modal on Tab and Shift+Tab", async () => {
    const user = userEvent.setup();
    renderComponent();

    await user.click(screen.getByRole("button", { name: "Manage Injuries" }));

    const doneButton = screen.getByRole("button", { name: "Done" });
    doneButton.focus();
    expect(doneButton).toHaveFocus();

    await user.tab();
    expect(doneButton).toHaveFocus();

    await user.tab({ shift: true });
    expect(doneButton).toHaveFocus();
  });

  it("traverses multiple injury modal controls in order and wraps on Tab/Shift+Tab", async () => {
    const user = userEvent.setup();
    mockUseTeamData.mockReturnValue({
      players: [
        {
          id: "bench-1",
          playerNumber: 7,
          firstName: "Pat",
          lastName: "One",
          isActive: true,
          preferredPositions: "",
        },
        {
          id: "bench-2",
          playerNumber: 9,
          firstName: "Sam",
          lastName: "Two",
          isActive: true,
          preferredPositions: "",
        },
      ],
      positions: [],
    });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'halftime' },
      lineup: [],
    });

    renderComponent();

    await user.click(screen.getByRole("button", { name: "Manage Injuries" }));

    const firstAction = screen.getByRole("button", { name: /mark pat one injured/i });
    const secondAction = screen.getByRole("button", { name: /mark sam two injured/i });
    const doneButton = screen.getByRole("button", { name: "Done" });

    firstAction.focus();
    expect(firstAction).toHaveFocus();

    await user.tab();
    expect(secondAction).toHaveFocus();

    await user.tab();
    expect(doneButton).toHaveFocus();

    await user.tab();
    expect(firstAction).toHaveFocus();

    await user.tab({ shift: true });
    expect(doneButton).toHaveFocus();

    await user.tab({ shift: true });
    expect(secondAction).toHaveFocus();

    await user.tab({ shift: true });
    expect(firstAction).toHaveFocus();
  });

  it("ignores Escape and backdrop click while injury mutation is pending", async () => {
    const user = userEvent.setup();
    let resolveCreate: (() => void) | undefined;
    mockUseTeamData.mockReturnValue({ players: [makeBenchPlayer()], positions: [] });
    mockCreatePlayerAvailability.mockImplementationOnce(
      () => new Promise<void>((resolve) => {
        resolveCreate = resolve;
      })
    );

    renderComponent();
    await user.click(screen.getByRole("button", { name: "Manage Injuries" }));

    await user.click(screen.getByRole("button", { name: /mark alex bench injured/i }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    });

    await user.keyboard('{Escape}');
    expect(screen.getByRole("dialog", { name: "Manage Injuries" })).toBeInTheDocument();

    const dialog = screen.getByRole("dialog", { name: "Manage Injuries" });
    const overlay = dialog.parentElement;
    expect(overlay).not.toBeNull();
    if (overlay) {
      await user.click(overlay);
    }
    expect(screen.getByRole("dialog", { name: "Manage Injuries" })).toBeInTheDocument();

    resolveCreate?.();
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
    });
  });
});

// ---------------------------------------------------------------------------
// handleQueueSubstitution – batching regression (Issue #20)
// ---------------------------------------------------------------------------
describe("GameManagement – handleQueueSubstitution batching", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockCaptures.onQueueSubstitution = undefined;
    mockCaptures.latestSubstitutionQueue = undefined;
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
  });

  it("wires onQueueSubstitution into RotationWidget props", () => {
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    expect(typeof mockCaptures.onQueueSubstitution).toBe("function");
  });

  it("queues all players when called multiple times synchronously (regression: Queue All batching)", async () => {
    // Regression test for Issue #20.
    // Before the fix, setSubstitutionQueue([...substitutionQueue, item]) captured the same
    // stale empty array for all batched calls, so only the last item ended up in the queue.
    // The fix uses a functional updater (prev => [...prev, item]) so each call sees the
    // latest state and all items accumulate correctly.
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    expect(typeof mockCaptures.onQueueSubstitution).toBe("function");

    // Simulate Queue All: three synchronous calls (as handleQueueAll does via forEach)
    act(() => {
      mockCaptures.onQueueSubstitution!("player-1", "pos-1");
      mockCaptures.onQueueSubstitution!("player-2", "pos-2");
      mockCaptures.onQueueSubstitution!("player-3", "pos-3");
    });

    await waitFor(() => {
      expect(mockCaptures.latestSubstitutionQueue).toHaveLength(3);
    });

    const queuedPairs = (mockCaptures.latestSubstitutionQueue ?? []).map((item) => ({
      playerId: item.playerId,
      positionId: item.positionId,
    }));

    expect(queuedPairs).toEqual(expect.arrayContaining([
      { playerId: "player-1", positionId: "pos-1" },
      { playerId: "player-2", positionId: "pos-2" },
      { playerId: "player-3", positionId: "pos-3" },
    ]));
  });

  it("does not add a duplicate entry when the same player+position is queued again", async () => {
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    act(() => {
      mockCaptures.onQueueSubstitution!("player-1", "pos-1");
    });
    await waitFor(() => expect(mockCaptures.latestSubstitutionQueue).toHaveLength(1));

    act(() => {
      mockCaptures.onQueueSubstitution!("player-1", "pos-1");
    });
    // Queue should still be length 1 — no duplicate added
    await waitFor(() => expect(mockCaptures.latestSubstitutionQueue).toHaveLength(1));
  });

  it("resets substitution queue on remount (queue is local-only draft state)", async () => {
    const view = renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    act(() => {
      mockCaptures.onQueueSubstitution!("player-1", "pos-1");
    });
    await waitFor(() => expect(mockCaptures.latestSubstitutionQueue).toHaveLength(1));

    view.unmount();

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    await waitFor(() => {
      expect(mockCaptures.latestSubstitutionQueue ?? []).toHaveLength(0);
    });
  });
});

describe("GameManagement – stale queued substitutions cleared at halftime", () => {
  // Regression test: a sub queued but never executed before the half ended
  // used to linger in QueuedSubstitution forever (it was only ever cleaned up
  // on game completion), and its playerId was excluded from every position
  // picker in SubstitutionPanel at halftime, making that player unassignable.
  const staleQueueItem = {
    id: "qs-1",
    gameId: "game-1",
    playerId: "player-9",
    positionId: "pos-9",
    createdAt: new Date().toISOString(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("deletes a leftover queued substitution when the game transitions to halftime", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
      queuedSubstitutions: [staleQueueItem],
    });
    const { rerender } = renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "in-progress" }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(mockDeleteQueuedSubstitution).not.toHaveBeenCalled();

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "halftime" },
      queuedSubstitutions: [staleQueueItem],
    });
    rerender(<GameManagement game={{ ...mockGame, status: "halftime" }} team={mockTeam} onBack={vi.fn()} />);

    expect(mockDeleteQueuedSubstitution).toHaveBeenCalledWith("qs-1");
  });

  it("does not touch the queue while the game stays in-progress", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
      queuedSubstitutions: [staleQueueItem],
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "in-progress" }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(mockDeleteQueuedSubstitution).not.toHaveBeenCalled();
  });

  it("still deletes leftover queued substitutions on game completion", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
      queuedSubstitutions: [staleQueueItem],
    });
    const { rerender } = renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "in-progress" }} team={mockTeam} onBack={vi.fn()} />
    );

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "completed" },
      queuedSubstitutions: [staleQueueItem],
    });
    rerender(<GameManagement game={{ ...mockGame, status: "completed" }} team={mockTeam} onBack={vi.fn()} />);

    expect(mockDeleteQueuedSubstitution).toHaveBeenCalledWith("qs-1");
  });
});

describe("GameManagement – handleAddTestTime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.gameTimerProps = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription);
  });

  it("accumulates from latest time even when the same callback instance fires twice", async () => {
    renderComponent();
    const onAddTestTime = mockCaptures.gameTimerProps?.onAddTestTime as ((minutes: number) => void) | undefined;
    expect(typeof onAddTestTime).toBe('function');
    const initialTime = mockCaptures.gameTimerProps?.currentTime as number;

    await act(async () => {
      onAddTestTime?.(1);
      onAddTestTime?.(1);
    });

    expect(mockCaptures.gameTimerProps?.currentTime).toBe(initialTime + 120);
  });
});

describe("GameManagement – starter fallback uses resolved starters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  // `defaultSubscription.setGameState` also fires for unrelated reasons on every
  // render (e.g. score derivation from `goals`), so a bare "not called" assertion
  // would be a false positive. Apply each recorded updater to `prev` instead, and
  // check whether any of them would actually flip `status` to 'in-progress'.
  function wasGameStateFlippedToInProgress(prev: typeof defaultSubscription.gameState): boolean {
    return defaultSubscription.setGameState.mock.calls.some(([updater]) => {
      if (typeof updater !== 'function') return false;
      const next = (updater as (p: typeof prev) => typeof prev)(prev);
      return next?.status === 'in-progress';
    });
  }

  it("handleStartGame sends friendly starter message when fallback is still insufficient", async () => {
    const { handleApiError } = await import("../../utils/errorHandler");
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'scheduled' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
    });
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'db-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'db-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'scheduled' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    const startButtons = screen.getAllByRole('button', { name: /start game/i });
    await user.click(startButtons[0]);

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(handleApiError).toHaveBeenCalledWith(
        expect.any(Error),
        'Assign 2 starters before starting the game. Currently assigned: 1.'
      );
    });
    expect(mockGameUpdate).not.toHaveBeenCalled();
    expect(mockPlayTimeCreate).not.toHaveBeenCalled();
  });

  it("handleStartGame falls back to DB when resolved local starters are below expected", async () => {
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'scheduled' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
    });
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'db-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'db-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'scheduled' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    const startButtons = screen.getAllByRole('button', { name: /start game/i });
    await user.click(startButtons[0]);

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockPlayTimeCreate).toHaveBeenCalledTimes(2);
    });
  });

  it("handleStartGame falls back to GamePlan startingLineup before DB assignments", async () => {
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'scheduled' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        startingLineup: JSON.stringify([
          { playerId: 'p1', positionId: 'pos1' },
          { playerId: 'p2', positionId: 'pos2' },
        ]),
        halftimeLineup: '[]',
        rotationIntervalMinutes: 10,
      },
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'scheduled' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    const startButtons = screen.getAllByRole('button', { name: /start game/i });
    await user.click(startButtons[0]);

    await waitFor(() => {
      expect(mockPlayTimeCreate).toHaveBeenCalledTimes(2);
    });
    expect(mockLineupList).not.toHaveBeenCalled();
  });

  it("handleStartSecondHalf falls back to DB when resolved local starters are below expected", async () => {
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'halftime' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
    });
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'db-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'db-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'halftime' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /start second half/i }));

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockPlayTimeCreate).toHaveBeenCalledTimes(2);
    });
  });

  it("handleStartSecondHalf sends friendly starter message when DB fallback is still insufficient", async () => {
    const { handleApiError } = await import("../../utils/errorHandler");
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'halftime' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
    });
    // DB fallback also only has 1 valid starter (playerId null is not counted)
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'db-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'db-2', gameId: 'game-1', playerId: null, positionId: 'pos2', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'halftime' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /start second half/i }));

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(handleApiError).toHaveBeenCalledWith(
        expect.any(Error),
        'Assign 2 starters before starting the second half. Currently assigned: 1.'
      );
    });
    expect(mockGameUpdate).not.toHaveBeenCalled();
    expect(mockPlayTimeCreate).not.toHaveBeenCalled();
    // Starters are resolved and validated before the in-progress transition, so
    // an insufficient count must never flip local gameState to in-progress —
    // that would strand the coach on an in-progress-looking screen with no Game
    // write behind it and no way back except a reload. (setGameState is also
    // called for unrelated score-derivation reasons on every render, so assert
    // on what any call *would* apply rather than call count.)
    expect(wasGameStateFlippedToInProgress(gameState)).toBe(false);
  });

  it("handleStartSecondHalf re-verifies against the DB rather than trusting a stale GamePlan snapshot when local lineup state is behind", async () => {
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'halftime' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      // Local `lineup` from the subscription only has 1 of 2 expected starters
      // (e.g. the observeQuery subscription hasn't caught up yet).
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      // A GamePlan snapshot is present and *would* cover the gap, but it must
      // never be trusted directly (see the regression test below) — the DB is
      // queried instead, and confirms the second starter is genuinely still there.
      gamePlan: {
        id: 'gp-1',
        halftimeLineup: JSON.stringify([
          { playerId: 'p1', positionId: 'pos1' },
          { playerId: 'p2', positionId: 'pos2' },
        ]),
        rotationIntervalMinutes: 10,
      },
    });
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'db-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'db-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'halftime' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /start second half/i }));

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockPlayTimeCreate).toHaveBeenCalledTimes(2);
    });
  });

  // Regression coverage for issue #182/#190 ("Unable to remove player" / stale
  // snapshot on second-half start). Root cause: GameManagement.tsx's
  // handleStartSecondHalf() used to treat "local starters below
  // team.maxPlayersOnField" as "local state is stale" and fall back to the
  // GamePlan's saved halftimeLineup/startingLineup snapshot whenever that
  // snapshot had *more* entries than the current local lineup. That heuristic
  // couldn't distinguish "subscription hasn't caught up yet" from "the coach
  // just removed a starter at halftime and hasn't picked a replacement" — in
  // the latter case it silently reinstated the just-removed player from the
  // stale plan snapshot the moment the coach started the second half, undoing
  // the removal without any error or confirmation.
  //
  // Fix: the GamePlan snapshot fallback was removed from handleStartSecondHalf
  // entirely. The only sources of truth for who's starting the second half are
  // now the live lineup subscription and a direct DB re-query — both of which
  // correctly reflect an intentional removal, so a removed player is never
  // reinstated. When that leaves the count genuinely short, the coach gets the
  // same friendly "assign N starters" prompt as any other shortfall, rather
  // than either silently proceeding short-handed or silently overriding them.
  it("regression (#182/#190): a player removed at halftime is not silently reinstated from a stale GamePlan snapshot on Start Second Half", async () => {
    const { handleApiError } = await import("../../utils/errorHandler");
    const user = userEvent.setup();
    const gameState = { ...defaultSubscription.gameState, status: 'halftime' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      // Coach removed p2 from pos2 via the LineupPanel "x" button and has not
      // yet assigned a replacement — this is the current, authoritative lineup.
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      // The GamePlan snapshot predates the removal and still lists p2 in pos2.
      gamePlan: {
        id: 'gp-1',
        halftimeLineup: JSON.stringify([
          { playerId: 'p1', positionId: 'pos1' },
          { playerId: 'p2', positionId: 'pos2' },
        ]),
        rotationIntervalMinutes: 10,
      },
    });
    // The DB re-query confirms the removal already round-tripped: p2 has no
    // LineupAssignment row at all anymore, matching the live local lineup.
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'db-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'halftime' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: /start second half/i }));

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(handleApiError).toHaveBeenCalledWith(
        expect.any(Error),
        'Assign 2 starters before starting the second half. Currently assigned: 1.'
      );
    });
    const createdPlayerIds = mockPlayTimeCreate.mock.calls.map(
      (args: unknown[]) => (args[0] as { playerId: string }).playerId,
    );
    expect(createdPlayerIds).not.toContain('p2');
    expect(mockGameUpdate).not.toHaveBeenCalled();
    expect(wasGameStateFlippedToInProgress(gameState)).toBe(false);
  });

  // Regression coverage for the residual gap closed in this change: `pendingRemovalIds`
  // was local to LineupPanel, so a removal still in flight (or queued offline, i.e.
  // not yet reflected by either the live `lineup` subscription or a DB re-query) could
  // be silently reinstated by handleStartSecondHalf's DB fallback. It is now lifted
  // into GameManagement and threaded through both resolveSecondHalfStarters and the
  // DB-fallback filter.
  it("regression: a starter removed and still pending (queued) at halftime is excluded from both local resolution and the DB fallback, and never gets a second-half PlayTimeRecord", async () => {
    const { handleApiError } = await import("../../utils/errorHandler");
    const user = userEvent.setup();
    mockUseTeamData.mockReturnValue({
      players: [],
      positions: [
        { id: 'pos1', positionName: 'Goalkeeper', abbreviation: 'GK' },
        { id: 'pos2', positionName: 'Defender', abbreviation: 'DEF' },
      ],
    });
    const gameState = { ...defaultSubscription.gameState, status: 'halftime' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState,
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
    });
    // The removal hasn't round-tripped anywhere yet (still in flight / queued
    // offline) — the DB re-query still returns la-1 too, same as the live
    // subscription. Without the fix this would silently reinstate p1.
    mockLineupList.mockResolvedValueOnce({
      data: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
    });

    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'halftime' }}
        team={{ ...mockTeam, maxPlayersOnField: 2 }}
        onBack={vi.fn()}
      />
    );

    // LineupPanel itself is mocked out in this file, so drive the lifted
    // `pendingRemovalIds` state the same way LineupPanel's real
    // handleRemoveFromLineup would: by calling the `onPendingRemovalChange`
    // setter GameManagement passed it, marking la-1 as pending-removal — this
    // is the exact prop pair now controlled by GameManagement instead of
    // LineupPanel's old local useState.
    expect(mockCaptures.lineupPanelProps?.onPendingRemovalChange).toBeInstanceOf(Function);
    await act(async () => {
      mockCaptures.lineupPanelProps.onPendingRemovalChange(new Set(['la-1']));
    });

    await user.click(screen.getByRole('button', { name: /start second half/i }));

    await waitFor(() => {
      expect(mockLineupList).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(handleApiError).toHaveBeenCalledWith(
        expect.any(Error),
        'Assign 2 starters before starting the second half. Currently assigned: 1.'
      );
    });
    const createdPlayerIds = mockPlayTimeCreate.mock.calls.map(
      (args: unknown[]) => (args[0] as { playerId: string }).playerId,
    );
    expect(createdPlayerIds).not.toContain('p1');
    expect(mockGameUpdate).not.toHaveBeenCalled();
    expect(wasGameStateFlippedToInProgress(gameState)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// §2: HalftimeLineupSummary is gated behind the Interface Mode toggle — only
// mounted in the halftime layout when version === 'new'.
// ---------------------------------------------------------------------------
describe("GameManagement – HalftimeLineupSummary gating", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "halftime" },
    });
  });

  it("does not render the halftime summary strip in 'classic' mode", () => {
    mockUseUIVersion.mockReturnValue({ version: "classic", setVersion: vi.fn() });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "halftime" }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(document.querySelector(".halftime-lineup-summary")).not.toBeInTheDocument();
  });

  it("renders the halftime summary strip in 'new' mode", () => {
    mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "halftime" }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(document.querySelector(".halftime-lineup-summary")).toBeInTheDocument();
  });

  it("does not render the halftime summary strip outside the halftime layout, even in 'new' mode", () => {
    mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: "in-progress" }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(document.querySelector(".halftime-lineup-summary")).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Completed state: play time summary and season report link
// ---------------------------------------------------------------------------
describe("completed state play time summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
    });
  });

  it("renders CompletedPlayTimeSummary when gameState.status is 'completed'", () => {
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />);
    expect(screen.getByTestId("completed-play-time-summary")).toBeInTheDocument();
  });

  it("does NOT render CompletedPlayTimeSummary when game is in-progress", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    expect(screen.queryByTestId("completed-play-time-summary")).not.toBeInTheDocument();
  });

  it("renders 'View Full Season Report' link when game is completed and points to correct URL", () => {
    const teamWithId = { ...mockTeam, id: 'team-abc' };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed' },
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'completed' }} team={teamWithId} onBack={vi.fn()} />);
    const link = screen.getByRole("link", { name: /view full season report/i });
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute("href", "/reports/team-abc");
  });
});

// ---------------------------------------------------------------------------
// getPlanConflicts on-field detection
// ---------------------------------------------------------------------------
describe("GameManagement – getPlanConflicts on-field detection", () => {
  const futureRotation = {
    id: 'rot-future',
    rotationNumber: 1,
    gameMinute: 40, // future: 40 > currentMinutes(30)
    half: 2,
    plannedSubstitutions: JSON.stringify([
      { playerInId: 'player-C', playerOutId: 'player-D', positionId: 'pos1' },
    ]),
  };
  const pastRotation = {
    id: 'rot-past',
    rotationNumber: 1,
    gameMinute: 10, // past: 10 <= currentMinutes(30)
    half: 1,
    plannedSubstitutions: JSON.stringify([
      { playerInId: 'player-C', playerOutId: 'player-D', positionId: 'pos1' },
    ]),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("detects 'on-field' conflict when BOTH playerIn and playerOut are starters in a future rotation (true conflict)", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        // Both player-C (playerIn) and player-D (playerOut) are simultaneously on field — true conflict
        { id: 'la-C', gameId: 'game-1', playerId: 'player-C', positionId: 'pos2', isStarter: true },
        { id: 'la-D', gameId: 'game-1', playerId: 'player-D', positionId: 'pos1', isStarter: true },
      ],
      plannedRotations: [futureRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    expect(conflicts).toBeDefined();
    const onFieldConflict = conflicts.find((c: any) => c.type === 'on-field' && c.playerId === 'player-C');
    expect(onFieldConflict).toBeDefined();
    expect(onFieldConflict.rotationNumbers).toContain(1);
  });

  // Scenario A — Bug 1: CC injured, EE subs in emergency; plan CC→EE is effectively executed
  it("Scenario A: no conflict when sub is effectively executed (playerIn on field, playerOut off field)", () => {
    // EE (playerIn) is now on field; CC (playerOut) is NOT in lineup — effectively executed
    const executedRotation = {
      id: 'rot-executed',
      rotationNumber: 2,
      gameMinute: 40,
      half: 1,
      plannedSubstitutions: JSON.stringify([
        { playerInId: 'player-EE', playerOutId: 'player-CC', positionId: 'pos1' },
      ]),
    };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        { id: 'la-EE', gameId: 'game-1', playerId: 'player-EE', positionId: 'pos1', isStarter: true },
        // player-CC is NOT in lineup (was injured and replaced)
      ],
      playerAvailabilities: [
        { id: 'av-CC', playerId: 'player-CC', status: 'injured', gameId: 'game-1', coaches: ['coach-1'] },
      ],
      plannedRotations: [executedRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    expect(conflicts).toBeDefined();
    // No rotation or on-field conflict should be produced — EE is on field, CC is off field → effectively executed
    const rotationConflict = conflicts.find((c: any) => c.playerId === 'player-CC' || c.playerId === 'player-EE');
    expect(rotationConflict).toBeUndefined();
  });

  // Scenario B — true on-field conflict must still fire
  it("Scenario B: 'on-field' conflict fires when both playerIn (C) and playerOut (A) are simultaneously on field", () => {
    const trueConflictRotation = {
      id: 'rot-true-conflict',
      rotationNumber: 3,
      gameMinute: 40,
      half: 1,
      plannedSubstitutions: JSON.stringify([
        { playerInId: 'player-C', playerOutId: 'player-A', positionId: 'pos1' },
      ]),
    };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        { id: 'la-A', gameId: 'game-1', playerId: 'player-A', positionId: 'pos1', isStarter: true },
        { id: 'la-C', gameId: 'game-1', playerId: 'player-C', positionId: 'pos3', isStarter: true },
      ],
      plannedRotations: [trueConflictRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    expect(conflicts).toBeDefined();
    const onFieldConflict = conflicts.find((c: any) => c.type === 'on-field' && c.playerId === 'player-C');
    expect(onFieldConflict).toBeDefined();
    expect(onFieldConflict.rotationNumbers).toContain(3);
  });

  // Scenario C — Bug 2: halftime subs applied; second half starts; no conflict
  it("Scenario C: no conflict when all halftime subs are effectively executed at start of second half", () => {
    // Halftime rotation: player-B replaced player-A, player-D replaced player-C
    const halftimeRotation = {
      id: 'rot-halftime',
      rotationNumber: 1,
      gameMinute: 30,
      half: 1,
      plannedSubstitutions: JSON.stringify([
        { playerInId: 'player-B', playerOutId: 'player-A', positionId: 'pos1' },
        { playerInId: 'player-D', playerOutId: 'player-C', positionId: 'pos2' },
      ]),
    };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress', currentHalf: 2 },
      // All sub-ins are now starters; sub-outs are not in lineup
      lineup: [
        { id: 'la-B', gameId: 'game-1', playerId: 'player-B', positionId: 'pos1', isStarter: true },
        { id: 'la-D', gameId: 'game-1', playerId: 'player-D', positionId: 'pos2', isStarter: true },
      ],
      plannedRotations: [halftimeRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    expect(conflicts).toBeDefined();
    // All subs are effectively executed — no rotation conflicts should fire
    const anyConflict = conflicts.find(
      (c: any) => ['player-A', 'player-B', 'player-C', 'player-D'].includes(c.playerId)
    );
    expect(anyConflict).toBeUndefined();
  });

  it("does NOT flag a past rotation as 'on-field' conflict", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        { id: 'la-C', gameId: 'game-1', playerId: 'player-C', positionId: 'pos2', isStarter: true },
      ],
      plannedRotations: [pastRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    const onFieldConflict = conflicts?.find((c: any) => c.type === 'on-field' && c.playerId === 'player-C');
    expect(onFieldConflict).toBeUndefined();
  });

  it("does NOT produce 'on-field' conflicts for a scheduled game", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
      lineup: [
        { id: 'la-C', gameId: 'game-1', playerId: 'player-C', positionId: 'pos2', isStarter: true },
      ],
      plannedRotations: [futureRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    const onFieldConflict = conflicts?.find((c: any) => c.type === 'on-field');
    expect(onFieldConflict).toBeUndefined();
  });

  it("TC-IG-04: first rotation generated from live lineup produces no on-field conflicts via getPlanConflicts (Rule 4.4)", () => {
    // Setup: player-A is on field at pos1; player-C is on the bench.
    // The saved plannedRotations have one rotation that subs player-C in for player-A at pos1.
    // With the live lineup [A@pos1], C is NOT already on the field — so no on-field conflict.
    const generatedRotation = {
      id: 'rot-generated',
      rotationNumber: 1,
      gameMinute: 40,
      half: 2,
      plannedSubstitutions: JSON.stringify([
        { playerInId: 'player-C', playerOutId: 'player-A', positionId: 'pos1' },
      ]),
    };

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        // player-A is on the field; player-C is NOT on the field
        { id: 'la-A', gameId: 'game-1', playerId: 'player-A', positionId: 'pos1', isStarter: true },
      ],
      plannedRotations: [generatedRotation],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.();
    expect(conflicts).toBeDefined();

    // The rotation subs in player-C who is NOT on the field → should not be flagged as on-field conflict
    const onFieldConflict = conflicts.find(
      (c: any) => c.type === 'on-field' && c.rotationNumbers?.includes(1)
    );
    expect(onFieldConflict).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// handleRecalculateRotations uses live lineup
// ---------------------------------------------------------------------------
describe("GameManagement – handleRecalculateRotations uses live lineup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({
      players: [
        { id: 'p1', playerNumber: 1, firstName: 'Alice', lastName: 'A', isActive: true, preferredPositions: 'pos1' },
        { id: 'p2', playerNumber: 2, firstName: 'Bob', lastName: 'B', isActive: true, preferredPositions: 'pos2' },
      ],
      positions: [{ id: 'pos1', abbreviation: 'FW', role: 'FORWARD' }, { id: 'pos2', abbreviation: 'MF', role: 'MIDFIELDER' }],
    });
  });

  it("only generates future rotations for in-progress games (live game guard)", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [{ substitutions: [] }], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    // For in-progress games, the algorithm is called only with the future rotation slots
    // (not all slots including past ones). Here elapsedSeconds=1800 (30 min) so only
    // rot-1 at minute 40 is future → totalRotations=1.
    await waitFor(() => {
      expect(mockedFn).toHaveBeenCalledTimes(1);
    });
    const callArgs = mockedFn.mock.calls[0];
    expect(callArgs[2]).toBe(1); // totalRotations = 1 (only the 1 future slot)

    // The future rotation slot is updated with substitution content.
    // Note: normalizeAndCreateRotationSchedule may also call update once to correct
    // rot-1's rotationNumber (from 1 → 4), so we allow for that extra call.
    await waitFor(() => {
      expect(mockPlannedRotationUpdate).toHaveBeenCalled();
    });
    const updateCalls = mockPlannedRotationUpdate.mock.calls.map(([payload]: [any]) => payload);
    const subUpdate = updateCalls.find((c: any) => 'plannedSubstitutions' in c);
    expect(subUpdate).toBeDefined();
    expect(subUpdate.id).toBe('rot-1');
  });

  it("uses gamePlan.startingLineup as lineup seed when no plannerSnapshot is provided", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
      lineup: [
        // Live starters have p1 + p2, but gamePlan.startingLineup is the source of truth
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
      playTimeRecords: [
        { id: 'ptr-1', playerId: 'p1', startGameSeconds: 0, endGameSeconds: 600, positionId: 'pos1', gameId: 'game-1', coaches: ['coach-1'] },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: JSON.stringify([{ playerId: 'p1', positionId: 'pos1' }, { playerId: 'p2', positionId: 'pos2' }]),
      } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockedFn).toHaveBeenCalled();
    });

    const callArgs = mockedFn.mock.calls[0];
    // Second argument = lineupArray (from gamePlan.startingLineup)
    const lineupArg = callArgs[1];
    expect(lineupArg).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ playerId: 'p1', positionId: 'pos1' }),
        expect.objectContaining({ playerId: 'p2', positionId: 'pos2' }),
      ])
    );
  });

  it("passes initialPlayTimeMinutes derived from playTimeRecords in the options", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      playTimeRecords: [
        { id: 'ptr-1', playerId: 'p1', startGameSeconds: 0, endGameSeconds: 600, positionId: 'pos1', gameId: 'game-1', coaches: ['coach-1'] },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockedFn).toHaveBeenCalled();
    });

    const callArgs = mockedFn.mock.calls[0];
    // 8th argument is options
    const options = callArgs[7];
    expect(options?.initialPlayTimeMinutes).toBeInstanceOf(Map);
    // p1 has 600 seconds (10 minutes) in playTimeRecords
    expect(options?.initialPlayTimeMinutes?.get('p1')).toBeCloseTo(10, 1);
  });

  it("keeps recalculation index alignment when scheduled", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    const halftimeGoalieSwap = [
      { playerOutId: 'gk', playerInId: 'bench-gk', positionId: 'pos-gk' },
    ];

    mockedFn.mockReturnValue({
      warnings: [],
      rotations: [
        { substitutions: [{ playerOutId: 'p2', playerInId: 'p8', positionId: 'pos-f1' }] },
        { substitutions: [{ playerOutId: 'p3', playerInId: 'p9', positionId: 'pos-f2' }] },
        { substitutions: halftimeGoalieSwap },
        { substitutions: [{ playerOutId: 'p4', playerInId: 'p10', positionId: 'pos-f3' }] },
        { substitutions: [{ playerOutId: 'p5', playerInId: 'p11', positionId: 'pos-f4' }] },
      ],
    });

    mockUseTeamData.mockReturnValue({
      players: [
        { id: 'gk', playerNumber: 1, firstName: 'Goalie', lastName: 'One', isActive: true, preferredPositions: 'pos-gk' },
        { id: 'p2', playerNumber: 2, firstName: 'Two', lastName: 'A', isActive: true, preferredPositions: 'pos-f1' },
        { id: 'p3', playerNumber: 3, firstName: 'Three', lastName: 'B', isActive: true, preferredPositions: 'pos-f2' },
      ],
      positions: [
        { id: 'pos-gk', abbreviation: 'GK', role: 'GOALKEEPER' },
        { id: 'pos-f1', abbreviation: 'CB', role: 'DEFENDER' },
        { id: 'pos-f2', abbreviation: 'CM', role: 'MIDFIELDER' },
      ],
    });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: {
        ...defaultSubscription.gameState,
        status: 'scheduled',
        elapsedSeconds: 11 * 60,
        halfLengthMinutes: 30,
      },
      lineup: [
        { id: 'la-gk', gameId: 'game-1', playerId: 'gk', positionId: 'pos-gk', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos-f1', isStarter: true },
        { id: 'la-3', gameId: 'game-1', playerId: 'p3', positionId: 'pos-f2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: '[]',
      } as any,
      plannedRotations: [
        { id: 'rot-10', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-20', rotationNumber: 2, gameMinute: 20, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30', rotationNumber: 3, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-40', rotationNumber: 4, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-50', rotationNumber: 5, gameMinute: 50, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 11 * 60 }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockPlannedRotationUpdate).toHaveBeenCalledTimes(4);
    });

    const updateCalls = mockPlannedRotationUpdate.mock.calls.map(([payload]) => payload);

    expect(updateCalls).toContainEqual({
      id: 'rot-30',
      plannedSubstitutions: JSON.stringify(halftimeGoalieSwap),
    });
    expect(updateCalls).not.toContainEqual({
      id: 'rot-40',
      plannedSubstitutions: JSON.stringify(halftimeGoalieSwap),
    });
  });

  it("updates only future scheduled rotations with preserved index alignment", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);

    const secondHalfSub1 = [{ playerOutId: 'p3', playerInId: 'p8', positionId: 'pos-f3' }];
    const secondHalfSub2 = [{ playerOutId: 'p4', playerInId: 'p9', positionId: 'pos-f4' }];

    mockedFn.mockReturnValue({
      warnings: [],
      rotations: [
        { substitutions: [{ playerOutId: 'p1', playerInId: 'p6', positionId: 'pos-f1' }] }, // index 0 → rot-10 (past)
        { substitutions: [{ playerOutId: 'p2', playerInId: 'p7', positionId: 'pos-f2' }] }, // index 1 → rot-20 (past)
        { substitutions: [] },                                                                // index 2 → rot-30/halftime (past)
        { substitutions: secondHalfSub1 },                                                   // index 3 → rot-40
        { substitutions: secondHalfSub2 },                                                   // index 4 → rot-50
      ],
    });

    mockUseTeamData.mockReturnValue({
      players: [
        { id: 'gk', playerNumber: 1, firstName: 'Goalie', lastName: 'One', isActive: true, preferredPositions: 'pos-gk' },
        { id: 'p2', playerNumber: 2, firstName: 'Two', lastName: 'A', isActive: true, preferredPositions: 'pos-f1' },
        { id: 'p3', playerNumber: 3, firstName: 'Three', lastName: 'B', isActive: true, preferredPositions: 'pos-f2' },
      ],
      positions: [
        { id: 'pos-gk', abbreviation: 'GK', role: 'GOALKEEPER' },
        { id: 'pos-f1', abbreviation: 'CB', role: 'DEFENDER' },
        { id: 'pos-f2', abbreviation: 'CM', role: 'MIDFIELDER' },
      ],
    });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: {
        ...defaultSubscription.gameState,
        status: 'scheduled',
        elapsedSeconds: 35 * 60,
        halfLengthMinutes: 30,
      },
      lineup: [
        { id: 'la-gk', gameId: 'game-1', playerId: 'gk', positionId: 'pos-gk', isStarter: true },
        { id: 'la-2',  gameId: 'game-1', playerId: 'p2', positionId: 'pos-f1', isStarter: true },
        { id: 'la-3',  gameId: 'game-1', playerId: 'p3', positionId: 'pos-f2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: '[]',
      } as any,
      plannedRotations: [
        { id: 'rot-10', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-20', rotationNumber: 2, gameMinute: 20, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30', rotationNumber: 3, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-40', rotationNumber: 4, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-50', rotationNumber: 5, gameMinute: 50, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 35 * 60 }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    // Only rot-40 and rot-50 are in the future (gameMinute > 35); expect 2 updates
    await waitFor(() => {
      expect(mockPlannedRotationUpdate).toHaveBeenCalledTimes(2);
    });

    const updateCalls = mockPlannedRotationUpdate.mock.calls.map(([payload]) => payload);

    // Index-aligned substitutions must land on the correct future rotations
    expect(updateCalls).toContainEqual({
      id: 'rot-40',
      plannedSubstitutions: JSON.stringify(secondHalfSub1),
    });
    expect(updateCalls).toContainEqual({
      id: 'rot-50',
      plannedSubstitutions: JSON.stringify(secondHalfSub2),
    });

    // Past rotations (including the halftime slot at minute 30) must NOT be touched
    const updatedIds = updateCalls.map((c: any) => c.id);
    expect(updatedIds).not.toContain('rot-10');
    expect(updatedIds).not.toContain('rot-20');
    expect(updatedIds).not.toContain('rot-30');
  });

  it("bootstraps missing planned rotations and applies generated substitutions", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);

    const generated = [
      [{ playerOutId: 'p1', playerInId: 'p3', positionId: 'pos1' }],
      [{ playerOutId: 'p2', playerInId: 'p4', positionId: 'pos2' }],
      [{ playerOutId: 'p1', playerInId: 'p5', positionId: 'pos1' }],
      [{ playerOutId: 'p2', playerInId: 'p6', positionId: 'pos2' }],
      [{ playerOutId: 'p1', playerInId: 'p7', positionId: 'pos1' }],
    ];
    mockedFn.mockReturnValue({
      warnings: [],
      rotations: generated.map(substitutions => ({ substitutions })),
    });

    mockPlannedRotationCreate.mockImplementation(async (payload: any) => ({
      data: {
        id: `rot-${payload.rotationNumber}`,
        rotationNumber: payload.rotationNumber,
        gameMinute: payload.gameMinute,
        half: payload.half,
        plannedSubstitutions: payload.plannedSubstitutions,
      },
    }));

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', elapsedSeconds: 0, halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: '[]',
      } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 0 }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockPlannedRotationCreate).toHaveBeenCalledTimes(5);
    });
    expect(mockPlannedRotationUpdate).toHaveBeenCalledTimes(5);

    const createdRotationNumbers = mockPlannedRotationCreate.mock.calls.map(([payload]) => payload.rotationNumber);
    expect(createdRotationNumbers).toEqual([1, 2, 3, 4, 5]);

    const updates = mockPlannedRotationUpdate.mock.calls.map(([payload]) => payload);
    expect(updates).toContainEqual({
      id: 'rot-3',
      plannedSubstitutions: JSON.stringify(generated[2]),
    });
    expect(updates).toContainEqual({
      id: 'rot-5',
      plannedSubstitutions: JSON.stringify(generated[4]),
    });
  });

  // A5: normalizeAndCreateRotationSchedule's PlannedRotation.create calls must
  // write coaches as the union of team.coaches and the resolved coach id, not
  // a single-id array — the pre-existing CLAUDE.md coaches[] violation.
  it("creates missing planned rotations with coaches as the union of team.coaches and the resolved coach id", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({
      warnings: [],
      rotations: [{ substitutions: [] }],
    });

    mockPlannedRotationCreate.mockImplementation(async (payload: any) => ({
      data: {
        id: `rot-${payload.rotationNumber}`,
        rotationNumber: payload.rotationNumber,
        gameMinute: payload.gameMinute,
        half: payload.half,
        plannedSubstitutions: payload.plannedSubstitutions,
      },
    }));

    const multiCoachTeam = { ...mockTeam, coaches: ["coach-1", "coach-2"] };
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', elapsedSeconds: 0, halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 30, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 0 }} team={multiCoachTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockPlannedRotationCreate).toHaveBeenCalled();
    });
    const payload = mockPlannedRotationCreate.mock.calls[0][0] as { coaches: string[] };
    expect(new Set(payload.coaches)).toEqual(new Set(["coach-1", "coach-2"]));
  });

  it("cleans duplicate and obsolete planned rotations before applying recalculation updates", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({
      warnings: [],
      rotations: [
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
      ],
    });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', elapsedSeconds: 0, halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: '[]',
      } as any,
      plannedRotations: [
        { id: 'rot-10', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-20', rotationNumber: 2, gameMinute: 20, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30-primary', rotationNumber: 3, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30-duplicate', rotationNumber: 99, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-40', rotationNumber: 4, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-50', rotationNumber: 5, gameMinute: 50, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-60-obsolete', rotationNumber: 6, gameMinute: 60, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 0 }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockPlannedRotationDelete).toHaveBeenCalledTimes(2);
    });

    const deletedIds = mockPlannedRotationDelete.mock.calls.map(([payload]) => payload.id);
    expect(deletedIds).toContain('rot-30-duplicate');
    expect(deletedIds).toContain('rot-60-obsolete');
    expect(mockPlannedRotationCreate).not.toHaveBeenCalled();
  });

  it("does not append planned rotation rows across repeated recalculation calls when schedule already matches", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({
      warnings: [],
      rotations: [
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
      ],
    });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', elapsedSeconds: 0, halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: '[]',
      } as any,
      plannedRotations: [
        { id: 'rot-10', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-20', rotationNumber: 2, gameMinute: 20, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30', rotationNumber: 3, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-40', rotationNumber: 4, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-50', rotationNumber: 5, gameMinute: 50, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 0 }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    expect(mockPlannedRotationCreate).not.toHaveBeenCalled();
    expect(mockPlannedRotationDelete).not.toHaveBeenCalled();
  });

  it("removes stale rows and recreates the expected schedule when half length changes", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({
      warnings: [],
      rotations: [
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
        { substitutions: [] },
      ],
    });

    mockPlannedRotationCreate.mockImplementation(async (payload: any) => ({
      data: {
        id: `created-${payload.rotationNumber}`,
        rotationNumber: payload.rotationNumber,
        gameMinute: payload.gameMinute,
        half: payload.half,
        plannedSubstitutions: payload.plannedSubstitutions,
      },
    }));

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', elapsedSeconds: 0, halfLengthMinutes: 35 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
        { id: 'la-2', gameId: 'game-1', playerId: 'p2', positionId: 'pos2', isStarter: true },
      ],
      gamePlan: {
        id: 'gp-1',
        rotationIntervalMinutes: 10,
        startingLineup: '[]',
      } as any,
      plannedRotations: [
        { id: 'rot-10', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-20', rotationNumber: 2, gameMinute: 20, half: 1, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30-a', rotationNumber: 3, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-30-b', rotationNumber: 99, gameMinute: 30, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-40', rotationNumber: 4, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
        { id: 'rot-50', rotationNumber: 5, gameMinute: 50, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled', elapsedSeconds: 0 }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => {
      expect(mockPlannedRotationDelete).toHaveBeenCalledTimes(4);
      expect(mockPlannedRotationCreate).toHaveBeenCalledTimes(3);
    });

    const deletedIds = mockPlannedRotationDelete.mock.calls.map(([payload]) => payload.id);
    expect(deletedIds).toEqual(expect.arrayContaining(['rot-30-a', 'rot-30-b', 'rot-40', 'rot-50']));

    const createdMinutes = mockPlannedRotationCreate.mock.calls.map(([payload]) => payload.gameMinute);
    expect(createdMinutes).toEqual([35, 45, 55]);
  });
});

// ---------------------------------------------------------------------------
// RotationWidget receives recalculate props
// ---------------------------------------------------------------------------
describe("GameManagement – RotationWidget receives recalculate props", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("passes onRecalculateRotations, isRecalculating, and getPlanConflicts to RotationWidget for in-progress game", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10 } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 40, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);

    expect(typeof mockCaptures.rotationWidgetProps?.onRecalculateRotations).toBe('function');
    expect(mockCaptures.rotationWidgetProps?.isRecalculating).toBeDefined();
    expect(typeof mockCaptures.rotationWidgetProps?.getPlanConflicts).toBe('function');
  });
});

describe("GameManagement – planned rotation precondition writer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.planTabProps = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("returns conflict and performs no writes when expected fingerprint mismatches", async () => {
    const existingRotations = [
      {
        id: "rot-1",
        gamePlanId: "gp-1",
        rotationNumber: 1,
        gameMinute: 10,
        half: 1,
        plannedSubstitutions: "[]",
      },
    ] as any[];

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      gamePlan: {
        id: "gp-1",
        rotationIntervalMinutes: 10,
        startingLineup: "[]",
        halftimeLineup: "[]",
      } as any,
      plannedRotations: existingRotations,
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onUpdatePlannedRotations).toBe("function");
    });

    const result = await mockCaptures.planTabProps.onUpdatePlannedRotations({
      expectedFingerprint: "wrong-fingerprint",
      plannedRotations: existingRotations,
    });

    expect(result.status).toBe("conflict");
    expect(mockPlannedRotationUpdate).not.toHaveBeenCalled();
    expect(mockPlannedRotationCreate).not.toHaveBeenCalled();
    expect(mockPlannedRotationDelete).not.toHaveBeenCalled();
    expect(mockPlannedRotationList).not.toHaveBeenCalled();
  });

  // Issue #210: editing a rotation (e.g. removing a player from Rotation 1) was always
  // rejected as a conflict ("Plan Updated Elsewhere") and rolled back, because PlanTab
  // sends useGamePlanner's remoteFingerprint (null halftimeLineup -> "[]", null interval
  // -> 10, null startingLineup -> LineupAssignments) while this writer fingerprinted
  // the raw nullable GamePlan fields.
  it.each([
    {
      label: "null halftimeLineup",
      plan: { id: "gp-1", rotationIntervalMinutes: 10, startingLineup: JSON.stringify([{ playerId: "p1", positionId: "pos-1" }]), halftimeLineup: null },
    },
    {
      label: "null rotationIntervalMinutes",
      plan: { id: "gp-1", rotationIntervalMinutes: null, startingLineup: JSON.stringify([{ playerId: "p1", positionId: "pos-1" }]), halftimeLineup: "[]" },
    },
    {
      label: "null startingLineup (falls back to starter LineupAssignments)",
      plan: { id: "gp-1", rotationIntervalMinutes: 10, startingLineup: null, halftimeLineup: null },
    },
  ])("accepts the planner's own fingerprint for a rotation edit when the GamePlan has $label (#210)", async ({ plan }) => {
    const existingRotations = [
      {
        id: "rot-1",
        gamePlanId: "gp-1",
        rotationNumber: 1,
        gameMinute: 6,
        half: 1,
        plannedSubstitutions: "[]",
      },
    ] as any[];
    const starters = [
      { id: "la-1", gameId: mockGame.id, playerId: "p1", positionId: "pos-1", isStarter: true },
    ] as any[];

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      lineup: starters,
      gamePlan: plan as any,
      plannedRotations: existingRotations,
    });

    const removal = [
      {
        ...existingRotations[0],
        plannedSubstitutions: JSON.stringify([{ playerOutId: "p1", playerInId: "", positionId: "pos-1" }]),
      },
    ];
    mockPlannedRotationList
      .mockResolvedValueOnce({ data: existingRotations })
      .mockResolvedValueOnce({ data: removal });
    mockPlannedRotationUpdate.mockResolvedValue({ data: removal[0] });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onUpdatePlannedRotations).toBe("function");
    });

    // The exact fingerprint PlanTab passes as expectedFingerprint.
    const { result: planner } = renderHook(() =>
      useGamePlanner(
        { ...mockGame, status: "scheduled" } as any,
        mockTeam as any,
        plan as any,
        existingRotations,
        starters,
      )
    );

    const result = await mockCaptures.planTabProps.onUpdatePlannedRotations({
      expectedFingerprint: planner.current.remoteFingerprint,
      plannedRotations: removal,
    });

    expect(result.status).toBe("ok");
    expect(mockPlannedRotationUpdate).toHaveBeenCalledWith({
      id: "rot-1",
      plannedSubstitutions: removal[0].plannedSubstitutions,
    });
  });

  // Issue #213: PlannedRotation has no gamePlanId index, so a filtered list() is a
  // paginated scan. The mid-flight re-check read only the first page, saw a partial
  // rotation set, and aborted every rotation edit with "Plan changed while saving".
  it("reads every page of rotations in the mid-flight re-check instead of reporting a false conflict (#213)", async () => {
    const plan = {
      id: "gp-1",
      rotationIntervalMinutes: 6,
      startingLineup: JSON.stringify([{ playerId: "p1", positionId: "pos-1" }]),
      halftimeLineup: "[]",
    };
    const existingRotations = [1, 2, 3].map((n) => ({
      id: `rot-${n}`,
      gamePlanId: "gp-1",
      rotationNumber: n,
      gameMinute: n * 6,
      half: 1,
      plannedSubstitutions: "[]",
    })) as any[];

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      gamePlan: plan as any,
      plannedRotations: existingRotations,
    });

    const edited = existingRotations.map((r) =>
      r.rotationNumber === 1
        ? { ...r, plannedSubstitutions: JSON.stringify([{ playerOutId: "p1", playerInId: "p2", positionId: "pos-1" }]) }
        : r
    );

    // Scan pages: this plan's rows are split across two pages (other games' rows filtered out).
    mockPlannedRotationList.mockImplementation(async (opts?: { nextToken?: string }) => {
      const afterWrite = mockPlannedRotationUpdate.mock.calls.length > 0;
      const rows = afterWrite ? edited : existingRotations;
      return opts?.nextToken === "page-2"
        ? { data: rows.slice(1), nextToken: null }
        : { data: rows.slice(0, 1), nextToken: "page-2" };
    });
    mockPlannedRotationUpdate.mockResolvedValue({ data: edited[0] });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onUpdatePlannedRotations).toBe("function");
    });

    try {
      const result = await mockCaptures.planTabProps.onUpdatePlannedRotations({
        expectedFingerprint: computePlannerRemoteFingerprint(plan as any, existingRotations, []),
        plannedRotations: edited,
      });

      expect(result).toMatchObject({ status: "ok" });
      expect(mockPlannedRotationUpdate).toHaveBeenCalledWith({
        id: "rot-1",
        plannedSubstitutions: edited[0].plannedSubstitutions,
      });
    } finally {
      mockPlannedRotationList.mockReset();
    }
  });

  it("executes only in-scope deletes when diff includes mixed gamePlanId delete candidates", async () => {
    const mixedStoredRotations = [
      {
        id: "rot-foreign",
        gamePlanId: "gp-other",
        rotationNumber: 1,
        gameMinute: 5,
        half: 1,
        plannedSubstitutions: "[]",
      },
      {
        id: "rot-scope",
        gamePlanId: "gp-1",
        rotationNumber: 2,
        gameMinute: 10,
        half: 1,
        plannedSubstitutions: "[]",
      },
    ] as any[];

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      gamePlan: {
        id: "gp-1",
        rotationIntervalMinutes: 10,
        startingLineup: "[]",
        halftimeLineup: "[]",
      } as any,
      plannedRotations: mixedStoredRotations,
    });

    mockPlannedRotationList
      .mockResolvedValueOnce({ data: mixedStoredRotations })
      .mockResolvedValueOnce({ data: [mixedStoredRotations[0]] });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onUpdatePlannedRotations).toBe("function");
    });

    const expectedFingerprint = computeRevisionFingerprint(
      {
        startingLineup: "[]",
        halftimeLineup: "[]",
        rotationIntervalMinutes: 10,
      },
      mixedStoredRotations as any
    );

    const result = await mockCaptures.planTabProps.onUpdatePlannedRotations({
      expectedFingerprint,
      plannedRotations: [],
    });

    expect(result.status).toBe("ok");
    expect(mockPlannedRotationDelete).toHaveBeenCalledTimes(1);
    expect(mockPlannedRotationDelete).toHaveBeenCalledWith({ id: "rot-scope" });
    expect(mockPlannedRotationDelete).not.toHaveBeenCalledWith({ id: "rot-foreign" });
    expect(mockPlannedRotationUpdate).not.toHaveBeenCalled();
    expect(mockPlannedRotationCreate).not.toHaveBeenCalled();
  });

  it("fails closed mid-flight on fingerprint drift and avoids subsequent writes", async () => {
    const existingRotations = [
      {
        id: "rot-1",
        gamePlanId: "gp-1",
        rotationNumber: 1,
        gameMinute: 10,
        half: 1,
        plannedSubstitutions: "[]",
      },
    ] as any[];

    const desiredRotations = [
      {
        id: "rot-1",
        gamePlanId: "gp-1",
        rotationNumber: 1,
        gameMinute: 10,
        half: 1,
        plannedSubstitutions: JSON.stringify([
          { playerOutId: "p1", playerInId: "p2", positionId: "pos-1" },
        ]),
      },
      {
        id: "rot-2",
        gamePlanId: "gp-1",
        rotationNumber: 2,
        gameMinute: 20,
        half: 1,
        plannedSubstitutions: "[]",
      },
    ] as any[];

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      gamePlan: {
        id: "gp-1",
        rotationIntervalMinutes: 10,
        startingLineup: "[]",
        halftimeLineup: "[]",
      } as any,
      plannedRotations: existingRotations,
    });

    mockPlannedRotationList
      .mockResolvedValueOnce({ data: existingRotations })
      .mockResolvedValueOnce({
        data: [
          {
            ...desiredRotations[0],
            id: "rot-1",
          },
          {
            id: "rot-external",
            gamePlanId: "gp-1",
            rotationNumber: 9,
            gameMinute: 55,
            half: 2,
            plannedSubstitutions: "[]",
          },
        ],
      });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: "scheduled" }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onUpdatePlannedRotations).toBe("function");
    });

    const expectedFingerprint = computeRevisionFingerprint(
      {
        startingLineup: "[]",
        halftimeLineup: "[]",
        rotationIntervalMinutes: 10,
      },
      existingRotations as any
    );

    const result = await mockCaptures.planTabProps.onUpdatePlannedRotations({
      expectedFingerprint,
      plannedRotations: desiredRotations,
    });

    expect(result.status).toBe("conflict");
    expect(mockPlannedRotationUpdate).toHaveBeenCalledTimes(1);
    expect(mockPlannedRotationCreate).not.toHaveBeenCalled();
    expect(mockPlannedRotationDelete).not.toHaveBeenCalled();
    expect(mockPlannedRotationList).toHaveBeenCalledTimes(2);
  });
});

// ---------------------------------------------------------------------------
// handleRecalculateRotations – plannerSnapshot lineup seed (regression)
// ---------------------------------------------------------------------------
describe("GameManagement – handleRecalculateRotations uses plannerSnapshot lineup when provided", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({
      players: [
        { id: 'p1', playerNumber: 1, firstName: 'Alice', lastName: 'A', isActive: true, preferredPositions: 'pos1' },
        { id: 'p2', playerNumber: 2, firstName: 'Bob', lastName: 'B', isActive: true, preferredPositions: 'pos2' },
        { id: 'p3', playerNumber: 3, firstName: 'Carol', lastName: 'C', isActive: true, preferredPositions: 'pos1' },
      ],
      positions: [{ id: 'pos1', abbreviation: 'FW', role: 'FORWARD' }, { id: 'pos2', abbreviation: 'MF', role: 'MIDFIELDER' }],
    });
  });

  it("uses plannerSnapshot.startingLineup instead of live starters when snapshot provided", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        // Live starters have p1 – these should be IGNORED when snapshot is provided
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.planTabProps?.onGenerateRotations?.({
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p3'], ['pos2', 'p2']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    await waitFor(() => {
      expect(mockedFn).toHaveBeenCalled();
    });

    const lineupArg = mockedFn.mock.calls[0][1];
    // Must use snapshot lineup (p3 + p2), not live starters (p1)
    expect(lineupArg.map((e: any) => e.playerId)).toContain('p3');
    expect(lineupArg.map((e: any) => e.playerId)).toContain('p2');
    expect(lineupArg.map((e: any) => e.playerId)).not.toContain('p1');
  });

  it("uses plannerSnapshot dimensions for halfLengthMinutes and rotationIntervalMinutes", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    mockPlannedRotationCreate.mockImplementation(async (payload: any) => ({
      data: { id: `rot-${payload.rotationNumber}`, ...payload },
    }));

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.planTabProps?.onGenerateRotations?.({
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 25, // override from snapshot
          rotationIntervalMinutes: 5, // override from snapshot (different from gamePlan's 10)
        },
      });
    });

    await waitFor(() => {
      expect(mockedFn).toHaveBeenCalled();
    });

    // With halfLength=25, interval=5: rotationsPerHalf = floor(25/5)-1 = 4
    // Total rotations expected = 4 H1 + 1 HT + 4 H2 = 9
    expect(mockPlannedRotationCreate).toHaveBeenCalledTimes(9);
  });

  it("passes plannerSnapshot.halftimeLineup to calculateFairRotations as the halftimeLineup argument", async () => {
    // Reproduces: changing the halftime goalie in Game Planner then pressing Generate Rotations
    // produced a blank goalie slot in the first 2nd-half rotation because halftimeLineup was
    // never forwarded to calculateFairRotations (always passed as `undefined`).
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockUseTeamData.mockReturnValue({
      players: [
        { id: 'gk1', playerNumber: 1, firstName: 'GoalieOne', lastName: 'G', isActive: true, preferredPositions: 'pos-gk' },
        { id: 'gk2', playerNumber: 2, firstName: 'GoalieTwo', lastName: 'G', isActive: true, preferredPositions: 'pos-gk' },
        { id: 'p1',  playerNumber: 3, firstName: 'Field',     lastName: 'F', isActive: true, preferredPositions: 'pos-f1' },
      ],
      positions: [
        { id: 'pos-gk', abbreviation: 'GK', role: 'GOALKEEPER' },
        { id: 'pos-f1', abbreviation: 'FW', role: 'FORWARD' },
      ],
    });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 20 },
      lineup: [
        { id: 'la-gk', gameId: 'game-1', playerId: 'gk1', positionId: 'pos-gk', isStarter: true },
        { id: 'la-f1', gameId: 'game-1', playerId: 'p1',  positionId: 'pos-f1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-ht', rotationNumber: 3, gameMinute: 20, half: 2, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    // Coach changed the halftime goalie from gk1 → gk2
    const halftimeLineup = new Map([['pos-gk', 'gk2'], ['pos-f1', 'p1']]);

    await act(async () => {
      await mockCaptures.planTabProps?.onGenerateRotations?.({
        plannerSnapshot: {
          startingLineup: new Map([['pos-gk', 'gk1'], ['pos-f1', 'p1']]),
          halftimeLineup,
          halfLengthMinutes: 20,
          rotationIntervalMinutes: 10,
        },
      });
    });

    await waitFor(() => {
      expect(mockedFn).toHaveBeenCalled();
    });

    // 7th argument (index 6) to calculateFairRotations must be the halftime lineup array
    const halftimeLineupArg = mockedFn.mock.calls[0][6] as Array<{ playerId: string; positionId: string }> | undefined;
    expect(halftimeLineupArg).toBeDefined();
    expect(halftimeLineupArg).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ playerId: 'gk2', positionId: 'pos-gk' }),
        expect.objectContaining({ playerId: 'p1',  positionId: 'pos-f1' }),
      ])
    );
  });
});

// ---------------------------------------------------------------------------
// handleRecalculateRotations – Promise<boolean> return value (§6: PlanTab's
// post-generate summary needs a defined true-on-success / false-on-early-return
// signal; onGenerateRotations is this function).
// ---------------------------------------------------------------------------
describe("GameManagement – handleRecalculateRotations resolves Promise<boolean>", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirm.mockResolvedValue(true);
    mockGamePlanList.mockResolvedValue({ data: [] });
    mockUseTeamData.mockReturnValue({
      players: [
        { id: 'p1', playerNumber: 1, firstName: 'Alice', lastName: 'A', isActive: true, preferredPositions: 'pos1' },
      ],
      positions: [{ id: 'pos1', abbreviation: 'FW', role: 'FORWARD' }],
    });
  });

  // Smoke assertion (A2/A4 wiring): the pregame (readOnly=false) PlanTab mount still
  // receives onGenerateRotations={handleRecalculateRotations} unchanged, plus the three
  // new synced props from useGameSubscriptions; the in-progress readOnly mount does not
  // receive the synced props (the new effects are all gated on !readOnly in PlanTab, so
  // passing them there would be inert).
  it("pregame PlanTab mount receives the three new synced props; the readOnly in-progress mount does not", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      isGamePlanSynced: true,
      isLineupSynced: true,
      arePlannedRotationsLoaded: true,
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);
    expect(mockCaptures.planTabProps?.readOnly).toBe(false);
    expect(mockCaptures.planTabProps?.isGamePlanSynced).toBe(true);
    expect(mockCaptures.planTabProps?.isLineupSynced).toBe(true);
    expect(mockCaptures.planTabProps?.arePlannedRotationsLoaded).toBe(true);
    expect(typeof mockCaptures.planTabProps?.onGenerateRotations).toBe('function');

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      isGamePlanSynced: true,
      isLineupSynced: true,
      arePlannedRotationsLoaded: true,
    });
    renderWithRouter(
      <GameManagement
        game={{ ...mockGame, status: 'in-progress' }}
        team={mockTeam}
        onBack={vi.fn()}
        initialTab="plan"
      />
    );
    expect(mockCaptures.planTabProps?.readOnly).toBe(true);
    expect(mockCaptures.planTabProps?.isGamePlanSynced).toBeUndefined();
    expect(mockCaptures.planTabProps?.isLineupSynced).toBeUndefined();
    expect(mockCaptures.planTabProps?.arePlannedRotationsLoaded).toBeUndefined();
  });

  it("resolves false when there is no gamePlan, even after the fresh-fetch fallback finds nothing (no confirm shown)", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      gamePlan: null,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.();
    });

    expect(result).toBe(false);
    expect(mockGamePlanList).toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  // A6/m2: the race handleEnsureRotationSchedule already solves — the component's
  // `gamePlan` state can lag a subscription round-trip behind a row that already
  // exists in the DB. The fallback must fetch it via a paginated listAll-style
  // lookup (not a single-page `list` call) and proceed instead of returning false.
  it("fetches a fresh GamePlan via the paginated listAll-style lookup when the component's gamePlan state is still null, and proceeds", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockGamePlanList.mockResolvedValue({
      data: [{ id: 'gp-fallback', rotationIntervalMinutes: 10, startingLineup: '[]' }],
    });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: null,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(mockGamePlanList).toHaveBeenCalled();
    expect(result).toBe(true);
  });

  // A6/m2: GamePlan has no gameId secondary index, so a single unindexed-scan
  // page can hold zero matching rows even though the row exists on page 2+.
  it("pages through every GamePlan.list page (listAll, not a single-page list) to find a row sitting on page 2+", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockGamePlanList
      .mockResolvedValueOnce({ data: [], nextToken: 'page-2' })
      .mockResolvedValueOnce({ data: [{ id: 'gp-page-2', rotationIntervalMinutes: 10, startingLineup: '[]' }], nextToken: null });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: null,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(mockGamePlanList).toHaveBeenCalledTimes(2);
    expect(result).toBe(true);
  });

  // U1: 'auto-mount' is a fully-silent background call — no showSuccess, no
  // showWarning (even on the no-available-players early-return, since the mount
  // effect's own eligibility check already requires a complete lineup), but the
  // analytics event still fires, tagged with the trigger as its label.
  it("trigger 'auto-mount': on a successful write, does not call showSuccess (or showWarning), and fires trackEvent with label 'auto-mount'", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    vi.mocked(mockedCalc).mockReturnValue({ rotations: [], warnings: [] });
    const { showSuccess, showWarning } = await import("../../utils/toast");
    const { trackEvent } = await import("../../utils/analytics");
    const mockShowSuccess = vi.mocked(showSuccess);
    const mockShowWarning = vi.mocked(showWarning);
    const mockTrackEvent = vi.mocked(trackEvent);
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        trigger: 'auto-mount',
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(result).toBe(true);
    expect(mockShowSuccess).not.toHaveBeenCalled();
    expect(mockShowWarning).not.toHaveBeenCalled();
    expect(mockTrackEvent).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      'auto-mount',
    );
  });

  // U1: 'auto-mount' is a fully-silent background call — the mount effect's own
  // eligibility check already requires a complete lineup, so the no-available-players
  // early return is an expected, silent no-op: no showWarning either.
  it("trigger 'auto-mount': does not call showWarning on the no-available-players early-return path", async () => {
    const { showWarning } = await import("../../utils/toast");
    const mockShowWarning = vi.mocked(showWarning);
    mockUseTeamData.mockReturnValue({ players: [], positions: [{ id: 'pos1', abbreviation: 'FW', role: 'FORWARD' }] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        trigger: 'auto-mount',
        plannerSnapshot: { startingLineup: new Map(), halfLengthMinutes: 30, rotationIntervalMinutes: 10 },
      });
    });

    expect(result).toBe(false); // no available players — mount effect's own eligibility requires a complete lineup
    expect(mockShowWarning).not.toHaveBeenCalled();
  });

  it("trigger 'auto-dial': on a successful write, does not call the generic showSuccess, and fires trackEvent with label 'auto-dial'", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    vi.mocked(mockedCalc).mockReturnValue({ rotations: [], warnings: [] });
    const { showSuccess } = await import("../../utils/toast");
    const { trackEvent } = await import("../../utils/analytics");
    const mockShowSuccess = vi.mocked(showSuccess);
    const mockTrackEvent = vi.mocked(trackEvent);
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        trigger: 'auto-dial',
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(result).toBe(true);
    expect(mockShowSuccess).not.toHaveBeenCalled();
    expect(mockTrackEvent).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      'auto-dial',
    );
  });

  // U1: unlike 'auto-mount', a dial tap is something the coach explicitly asked for,
  // so a warning that nothing happened is useful feedback here, not noise — availability
  // could have changed between the tap and this call resolving.
  it("trigger 'auto-dial': DOES call showWarning (not showSuccess) on the no-available-players early-return path", async () => {
    const { showSuccess, showWarning } = await import("../../utils/toast");
    const mockShowSuccess = vi.mocked(showSuccess);
    const mockShowWarning = vi.mocked(showWarning);
    mockUseTeamData.mockReturnValue({ players: [], positions: [{ id: 'pos1', abbreviation: 'FW', role: 'FORWARD' }] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        trigger: 'auto-dial',
        plannerSnapshot: { startingLineup: new Map(), halfLengthMinutes: 30, rotationIntervalMinutes: 10 },
      });
    });

    expect(result).toBe(false);
    expect(mockShowSuccess).not.toHaveBeenCalled();
    expect(mockShowWarning).toHaveBeenCalled();
  });

  // Default/'manual' trigger: unchanged — both showSuccess and showWarning fire
  // exactly as today, and trackEvent fires with no label.
  it("trigger omitted ('manual'): keeps today's showSuccess/showWarning behavior and fires trackEvent with no label", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });
    const { showSuccess } = await import("../../utils/toast");
    const { trackEvent } = await import("../../utils/analytics");
    const mockShowSuccess = vi.mocked(showSuccess);
    const mockTrackEvent = vi.mocked(trackEvent);

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        skipConfirm: true,
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(result).toBe(true);
    expect(mockShowSuccess).toHaveBeenCalled();
    expect(mockTrackEvent).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      undefined,
    );
  });

  it("resolves false when the coach cancels the confirm dialog", async () => {
    mockConfirm.mockResolvedValue(false);
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.();
    });

    expect(result).toBe(false);
    expect(mockConfirm).toHaveBeenCalled();
  });

  it("resolves false when there are no available players in the starting lineup", async () => {
    mockUseTeamData.mockReturnValue({
      // No players at all -> lineupArray resolves empty regardless of snapshot/live starters.
      players: [],
      positions: [{ id: 'pos1', abbreviation: 'FW', role: 'FORWARD' }],
    });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        plannerSnapshot: {
          startingLineup: new Map(),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(result).toBe(false);
  });

  it("resolves true after a confirmed, successful write", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(result).toBe(true);
    expect(mockedFn).toHaveBeenCalled();
  });

  it("resolves false when the write itself throws", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({ rotations: [{ substitutions: [] }], warnings: [] });

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      lineup: [
        { id: 'la-1', gameId: 'game-1', playerId: 'p1', positionId: 'pos1', isStarter: true },
      ],
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        { id: 'rot-1', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: '[]' } as any,
      ],
    });
    mockPlannedRotationUpdate.mockRejectedValueOnce(new Error('network error'));

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    let result: boolean | undefined;
    await act(async () => {
      result = await mockCaptures.planTabProps?.onGenerateRotations?.({
        plannerSnapshot: {
          startingLineup: new Map([['pos1', 'p1']]),
          halfLengthMinutes: 30,
          rotationIntervalMinutes: 10,
        },
      });
    });

    expect(result).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// handleEnsureRotationSchedule – save-only schedule reconciliation
// ---------------------------------------------------------------------------
describe("GameManagement – handleEnsureRotationSchedule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("passes onEnsureRotationSchedule to PlanTab in scheduled state", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    expect(typeof mockCaptures.planTabProps?.onEnsureRotationSchedule).toBe('function');
  });

  it("does NOT call calculateFairRotations when onEnsureRotationSchedule is invoked", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [],
    });

    mockPlannedRotationCreate.mockImplementation(async (payload: any) => ({
      data: { id: `rot-${payload.rotationNumber}`, ...payload },
    }));

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onEnsureRotationSchedule).toBe('function');
    });

    await act(async () => {
      await mockCaptures.planTabProps.onEnsureRotationSchedule({
        halfLengthMinutes: 30,
        rotationIntervalMinutes: 10,
      });
    });

    // Schedule rows created but no fair-rotation computation
    expect(mockedFn).not.toHaveBeenCalled();
    expect(mockPlannedRotationCreate).toHaveBeenCalled();
  });

  it("creates rotation rows with empty substitutions and preserves existing rows", async () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled', halfLengthMinutes: 30 },
      gamePlan: { id: 'gp-1', rotationIntervalMinutes: 10, startingLineup: '[]' } as any,
      plannedRotations: [
        // One existing row with substitutions that should be preserved
        { id: 'rot-10', rotationNumber: 1, gameMinute: 10, half: 1, plannedSubstitutions: JSON.stringify([{ playerOutId: 'p1', playerInId: 'p2', positionId: 'pos1' }]) } as any,
      ],
    });

    mockPlannedRotationCreate.mockImplementation(async (payload: any) => ({
      data: { id: `created-${payload.rotationNumber}`, ...payload },
    }));

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(typeof mockCaptures.planTabProps?.onEnsureRotationSchedule).toBe('function');
    });

    await act(async () => {
      await mockCaptures.planTabProps.onEnsureRotationSchedule({
        halfLengthMinutes: 30,
        rotationIntervalMinutes: 10,
      });
    });

    // Existing rot-10 should not be deleted (it's in the expected schedule)
    expect(mockPlannedRotationDelete).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'rot-10' }));
    // New rows must be created with empty substitutions
    const createdPayloads = mockPlannedRotationCreate.mock.calls.map(([p]) => p);
    for (const payload of createdPayloads) {
      expect(payload.plannedSubstitutions).toBe('[]');
    }
  });
});

// ---------------------------------------------------------------------------
// CompletedGameTimeline integration
// ---------------------------------------------------------------------------

const makeGoalRecord = (id: string, scoredByUs: boolean, gameSeconds: number) => ({
  id,
  gameId: 'game-1',
  scoredByUs,
  gameSeconds,
  timestamp: new Date().toISOString(),
  coaches: ['coach-1'],
  half: 1,
  scorerId: null,
  assistId: null,
  notes: null,
} as any);

describe("GameManagement – CompletedGameTimeline integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCgtCaptures.goalsProp = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("renders CompletedGameTimeline in completed state", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed', elapsedSeconds: 3600 },
      goals: [],
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(screen.getByTestId("completed-game-timeline")).toBeInTheDocument();
  });

  it("does not render CompletedGameTimeline outside completed state", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(screen.queryByTestId("completed-game-timeline")).not.toBeInTheDocument();
  });

  it("passes initial goals to CompletedGameTimeline", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed', elapsedSeconds: 3600 },
      goals: [makeGoalRecord("g1", true, 900)],
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(Array.isArray(mockCgtCaptures.goalsProp)).toBe(true);
    expect((mockCgtCaptures.goalsProp as unknown[]).length).toBe(1);
  });

  it("re-renders CompletedGameTimeline with updated goals when subscription changes", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed', elapsedSeconds: 3600 },
      goals: [],
    });
    const { rerender } = renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect((mockCgtCaptures.goalsProp as unknown[]).length).toBe(0);

    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed', elapsedSeconds: 3600 },
      goals: [makeGoalRecord("g1", true, 900), makeGoalRecord("g2", false, 2700)],
    });
    rerender(
      <GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect((mockCgtCaptures.goalsProp as unknown[]).length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// CompletedGameStats integration
// ---------------------------------------------------------------------------

const makeShotRecord = (id: string, takenByUs: boolean, outcome: string | null) => ({
  id,
  gameId: 'game-1',
  playerId: null,
  takenByUs,
  outcome,
  gameSeconds: 100,
  half: 1,
  timestamp: new Date().toISOString(),
  coaches: ['coach-1'],
} as any);

describe("GameManagement – CompletedGameStats integration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCompletedGameStatsCaptures.shotsProp = undefined;
    mockCompletedGameStatsCaptures.opponentNameProp = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("renders CompletedGameStats in completed state", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed', elapsedSeconds: 3600 },
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(screen.getByTestId("completed-game-stats")).toBeInTheDocument();
  });

  it("does not render CompletedGameStats outside completed state", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect(screen.queryByTestId("completed-game-stats")).not.toBeInTheDocument();
  });

  it("passes the live shots and opponent name through to CompletedGameStats", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'completed', elapsedSeconds: 3600, opponent: 'Lions' },
      shots: [makeShotRecord("s1", true, "GOAL"), makeShotRecord("s2", false, "SAVED")],
    });
    renderWithRouter(
      <GameManagement game={{ ...mockGame, status: 'completed' }} team={mockTeam} onBack={vi.fn()} />
    );
    expect((mockCompletedGameStatsCaptures.shotsProp as unknown[]).length).toBe(2);
    expect(mockCompletedGameStatsCaptures.opponentNameProp).toBe('Lions');
  });
});

// ---------------------------------------------------------------------------
// Planner role-completeness gate (Explicit Formation Position Roles)
// ---------------------------------------------------------------------------
describe("GameManagement – planner blocked until all positions have a role", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
    });
    // Phase 3 Item 2 -- these tests assert a hard-coded 'classic' href for
    // the "Go to Formation Editor" link; pin the version explicitly rather
    // than relying on `vi.clearAllMocks()` to reset `mockUseUIVersion`'s
    // `mockReturnValue` (it doesn't -- only `mock.calls`/`mock.results` are
    // cleared), since an earlier describe block in this file leaves it set
    // to 'new' with no cleanup of its own.
    mockUseUIVersion.mockReturnValue({ version: "classic", setVersion: vi.fn() });
  });

  it("shows the role-assignment banner and hides PlanTab when a position is missing a role", async () => {
    mockUseTeamData.mockReturnValue({
      players: [],
      positions: [
        { id: 'pos-gk', abbreviation: 'GK', role: 'GOALKEEPER' },
        { id: 'pos-fw', abbreviation: 'FW' }, // missing role
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText(/formation needs role assignment/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /go to formation editor/i })).toHaveAttribute(
      'href',
      '/manage?section=formations'
    );
    expect(screen.queryByTestId('plan-tab')).not.toBeInTheDocument();
  });

  it("M6 -- the 'Go to Formation Editor' link points at the Formations library under version 'new'", async () => {
    mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
    mockUseTeamData.mockReturnValue({
      players: [],
      positions: [
        { id: 'pos-gk', abbreviation: 'GK', role: 'GOALKEEPER' },
        { id: 'pos-fw', abbreviation: 'FW' }, // missing role
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    await screen.findByRole('alert');
    expect(screen.getByRole('link', { name: /go to formation editor/i })).toHaveAttribute(
      'href',
      '/manage/formations'
    );
  });

  it("renders PlanTab normally once every position has a role", async () => {
    mockUseTeamData.mockReturnValue({
      players: [],
      positions: [
        { id: 'pos-gk', abbreviation: 'GK', role: 'GOALKEEPER' },
        { id: 'pos-fw', abbreviation: 'FW', role: 'FORWARD' },
      ],
    });

    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);

    expect(await screen.findByTestId('plan-tab')).toBeInTheDocument();
    expect(screen.queryByText(/formation needs role assignment/i)).not.toBeInTheDocument();
  });
});

describe("GameManagement – archived team banner", () => {
  const archivedTeam = { ...mockTeam, status: 'archived', archivedAt: '2026-07-01T12:00:00.000Z' };
  // Midday-UTC timestamp — a midnight-UTC value rolls back to the previous
  // local day under toLocaleDateString on any UTC-negative machine (no TZ
  // pinning in this repo's test config). Matches the precedent in
  // src/utils/teamUtils.test.ts line 73.

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription);
  });

  it.each(['scheduled', 'in-progress', 'halftime', 'completed'])(
    'shows the archived-team banner when game.status is %s',
    (status) => {
      // Drive the rendered state through the mocked hook's `gameState`, not
      // through the `game` prop — see correction note above. `game={mockGame}`
      // is still passed because GameManagement requires a `game` prop to
      // render at all; it plays no role in which state layout appears once
      // useGameSubscriptions is mocked.
      mockUseGameSubscriptions.mockReturnValue({
        ...defaultSubscription,
        gameState: { ...defaultSubscription.gameState, status },
      });
      renderWithRouter(
        <GameManagement game={mockGame} team={archivedTeam} onBack={vi.fn()} />
      );
      expect(
        screen.getByText(/Archived Team — Read-Only \(Archived Jul 1, 2026\)/)
      ).toBeInTheDocument();
    }
  );

  it('does not show the archived-team banner for an active team', () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
    });
    renderComponent(); // uses the unmodified mockTeam — no `status` field
    expect(screen.queryByText(/Archived Team/)).not.toBeInTheDocument();
  });
});

describe("GameManagement – timer gap confirmation wiring (Issue B)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirm.mockResolvedValue(true);
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription);
  });

  it('asks for confirmation when useGameSubscriptions reports a pending gap correction, and resolves it with the answer', async () => {
    const resolveGapCorrection = vi.fn();
    mockConfirm.mockResolvedValue(true);
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      pendingGapCorrection: { priorElapsed: 2000, proposedElapsed: 2900, gapSeconds: 900 },
      resolveGapCorrection,
    });

    renderComponent();

    await waitFor(() => {
      expect(mockConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Was play stopped?',
          message: expect.stringContaining('15 minutes'),
        })
      );
    });
    await waitFor(() => {
      expect(resolveGapCorrection).toHaveBeenCalledWith(true);
    });
  });

  it('resolves with false when the coach declines the proposed gap', async () => {
    const resolveGapCorrection = vi.fn();
    mockConfirm.mockResolvedValue(false);
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress' },
      pendingGapCorrection: { priorElapsed: 2000, proposedElapsed: 2900, gapSeconds: 900 },
      resolveGapCorrection,
    });

    renderComponent();

    await waitFor(() => {
      expect(resolveGapCorrection).toHaveBeenCalledWith(false);
    });
  });

  it('does not call confirm when there is no pending gap correction', async () => {
    mockUseGameSubscriptions.mockReturnValue(defaultSubscription); // pendingGapCorrection: null

    renderComponent();

    await new Promise(resolve => setTimeout(resolve, 0));
    expect(mockConfirm).not.toHaveBeenCalled();
  });
});

describe("GameManagement – Goals/Shots/Saves segmented control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
  });

  it("defaults to the Goals sub-view in the scheduled notes tabpanel's Game Log section", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
    });
    // Scheduled status always resets activeTab to 'plan' on mount (existing
    // behavior, unrelated to this feature) — navigate to the Notes tab's
    // Game Log section explicitly rather than relying on the initialTab prop.
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    await user.click(screen.getByRole("tab", { name: "Notes" }));
    await user.click(screen.getByRole("tab", { name: "Game Log" }));

    expect(screen.getByRole("tablist", { name: "Goals sub-view" })).toBeInTheDocument();
    expect(screen.getByTestId("goal-tracker")).toBeInTheDocument();
    expect(screen.queryByTestId(/shot-save-tracker/)).not.toBeInTheDocument();
  });

  it("switches to the Shots sub-view when the Shots pill is clicked (scheduled)", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "scheduled" },
    });
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    await user.click(screen.getByRole("tab", { name: "Notes" }));
    await user.click(screen.getByRole("tab", { name: "Game Log" }));

    await user.click(screen.getByRole("tab", { name: "Shots" }));

    expect(screen.getByTestId("shot-save-tracker-shots")).toBeInTheDocument();
    expect(screen.queryByTestId("goal-tracker")).not.toBeInTheDocument();
  });

  it("switches to the Saves sub-view when the Saves pill is clicked (in-progress)", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
    });
    renderWithRouter(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} initialTab="notes" />
    );
    await user.click(screen.getByRole("tab", { name: "Game Log" }));

    expect(screen.getByRole("tablist", { name: "Goals sub-view" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Saves" }));

    expect(screen.getByTestId("shot-save-tracker-saves")).toBeInTheDocument();
    expect(screen.queryByTestId("goal-tracker")).not.toBeInTheDocument();
  });

  it("renders the segmented control as a standalone section in the completed layout — the site most likely to be skipped by accident", async () => {
    const user = userEvent.setup();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "completed" },
    });
    renderComponent();

    expect(screen.getByRole("tablist", { name: "Goals sub-view" })).toBeInTheDocument();
    expect(screen.getByTestId("goal-tracker")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Shots" }));
    expect(screen.getByTestId("shot-save-tracker-shots")).toBeInTheDocument();
  });

  it("does not render the segmented control or ShotSaveTracker during halftime, matching Goal's existing behavior", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "halftime" },
    });
    renderComponent();

    expect(screen.queryByRole("tablist", { name: "Goals sub-view" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("goal-tracker")).not.toBeInTheDocument();
    expect(screen.queryByTestId(/shot-save-tracker/)).not.toBeInTheDocument();
  });
});

describe("GameManagement – lineup templates", () => {
  const players = [
    { id: 'p-start', playerNumber: 1, firstName: 'Sam', lastName: 'Start' },
    { id: 'p-in', playerNumber: 2, firstName: 'Ria', lastName: 'Rotated' },
    { id: 'p-ht', playerNumber: 3, firstName: 'Hal', lastName: 'Halftime' },
  ];
  const startingLineup = JSON.stringify([{ positionId: 'pos1', playerId: 'p-start' }]);

  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.planTabProps = undefined;
    mockUseTeamData.mockReturnValue({ players, positions: [] });
    mockGameGet.mockResolvedValue({ data: { id: 'game-1', status: 'scheduled' } });
    mockGamePlanList.mockResolvedValue({ data: [] });
    mockGamePlanUpdate.mockResolvedValue({ data: { id: 'plan-1' } });
    mockGamePlanCreate.mockResolvedValue({ data: { id: 'plan-new' } });
    mockPlannedRotationList.mockResolvedValue({ data: [] });
    mockPlannedRotationUpdate.mockResolvedValue({ data: {} });
  });

  const renderScheduled = (overrides: Record<string, unknown> = {}) => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'scheduled' },
      ...overrides,
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'scheduled' }} team={mockTeam} onBack={vi.fn()} />);
  };

  it("flags an unavailable player who is only in the halftime lineup as a 'halftime' conflict", () => {
    renderScheduled({
      gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup, halftimeLineup: JSON.stringify([{ positionId: 'pos1', playerId: 'p-ht' }]) },
      playerAvailabilities: [{ id: 'a', playerId: 'p-ht', status: 'absent', gameId: 'game-1' }],
    });
    const conflicts = mockCaptures.planTabProps?.planConflicts;
    expect(conflicts).toEqual([expect.objectContaining({ type: 'halftime', playerId: 'p-ht', status: 'absent' })]);
  });

  it("evaluates the effective halftime lineup, including players rotated in during the first half", () => {
    renderScheduled({
      gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup, halftimeLineup: '[]' },
      plannedRotations: [
        {
          id: 'r1', rotationNumber: 1, gameMinute: 10, half: 1,
          plannedSubstitutions: JSON.stringify([{ playerOutId: 'p-start', playerInId: 'p-in', positionId: 'pos1' }]),
        },
      ],
      playerAvailabilities: [{ id: 'a', playerId: 'p-in', status: 'injured', gameId: 'game-1' }],
    });
    const conflicts = mockCaptures.planTabProps?.planConflicts as any[];
    expect(conflicts.filter(c => c.playerId === 'p-in')).toHaveLength(1);
  });

  it("does not duplicate a player already flagged as a starter", () => {
    renderScheduled({
      gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup, halftimeLineup: '[]' },
      playerAvailabilities: [{ id: 'a', playerId: 'p-start', status: 'absent', gameId: 'game-1' }],
    });
    const conflicts = mockCaptures.planTabProps?.planConflicts as any[];
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].type).toBe('starter');
  });

  it("ignores halftime conflicts once the second half has started", () => {
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: 'in-progress', currentHalf: 2 },
      gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup, halftimeLineup: JSON.stringify([{ positionId: 'pos1', playerId: 'p-ht' }]) } as any,
      playerAvailabilities: [{ id: 'a', playerId: 'p-ht', status: 'absent', gameId: 'game-1' }],
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: 'in-progress' }} team={mockTeam} onBack={vi.fn()} />);
    const conflicts = mockCaptures.rotationWidgetProps?.getPlanConflicts?.() as any[];
    expect(conflicts.find(c => c.type === 'halftime')).toBeUndefined();
  });

  const applied = () => ({
    startingLineup: new Map([['pos1', 'p-start']]),
    halftimeLineup: new Map([['pos1', 'p-ht'], ['pos2', '']]),
  });

  it("apply updates the existing GamePlan once with both lineups and clears rotation substitutions without deleting rows", async () => {
    renderScheduled({ gamePlan: { id: 'plan-1', rotationIntervalMinutes: 15, startingLineup: '[]' } });
    mockGamePlanList.mockResolvedValue({ data: [{ id: 'plan-1', gameId: 'game-1' }] });
    mockPlannedRotationList.mockResolvedValue({
      data: [
        { id: 'r1', plannedSubstitutions: JSON.stringify([{ playerOutId: 'a', playerInId: 'b', positionId: 'pos1' }]) },
        { id: 'r2', plannedSubstitutions: '[]' },
      ],
    });

    await act(async () => { await mockCaptures.planTabProps.onApplyLineupTemplate(applied()); });

    expect(mockGamePlanCreate).not.toHaveBeenCalled();
    expect(mockGamePlanUpdate).toHaveBeenCalledTimes(1);
    const update = mockGamePlanUpdate.mock.calls[0][0];
    expect(update.id).toBe('plan-1');
    expect(update).not.toHaveProperty('rotationIntervalMinutes');
    expect(update.totalRotations).toBe(0);
    expect(JSON.parse(update.startingLineup)).toEqual([{ playerId: 'p-start', positionId: 'pos1' }]);
    expect(JSON.parse(update.halftimeLineup)).toEqual([
      { playerId: 'p-ht', positionId: 'pos1' },
      { playerId: '', positionId: 'pos2' },
    ]);
    expect(mockPlannedRotationUpdate).toHaveBeenCalledTimes(1);
    expect(mockPlannedRotationUpdate).toHaveBeenCalledWith({ id: 'r1', plannedSubstitutions: '[]' });
    expect(mockPlannedRotationDelete).not.toHaveBeenCalled();
    // Plan write happens before the rotation clear.
    expect(mockGamePlanUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockPlannedRotationUpdate.mock.invocationCallOrder[0]);
  });

  it("apply creates exactly one GamePlan from a fresh read when the gamePlan prop is stale, with team coaches", async () => {
    renderScheduled({ gamePlan: null });
    mockGamePlanList
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValue({ data: [{ id: 'plan-new', gameId: 'game-1' }] });

    await act(async () => { await mockCaptures.planTabProps.onApplyLineupTemplate(applied()); });

    expect(mockGamePlanUpdate).not.toHaveBeenCalled();
    expect(mockGamePlanCreate).toHaveBeenCalledTimes(1);
    const created = mockGamePlanCreate.mock.calls[0][0];
    expect(created.gameId).toBe('game-1');
    expect(created.coaches).toEqual(expect.arrayContaining(['coach-1']));
  });

  it("apply updates (never creates) when the prop is stale but a fresh read finds the plan", async () => {
    renderScheduled({ gamePlan: null });
    mockGamePlanList.mockResolvedValue({ data: [{ id: 'plan-1', gameId: 'game-1' }] });
    await act(async () => { await mockCaptures.planTabProps.onApplyLineupTemplate(applied()); });
    expect(mockGamePlanCreate).not.toHaveBeenCalled();
    expect(mockGamePlanUpdate).toHaveBeenCalledTimes(1);
  });

  it("apply rejects without writing when the game is no longer scheduled", async () => {
    renderScheduled({ gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup: '[]' } });
    mockGameGet.mockResolvedValue({ data: { id: 'game-1', status: 'in-progress' } });
    await expect(
      act(async () => { await mockCaptures.planTabProps.onApplyLineupTemplate(applied()); })
    ).rejects.toThrow(/already started/i);
    expect(mockGamePlanUpdate).not.toHaveBeenCalled();
    expect(mockGamePlanCreate).not.toHaveBeenCalled();
  });

  it("apply reports a retryable partial failure when clearing rotations fails after the plan write", async () => {
    renderScheduled({ gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup: '[]' } });
    mockGamePlanList.mockResolvedValue({ data: [{ id: 'plan-1', gameId: 'game-1' }] });
    mockPlannedRotationList.mockResolvedValue({
      data: [{ id: 'r1', plannedSubstitutions: JSON.stringify([{ playerOutId: 'a', playerInId: 'b', positionId: 'pos1' }]) }],
    });
    mockPlannedRotationUpdate.mockRejectedValue(new Error('network'));

    await expect(
      act(async () => { await mockCaptures.planTabProps.onApplyLineupTemplate(applied()); })
    ).rejects.toThrow(/apply the template again/i);
    expect(mockGamePlanUpdate).toHaveBeenCalledTimes(1);
  });

  it("apply treats a rotation update that resolves with errors as a retryable partial failure", async () => {
    renderScheduled({ gamePlan: { id: 'plan-1', rotationIntervalMinutes: 10, startingLineup: '[]' } });
    mockGamePlanList.mockResolvedValue({ data: [{ id: 'plan-1', gameId: 'game-1' }] });
    mockPlannedRotationList.mockResolvedValue({
      data: [{ id: 'r1', plannedSubstitutions: JSON.stringify([{ playerOutId: 'a', playerInId: 'b', positionId: 'pos1' }]) }],
    });
    mockPlannedRotationUpdate.mockResolvedValue({ data: null, errors: [{ message: 'Unauthorized' }] });

    await expect(
      act(async () => { await mockCaptures.planTabProps.onApplyLineupTemplate(applied()); })
    ).rejects.toThrow(/apply the template again/i);
    expect(mockGamePlanUpdate).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Phase 2 PR A, Item 1 — in-game chrome collapse + pinned stat-logging bar
// ---------------------------------------------------------------------------
describe("GameManagement – GameChromeContext wiring (setHideChrome calls)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockSetHideChrome.mockClear();
  });

  describe.each(["classic", "new"] as const)("version=%s", (version) => {
    beforeEach(() => {
      mockUseUIVersion.mockReturnValue({ version, setVersion: vi.fn() });
    });

    it.each(["in-progress", "halftime"] as const)(
      `calls setHideChrome(${"new" === version}) for status=%s`,
      (status) => {
        mockUseGameSubscriptions.mockReturnValue({
          ...defaultSubscription,
          gameState: { ...defaultSubscription.gameState, status },
        });
        renderComponent();
        expect(mockSetHideChrome).toHaveBeenCalledWith(version === "new");
      }
    );

    it("calls setHideChrome(false) for status=scheduled regardless of version", () => {
      mockUseGameSubscriptions.mockReturnValue({
        ...defaultSubscription,
        gameState: { ...defaultSubscription.gameState, status: "scheduled" },
      });
      renderComponent();
      expect(mockSetHideChrome).toHaveBeenCalledWith(false);
    });

    it("calls setHideChrome(false) for status=completed regardless of version", () => {
      mockUseGameSubscriptions.mockReturnValue({
        ...defaultSubscription,
        gameState: { ...defaultSubscription.gameState, status: "completed" },
      });
      renderComponent();
      expect(mockSetHideChrome).toHaveBeenCalledWith(false);
    });

    it("calls setHideChrome(false) on unmount", () => {
      mockUseGameSubscriptions.mockReturnValue({
        ...defaultSubscription,
        gameState: { ...defaultSubscription.gameState, status: "in-progress" },
      });
      const { unmount } = renderWithRouter(
        <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />
      );
      mockSetHideChrome.mockClear();
      unmount();
      expect(mockSetHideChrome).toHaveBeenCalledWith(false);
    });
  });

  it("keeps chrome hidden throughout in-progress -> halftime -> in-progress under 'new' (no interim false call)", () => {
    mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
    });
    const { rerender } = renderWithRouter(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />
    );
    expect(mockSetHideChrome).toHaveBeenLastCalledWith(true);

    mockSetHideChrome.mockClear();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "halftime" },
    });
    rerender(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />
    );
    expect(mockSetHideChrome).toHaveBeenCalledWith(true);
    expect(mockSetHideChrome).not.toHaveBeenCalledWith(false);

    mockSetHideChrome.mockClear();
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
    });
    rerender(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />
    );
    expect(mockSetHideChrome).toHaveBeenCalledWith(true);
    expect(mockSetHideChrome).not.toHaveBeenCalledWith(false);
  });
});

describe("GameManagement – pinned stat bar (.game-stat-bar) presence/absence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseTeamData.mockReturnValue({ players: [], positions: [] });
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: { ...defaultSubscription.gameState, status: "in-progress" },
    });
  });

  it.each(["field", "bench", "plan", "notes"] as const)(
    "under 'new', .game-stat-bar renders on the %s tab",
    async (tab) => {
      mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
      renderWithRouter(
        <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} initialTab={tab} />
      );
      expect(document.querySelector(".game-stat-bar")).toBeInTheDocument();
    }
  );

  it("under 'new', the Notes tab's Game Log section has no second .stat-buttons (no duplicate ShotOutcomeEntry)", async () => {
    const user = userEvent.setup();
    mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
    renderWithRouter(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} initialTab="notes" />
    );
    await user.click(screen.getByRole("tab", { name: "Game Log" }));
    // Exactly one .stat-buttons row exists: the one inside .game-stat-bar.
    expect(document.querySelectorAll(".stat-buttons")).toHaveLength(1);
    expect(document.querySelector(".game-stat-bar .stat-buttons")).toBeInTheDocument();
  });

  it("under 'classic', .game-stat-bar never renders", () => {
    mockUseUIVersion.mockReturnValue({ version: "classic", setVersion: vi.fn() });
    renderWithRouter(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} initialTab="field" />
    );
    expect(document.querySelector(".game-stat-bar")).not.toBeInTheDocument();
  });

  it("under 'classic', <ShotOutcomeEntry> (the unsplit trigger+modal component) only mounts in the Notes tab's Game Log section", async () => {
    // ShotOutcomeEntry is mocked wholesale in this file (to a <div
    // data-testid="shot-outcome-entry" />), same as every other test in
    // this file -- so presence is asserted via that testid, matching the
    // rest of the file's convention, not via real .stat-buttons markup.
    const user = userEvent.setup();
    mockUseUIVersion.mockReturnValue({ version: "classic", setVersion: vi.fn() });
    renderWithRouter(
      <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} initialTab="field" />
    );
    expect(screen.queryByTestId("shot-outcome-entry")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Notes" }));
    expect(screen.queryByTestId("shot-outcome-entry")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Game Log" }));
    expect(screen.getByTestId("shot-outcome-entry")).toBeInTheDocument();
  });

  it(
    "[architect, Major (M1)] under 'new', the shot-outcome .modal-overlay is never a DOM descendant of .game-stat-bar",
    async () => {
      const user = userEvent.setup();
      mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
      renderWithRouter(
        <GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} initialTab="field" />
      );
      await user.click(screen.getByText(/Log Shot – Us/));
      const modalOverlay = document.querySelector(".modal-overlay");
      expect(modalOverlay).toBeInTheDocument();
      expect(modalOverlay?.closest(".game-stat-bar")).toBeNull();
    }
  );
});

describe("GameManagement – red card send-off enforcement", () => {
  const redCard = (overrides: Record<string, unknown> = {}) => ({
    id: "note-red", gameId: "game-1", noteType: "red-card", playerId: "p9", positionId: "pos1",
    gameSeconds: 600, half: 1, rescindedAt: null, ...overrides,
  });
  const defenderPositions = [
    { id: "pos1", positionName: "Center Back", abbreviation: "CB", role: "DEFENDER" },
    { id: "pos2", positionName: "Striker", abbreviation: "ST", role: "FORWARD" },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockCaptures.onApplyHalftimeSubs = undefined;
    mockCaptures.onQueueSubstitution = undefined;
    mockCaptures.latestSubstitutionQueue = undefined;
    mockCaptures.playerNotesPanelProps = undefined;
    mockUseTeamData.mockReturnValue({ players: [], positions: defenderPositions });
  });

  const withNotes = (gameNotes: unknown[], extra: Record<string, unknown> = {}) =>
    mockUseGameSubscriptions.mockReturnValue({
      ...defaultSubscription,
      gameState: mockGame,
      lineup: makeLineup("p1", "pos2"),
      gameNotes,
      ...extra,
    });

  it("skips planned halftime subs into a locked position", async () => {
    withNotes([redCard()]);
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    await mockCaptures.onApplyHalftimeSubs!([{ playerOutId: "p1", playerInId: "p2", positionId: "pos1" }]);
    expect(mockLineupCreate).not.toHaveBeenCalled();
    const { showWarning } = await import("../../utils/toast");
    expect(showWarning).toHaveBeenCalledWith(expect.stringContaining("sent-off player or a position locked"));
  });

  it("skips planned halftime subs that bring a sent-off player back on, but still applies the rest", async () => {
    withNotes([redCard({ playerId: "p2", positionId: "pos1" })]);
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    await mockCaptures.onApplyHalftimeSubs!([
      { playerOutId: "p1", playerInId: "p2", positionId: "pos2" },
    ]);
    expect(mockLineupCreate).not.toHaveBeenCalled();

    await mockCaptures.onApplyHalftimeSubs!([
      { playerOutId: "p1", playerInId: "p3", positionId: "pos2" },
    ]);
    expect(mockLineupCreate).toHaveBeenCalledWith(expect.objectContaining({ playerId: "p3", positionId: "pos2" }));
  });

  it("does not lock a position whose send-off was rescinded", async () => {
    withNotes([redCard({ rescindedAt: "2026-10-26T00:00:00Z" })]);
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    await mockCaptures.onApplyHalftimeSubs!([{ playerOutId: "p1", playerInId: "p2", positionId: "pos1" }]);
    expect(mockLineupCreate).toHaveBeenCalled();
  });

  it("refuses to queue a sent-off player or a locked position", async () => {
    withNotes([redCard()]);
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    const { showWarning } = await import("../../utils/toast");

    act(() => {
      mockCaptures.onQueueSubstitution!("p9", "pos2");
      mockCaptures.onQueueSubstitution!("p3", "pos1");
    });
    expect(showWarning).toHaveBeenCalledWith("This player was sent off and cannot return to the game");
    expect(showWarning).toHaveBeenCalledWith("That position is locked after a red card");
    expect(mockCaptures.latestSubstitutionQueue).toHaveLength(0);
  });

  it("drops an already-queued sub once its player is sent off or its position locks", () => {
    withNotes([redCard()], {
      queuedSubstitutions: [
        { id: "q1", playerId: "p9", positionId: "pos2" },
        { id: "q2", playerId: "p3", positionId: "pos1" },
        { id: "q3", playerId: "p4", positionId: "pos2" },
      ],
    });
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    expect(mockCaptures.latestSubstitutionQueue?.map((q) => q.playerId)).toEqual(["p4"]);
  });

  it("applies a send-off recorded on this device before its note has synced (offline)", () => {
    withNotes([]);
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);

    act(() => {
      (mockCaptures.playerNotesPanelProps as any).onSendOffRecorded({ playerId: "p5", positionId: "pos1" });
    });

    expect([...(mockCaptures.playerNotesPanelProps as any).sentOffPlayerIds]).toEqual(["p5"]);
    act(() => {
      mockCaptures.onQueueSubstitution!("p3", "pos1");
    });
    expect(mockCaptures.latestSubstitutionQueue).toHaveLength(0);
  });

  it("gives the notes panel the live lineup, play time and positions it needs to take a player off the field", () => {
    withNotes([]);
    renderWithRouter(<GameManagement game={mockGame} team={mockTeam} onBack={vi.fn()} />);
    const props = mockCaptures.playerNotesPanelProps as any;
    expect(props.lineup).toHaveLength(1);
    expect(props.positions).toEqual(defenderPositions);
    expect(Array.isArray(props.playTimeRecords)).toBe(true);
  });

  it("recalculates rotations a player down: sent-off player excluded, smaller field, invalid subs dropped", async () => {
    const { calculateFairRotations: mockedCalc } = await import("../../services/rotationPlannerService");
    const mockedFn = vi.mocked(mockedCalc);
    mockedFn.mockReturnValue({
      rotations: [{
        substitutions: [
          { playerOutId: "p1", playerInId: "p3", positionId: "pos1" },
          { playerOutId: "p1", playerInId: "p3", positionId: "pos2" },
        ],
      }],
      warnings: [],
    });
    mockUseTeamData.mockReturnValue({
      players: [
        { id: "p1", playerNumber: 1, firstName: "Al", lastName: "A", isActive: true },
        { id: "p2", playerNumber: 2, firstName: "Bo", lastName: "B", isActive: true },
        { id: "p3", playerNumber: 3, firstName: "Cy", lastName: "C", isActive: true },
      ],
      positions: defenderPositions,
    });
    withNotes([redCard({ playerId: "p2", positionId: "pos1" })], {
      gameState: { ...mockGame, status: "in-progress" },
      gamePlan: { id: "gp-1", rotationIntervalMinutes: 10, startingLineup: "[]" } as never,
      plannedRotations: [
        { id: "rot-1", rotationNumber: 1, gameMinute: 40, half: 2, plannedSubstitutions: "[]" } as never,
      ],
    });
    renderWithRouter(<GameManagement game={{ ...mockGame, status: "in-progress" }} team={mockTeam} onBack={vi.fn()} />);

    await act(async () => {
      await mockCaptures.rotationWidgetProps?.onRecalculateRotations?.();
    });

    await waitFor(() => expect(mockedFn).toHaveBeenCalledTimes(1));
    const args = mockedFn.mock.calls[0];
    expect((args[0] as Array<{ playerId: string }>).map((r) => r.playerId)).not.toContain("p2");
    expect(args[4]).toBe(((mockTeam as { maxPlayersOnField?: number }).maxPlayersOnField || defenderPositions.length) - 1);

    await waitFor(() => expect(mockPlannedRotationUpdate).toHaveBeenCalled());
    const subUpdate = mockPlannedRotationUpdate.mock.calls
      .map(([payload]: [Record<string, unknown>]) => payload)
      .find((c) => "plannedSubstitutions" in c);
    expect(JSON.parse(subUpdate!.plannedSubstitutions as string)).toEqual([
      { playerOutId: "p1", playerInId: "p3", positionId: "pos2" },
    ]);
  });

  describe("starting the second half a player down", () => {
    const halftimeGame = { ...mockGame, status: "halftime" };
    const startSecondHalf = async (extra: Record<string, unknown> = {}) => {
      const user = userEvent.setup();
      withNotes([redCard()], { gameState: halftimeGame, ...extra });
      renderWithRouter(
        <GameManagement game={halftimeGame} team={{ ...mockTeam, maxPlayersOnField: 2 }} onBack={vi.fn()} />,
      );
      await user.click(screen.getByRole("button", { name: /start second half/i }));
    };

    it("starts with one starter fewer than a full field", async () => {
      await startSecondHalf();
      await waitFor(() => expect(mockPlayTimeCreate).toHaveBeenCalledTimes(1));
      expect(mockPlayTimeCreate).toHaveBeenCalledWith(expect.objectContaining({ playerId: "p1" }));
    });

    it("opens no play time for a sent-off player whose lineup row was never removed", async () => {
      await startSecondHalf({
        lineup: [...makeLineup("p1", "pos2"), { ...makeLineup("p9", "pos1")[0], id: "stale-row" }],
      });
      await waitFor(() => expect(mockPlayTimeCreate).toHaveBeenCalledTimes(1));
      expect(mockPlayTimeCreate).not.toHaveBeenCalledWith(expect.objectContaining({ playerId: "p9" }));
    });

    it("does not flag the locked position or a short count in the halftime summary", () => {
      mockUseUIVersion.mockReturnValue({ version: "new", setVersion: vi.fn() });
      withNotes([redCard()], { gameState: halftimeGame });
      renderWithRouter(
        <GameManagement game={halftimeGame} team={{ ...mockTeam, maxPlayersOnField: 2 }} onBack={vi.fn()} />,
      );
      expect(document.querySelector(".halftime-lineup-summary")).toHaveTextContent("All positions filled");
    });
  });

  describe("goalkeeper sent off: the team stays a player down", () => {
    const gkPositions = [
      { id: "gk", positionName: "Goalkeeper", abbreviation: "GK", role: "GOALKEEPER" },
      { id: "pos2", positionName: "Striker", abbreviation: "ST", role: "FORWARD" },
    ];

    const renderWithGoalkeeperCard = async (maxPlayersOnField: number) => {
      mockUseTeamData.mockReturnValue({ players: [], positions: gkPositions });
      withNotes([redCard({ playerId: "keeper", positionId: "gk" })]);
      renderWithRouter(
        <GameManagement game={mockGame} team={{ ...mockTeam, maxPlayersOnField }} onBack={vi.fn()} />,
      );
      const { LineupPanel } = await import("./LineupPanel");
      const props = vi.mocked(LineupPanel).mock.calls.at(-1)![0] as unknown as {
        onSubstitute: (position: unknown) => void;
      };
      await act(async () => {
        props.onSubstitute(gkPositions[0]);
      });
    };

    it("asks before filling an empty slot that would put the field back to full strength", async () => {
      // 2-player field, keeper sent off, one starter left: only 1 may be on the field.
      await renderWithGoalkeeperCard(2);
      expect(mockConfirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Field is full" }));
    });

    it("does not ask while the field has room for the covering player", async () => {
      await renderWithGoalkeeperCard(3);
      expect(mockConfirm).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Field is full" }));
    });
  });
});
