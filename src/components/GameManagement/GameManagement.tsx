import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getCurrentUser } from "aws-amplify/auth";
import { generateClient } from "aws-amplify/data";
import type { Schema } from "../../../amplify/data/resource";
import { trackEvent, AnalyticsEvents } from "../../utils/analytics";
import { showError, showSuccess, showWarning } from "../../utils/toast";
import { handleApiError } from "../../utils/errorHandler";
import { isoToDatetimeLocal } from "../../utils/gameTimeUtils";
import { useConfirm } from "../ConfirmModal";
import { closeActivePlayTimeRecords } from "../../services/substitutionService";
import { isMissingRecordError } from "../../services/amplifyMutationResult";
import { cleanupDuplicateAssignmentsForPosition } from "../../services/lineupCleanupService";
import {
  filterPlannedSubstitutions,
  filterRotationsForSendOffs,
  exceedsPlayersDownCap,
  getLockedPositionIds,
  getPlayersDownCount,
  getSendOffSummaries,
  getSentOffPlayerIds,
  withPendingSendOffs,
  type PendingSendOff,
} from "../../utils/sendOffCalculations";
import { planHalftimeLineupChanges } from "../../utils/halftimeSubstitutionUtils";
import { deleteGameCascade } from "../../services/cascadeDeleteService";
import { calculateFairRotations, copyGamePlan, type PlannedSubstitution } from "../../services/rotationPlannerService";
import {
  calculatePlayerPlayTime,
  getLearnedPositions,
  normalizeCompletedGamesRecords,
} from "../../utils/playTimeCalculations";
import { useTeamPlayTimeHistory } from "../../hooks/useTeamPlayTimeHistory";
import { buildDeterministicStartPlayTimeRecordId } from "../../utils/playTimeRecordId";
import { getMissingRolePositions } from "../../utils/formationUtils";
import { computeScoreFromGoals } from "../../utils/gameCalculations";
import {
  computeRotationDiff,
  filterScopedDeletes,
  type RotationDiffOperation,
} from "../../utils/rotationDiffUtils";
import { useTeamData } from "../../hooks/useTeamData";
import { useOfflineMutations } from "../../hooks/useOfflineMutations";
import { useTeamCoachProfiles } from "../../hooks/useTeamCoachProfiles";
import { useGameSubscriptions } from "./hooks/useGameSubscriptions";
import { useGameTimer } from "./hooks/useGameTimer";
import { computePlannerRemoteFingerprint } from "./hooks/useGamePlanner";
import { listAll } from "../../utils/listAll";
import { useLineupTemplates } from "./hooks/useLineupTemplates";
import { assertMutationResult } from "../../services/amplifyMutationResult";
import {
  mergeHalftimeLineup,
  parseHalftimeLineup,
  serializeHalftimeLineup,
} from "../../utils/halftimeProjectionUtils";
import { computeLineupAtRotation } from "../../utils/gamePlannerUtils";
import { CommandBand } from "./CommandBand";
import { TabNav, type GameTab } from "./TabNav";
import { BenchTab } from "./BenchTab";
import { GameTimer } from "./GameTimer";
import { GoalTracker } from "./GoalTracker";
import { ShotSaveTracker } from "./ShotSaveTracker";
import { ShotOutcomeEntry } from "./ShotOutcomeEntry";
import { useShotOutcomeFlow } from "./useShotOutcomeFlow";
import { ShotOutcomeTriggerButtons } from "./ShotOutcomeTriggerButtons";
import { ShotOutcomeModal } from "./ShotOutcomeModal";
import { useGameChrome } from "../../contexts/GameChromeContext";
import { StatsSubViewTabs, type StatSubView } from "./StatsSubViewTabs";
import { SegmentedTabs, type SegmentedTabItem } from "./SegmentedTabs";
import { PlayerNotesPanel, type OpenLiveNoteIntent } from "./PlayerNotesPanel";
import { PreGameNotesPanel } from "./PreGameNotesPanel";
import { CreateEditNoteModal } from "./CreateEditNoteModal";
import { RotationWidget } from "./RotationWidget";
import { SubstitutionPanel } from "./SubstitutionPanel";
import { LineupPanel } from "./LineupPanel";
import { resolveSecondHalfStarters } from "./halftimeStarters";
import { HalftimeLineupSummary } from "./HalftimeLineupSummary";
import { PlanTab, type GenerateRotationsOptions } from "./PlanTab";
import type { PlannedRotationsUpdateInput, PlannerMutationResult } from "./PlanTab";
import { CompletedPlayTimeSummary } from "./CompletedPlayTimeSummary";
import { EmailSummaryButton } from "./EmailSummaryButton";
import { CompletedGameTimeline } from "./CompletedGameTimeline";
import { CompletedGameStats } from "./CompletedGameStats";
import { OfflineBanner } from "../OfflineBanner";
import { ArchivedTeamBanner } from "../shared/ArchivedTeamBanner";
import { useUIVersion } from "../../contexts/UIVersionContext";
import type { Game, Team, FormationPosition, LineupAssignment, PlannedRotation, SubQueue } from "./types";
import { AvailabilityProvider } from "../../contexts/AvailabilityContext";
import { useHelpFab } from "../../contexts/HelpFabContext";
import type { HelpScreenKey } from "../../help";
import { buildFlatDebugSnapshot } from "../../utils/debugUtils";
import { isSubEffectivelyExecuted } from "../../utils/rotationConflictUtils";
import type { GameManagementDebugContext } from "../../types/debug";
import { useWakeLock } from "../../hooks/useWakeLock";
import { useGameNotification } from "../../hooks/useGameNotification";
import { formatJerseyPrefix } from "../../utils/playerUtils";
import { createPlayerOnRoster, parseOptionalPlayerNumbers, RosterValidationError } from "../../services/rosterService";
import { AddGuestPlayerModal } from "./AddGuestPlayerModal";
import type { GuestPlayerFieldValues } from "../guestPlayerFieldValues";

// Used only for planning operations (PlannedRotation.update) — not live-game mutations.
const client = generateClient<Schema>();

type PreviousGameSummary = { id: string; opponent: string; gameDate: string | null };

interface GameManagementProps {
  game: Game;
  team: Team;
  onBack: () => void;
  initialTab?: GameTab;
}

type LineupViewMode = "list" | "shape";

function getLineupViewStorageKey(userId: string, gameId: string): string {
  return `lineup-view-mode:${userId}:${gameId}`;
}

class StarterCountError extends Error {
  readonly userMessage: string;

  constructor(handler: 'handleStartGame' | 'handleStartSecondHalf', expected: number, chosen: number) {
    super(
      `[${handler}] starter count below expected before play-time record creation (expected=${expected}, chosen=${chosen})`
    );
    this.name = 'StarterCountError';
    this.userMessage = handler === 'handleStartSecondHalf'
      ? `Assign ${expected} starters before starting the second half. Currently assigned: ${chosen}.`
      : `Assign ${expected} starters before starting the game. Currently assigned: ${chosen}.`;
  }
}

function isStarterCountError(error: unknown): error is StarterCountError {
  return error instanceof StarterCountError;
}

type StarterSelection = {
  playerId: string;
  positionId: string;
};

function parsePersistedStarterLineup(
  lineupRaw: string | null | undefined,
  getPlayerAvailability: (playerId: string) => string | null | undefined,
): StarterSelection[] {
  if (!lineupRaw) {
    return [];
  }

  try {
    const parsed = JSON.parse(lineupRaw) as Array<{ playerId?: string | null; positionId?: string | null }>;
    return parsed.filter(
      (entry): entry is { playerId: string; positionId: string } =>
        typeof entry.playerId === 'string'
        && entry.playerId.length > 0
        && typeof entry.positionId === 'string'
        && entry.positionId.length > 0
        && ['available', 'late-arrival'].includes(getPlayerAvailability(entry.playerId) ?? 'available')
    );
  } catch {
    return [];
  }
}

/**
 * Build a stable fingerprint of goals for deduplication.
 * Sort by id and hash to detect changes.
 */
function buildGoalsFingerprint(goals: Array<{ id: string }>): string {
  const sorted = [...goals].sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(sorted.map(g => g.id));
}

function orderPlannerOperationsForSaferApply(
  operations: RotationDiffOperation[]
): RotationDiffOperation[] {
  const order = { update: 0, create: 1, delete: 2 } as const;
  return [...operations].sort((a, b) => {
    const byAction = order[a.action] - order[b.action];
    if (byAction !== 0) return byAction;
    return a.key.localeCompare(b.key);
  });
}

/**
 * Phase A of the rotation schedule pipeline.
 * Builds the expected rotation timeline, reconciles it against existing rows
 * (deleting duplicates/obsolete rows, updating schedule fields), creates any
 * missing rows with empty substitutions, and returns the full sorted list of
 * normalized PlannedRotation records.
 *
 * Does NOT call calculateFairRotations — substitution content is left empty.
 */
async function normalizeAndCreateRotationSchedule({
  gamePlan,
  plannedRotations,
  halfLengthMinutes,
  rotationIntervalMinutes,
  userId,
  team,
}: {
  gamePlan: import("./types").GamePlan;
  plannedRotations: import("./types").PlannedRotation[];
  halfLengthMinutes: number;
  rotationIntervalMinutes: number;
  userId: string | undefined;
  team: import("./types").Team;
}): Promise<import("./types").PlannedRotation[]> {
  const rotationsPerHalf = Math.max(0, Math.floor(halfLengthMinutes / rotationIntervalMinutes) - 1);

  const expectedRotations: Array<{ rotationNumber: number; gameMinute: number; half: 1 | 2 }> = [];
  for (let index = 1; index <= rotationsPerHalf; index += 1) {
    expectedRotations.push({
      rotationNumber: index,
      gameMinute: index * rotationIntervalMinutes,
      half: 1,
    });
  }
  expectedRotations.push({
    rotationNumber: rotationsPerHalf + 1,
    gameMinute: halfLengthMinutes,
    half: 2,
  });
  for (let index = 1; index <= rotationsPerHalf; index += 1) {
    expectedRotations.push({
      rotationNumber: rotationsPerHalf + 1 + index,
      gameMinute: halfLengthMinutes + index * rotationIntervalMinutes,
      half: 2,
    });
  }

  const getExpectedKey = (rotation: { half?: number | null; gameMinute?: number | null }) => {
    return `${rotation.half ?? 0}:${rotation.gameMinute ?? 0}`;
  };

  const expectedByKey = new Map(
    expectedRotations.map(spec => [getExpectedKey(spec), spec])
  );
  const existingByKey = new Map<string, import("./types").PlannedRotation[]>();
  for (const rotation of plannedRotations) {
    const key = getExpectedKey(rotation);
    const bucket = existingByKey.get(key);
    if (bucket) {
      bucket.push(rotation);
    } else {
      existingByKey.set(key, [rotation]);
    }
  }

  const rowsToDelete: import("./types").PlannedRotation[] = [];
  const rowsToUpdateSchedule: Array<{ id: string; rotationNumber: number; gameMinute: number; half: 1 | 2 }> = [];
  const normalizedExistingRows: import("./types").PlannedRotation[] = [];

  for (const spec of expectedRotations) {
    const key = getExpectedKey(spec);
    const candidates = existingByKey.get(key) ?? [];
    if (candidates.length === 0) {
      continue;
    }

    const preferredMatch = candidates.find(candidate => candidate.rotationNumber === spec.rotationNumber);
    const deterministicSorted = [...candidates].sort((a, b) => (a.id ?? '').localeCompare(b.id ?? ''));
    const rowToKeep = preferredMatch ?? deterministicSorted[0];

    normalizedExistingRows.push({
      ...rowToKeep,
      rotationNumber: spec.rotationNumber,
      gameMinute: spec.gameMinute,
      half: spec.half,
    });

    if (
      rowToKeep.rotationNumber !== spec.rotationNumber
      || rowToKeep.gameMinute !== spec.gameMinute
      || rowToKeep.half !== spec.half
    ) {
      rowsToUpdateSchedule.push({
        id: rowToKeep.id,
        rotationNumber: spec.rotationNumber,
        gameMinute: spec.gameMinute,
        half: spec.half,
      });
    }

    for (const candidate of candidates) {
      if (candidate.id !== rowToKeep.id) {
        rowsToDelete.push(candidate);
      }
    }
  }

  for (const rotation of plannedRotations) {
    const key = getExpectedKey(rotation);
    if (!expectedByKey.has(key)) {
      rowsToDelete.push(rotation);
    }
  }

  const rowsToDeleteById = new Map<string, import("./types").PlannedRotation>();
  for (const rotation of rowsToDelete) {
    rowsToDeleteById.set(rotation.id, rotation);
  }

  if (rowsToDeleteById.size > 0) {
    await Promise.all(
      Array.from(rowsToDeleteById.values()).map(rotation => client.models.PlannedRotation.delete({ id: rotation.id }))
    );
  }

  if (rowsToUpdateSchedule.length > 0) {
    await Promise.all(
      rowsToUpdateSchedule.map(update => client.models.PlannedRotation.update(update))
    );
  }

  const keptKeys = new Set(normalizedExistingRows.map(rotation => getExpectedKey(rotation)));
  const missingRotations = expectedRotations.filter(spec => !keptKeys.has(getExpectedKey(spec)));

  const allPlannedRotations = [...normalizedExistingRows];
  if (missingRotations.length > 0) {
    let coachId = userId || team.coaches?.[0];
    if (!coachId) {
      const currentUser = await getCurrentUser();
      coachId = currentUser.userId;
    }
    const createdRotations = await Promise.all(
      missingRotations.map(async spec => {
        const response = await client.models.PlannedRotation.create({
          gamePlanId: gamePlan.id,
          rotationNumber: spec.rotationNumber,
          gameMinute: spec.gameMinute,
          half: spec.half,
          plannedSubstitutions: '[]',
          // A5: union with the team's existing coaches, not just this one
          // coach's id — a single-id array locks a co-coach out (CLAUDE.md).
          coaches: Array.from(new Set([...(team.coaches || []), coachId])),
        });
        if (!response.data) {
          throw new Error('Failed to create missing planned rotation record');
        }
        return response.data as import("./types").PlannedRotation;
      })
    );
    allPlannedRotations.push(...createdRotations.map(rotation => ({
      ...rotation,
      plannedSubstitutions: rotation.plannedSubstitutions ?? '[]',
    })));
  }
  allPlannedRotations.sort((a, b) => {
    const rotationDiff = (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0);
    if (rotationDiff !== 0) return rotationDiff;
    const minuteDiff = (a.gameMinute ?? 0) - (b.gameMinute ?? 0);
    if (minuteDiff !== 0) return minuteDiff;
    return (a.half ?? 0) - (b.half ?? 0);
  });

  return allPlannedRotations;
}

// How long a synced halftime lineup write may go unechoed by the subscription
// before its optimistic overlay entry is dropped.
const HALFTIME_OVERLAY_ECHO_GRACE_MS = 10_000;

// Sub-views inside the merged Notes tab (former standalone Goals tab folded
// in — logging now happens via the pinned bottom stat bar under 'new', so
// this is a review/edit list, one tap away from Player Notes).
const NOTES_SECTION_VIEWS: Array<SegmentedTabItem<"notes" | "gamelog">> = [
  { key: "notes", label: "Notes" },
  { key: "gamelog", label: "Game Log" },
];

export function GameManagement({ game, team, onBack, initialTab }: GameManagementProps) {
  const confirm = useConfirm();
  const { version: uiVersion } = useUIVersion();
  const { setHideChrome } = useGameChrome();
  // Load team roster and formation positions with real-time updates
  const { players, positions } = useTeamData(team.id, team.formationId);
  const missingRolePositions = useMemo(() => getMissingRolePositions(positions), [positions]);

  // Learned Player Positions: season-derived position fallback, computed
  // purely from existing PlayTimeRecord history, used only when a player
  // has no hand-set preferredPositions. See playTimeCalculations.ts's
  // getLearnedPositions/getEffectivePreferredPositions doc comments for the
  // full contract. One-shot fetch of this team's completed games via the
  // listGamesByTeamId GSI (not a Game.list({filter}) full scan), keyed on
  // team.id only -- never refetched on a per-second timer tick.
  const [teamGamesForHistory, setTeamGamesForHistory] = useState<
    Array<Pick<Game, 'id' | 'gameDate' | 'elapsedSeconds' | 'status'>>
  >([]);
  useEffect(() => {
    let cancelled = false;

    async function loadTeamGamesForHistory() {
      try {
        const items: Array<Pick<Game, 'id' | 'gameDate' | 'elapsedSeconds' | 'status'>> = [];
        let nextToken: string | null | undefined;
        do {
          const page: { data?: Array<Pick<Game, 'id' | 'gameDate' | 'elapsedSeconds' | 'status'>>; nextToken?: string | null } =
            await client.models.Game.listGamesByTeamId({
              teamId: team.id,
              ...(nextToken ? { nextToken } : {}),
            });
          if (page.data) items.push(...page.data);
          nextToken = page.nextToken;
        } while (nextToken);
        if (!cancelled) setTeamGamesForHistory(items);
      } catch (error) {
        // Degradation contract (E3): learned-position data is a nice-to-have
        // hint, never a blocking requirement. Swallow and leave empty --
        // every downstream consumer already treats an empty/absent
        // learnedPositionIds as "no hint", same as cold start. Still log so
        // a real failure (e.g. missing coaches[] authorization) is visible
        // in dev tools instead of looking identical to "no history yet."
        console.error('Failed to load team games for learned-position history:', error);
        if (!cancelled) setTeamGamesForHistory([]);
      }
    }

    void loadTeamGamesForHistory();
    return () => {
      cancelled = true;
    };
  }, [team.id]);

  // Completed games only, excluding the game currently being managed --
  // stable across renders that don't actually change teamGamesForHistory or
  // game.id (Risk 1/E8: must NOT recompute on every per-second game-clock
  // tick or useGameSubscriptions emission).
  const completedGamesForHistory = useMemo(
    () =>
      teamGamesForHistory
        .filter((g) => g.status === 'completed' && g.id !== game.id)
        .map((g) => ({ id: g.id, gameDate: g.gameDate ?? null, elapsedSeconds: g.elapsedSeconds ?? 0 })),
    [teamGamesForHistory, game.id],
  );
  const completedGameIdsForHistory = useMemo(
    () => completedGamesForHistory.map((g) => g.id),
    [completedGamesForHistory],
  );

  const { playTimeRecords: historyPlayTimeRecords } = useTeamPlayTimeHistory(completedGameIdsForHistory);

  const completedGameEndSecondsMap = useMemo(() => {
    const map = new Map<string, number>();
    completedGamesForHistory.forEach((g) => map.set(g.id, g.elapsedSeconds));
    return map;
  }, [completedGamesForHistory]);

  const normalizedHistoryRecords = useMemo(
    () => normalizeCompletedGamesRecords(historyPlayTimeRecords, completedGameEndSecondsMap),
    [historyPlayTimeRecords, completedGameEndSecondsMap],
  );

  // Must be the team's CURRENT, live FormationPosition set (Risk 2) --
  // derived from the already-memoized `positions` prop, not a cached/stale
  // snapshot, so a formation change cold-starts learned positions correctly.
  const formationPositionIds = useMemo(() => new Set(positions.map((p) => p.id)), [positions]);

  const learnedPositionsByPlayer = useMemo(
    () => getLearnedPositions(normalizedHistoryRecords, completedGamesForHistory, formationPositionIds),
    [normalizedHistoryRecords, completedGamesForHistory, formationPositionIds],
  );

  // Computed once here and threaded to every descendant via this object --
  // never as a separately-threaded `learnedPositionsByPlayer` prop.
  const effectivePlayers = useMemo(
    () =>
      players.map((p) => ({
        ...p,
        learnedPositionIds: learnedPositionsByPlayer.get(p.id)?.map((s) => s.positionId),
      })),
    [players, learnedPositionsByPlayer],
  );
  const { profileMap, refetch: refetchCoachProfiles } = useTeamCoachProfiles({
    teamId: team.id,
    onFocusRefetch: true,
  });


  const [currentTime, setCurrentTime] = useState(game.elapsedSeconds || 0);
  const [isRunning, setIsRunning] = useState(false);
  const [substitutionRequest, setSubstitutionRequest] = useState<FormationPosition | null>(null);
  const [userId, setUserId] = useState<string>('');

  // Mobile tab navigation (in-progress state only)
  const [activeTab, setActiveTab] = useState<GameTab>(initialTab ?? "field");
  // Active sub-view (Goals/Shots/Saves) inside the Notes tab's Game Log
  // section / completed-layout section — lives here (not per-render-site
  // local state) so it stays in sync across the three GoalTracker/
  // ShotSaveTracker mount sites.
  const [statSubView, setStatSubView] = useState<StatSubView>("goals");
  // Which half of the merged Notes tab is showing: player/pregame notes, or
  // the read-only Goals/Shots/Saves review list (the former Goals tab).
  // Only meaningful for scheduled/in-progress — the completed layout shows
  // both sections stacked on one page, untabbed.
  const [notesSectionView, setNotesSectionView] = useState<"notes" | "gamelog">("notes");
  const [lineupViewMode, setLineupViewMode] = useState<LineupViewMode>("list");
  // Controlled state for rotation modal (opened from CommandBand)
  const [rotationModalOpen, setRotationModalOpen] = useState(false);
  const [injuryModalOpen, setInjuryModalOpen] = useState(false);
  const [isInjuryMutationPending, setIsInjuryMutationPending] = useState(false);
  const [isPreGameNoteModalOpen, setIsPreGameNoteModalOpen] = useState(false);
  const [preGameNoteMode, setPreGameNoteMode] = useState<'create' | 'edit'>('create');
  const [preGameNoteDraft, setPreGameNoteDraft] = useState<{ id?: string; notes?: string | null; playerId?: string | null } | null>(null);
  const [notesRefreshKey, setNotesRefreshKey] = useState(0);
  const [liveNoteModalState, setLiveNoteModalState] = useState<{
    isOpen: boolean;
    requestId: number;
    intent: OpenLiveNoteIntent | null;
  }>({
    isOpen: false,
    requestId: 0,
    intent: null,
  });

  // Game planner integration
  const [isRecalculating, setIsRecalculating] = useState(false);

  // Copy-from-game state
  const [isCopyModalOpen, setIsCopyModalOpen] = useState(false);
  const [isAddGuestModalOpen, setIsAddGuestModalOpen] = useState(false);
  const [previousGamesWithPlans, setPreviousGamesWithPlans] = useState<PreviousGameSummary[] | null>(null);
  const [isCopyingPlan, setIsCopyingPlan] = useState(false);
  const lineupTemplates = useLineupTemplates(team.id);
  const refreshLineupTemplates = lineupTemplates.refresh;

  // Optimistic overlay ids pending backend confirmation (to avoid flicker on add)
  const [optimisticAddIds, setOptimisticAddIds] = useState<Set<string>>(new Set());
  // Items removed optimistically while delete RPC is in flight (by queue record id)
  const [optimisticRemoveIds, setOptimisticRemoveIds] = useState<Set<string>>(new Set());
  // Ref to store pending optimistic-add data for queue rendering before backend confirms
  const pendingOptimisticAddsRef = useRef<Map<string, SubQueue>>(new Map());

  // Edit scheduled game state
  const [isEditingGame, setIsEditingGame] = useState(false);
  const [editGameOpponent, setEditGameOpponent] = useState('');
  const [editGameDate, setEditGameDate] = useState('');
  const [editGameIsHome, setEditGameIsHome] = useState(true);
  const [isSavingGameEdit, setIsSavingGameEdit] = useState(false);
  const editFormRef = useRef<HTMLDivElement>(null);
  const editGameButtonRef = useRef<HTMLButtonElement>(null);

  // Guards to prevent duplicate halftime/end-game handling when both the
  // auto-trigger (from useGameTimer) and a manual button click fire concurrently.
  const startGameInProgressRef = useRef(false);
  const startStatusRef = useRef<Game['status']>(game.status);
  const [isStartingGame, setIsStartingGame] = useState(false);
  const halftimeInProgressRef = useRef(false);
  const halftimeSubsInProgressRef = useRef(false);
  const endGameInProgressRef = useRef(false);
  const halftimePtrClosePendingRef = useRef(false);
  const injuryModalRef = useRef<HTMLDivElement | null>(null);
  const injuryModalHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const injuryModalReturnFocusRef = useRef<HTMLElement | null>(null);
  const liveNoteModalReturnFocusRef = useRef<HTMLElement | null>(null);

  // Completed-state reconciliation: prevent concurrent writes and detect goal changes
  const completedReconcileInFlightRef = useRef(false);
  const completedGoalsFingerprintRef = useRef<string>('');
  const completedReconcileTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Subscriptions hook - manages game observation, data subscriptions, and lineup sync
  const {
    gameState,
    setGameState,
    lineup: subscribedLineup,
    duplicateLineupPositionCount,
    playTimeRecords,
    goals,
    shots,
    saves,
    gameNotes,
    gamePlan,
    isGamePlanSynced,
    isLineupSynced,
    arePlannedRotationsLoaded,
    plannedRotations,
    playerAvailabilities,
    queuedSubstitutions,
    manuallyPausedRef,
    pendingGapCorrection,
    resolveGapCorrection,
  } = useGameSubscriptions({
    game,
    team,
    isRunning,
    setCurrentTime,
    setIsRunning,
    notesRefreshKey,
    userId,
  });

  // Phase 2 PR A — in-game chrome collapse: push one boolean up to AppLayout
  // (via GameChromeContext) so it can hide app-header/.bottom-nav while a
  // 'new'-mode coach is in-progress/halftime. useLayoutEffect (not
  // useEffect) to avoid a one-frame flash of header/nav before it hides on
  // mount of an already-in-progress game.
  useLayoutEffect(() => {
    const shouldHide = uiVersion === 'new' // UI-VERSION-CLASSIC
      && (gameState.status === 'in-progress' || gameState.status === 'halftime');
    setHideChrome(shouldHide);
  }, [uiVersion, gameState.status, setHideChrome]);

  useEffect(() => {
    // Unmount cleanup — without this, chrome would stay hidden after the
    // coach taps CommandBand's back button and lands back on Home with no
    // header/bottom-nav.
    return () => setHideChrome(false);
  }, [setHideChrome]);

  // Refs for the bottom-docked in-game chrome elements whose heights are
  // measured and written to document.documentElement as CSS custom
  // properties (--game-stat-bar-height / --chrome-bottom-reserved-height).
  // document.documentElement is the one true common ancestor of both this
  // subtree and AppLayout/HelpFab's sibling subtree — there is no JSX
  // element either file can render that is a shared ancestor, so this has
  // to be imperative (DOM API), not a React prop.
  const gameStatBarRef = useRef<HTMLDivElement | null>(null);
  const fieldActionBarRef = useRef<HTMLDivElement | null>(null);
  const halftimeStartCtaRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const root = document.documentElement;

    const measure = () => {
      const statBarHeight = gameStatBarRef.current?.offsetHeight ?? 0;
      const fieldActionBarHeight = fieldActionBarRef.current?.offsetHeight ?? 0;
      const halftimeCtaHeight = halftimeStartCtaRef.current?.offsetHeight ?? 0;

      const chromeHidden = uiVersion === 'new' // UI-VERSION-CLASSIC
        && (gameState.status === 'in-progress' || gameState.status === 'halftime');

      if (!chromeHidden) {
        root.style.removeProperty('--game-stat-bar-height');
        root.style.removeProperty('--chrome-bottom-reserved-height');
        return;
      }

      if (gameState.status === 'in-progress') {
        root.style.setProperty('--game-stat-bar-height', `${statBarHeight}px`);
        const reserved = activeTab === 'field'
          ? statBarHeight + fieldActionBarHeight
          : statBarHeight;
        root.style.setProperty('--chrome-bottom-reserved-height', `${reserved}px`);
      } else if (gameState.status === 'halftime') {
        root.style.removeProperty('--game-stat-bar-height');
        root.style.setProperty('--chrome-bottom-reserved-height', `${halftimeCtaHeight}px`);
      }
    };

    measure();

    const elements = [gameStatBarRef.current, fieldActionBarRef.current, halftimeStartCtaRef.current]
      .filter((el): el is HTMLDivElement => el !== null);
    if (elements.length === 0 || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    elements.forEach((el) => observer.observe(el));

    return () => {
      observer.disconnect();
      root.style.removeProperty('--game-stat-bar-height');
      root.style.removeProperty('--chrome-bottom-reserved-height');
    };
  }, [uiVersion, gameState.status, activeTab]);

  // Halftime lineup writes this device has made that the LineupAssignment
  // subscription hasn't echoed back yet. Offline that's until reconnect, since
  // writes are only queued. Without it the halftime screen keeps showing the
  // pre-Apply lineup, so a second Apply re-seats players already moved and
  // Start Second Half opens PlayTimeRecords for the old starters.
  const [halftimeLineupOverlay, setHalftimeLineupOverlay] = useState<{
    deletedIds: ReadonlySet<string>;
    created: readonly LineupAssignment[];
  }>({ deletedIds: new Set(), created: [] });
  const subscribedLineupRef = useRef(subscribedLineup);
  subscribedLineupRef.current = subscribedLineup;

  useEffect(() => {
    // Drop each pending write once the subscription reflects it.
    setHalftimeLineupOverlay((overlay) => {
      if (overlay.deletedIds.size === 0 && overlay.created.length === 0) return overlay;
      const subscribedIds = new Set(subscribedLineup.map((assignment) => assignment.id));
      const deletedIds = new Set(Array.from(overlay.deletedIds).filter((id) => subscribedIds.has(id)));
      const created = overlay.created.filter((assignment) => !subscribedIds.has(assignment.id));
      if (deletedIds.size === overlay.deletedIds.size && created.length === overlay.created.length) return overlay;
      return { deletedIds, created };
    });
  }, [subscribedLineup]);

  const lineup = useMemo(() => {
    if (halftimeLineupOverlay.deletedIds.size === 0 && halftimeLineupOverlay.created.length === 0) {
      return subscribedLineup;
    }
    const subscribedIds = new Set(subscribedLineup.map((assignment) => assignment.id));
    return [
      ...subscribedLineup.filter((assignment) => !halftimeLineupOverlay.deletedIds.has(assignment.id)),
      ...halftimeLineupOverlay.created.filter((assignment) => !subscribedIds.has(assignment.id)),
    ];
  }, [subscribedLineup, halftimeLineupOverlay]);

  // Lifted out of LineupPanel (was local useState there) so `handleStartSecondHalf`
  // and `HalftimeLineupSummary` can see which removals are in flight (or queued
  // offline) and agree with what LineupPanel is optimistically hiding — see
  // resolveSecondHalfStarters. Passed down to LineupPanel as a controlled prop
  // pair at all three of its mount sites via `lineupRemovalProps`.
  const [pendingRemovalIds, setPendingRemovalIds] = useState<Set<string>>(new Set());

  // Prune any id no longer present in `lineup` — once lifted, this state no
  // longer resets automatically when LineupPanel remounts across a layout
  // switch (pregame/in-progress/halftime), so a stale id could otherwise
  // linger indefinitely and mask a position that's actually empty again.
  useEffect(() => {
    setPendingRemovalIds((prev) => {
      if (prev.size === 0) return prev;
      const liveIds = new Set(
        lineup.map((assignment) => assignment.id).filter((id): id is string => !!id)
      );
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (liveIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [lineup]);

  // Use per-game half length override when set; fall back to team default.
  // gameState is live-updated via observeQuery so this recomputes reactively.
  const halfLengthSeconds = (gameState.halfLengthMinutes ?? team.halfLengthMinutes ?? 30) * 60;

  // Timer gap confirmation (Issue B / #stoppage-drift): useGameSubscriptions
  // sets pendingGapCorrection instead of silently resuming when this device's
  // timer had continuity (see constants/gameTimer.ts) and the resume gap is
  // anomalous and won't be silently handled by an auto-trigger. No persisted
  // audit trail in v1 — analytics events only (see hardening plan Issue B).
  useEffect(() => {
    if (!pendingGapCorrection) return;
    const gapMinutes = Math.round(pendingGapCorrection.gapSeconds / 60);
    void confirm({
      title: 'Was play stopped?',
      message: `The game clock advanced by about ${gapMinutes} minute${gapMinutes === 1 ? '' : 's'} while this device was disconnected. Is that correct?`,
      confirmText: "Yes, that's right",
      cancelText: 'No, let me adjust',
      variant: 'warning',
    }).then((accepted) => {
      trackEvent(
        accepted ? AnalyticsEvents.TIMER_GAP_ACCEPTED.category : AnalyticsEvents.TIMER_GAP_ADJUSTED.category,
        accepted ? AnalyticsEvents.TIMER_GAP_ACCEPTED.action : AnalyticsEvents.TIMER_GAP_ADJUSTED.action,
        String(gapMinutes)
      );
      resolveGapCorrection(accepted);
    });
    // pendingGapCorrection is a fresh object each time a new gap is proposed
    // (and null once resolved), so this effect fires exactly once per proposal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingGapCorrection]);

  // Red-card send-offs: positions that stay empty and players who cannot return this game.
  const [pendingSendOffs, setPendingSendOffs] = useState<PendingSendOff[]>([]);
  const handleSendOffRecorded = useCallback(
    (sendOff: PendingSendOff) => setPendingSendOffs((prev) => [...prev, sendOff]),
    [],
  );
  const sendOffNotes = useMemo(() => withPendingSendOffs(gameNotes, pendingSendOffs), [gameNotes, pendingSendOffs]);
  const lockedPositionIds = useMemo(() => getLockedPositionIds(sendOffNotes, positions), [sendOffNotes, positions]);
  const sentOffPlayerIds = useMemo(() => getSentOffPlayerIds(sendOffNotes), [sendOffNotes]);
  const playersDown = useMemo(() => getPlayersDownCount(sendOffNotes), [sendOffNotes]);
  const completedSendOffs = useMemo(
    () => getSendOffSummaries(gameNotes, gameState.elapsedSeconds ?? 0).map((summary) => {
      const player = players.find((p) => p.id === summary.playerId);
      return {
        ...summary,
        playerLabel: player
          ? `${player.playerNumber != null ? `#${player.playerNumber} ` : ''}${player.firstName} ${player.lastName}`
          : 'A player',
      };
    }),
    [gameNotes, gameState.elapsedSeconds, players],
  );
  // What the countdown and rotation modal show: planned subs a send-off has made impossible are dropped.
  const visibleRotations = useMemo(
    () => filterRotationsForSendOffs(plannedRotations, lockedPositionIds, sentOffPlayerIds),
    [plannedRotations, lockedPositionIds, sentOffPlayerIds],
  );
  const eligiblePlayers = useMemo(
    () => (sentOffPlayerIds.size === 0 ? effectivePlayers : effectivePlayers.filter((player) => !sentOffPlayerIds.has(player.id))),
    [effectivePlayers, sentOffPlayerIds],
  );

  // Merged substitution queue: backend records (FIFO) plus optimistic adds, minus optimistic removes
  const substitutionQueue = useMemo<SubQueue[]>(() => {
    // Start with backend records, filter optimistic removes
    const backendItems = queuedSubstitutions
      .filter(q => !optimisticRemoveIds.has(q.id))
      .map(q => ({
        id: q.id,
        playerId: q.playerId ?? '',
        positionId: q.positionId ?? '',
        createdAt: q.createdAt ?? undefined,
      }));

    // Add local optimistic items not yet confirmed from backend
    const backendIds = new Set(backendItems.map(q => q.id));
    const optimisticItems = Array.from(optimisticAddIds)
      .filter(id => !backendIds.has(id))
      .map(id => pendingOptimisticAddsRef.current.get(id))
      .filter((q): q is SubQueue => q != null);

    // A sub queued before a red card must not bring the sent-off player back on or fill the locked slot.
    return [...backendItems, ...optimisticItems].filter(
      (item) => !sentOffPlayerIds.has(item.playerId) && !lockedPositionIds.has(item.positionId),
    );
  }, [queuedSubstitutions, optimisticAddIds, optimisticRemoveIds, sentOffPlayerIds, lockedPositionIds]);

  // When backend confirms an add (item appears in subscription), clear from optimistic set
  useEffect(() => {
    if (optimisticAddIds.size === 0) return;
    const backendIds = new Set(queuedSubstitutions.map(q => q.id));
    const confirmedIds = Array.from(optimisticAddIds).filter(id => backendIds.has(id));
    if (confirmedIds.length === 0) return;
    setOptimisticAddIds(prev => {
      const next = new Set(prev);
      for (const id of confirmedIds) next.delete(id);
      return next;
    });
  }, [queuedSubstitutions, optimisticAddIds]);

  // When backend confirms a delete (item disappears from subscription), clear from removes set
  useEffect(() => {
    if (optimisticRemoveIds.size === 0) return;
    const backendIds = new Set(queuedSubstitutions.map(q => q.id));
    const confirmedRemovals = Array.from(optimisticRemoveIds).filter(id => !backendIds.has(id));
    if (confirmedRemovals.length === 0) return;
    setOptimisticRemoveIds(prev => {
      const next = new Set(prev);
      for (const id of confirmedRemovals) next.delete(id);
      return next;
    });
  }, [queuedSubstitutions, optimisticRemoveIds]);

  // Offline-aware mutation wrapper — routes writes to IndexedDB when offline,
  // drains automatically on reconnect (fixes issue #35).
  const { mutations, isOnline, pendingCount: pendingMutationCount, isSyncing } = useOfflineMutations();

  useEffect(() => {
    // Backstop for a pending write that never echoes (e.g. another coach removed
    // the row first). Deliberately NOT tied to leaving halftime: offline, Start
    // Second Half opens PlayTimeRecords for the overlaid lineup, so dropping the
    // overlay then would show the pre-halftime lineup against those records.
    // Once online with the queue drained, every write has landed and its echo
    // is due; anything still unreflected after a grace period is stale.
    if (!isOnline || pendingMutationCount > 0) return;
    if (halftimeLineupOverlay.deletedIds.size === 0 && halftimeLineupOverlay.created.length === 0) return;
    const timeout = setTimeout(() => {
      setHalftimeLineupOverlay({ deletedIds: new Set(), created: [] });
    }, HALFTIME_OVERLAY_ECHO_GRACE_MS);
    return () => clearTimeout(timeout);
  }, [isOnline, pendingMutationCount, halftimeLineupOverlay]);

  const { setHelpContext, setDebugContext } = useHelpFab();

  // Load current user ID for user-scoped localStorage keys (security fix)
  useEffect(() => {
    void (async () => {
      try {
        const user = await getCurrentUser();
        setUserId(user.userId);
      } catch (error) {
        console.error('[GameManagement] Failed to load current user:', error);
      }
    })();
  }, []);

  // View mode persistence scope is user+game and only for active lineup states.
  useEffect(() => {
    if (!userId) return;

    const supportsShape = gameState.status === "scheduled" || gameState.status === "in-progress" || gameState.status === "halftime";
    const storageKey = getLineupViewStorageKey(userId, game.id);

    if (!supportsShape) {
      localStorage.removeItem(storageKey);
      setLineupViewMode("list");
      return;
    }

    const stored = localStorage.getItem(storageKey);
    if (stored === "shape" || stored === "list") {
      setLineupViewMode(stored);
      return;
    }
    setLineupViewMode("list");
  }, [game.id, gameState.status, userId]);

  const handleLineupViewModeChange = useCallback((mode: LineupViewMode) => {
    setLineupViewMode(mode);
    if (!userId) return;
    const storageKey = getLineupViewStorageKey(userId, game.id);
    localStorage.setItem(storageKey, mode);
  }, [game.id, userId]);

  const handleResetLineupViewPreference = useCallback(() => {
    setLineupViewMode("list");
    if (!userId) return;
    const storageKey = getLineupViewStorageKey(userId, game.id);
    localStorage.removeItem(storageKey);
  }, [game.id, userId]);

  // Map game status → help key. Reactive: re-runs when game status transitions.
  // @help-content: game-scheduled, game-in-progress, game-halftime, game-completed
  useEffect(() => {
    const statusToHelpKey: Partial<Record<string, HelpScreenKey>> = {
      'scheduled':   'game-scheduled',
      'in-progress': 'game-in-progress',
      'halftime':    'game-halftime',
      'completed':   'game-completed',
    };
    // Guard against null/undefined status (Amplify fields can be null)
    const key = gameState.status ? statusToHelpKey[gameState.status] : undefined;
    if (key) setHelpContext(key);
    return () => setHelpContext(null);
  }, [gameState.status, setHelpContext]);

    // Active-state score derivation: derive score from goals in real-time
    // (for scheduled, in-progress, halftime states). Updates gameState locally
    // without writing to database. Database gets final snapshot on game completion.
    useEffect(() => {
      // Only update score in active states; completed state uses separate reconciliation
      if (gameState.status === 'completed') return;

      // Derive score from current goals
      const { ourScore, opponentScore } = computeScoreFromGoals(goals);

      // Update gameState if score has changed (triggers CommandBand re-render)
      setGameState(prev => {
        if (prev.ourScore === ourScore && prev.opponentScore === opponentScore) {
          return prev; // No change, avoid re-render
        }
        return { ...prev, ourScore, opponentScore };
      });
      }, [goals, gameState.status, setGameState]);

  // Completed-state reconciliation: auto-update score snapshot when goals change
  // (triggered by user goal mutations in completed state).
  // Uses in-flight guard, fingerprint dedup, and persistent pending marker.
  useEffect(() => {
    if (gameState.status !== 'completed') return;

    const reconcile = async () => {
      // Guard: prevent concurrent writes
      if (completedReconcileInFlightRef.current) return;

      // Compute score from current goals
      const { ourScore, opponentScore } = computeScoreFromGoals(goals);
      const currentFingerprint = buildGoalsFingerprint(goals);

      // Check if goals haven't changed since last attempt (dedup)
      if (currentFingerprint === completedGoalsFingerprintRef.current) return;

      // Check if score already matches snapshot (no reconcile needed)
      if (ourScore === gameState.ourScore && opponentScore === gameState.opponentScore) {
        // Clear pending marker if present
        const markerKey = `game-score-reconcile:${userId}:${game.id}`;
        localStorage.removeItem(markerKey);
        completedGoalsFingerprintRef.current = currentFingerprint;
        return;
      }

      // Score mismatch: initiate reconcile
      completedReconcileInFlightRef.current = true;
      try {
        await mutations.updateGame(game.id, {
          ourScore,
          opponentScore,
        });
        // Success: update state and clear marker
        setGameState(prev => ({ ...prev, ourScore, opponentScore }));
        const markerKey = `game-score-reconcile:${userId}:${game.id}`;
        localStorage.removeItem(markerKey);
        completedGoalsFingerprintRef.current = currentFingerprint;
      } catch (error) {
        // Failure: persist marker for retry on next mount
        const markerKey = `game-score-reconcile:${userId}:${game.id}`;
        localStorage.setItem(markerKey, JSON.stringify({ ourScore, opponentScore, timestamp: Date.now() }));
        console.error('[Completed reconcile] Failed to update score snapshot:', error);
      } finally {
        completedReconcileInFlightRef.current = false;
      }
    };

    // Debounce reconcile (300ms) to batch rapid goal changes
    if (completedReconcileTimeoutRef.current) {
      clearTimeout(completedReconcileTimeoutRef.current);
    }
    completedReconcileTimeoutRef.current = setTimeout(() => {
      void reconcile();
    }, 300);

    return () => {
      if (completedReconcileTimeoutRef.current) {
        clearTimeout(completedReconcileTimeoutRef.current);
      }
    };
  }, [gameState.status, goals, gameState.ourScore, gameState.opponentScore, game.id, userId, mutations, setGameState]);

  // On completed-state activation, check for pending marker and retry
  useEffect(() => {
    if (gameState.status !== 'completed') return;

    const markerKey = `game-score-reconcile:${userId}:${game.id}`;
    const markerData = localStorage.getItem(markerKey);
    if (!markerData) return;

    // Retry reconcile on next tick
    const timeoutId = setTimeout(() => {
      completedReconcileInFlightRef.current = false;
      completedGoalsFingerprintRef.current = ''; // Force retry
    }, 100);

    return () => clearTimeout(timeoutId);
  }, [gameState.status, game.id, userId]);

  const gameManagementDebugContext = useMemo((): GameManagementDebugContext => {
    const availMap: Record<string, number> = {};
    for (const a of playerAvailabilities) {
      const status = a.status ?? 'unknown';
      availMap[status] = (availMap[status] ?? 0) + 1;
    }
    const openPTR = playTimeRecords.filter(r => r.endGameSeconds == null).length;
    const closedPTR = playTimeRecords.filter(r => r.endGameSeconds != null).length;
    const starterCount = lineup.filter(l => l.isStarter).length;
    // planConflictCount: computed via getPlanConflicts() which is a plain function above.
    // We keep it at 0 here to avoid duplicating complex conflict logic in a useMemo.
    const planConflictCount = 0;
    const lineupDetail = lineup.length === 0
      ? '(none)'
      : lineup
          .map(l => `${l.playerId ?? '(unknown-player)'}@${l.positionId ?? '(unknown-position)'}`)
          .sort()
          .join('|');

    const sortedRotations = [...plannedRotations].sort((a, b) => {
      const halfDiff = (a.half ?? Number.MAX_SAFE_INTEGER) - (b.half ?? Number.MAX_SAFE_INTEGER);
      if (halfDiff !== 0) return halfDiff;
      const minuteDiff = (a.gameMinute ?? Number.MAX_SAFE_INTEGER) - (b.gameMinute ?? Number.MAX_SAFE_INTEGER);
      if (minuteDiff !== 0) return minuteDiff;
      return (a.rotationNumber ?? Number.MAX_SAFE_INTEGER) - (b.rotationNumber ?? Number.MAX_SAFE_INTEGER);
    });

    let allPlannedRotationDetails = '(none)';
    if (sortedRotations.length > 0) {
      allPlannedRotationDetails = sortedRotations.map(r => {
        const meta = `R${r.rotationNumber ?? '(unknown)'},min=${r.gameMinute ?? '(unknown)'},H=${r.half ?? '(unknown)'}`;
        let subsStr: string;
        try {
          const rawSubstitutions = r.plannedSubstitutions;
          const parsed = typeof rawSubstitutions === 'string'
            ? JSON.parse(rawSubstitutions || '[]')
            : rawSubstitutions;
          if (Array.isArray(parsed)) {
            const parsedSubs = (parsed as Array<Partial<PlannedSubstitution>>)
              .map(s => `${s.playerOutId ?? '(unknown-out)'}>${s.playerInId ?? '(unknown-in)'}@${s.positionId ?? '(unknown-position)'}`)
              .sort();
            subsStr = parsedSubs.length > 0 ? parsedSubs.join('|') : '(none)';
          } else {
            subsStr = '(invalid-json-shape)';
          }
        } catch {
          subsStr = '(invalid-json)';
        }
        return `${meta}:${subsStr}`;
      }).join('||');
    }

    return {
      gameIdPrefix: gameState.id?.slice(0, 8) ?? '(none)',
      status: gameState.status ?? 'unknown',
      currentHalf: gameState.currentHalf ?? 1,
      elapsedSeconds: currentTime,
      halfLengthSeconds,
      isRunning,
      activeTab,
      rosterSize: players.length,
      lineupCount: lineup.length,
      starterCount,
      duplicateLineupPositionCount,
      openPlayTimeRecordCount: openPTR,
      closedPlayTimeRecordCount: closedPTR,
      ourScore: gameState.ourScore ?? 0,
      opponentScore: gameState.opponentScore ?? 0,
      goalCount: goals.length,
      gameNoteCount: gameNotes.length,
      availabilityByStatus: availMap,
      planExists: gamePlan !== null,
      plannedRotationCount: plannedRotations.length,
      planConflictCount,
      substitutionQueueLength: substitutionQueue.length,
      lineupDetail,
      allPlannedRotationDetails,
    };
  }, [gameState, currentTime, halfLengthSeconds, isRunning, activeTab, players, lineup,
      duplicateLineupPositionCount, playTimeRecords, goals, gameNotes, playerAvailabilities,
      gamePlan, plannedRotations, substitutionQueue]);

  const gameManagementDebugSnapshot = useMemo(() => {
    const { availabilityByStatus, ...flat } = gameManagementDebugContext;
    return buildFlatDebugSnapshot('Game Management Debug Snapshot', {
      ...flat,
      availabilityByStatus,
    });
  }, [gameManagementDebugContext]);

  useEffect(() => {
    startStatusRef.current = gameState.status;
  }, [gameState.status]);

  useEffect(() => {
    setDebugContext(gameManagementDebugSnapshot);
    return () => setDebugContext(null);
  }, [gameManagementDebugSnapshot, setDebugContext]);

  useEffect(() => {
    if (isEditingGame && editFormRef.current) {
      editFormRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const firstInput = editFormRef.current.querySelector<HTMLInputElement>('input[type="text"]');
      firstInput?.focus();
    }
  }, [isEditingGame]);

  // Wake Lock: prevent screen sleep during active game
  const isGameActive = gameState.status === 'in-progress' || gameState.status === 'halftime';
  useWakeLock(isGameActive);

  // Persistent notification: show live score in notification shade
  useGameNotification({
    isActive: isGameActive,
    requestPermissionNow: isGameActive,
    teamName: team.name,
    opponent: gameState.opponent ?? '',
    ourScore: gameState.ourScore ?? 0,
    opponentScore: gameState.opponentScore ?? 0,
    currentHalf: gameState.currentHalf ?? 1,
    currentTime,
  });

  const getPlayerAvailability = (playerId: string): string => {
    const availability = playerAvailabilities.find(a => a.playerId === playerId);
    return availability?.status || 'available';
  };

  // Detect conflicts between current availability and the rotation plan
  const getPlanConflicts = () => {
    const conflicts: Array<{
      type: 'starter' | 'rotation' | 'on-field' | 'halftime';
      playerId: string;
      playerName: string;
      status: string;
      rotationNumbers: number[];
    }> = [];

    if (!gamePlan) return conflicts;

    // Check starting lineup
    if (gamePlan.startingLineup) {
      try {
        const sl = JSON.parse(gamePlan.startingLineup as string) as Array<{ playerId: string; positionId: string }>;
        for (const entry of sl) {
          const status = getPlayerAvailability(entry.playerId);
          if (status === 'absent' || status === 'injured') {
            const player = players.find(p => p.id === entry.playerId);
            conflicts.push({
              type: 'starter',
              playerId: entry.playerId,
              playerName: player ? `${formatJerseyPrefix(player.playerNumber)}${player.firstName} ${player.lastName}` : 'Unknown',
              status,
              rotationNumbers: [],
            });
          }
        }
      } catch { /* ignore parse errors */ }
    }

    // Check all planned rotations
    for (const rotation of plannedRotations) {
      try {
        const subs: PlannedSubstitution[] = JSON.parse(rotation.plannedSubstitutions as string);
        for (const sub of subs) {
          // CRITICAL: Only skip in in-progress state.
          // In scheduled state, 'lineup' contains the pre-game starting lineup, not live substitution state.
          if (gameState.status === 'in-progress' && isSubEffectivelyExecuted(sub, lineup)) continue;
          for (const pid of [sub.playerOutId, sub.playerInId]) {
            const status = getPlayerAvailability(pid);
            if (status === 'absent' || status === 'injured') {
              const player = players.find(p => p.id === pid);
              const existing = conflicts.find(c => c.playerId === pid);
              if (existing) {
                if (!existing.rotationNumbers.includes(rotation.rotationNumber)) {
                  existing.rotationNumbers.push(rotation.rotationNumber);
                }
              } else {
                conflicts.push({
                  type: 'rotation',
                  playerId: pid,
                  playerName: player ? `${formatJerseyPrefix(player.playerNumber)}${player.firstName} ${player.lastName}` : 'Unknown',
                  status,
                  rotationNumbers: [rotation.rotationNumber],
                });
              }
            }
          }
        }
      } catch { /* ignore parse errors */ }
    }

    // Check the effective halftime lineup (end of first half plus explicit overrides).
    // Only meaningful before halftime: once the second half starts the live lineup is authoritative.
    const canCheckHalftime =
      gameState.status === 'scheduled' ||
      (gameState.status === 'in-progress' && (gameState.currentHalf ?? 1) === 1);
    if (canCheckHalftime && gamePlan.startingLineup) {
      try {
        const startingEntries = JSON.parse(gamePlan.startingLineup as string) as Array<{ playerId: string; positionId: string }>;
        const startingMap = new Map(startingEntries.map(e => [e.positionId, e.playerId]));
        const firstHalfRows = plannedRotations
          .filter(r => r.half === 1)
          .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0))
          .map(r => ({
            rotationNumber: r.rotationNumber ?? 0,
            plannedSubstitutions: (r.plannedSubstitutions as string) ?? '[]',
          }));
        const endOfFirstHalf = firstHalfRows.length > 0
          ? computeLineupAtRotation(startingMap, firstHalfRows, firstHalfRows[firstHalfRows.length - 1].rotationNumber)
          : startingMap;
        const halftimeLineup = mergeHalftimeLineup(
          endOfFirstHalf,
          parseHalftimeLineup(gamePlan.halftimeLineup as string | null | undefined)
        );
        for (const playerId of halftimeLineup.values()) {
          if (!playerId || conflicts.some(c => c.playerId === playerId)) continue;
          const status = getPlayerAvailability(playerId);
          if (status === 'absent' || status === 'injured') {
            const player = players.find(p => p.id === playerId);
            conflicts.push({
              type: 'halftime',
              playerId,
              playerName: player ? `${formatJerseyPrefix(player.playerNumber)}${player.firstName} ${player.lastName}` : 'Unknown',
              status,
              rotationNumbers: [],
            });
          }
        }
      } catch { /* ignore parse errors */ }
    }

    // Check for playerIn already on the live field (in-progress only, future rotations only)
    if (gameState.status === 'in-progress') {
      const currentMinutes = Math.floor(currentTime / 60);
      for (const rotation of plannedRotations) {
        if (rotation.gameMinute <= currentMinutes) continue; // skip past rotations
        try {
          const subs: PlannedSubstitution[] = JSON.parse(rotation.plannedSubstitutions as string);
          for (const sub of subs) {
            const playerInOnField = lineup.some(l => l.isStarter && l.playerId === sub.playerInId);
            const playerOutOnField = lineup.some(l => l.isStarter && l.playerId === sub.playerOutId);
            const isTrueOnFieldConflict = playerInOnField && playerOutOnField;
            if (isTrueOnFieldConflict) {
              const player = players.find(p => p.id === sub.playerInId);
              const existing = conflicts.find(c => c.playerId === sub.playerInId && c.type === 'on-field');
              if (existing) {
                if (!existing.rotationNumbers.includes(rotation.rotationNumber)) {
                  existing.rotationNumbers.push(rotation.rotationNumber);
                }
              } else {
                conflicts.push({
                  type: 'on-field',
                  playerId: sub.playerInId,
                  playerName: player
                    ? `${formatJerseyPrefix(player.playerNumber)}${player.firstName} ${player.lastName}`
                    : 'Unknown',
                  status: 'on-field',
                  rotationNumbers: [rotation.rotationNumber],
                });
              }
            }
          }
        } catch {
          // ignore parse errors
        }
      }
    }

    return conflicts;
  };

  const handleRecalculateRotations = async (options?: GenerateRotationsOptions): Promise<boolean> => {
    // Resilient to the same race handleEnsureRotationSchedule already solves: the
    // component's `gamePlan` prop/state can lag a subscription round-trip behind a
    // GamePlan row that was just created (e.g. by the very same handler chain, or by
    // another coach's client). Fetch a fresh plan directly rather than trusting a
    // possibly-stale `gamePlan` closure value. Uses listAll (every page), not a
    // single-page `list` call — GamePlan has no gameId secondary index, so a filtered
    // scan's first page alone can miss the row (A6/m2).
    let activePlan = gamePlan;
    if (!activePlan) {
      try {
        const results = await listAll<import('./types').GamePlan>(client.models.GamePlan, {
          gameId: { eq: game.id },
        });
        activePlan = results[0] ?? null;
      } catch {
        // Fall through to the no-plan guard below.
      }
    }
    if (!activePlan) return false;

    const trigger = options?.trigger ?? 'manual';

    if (!options?.skipConfirm) {
      const confirmed = await confirm({
        title: 'Recalculate Rotations',
        message: 'This will recalculate all rotation substitutions based on current player availability and preferred positions.\n\nExisting rotation substitutions will be overwritten.',
        confirmText: 'Recalculate',
        variant: 'warning',
      });
      if (!confirmed) return false;
    }

    try {
      setIsRecalculating(true);

      // Build available roster from players who are available or late-arrival
      const availableRoster = effectivePlayers
        .filter(p => {
          if (sentOffPlayerIds.has(p.id)) return false;
          const status = getPlayerAvailability(p.id);
          return status === 'available' || status === 'late-arrival';
        })
        .map(p => ({
          id: p.id,
          playerId: p.id,
          playerNumber: p.playerNumber,
          preferredPositions: p.preferredPositions,
          learnedPositionIds: p.learnedPositionIds,
        }));

      // Lineup seed priority: plannerSnapshot → saved gamePlan.startingLineup → live starters (compatibility fallback)
      let lineupArray: { playerId: string; positionId: string }[];
      if (options?.plannerSnapshot?.startingLineup && options.plannerSnapshot.startingLineup.size > 0) {
        lineupArray = Array.from(options.plannerSnapshot.startingLineup.entries())
          .map(([positionId, playerId]) => ({ positionId, playerId }))
          .filter((entry): entry is { playerId: string; positionId: string } => {
            const status = getPlayerAvailability(entry.playerId);
            return Boolean(entry.playerId) && (status === 'available' || status === 'late-arrival');
          });
      } else {
        // Try gamePlan.startingLineup; fall through to live starters if empty or unparseable.
        // For in-progress/halftime games, skip the plan snapshot and use live starters so future
        // rotations are calculated from the actual current field state.
        let lineupFromPlan: { playerId: string; positionId: string }[] | null = null;
        if (activePlan.startingLineup && gameState.status === 'scheduled') {
          try {
            const sl = JSON.parse(activePlan.startingLineup as string) as Array<{ playerId: string; positionId: string }>;
            const filtered = sl.filter((entry): entry is { playerId: string; positionId: string } => {
              const status = getPlayerAvailability(entry.playerId);
              return Boolean(entry.playerId) && (status === 'available' || status === 'late-arrival') && entry.positionId != null;
            });
            if (filtered.length > 0) lineupFromPlan = filtered;
          } catch {
            // Ignore parse errors; fall through to live starters.
          }
        }

        if (lineupFromPlan && lineupFromPlan.length > 0) {
          lineupArray = lineupFromPlan;
        } else {
          const liveStarters = lineup.filter(l => l.isStarter);
          lineupArray = liveStarters
            .map(l => ({ playerId: l.playerId, positionId: l.positionId }))
            .filter((entry): entry is { playerId: string; positionId: string } => {
              const status = getPlayerAvailability(entry.playerId);
              return (status === 'available' || status === 'late-arrival') && entry.positionId != null;
            });
        }
      }

      // A send-off leaves the team a player down: the card holder and the locked position are out of
      // the seed lineup, and the algorithm is told the smaller field size so it doesn't refill the gap.
      lineupArray = lineupArray.filter(
        entry => !sentOffPlayerIds.has(entry.playerId) && !lockedPositionIds.has(entry.positionId),
      );
      const maxPlayersForPlan = Math.max(1, (team.maxPlayersOnField || positions.length) - playersDown);

      if (lineupArray.length === 0) {
        // U1: the mount effect's own eligibility check already requires a complete
        // lineup, so this early-return is an expected, silent no-op for 'auto-mount'
        // — nothing the coach asked for, so no toast. A dial tap ('auto-dial') is
        // something the coach explicitly asked for, and availability could have
        // changed between the tap and this call resolving, so it still warns.
        if (trigger !== 'auto-mount') {
          showWarning('No available players in the starting lineup. Adjust the lineup in the Game Planner first.');
        }
        setIsRecalculating(false);
        return false;
      }

      const halfLengthMinutes = options?.plannerSnapshot?.halfLengthMinutes ?? (gameState.halfLengthMinutes ?? team.halfLengthMinutes ?? 30);
      const rotationIntervalMinutes = options?.plannerSnapshot?.rotationIntervalMinutes ?? (activePlan.rotationIntervalMinutes || 10);
      const rotationsPerHalf = Math.max(0, Math.floor(halfLengthMinutes / rotationIntervalMinutes) - 1);

      // Phase A: normalize schedule rows and create any missing ones
      const allPlannedRotations = await normalizeAndCreateRotationSchedule({
        gamePlan: activePlan,
        plannedRotations,
        halfLengthMinutes,
        rotationIntervalMinutes,
        userId,
        team,
      });

      // Phase B: compute fair substitutions and write them to future rotations
      const goaliePos = positions.find(p => p.role === 'GOALKEEPER');
      const goaliePositionId = goaliePos?.id;

      // Compute accumulated play time per player (seconds → minutes) for fairness seeding
      const initialPlayTimeMinutes = new Map<string, number>();
      for (const player of availableRoster) {
        const accSecs = calculatePlayerPlayTime(player.playerId, playTimeRecords, currentTime);
        initialPlayTimeMinutes.set(player.playerId, accSecs / 60);
      }

      const currentMinutes = Math.floor(currentTime / 60);
      const isLiveGame = gameState.status === 'in-progress' || gameState.status === 'halftime';

      // For live games (in-progress/halftime), only pass FUTURE rotation slots to the algorithm.
      // Passing all slots (including past) creates invalid plans: the algorithm builds each
      // rotation on its simulated previous state, which drifts from the actual field after any
      // manual substitutions. Future rotations then reference players the algorithm thinks are
      // on the bench but who are actually on the field.
      // For scheduled games we generate all rotations but only write future slots (old behaviour).
      //
      // Grace window: RotationWidget shows rotations within 2 minutes of the current game time
      // (gameMinute >= currentMinutes - 2) so a slightly-past rotation stays actionable for the
      // coach. Recalculate must cover the same window — otherwise a stale rotation sitting in the
      // grace period never gets updated and keeps showing the same conflict even after recalculate.
      const RECALC_GRACE_MINUTES = 2;
      const rotationsToGenerate = isLiveGame
        ? allPlannedRotations.filter(r => r.gameMinute >= currentMinutes - RECALC_GRACE_MINUTES)
        : allPlannedRotations;

      // Compute the effective rotationsPerHalf for the subset being generated.
      // If halftime is still future, count first-half future slots (gameMinute < halfLengthMinutes).
      // If halftime already passed (all future rotations are in half 2), pass -1 so the algorithm
      // treats every generated rotation as a second-half rotation with no halftime transition.
      let effectiveRotationsPerHalf = rotationsPerHalf;
      if (isLiveGame) {
        const halfInFuture = rotationsToGenerate.some(r => r.gameMinute === halfLengthMinutes);
        effectiveRotationsPerHalf = halfInFuture
          ? rotationsToGenerate.filter(r => r.gameMinute < halfLengthMinutes).length
          : -1;
      }

      // Resolve halftime lineup from plannerSnapshot when provided.
      // This preserves explicit coach overrides (e.g. a goalie swap at halftime) so the
      // algorithm generates second-half rotations from the correct baseline instead of
      // auto-computing the halftime transition and ignoring the override.
      const halftimeLineupForAlgorithm: Array<{ playerId: string; positionId: string }> | undefined =
        options?.plannerSnapshot?.halftimeLineup && options.plannerSnapshot.halftimeLineup.size > 0
          ? Array.from(options.plannerSnapshot.halftimeLineup.entries())
              .filter(([, playerId]) => Boolean(playerId))
              .map(([positionId, playerId]) => ({ positionId, playerId }))
          : undefined;

      const { rotations: generatedRotations } = calculateFairRotations(
        availableRoster,
        lineupArray,
        rotationsToGenerate.length,
        effectiveRotationsPerHalf,
        maxPlayersForPlan,
        goaliePositionId,
        halftimeLineupForAlgorithm,
        { rotationIntervalMinutes, halfLengthMinutes, positions, playerAvailabilities, initialPlayTimeMinutes },
      );

      // Write generated substitutions to the target rotation slots.
      // For live games, rotationsToGenerate is already the grace-window set; use direct indexing.
      // For scheduled games, allPlannedRotations was passed to the algorithm so we index by
      // position in that full array, but only update future slots (strict > currentMinutes).
      const updates = (isLiveGame ? rotationsToGenerate : allPlannedRotations)
        .map((rotation, index) => ({ rotation, generatedIndex: index }))
        .filter(({ rotation }) =>
          isLiveGame
            ? rotation.gameMinute >= currentMinutes - RECALC_GRACE_MINUTES
            : rotation.gameMinute > currentMinutes
        )
        .map(({ rotation, generatedIndex }) => {
          return client.models.PlannedRotation.update({
            id: rotation.id,
            plannedSubstitutions: JSON.stringify(
              filterPlannedSubstitutions(
                generatedRotations[generatedIndex]?.substitutions || [],
                lockedPositionIds,
                sentOffPlayerIds,
              ),
            ),
          });
        });

      await Promise.all(updates);

      // U1: suppress the generic recalculate toast for BOTH auto triggers — 'auto-dial'
      // shows its own distinct, intensity-named success toast from PlanTab instead; the
      // mount effect ('auto-mount') stays fully silent. 'manual' (or omitted) is unchanged.
      if (trigger === 'manual') {
        showSuccess('Rotations recalculated based on current availability! Review each rotation to verify.');
      }
      // Still fire the analytics event in all three cases, tagging the trigger via the
      // existing optional `label` param so manual/mount/dial calls are distinguishable.
      trackEvent(
        AnalyticsEvents.ROTATION_RECALCULATED.category,
        AnalyticsEvents.ROTATION_RECALCULATED.action,
        trigger === 'manual' ? undefined : trigger,
      );
      return true;
    } catch (error) {
      handleApiError(error, 'Failed to recalculate rotations');
      return false;
    } finally {
      setIsRecalculating(false);
    }
  };

  const handleEnsureRotationSchedule = async (input: { halfLengthMinutes: number; rotationIntervalMinutes: number }) => {
    if (gameState.status !== 'scheduled') return;
    // Use existing gamePlan or fetch a fresh one to handle stale-subscription race after first save.
    let activePlan = gamePlan;
    if (!activePlan) {
      try {
        const result = await client.models.GamePlan.list({ filter: { gameId: { eq: game.id } } });
        activePlan = (result.data?.[0] ?? null) as import('./types').GamePlan | null;
      } catch {
        // Could not fetch; nothing to reconcile.
      }
    }
    if (!activePlan) return;
    try {
      await normalizeAndCreateRotationSchedule({
        gamePlan: activePlan,
        plannedRotations,
        halfLengthMinutes: input.halfLengthMinutes,
        rotationIntervalMinutes: input.rotationIntervalMinutes,
        userId,
        team,
      });
    } catch (error) {
      handleApiError(error, 'Failed to update rotation schedule');
    }
  };

  const handleOpenCopyModal = useCallback(async () => {
    if (gameState.status !== 'scheduled') return;
    setPreviousGamesWithPlans(null); // null = loading state
    setIsCopyModalOpen(true);
    void refreshLineupTemplates();
    try {
      const [gamesResult, plansResult] = await Promise.all([
        client.models.Game.list({ filter: { teamId: { eq: team.id } } }),
        client.models.GamePlan.list(),
      ]);
      // Filter plans to only those whose gameId belongs to this team's games
      const teamGameIds = new Set(gamesResult.data.map(g => g.id));
      const planGameIds = new Set(
        plansResult.data
          .filter(p => teamGameIds.has(p.gameId as string))
          .map(p => p.gameId as string)
      );
      const previous = gamesResult.data
        .filter(g => g.id !== game.id && planGameIds.has(g.id))
        .sort((a, b) => {
          const da = a.gameDate ? new Date(a.gameDate as string).getTime() : 0;
          const db = b.gameDate ? new Date(b.gameDate as string).getTime() : 0;
          return db - da; // most recent first
        })
        .map(g => ({
          id: g.id,
          opponent: g.opponent as string,
          gameDate: (g.gameDate as string | null | undefined) ?? null,
        }));
      setPreviousGamesWithPlans(previous);
    } catch (error) {
      handleApiError(error, 'Failed to load previous games');
      setPreviousGamesWithPlans([]);
    }
  }, [gameState.status, team.id, game.id, refreshLineupTemplates]);

  const handleCopyFromGame = useCallback(async (sourceGameId: string) => {
    if (gameState.status !== 'scheduled') return;
    setIsCopyingPlan(true);
    try {
      if (gamePlan) {
        const confirmed = await confirm({
          title: 'Replace Existing Plan?',
          message: 'This will overwrite your current game plan and all rotations. This cannot be undone.',
          confirmText: 'Replace',
          variant: 'warning',
        });
        if (!confirmed) {
          return;
        }
        const existingRotations = await listAll<PlannedRotation>(client.models.PlannedRotation, {
          gamePlanId: { eq: gamePlan.id },
        });
        await Promise.all(
          existingRotations.map(r => client.models.PlannedRotation.delete({ id: r.id }))
        );
        await client.models.GamePlan.delete({ id: gamePlan.id });
      }

      let coachId = userId || (team.coaches as string[])?.[0];
      if (!coachId) {
        const currentUser = await getCurrentUser();
        coachId = currentUser.userId;
      }
      const coaches = coachId ? [coachId] : [];

      const newPlan = await copyGamePlan(sourceGameId, game.id, coaches);
      if (!newPlan) {
        showError('No plan found on the selected game.');
        return;
      }

      // Confirm the new plan exists in DynamoDB before closing modal
      let writeConfirmed = false;
      for (let i = 0; i < 5; i++) {
        await new Promise(resolve => setTimeout(resolve, 400));
        const check = await client.models.GamePlan.list({
          filter: { gameId: { eq: game.id } },
        });
        if (check.data.some(p => p.id === newPlan.id)) {
          writeConfirmed = true;
          break;
        }
      }
      if (!writeConfirmed) {
        showError('Plan was copied but may not have loaded yet. Please refresh.');
        return;
      }

      trackEvent(AnalyticsEvents.COPY_PLAN_FROM_GAME.category, AnalyticsEvents.COPY_PLAN_FROM_GAME.action);
      showSuccess('Plan copied successfully!');
      setIsCopyModalOpen(false);
    } catch (error) {
      handleApiError(error, 'Failed to copy game plan');
    } finally {
      setIsCopyingPlan(false);
    }
  }, [gameState.status, gamePlan, game.id, team.coaches, userId, confirm]);

  const handleApplyLineupTemplate = useCallback(async (applied: {
    startingLineup: Map<string, string>;
    halftimeLineup: Map<string, string> | null;
  }) => {
    if (gameState.status !== 'scheduled') {
      throw new Error('Templates can only be applied before the game starts.');
    }
    const freshGame = await client.models.Game.get({ id: game.id });
    if ((freshGame?.data as Game | null)?.status !== 'scheduled') {
      throw new Error('The game has already started.');
    }

    // The gamePlan prop can lag a plan created moments ago, so decide update vs create from a fresh read.
    const existingPlans = await listAll<import('./types').GamePlan>(client.models.GamePlan, { gameId: { eq: game.id } });
    const existingPlan = existingPlans[0] ?? null;

    const startingLineupStr = JSON.stringify(
      Array.from(applied.startingLineup.entries()).map(([positionId, playerId]) => ({ playerId, positionId }))
    );
    const halftimeLineupStr = serializeHalftimeLineup(applied.halftimeLineup ?? new Map());

    let planId: string;
    if (existingPlan) {
      assertMutationResult(
        await client.models.GamePlan.update({
          id: existingPlan.id,
          startingLineup: startingLineupStr,
          halftimeLineup: halftimeLineupStr,
          totalRotations: 0,
        }),
        'Failed to apply template'
      );
      planId = existingPlan.id;
    } else {
      let coachId = userId;
      if (!coachId) {
        try {
          coachId = (await getCurrentUser()).userId;
        } catch {
          coachId = '';
        }
      }
      const coaches = Array.from(new Set([...(team.coaches ?? []), coachId].filter(Boolean))) as string[];
      const created = assertMutationResult(
        await client.models.GamePlan.create({
          gameId: game.id,
          rotationIntervalMinutes: 10,
          totalRotations: 0,
          startingLineup: startingLineupStr,
          halftimeLineup: halftimeLineupStr,
          coaches,
        } as Parameters<typeof client.models.GamePlan.create>[0]),
        'Failed to apply template'
      );
      planId = created.id;

      let writeConfirmed = false;
      for (let i = 0; i < 5; i++) {
        await new Promise(resolve => setTimeout(resolve, 400));
        const check = await listAll<import('./types').GamePlan>(client.models.GamePlan, { gameId: { eq: game.id } });
        if (check.some(p => p.id === planId)) {
          writeConfirmed = true;
          break;
        }
      }
      if (!writeConfirmed) {
        throw new Error('The lineup was saved but may not have loaded yet. Refresh and check the plan.');
      }
    }

    // Rotations were derived from the old lineups; clear their substitutions but keep the rows so the
    // schedule (and its ids) stay valid for Generate Rotations.
    try {
      const rotations = await listAll<PlannedRotation>(client.models.PlannedRotation, { gamePlanId: { eq: planId } });
      const stale = rotations.filter(r => (r.plannedSubstitutions as string | null) !== '[]');
      const results = await Promise.allSettled(
        stale.map(async r =>
          assertMutationResult(
            await client.models.PlannedRotation.update({ id: r.id, plannedSubstitutions: '[]' }),
            'rotation clear failed'
          )
        )
      );
      if (results.some(r => r.status === 'rejected')) throw new Error('rotation clear failed');
    } catch {
      throw new Error('The lineups were applied, but clearing the old rotations failed. Apply the template again to finish.');
    }

    trackEvent(AnalyticsEvents.LOAD_LINEUP_TEMPLATE.category, AnalyticsEvents.LOAD_LINEUP_TEMPLATE.action);
  }, [gameState.status, game.id, team.coaches, userId]);

  const handleOpenEditGame = useCallback(() => {
    setEditGameOpponent(game.opponent ?? '');
    setEditGameDate(isoToDatetimeLocal(game.gameDate));
    setEditGameIsHome(game.isHome ?? true);
    setIsEditingGame(true);
  }, [game]);

  const handleHalfLengthChange = useCallback(async (minutes: number) => {
    if (gameState.status !== 'scheduled') return;
    const clamped = Math.max(1, Math.min(99, minutes));
    try {
      await mutations.updateGame(game.id, { halfLengthMinutes: clamped });
    } catch (error) {
      handleApiError(error, 'Failed to update half length');
    }
  }, [gameState.status, game.id, mutations]);

  const handleIntervalChange = useCallback(async () => {
    if (gameState.status !== 'scheduled') return;
    // Rotation interval persistence is managed by the useGamePlanner hook inside PlanTab.
  }, [gameState.status]);

  const handleUpdatePlannedRotations = useCallback(async (
    input: PlannedRotationsUpdateInput
  ): Promise<PlannerMutationResult> => {
    // Must match the fingerprint PlanTab sends (useGamePlanner's remoteFingerprint),
    // including its defaults for nullable GamePlan fields — see #210.
    const starterAssignments = lineup.filter(l => l.isStarter);
    const computeFingerprintFor = (rotations: PlannedRotation[]) =>
      computePlannerRemoteFingerprint(gamePlan, rotations, starterAssignments);

    const currentFingerprint = computeFingerprintFor(plannedRotations);

    if (gameState.status !== 'scheduled' || !gamePlan?.id) {
      return {
        status: 'conflict',
        serverFingerprint: currentFingerprint,
        conflictReason: 'Planner is no longer editable in the current game state.',
      };
    }

    if (input.expectedFingerprint !== currentFingerprint) {
      return {
        status: 'conflict',
        serverFingerprint: currentFingerprint,
        conflictReason: 'Plan changed remotely. Refresh and re-apply your edits.',
      };
    }

    try {
      const { operations } = computeRotationDiff(plannedRotations, input.plannedRotations);
      const scopedOperations = orderPlannerOperationsForSaferApply(
        filterScopedDeletes(operations, gamePlan.id)
      );

      const getRotationKey = (rotation: Pick<PlannedRotation, 'half' | 'gameMinute'>): string => {
        return `${rotation.half}:${rotation.gameMinute}`;
      };

      const applyOperationToRows = (
        rows: PlannedRotation[],
        operation: RotationDiffOperation
      ): PlannedRotation[] => {
        if (operation.action === 'delete' && operation.current) {
          const keyToDelete = getRotationKey(operation.current);
          return rows.filter((row) => getRotationKey(row) !== keyToDelete);
        }

        if (operation.action === 'update' && operation.current && operation.desired) {
          const keyToUpdate = getRotationKey(operation.current);
          const next = rows.map((row) => {
            if (getRotationKey(row) !== keyToUpdate) {
              return row;
            }
            return {
              ...row,
              plannedSubstitutions: operation.desired?.plannedSubstitutions ?? row.plannedSubstitutions,
            };
          });
          return next;
        }

        if (operation.action === 'create' && operation.desired) {
          const createKey = getRotationKey(operation.desired);
          const withoutExisting = rows.filter((row) => getRotationKey(row) !== createKey);
          return [...withoutExisting, operation.desired];
        }

        return rows;
      };

      const readCurrentPlanState = async () => {
        // Every page: PlannedRotation has no gamePlanId index, so this is a filtered
        // scan and a single page can hold only part of this plan's rows (#213).
        const data = await listAll<PlannedRotation>(client.models.PlannedRotation, {
          gamePlanId: { eq: gamePlan.id },
        });
        const rows = [...data].sort((a, b) => {
          const byRotation = (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0);
          if (byRotation !== 0) return byRotation;
          return (a.gameMinute ?? 0) - (b.gameMinute ?? 0);
        });
        return {
          rows,
          fingerprint: computeFingerprintFor(rows),
        };
      };

      // NOTE: Amplify's generated model APIs do not provide a cross-record transaction
      // for this write set. To fail closed under concurrent edits, re-check before each
      // write against the expected intermediate fingerprint and abort immediately on drift.
      const ensureExpectedFingerprint = async (expectedFingerprint: string): Promise<{
        ok: boolean;
        fingerprint: string;
      }> => {
        const latest = await readCurrentPlanState();
        return {
          ok: latest.fingerprint === expectedFingerprint,
          fingerprint: latest.fingerprint,
        };
      };

        let coachId = userId || team.coaches?.[0];
      if (!coachId) {
        const currentUser = await getCurrentUser();
        coachId = currentUser.userId;
      }

      let expectedRows = [...plannedRotations];
      let expectedFingerprint = input.expectedFingerprint;

      for (const operation of scopedOperations) {
        const preWrite = await ensureExpectedFingerprint(expectedFingerprint);
        if (!preWrite.ok) {
          return {
            status: 'conflict',
            serverFingerprint: preWrite.fingerprint,
            conflictReason: 'Plan changed while saving. No further edits were applied.',
          };
        }

        if (operation.action === 'delete' && operation.current?.id) {
          await client.models.PlannedRotation.delete({ id: operation.current.id });
        } else if (operation.action === 'update' && operation.current?.id && operation.desired) {
          await client.models.PlannedRotation.update({
            id: operation.current.id,
            plannedSubstitutions: operation.desired.plannedSubstitutions,
          });
        } else if (operation.action === 'create' && operation.desired) {
          await client.models.PlannedRotation.create({
            gamePlanId: gamePlan.id,
            rotationNumber: operation.desired.rotationNumber,
            gameMinute: operation.desired.gameMinute,
            half: operation.desired.half,
            plannedSubstitutions: operation.desired.plannedSubstitutions,
            coaches: [coachId],
          });
        }

        expectedRows = applyOperationToRows(expectedRows, operation);
        expectedFingerprint = computeFingerprintFor(expectedRows);
      }

      const latestAfterWrite = await readCurrentPlanState();

      return {
        status: 'ok',
        serverFingerprint: latestAfterWrite.fingerprint,
      };
    } catch (error) {
      handleApiError(error, 'Failed to update planned rotations');
      let latestFingerprint = currentFingerprint;
      try {
        // Every page: PlannedRotation has no gamePlanId index, so this is a filtered
        // scan and a single page can hold only part of this plan's rows (#213).
        const data = await listAll<PlannedRotation>(client.models.PlannedRotation, {
          gamePlanId: { eq: gamePlan.id },
        });
        latestFingerprint = computeFingerprintFor(data);
      } catch {
        // Keep currentFingerprint fallback when follow-up read fails.
      }
      return {
        status: 'conflict',
        serverFingerprint: latestFingerprint,
        conflictReason: 'Unable to save rotation changes right now. Try again.',
      };
    }
    }, [gamePlan, gameState.status, plannedRotations, lineup, userId, team.coaches]);

  const handleSaveGameEdit = useCallback(async () => {
    if (!editGameOpponent.trim()) {
      showWarning('Please enter an opponent name');
      return;
    }
    setIsSavingGameEdit(true);
    const timeoutId = setTimeout(() => {
      setIsSavingGameEdit(false);
      showError('Could not confirm save — check your connection and try again.');
    }, 5000);
    try {
      await client.models.Game.update({
        id: game.id,
        opponent: editGameOpponent.trim(),
        isHome: editGameIsHome,
        gameDate: editGameDate ? new Date(editGameDate).toISOString() : null,
      });
      clearTimeout(timeoutId);
      trackEvent(AnalyticsEvents.GAME_UPDATED.category, AnalyticsEvents.GAME_UPDATED.action);
      setIsEditingGame(false);
      setIsSavingGameEdit(false);
      editGameButtonRef.current?.focus();
    } catch (error) {
      clearTimeout(timeoutId);
      setIsSavingGameEdit(false);
      handleApiError(error, 'Failed to update game');
    }
  }, [game, editGameOpponent, editGameIsHome, editGameDate]);

  const handleCancelGameEdit = useCallback(() => {
    setIsEditingGame(false);
    editGameButtonRef.current?.focus();
  }, []);

  const handleStartGame = async () => {
    if (startGameInProgressRef.current || isStartingGame) {
      return;
    }

    if (startStatusRef.current !== 'scheduled') {
      return;
    }

    startGameInProgressRef.current = true;
    setIsStartingGame(true);

    // Warn if any starters are unavailable
    const unavailableStarters = lineup
      .filter(l => l.isStarter)
      .filter(l => {
        const status = getPlayerAvailability(l.playerId);
        return status === 'absent' || status === 'injured';
      })
      .map(l => {
        const player = players.find(p => p.id === l.playerId);
        const status = getPlayerAvailability(l.playerId);
        return player ? `${formatJerseyPrefix(player.playerNumber)}${player.firstName} (${status})` : `Unknown (${status})`;
      });

    if (unavailableStarters.length > 0) {
      const proceed = await confirm({
        title: 'Unavailable Starters',
        message: `The following starters are unavailable:\n\n${unavailableStarters.join('\n')}\n\nPlease update the lineup before starting. Start anyway?`,
        confirmText: 'Start Anyway',
        variant: 'warning',
      });
      if (!proceed) {
        setIsStartingGame(false);
        startGameInProgressRef.current = false;
        return;
      }
    }

    try {
      const latestGame = await client.models.Game.get({ id: game.id });
      const latestStatus = latestGame.data?.status;
      if (latestStatus && latestStatus !== 'scheduled') {
        startStatusRef.current = latestStatus;
        return;
      }

      const resolvedLocalStarters = lineup.filter(
        (l): l is typeof l & { playerId: string; positionId: string } =>
          l.isStarter && !!l.playerId && !!l.positionId
      );
      const resolvedLocalStarterCount = resolvedLocalStarters.length;
      const expectedStarterCount = team.maxPlayersOnField ?? resolvedLocalStarterCount;

      let starters: StarterSelection[] = resolvedLocalStarters.map((starter) => ({
        playerId: starter.playerId,
        positionId: starter.positionId,
      }));

      if (resolvedLocalStarterCount < expectedStarterCount) {
        const plannedStarters = parsePersistedStarterLineup(
          (gamePlan?.startingLineup as string | null | undefined) ?? null,
          getPlayerAvailability,
        );

        if (plannedStarters.length > starters.length) {
          starters = plannedStarters;
        }
      }

      if (starters.length < expectedStarterCount) {
        const fallbackAssignments = await client.models.LineupAssignment.list({
          filter: {
            gameId: { eq: game.id },
            isStarter: { eq: true },
          },
        });

        const dbStarters = fallbackAssignments.data.filter(
          (l): l is typeof l & { playerId: string; positionId: string } => !!l.playerId && !!l.positionId
        ).map((starter) => ({
          playerId: starter.playerId,
          positionId: starter.positionId,
        }));

        if (dbStarters.length > resolvedLocalStarters.length) {
          starters = dbStarters;
        }
      }

      if (starters.length < expectedStarterCount) {
        throw new StarterCountError('handleStartGame', expectedStarterCount, starters.length);
      }

      const startTime = new Date().toISOString();
      
      await mutations.updateGame(game.id, {
        status: 'in-progress',
        lastStartTime: startTime,
      });

      const persistedStart = await client.models.Game.get({ id: game.id });
      const persistedLastStartTime = persistedStart.data?.lastStartTime ?? null;
      const anotherClientWon =
        persistedStart.data?.status === 'in-progress'
        && typeof persistedLastStartTime === 'string'
        && persistedLastStartTime.length > 0
        && persistedLastStartTime !== startTime;
      if (anotherClientWon) {
        startStatusRef.current = persistedStart.data?.status ?? 'in-progress';
        showWarning('This game was started from another client. Refreshing live state.');
        return;
      }

      const starterPromises = starters.map(l =>
        mutations.createPlayTimeRecord({
          id: buildDeterministicStartPlayTimeRecordId({
            gameId: game.id,
            playerId: l.playerId,
            half: 1,
            startGameSeconds: currentTime,
          }),
          gameId: game.id,
          playerId: l.playerId,
          positionId: l.positionId,
          startGameSeconds: currentTime,
          coaches: team.coaches,
        })
      );

      await Promise.all(starterPromises);

      startStatusRef.current = 'in-progress';
      setGameState({ ...gameState, status: 'in-progress' });
      setIsRunning(true);
      trackEvent(AnalyticsEvents.GAME_STARTED.category, AnalyticsEvents.GAME_STARTED.action);
    } catch (error) {
      handleApiError(
        error,
        isStarterCountError(error) ? error.userMessage : 'Failed to start game'
      );
    } finally {
      setIsStartingGame(false);
      startGameInProgressRef.current = false;
    }
  };

  const handlePauseTimer = async () => {
    manuallyPausedRef.current = true; // Prevent observeQuery from auto-resuming
    setIsRunning(false);
    try {
      await mutations.updateGame(game.id, {
        elapsedSeconds: currentTime,
        lastStartTime: null, // Clear lastStartTime to prevent auto-resume from observeQuery
      });
        // Do NOT reset manuallyPausedRef.current here.
        // A stale game-start subscription event (lastStartTime: T_start) may be buffered
        // in the AppSync pipeline and could arrive seconds after the pause write completes.
        // If manuallyPausedRef is false when that event arrives, the timer auto-resumes.
        // Instead, observeQuery resets manuallyPausedRef when it sees the confirmed
        // pause event (lastStartTime: null) from DynamoDB.
    } catch (error) {
      handleApiError(error, 'Failed to pause game');
      manuallyPausedRef.current = false;
    }
  };

  const handleResumeTimer = async () => {
    setIsRunning(true);
      manuallyPausedRef.current = false; // Explicit resume clears the manual-pause flag
    try {
      await mutations.updateGame(game.id, {
        lastStartTime: new Date().toISOString(),
        elapsedSeconds: currentTime,
      });
    } catch (error) {
      handleApiError(error, 'Failed to resume game');
    }
  };

  const handleHalftime = async () => {
    // Guard: prevent duplicate calls from auto-trigger + manual button click
    if (halftimeInProgressRef.current) {
      return;
    }
    halftimeInProgressRef.current = true;
    manuallyPausedRef.current = true; // Prevent observeQuery from auto-resuming during halftime transition (fixes #49)
    setIsRunning(false);

    const halftimeSeconds = currentTime; // Capture current time before any async operations

    // CRITICAL: Write 'halftime' status to DynamoDB FIRST, before the
    // potentially-slow PTR closing pass. If PTR closing throws, the game
    // status must still be persisted so the coach is not stuck in-progress.
    try {
      await mutations.updateGame(game.id, {
        status: 'halftime',
        elapsedSeconds: halftimeSeconds,
        lastStartTime: null, // Clear so stale observeQuery cannot auto-resume
      });
      setGameState(prev => ({ ...prev, status: 'halftime', elapsedSeconds: halftimeSeconds }));
      setCurrentTime(halftimeSeconds);
      trackEvent(AnalyticsEvents.GAME_HALFTIME.category, AnalyticsEvents.GAME_HALFTIME.action);
    } catch (error) {
      handleApiError(error, 'Failed to set halftime');
      halftimeInProgressRef.current = false; // Reset on error so user can retry
      manuallyPausedRef.current = false;
      return;
    }

    // Close play time records after status is safely persisted.
    //
    // Two mechanisms, in order. Either can leave records open, so
    // halftimePtrClosePendingRef must reflect BOTH, not just the second one:
    // 1. closeAllOpenPlayTimeRecords closes every record THIS device has locally
    //    opened (game start, subs, direct lineup adds), tracked independent of the
    //    observeQuery subscription. It never throws — offline it enqueues, online
    //    it retries internally — so it reliably queues the close even for a record
    //    created moments earlier while still offline (the record that used to get
    //    silently missed because it existed in neither React state nor DynamoDB yet).
    //    It can still leave records open (e.g. a transient online GraphQL error),
    //    signaled by its `false` return rather than a throw.
    // 2. closeActivePlayTimeRecords is a cross-device backstop only, for a record
    //    opened on a DIFFERENT coach's device that this device's local map can't
    //    know about. It still needs connectivity to see those records, so it can
    //    still legitimately fail (throw).
    const primaryFullyClosed = await mutations.closeAllOpenPlayTimeRecords(halftimeSeconds);
    try {
      await closeActivePlayTimeRecords(playTimeRecords, halftimeSeconds, undefined, game.id, mutations);
      halftimePtrClosePendingRef.current = !primaryFullyClosed;
    } catch (error) {
      halftimePtrClosePendingRef.current = true;
      console.warn('[handleHalftime] Cross-device PTR closing failed; marked pending retry before second half start.', error);
    } finally {
      manuallyPausedRef.current = false;
    }
  };

  const handleApplyHalftimeSubs = async (subs: PlannedSubstitution[]) => {
    // Every call plans against the same `lineup` snapshot until the subscription
    // echoes the writes back, so a second call in flight (double-tap, or Apply
    // while Apply All runs) would re-seat players the first call already moved.
    if (halftimeSubsInProgressRef.current) return;
    halftimeSubsInProgressRef.current = true;
    try {
      const allowedSubs = subs.filter(
        (sub) => !lockedPositionIds.has(sub.positionId) && !sentOffPlayerIds.has(sub.playerInId),
      );
      if (allowedSubs.length < subs.length) {
        showWarning('Skipped planned substitutions that target a sent-off player or a position locked by a red card.');
      }
      const changes = planHalftimeLineupChanges(lineup, allowedSubs);
      if (changes.skipped.length > 0) {
        showWarning('Some planned halftime substitutions conflict with each other and were not applied.');
      }
      if (changes.vacatedPositionIds.length > 0) {
        const names = changes.vacatedPositionIds
          .map((id) => positions.find((position) => position.id === id)?.abbreviation ?? 'a position')
          .join(', ');
        showWarning(`Now empty: ${names}. Assign a player before starting the second half.`);
      }

      // Deletes first so a position never briefly holds two assignments. A row
      // already gone (e.g. deleted by another coach before our subscription
      // caught up) is the outcome we want.
      const deletedIds: string[] = [];
      const created: LineupAssignment[] = [];
      const recordPendingWrites = () => {
        if (deletedIds.length === 0 && created.length === 0) return;
        // Skip writes the subscription already reflects; the pruning effect
        // only runs on the next subscription change and would miss them.
        const subscribedIds = new Set(subscribedLineupRef.current.map((assignment) => assignment.id));
        setHalftimeLineupOverlay((overlay) => {
          const nextDeleted = new Set(
            [...Array.from(overlay.deletedIds), ...deletedIds].filter((id) => subscribedIds.has(id)),
          );
          const removed = new Set([...Array.from(overlay.deletedIds), ...deletedIds]);
          return {
            deletedIds: nextDeleted,
            created: [
              ...overlay.created.filter((assignment) => !removed.has(assignment.id)),
              ...created.filter((assignment) => !subscribedIds.has(assignment.id)),
            ],
          };
        });
      };
      // Snapshot before any deletes so a vacated position's positionId/createdAt
      // is still known afterward, to anchor issue #215's orphan cleanup below.
      const assignmentById = new Map(lineup.map((assignment) => [assignment.id, assignment]));
      try {
        for (const assignmentId of changes.deleteAssignmentIds) {
          try {
            await mutations.deleteLineupAssignment(assignmentId);
          } catch (error) {
            if (!isMissingRecordError(error)) throw error;
          }
          deletedIds.push(assignmentId);
          // Issue #215: a same-position orphan (left hidden by
          // useGameSubscriptions.ts's dedup) would otherwise resurface once
          // this vacating delete removes the visible assignment.
          const deletedAssignment = assignmentById.get(assignmentId);
          if (deletedAssignment?.positionId) {
            void cleanupDuplicateAssignmentsForPosition(
              game.id,
              deletedAssignment.positionId,
              deletedAssignment.createdAt,
            );
          }
        }
        for (const { playerId, positionId } of changes.createAssignments) {
          // Client-generated id so the pending row can be shown (and later
          // deleted) before the subscription echoes it back.
          const fields = {
            id: crypto.randomUUID(),
            gameId: game.id,
            playerId,
            positionId,
            isStarter: true,
            coaches: team.coaches,
          };
          await mutations.createLineupAssignment(fields);
          created.push({ ...fields, createdAt: new Date().toISOString() } as LineupAssignment);
        }
      } finally {
        // Record whatever was written, even on a partial failure.
        recordPendingWrites();
      }
      for (const { positionId, playerOutId, playerInId } of changes.substitutions) {
        await mutations.createSubstitution({
          gameId: game.id,
          positionId,
          playerOutId,
          playerInId,
          half: 1,
          gameSeconds: currentTime,
          coaches: team.coaches,
        });
      }
    } catch (error) {
      handleApiError(error, 'Failed to apply halftime substitution');
    } finally {
      halftimeSubsInProgressRef.current = false;
    }
  };

  const handleStartSecondHalf = async () => {
    try {
      const startTime = new Date().toISOString();
      const resumeTime = currentTime; // Capture current time to continue from

      // Resolve and validate starters BEFORE any side effect below (closing
      // halftime PlayTimeRecords, flipping local gameState to in-progress).
      // Those side effects aren't backed out on a thrown StarterCountError, and
      // nothing re-syncs local state afterward (no Game write happens), so doing
      // them first would strand the coach on an in-progress-looking screen with
      // no way back except a reload the moment starters are insufficient.
      const {
        starters: resolvedStarters,
        expectedCount: fullStrengthCount,
      } = resolveSecondHalfStarters({
        // A sent-off player's row can linger if the vacate write failed.
        lineup: lineup.filter((l) => !sentOffPlayerIds.has(l.playerId)),
        positions,
        pendingRemovalIds,
        maxPlayersOnField: team.maxPlayersOnField,
      });

      let starters: StarterSelection[] = resolvedStarters;
      // A team with players sent off can only field that many fewer.
      const expectedStarterCount = Math.max(fullStrengthCount - playersDown, 0);

      // Note: unlike handleStartGame, this deliberately does NOT fall back to the
      // saved GamePlan halftimeLineup/startingLineup snapshot when local starters
      // are below expected. That snapshot is captured before halftime and goes
      // stale the moment a coach removes a starter (or reassigns one) during the
      // break — falling back to it here silently reinstated players the coach had
      // just removed, with no error or confirmation (#182, #190). The live lineup
      // subscription plus a direct DB re-query (below) are the only sources of
      // truth for what's actually starting the second half.
      //
      // Fixed gap (previously residual, now closed): a removal is only visible
      // here once `lineup` (the subscription prop) reflects the delete, and
      // LineupPanel's own `pendingRemovalIds` hides a just-removed slot
      // optimistically in its own state — a brief window, or indefinitely while
      // offline, since the delete mutation is queued rather than applied. That
      // state is now lifted out of LineupPanel into this component (see
      // `pendingRemovalIds` above) and threaded through `resolveSecondHalfStarters`
      // AND the DB-fallback filter just below, so a removal still in flight or
      // queued offline is excluded from both the local resolution and the
      // fallback query — it can no longer be silently reinstated for the second
      // half (closes the residual gap in the #182/#190 fix).
      if (starters.length < expectedStarterCount) {
        const fallbackAssignments = await client.models.LineupAssignment.list({
          filter: {
            gameId: { eq: game.id },
            isStarter: { eq: true },
          },
        });

        const dbStarters = fallbackAssignments.data.filter(
          (l): l is typeof l & { playerId: string; positionId: string } =>
            !!l.playerId
            && !!l.positionId
            && !sentOffPlayerIds.has(l.playerId)
            && !(l.id ? pendingRemovalIds.has(l.id) : false)
        ).map((starter) => ({
          playerId: starter.playerId,
          positionId: starter.positionId,
        }));

        if (dbStarters.length > starters.length) {
          starters = dbStarters;
        }
      }

      if (starters.length < expectedStarterCount) {
        throw new StarterCountError('handleStartSecondHalf', expectedStarterCount, starters.length);
      }

      if (halftimePtrClosePendingRef.current) {
        // Retry the local-map close too, in case any individual close failed at
        // halftime (its ids stay in the map on failure so this naturally retries
        // them). currentTime hasn't moved since halftime (timer is paused), so
        // resumeTime is the same game-clock boundary as halftimeSeconds was.
        const primaryFullyClosed = await mutations.closeAllOpenPlayTimeRecords(resumeTime);
        try {
          await closeActivePlayTimeRecords(playTimeRecords, resumeTime, undefined, game.id, mutations);
          halftimePtrClosePendingRef.current = !primaryFullyClosed;
        } catch (error) {
          handleApiError(error, 'Failed to close halftime play-time records before second half start');
          return;
        }
      }

      // CRITICAL: Update gameState.currentHalf BEFORE starting the timer.
      // Without this, the timer hook may see currentHalf===1 and re-trigger
      // auto-halftime because the DB subscription hasn't propagated yet.
      setGameState(prev => ({ ...prev, status: 'in-progress', currentHalf: 2 }));

      // Reset halftime guard so it could theoretically fire again if needed
      halftimeInProgressRef.current = false;

      const starterPromises = starters.map(l => {
        return mutations.createPlayTimeRecord({
          id: buildDeterministicStartPlayTimeRecordId({
            gameId: game.id,
            playerId: l.playerId,
            half: 2,
            startGameSeconds: resumeTime,
          }),
          gameId: game.id,
          playerId: l.playerId,
          positionId: l.positionId,
          startGameSeconds: resumeTime,
          coaches: team.coaches,
        });
      });

      await Promise.all(starterPromises);

      // Update game status - keep resumeTime to continue from halftime
      await mutations.updateGame(game.id, {
        status: 'in-progress',
        currentHalf: 2,
        lastStartTime: startTime,
        elapsedSeconds: resumeTime,
      });

      // Explicitly set current time and start running
      setCurrentTime(resumeTime);
      setIsRunning(true);
      trackEvent(AnalyticsEvents.GAME_SECOND_HALF_STARTED.category, AnalyticsEvents.GAME_SECOND_HALF_STARTED.action);
    } catch (error) {
      handleApiError(
        error,
        isStarterCountError(error) ? error.userMessage : 'Failed to start second half'
      );
    }
  };

  const handleEndGame = async () => {
    // Guard: prevent duplicate calls from auto-trigger + manual button click
    if (endGameInProgressRef.current) {
      return;
    }
    endGameInProgressRef.current = true;
    manuallyPausedRef.current = true; // Prevent observeQuery from auto-resuming during end-game transition (fixes #49)

    const endGameTime = currentTime;
    setIsRunning(false);

    // Compute final score from goals at time of completion
    const { ourScore, opponentScore } = computeScoreFromGoals(goals);

    // CRITICAL: Write 'completed' status + score snapshot to DynamoDB FIRST, before the
    // potentially-slow PTR closing pass. If PTR closing throws, the game
    // status must still be persisted so the coach is not stuck in-progress.
    try {
      await mutations.updateGame(game.id, {
        status: 'completed',
        elapsedSeconds: endGameTime,
        lastStartTime: null, // Clear so stale observeQuery cannot auto-resume
        ourScore,
        opponentScore,
      });
      setGameState(prev => ({ ...prev, status: 'completed', elapsedSeconds: endGameTime, ourScore, opponentScore }));
      setCurrentTime(endGameTime);
      trackEvent(AnalyticsEvents.GAME_COMPLETED.category, AnalyticsEvents.GAME_COMPLETED.action);
    } catch (error) {
      handleApiError(error, 'Failed to end game');
      endGameInProgressRef.current = false; // Reset on error so user can retry
      manuallyPausedRef.current = false;
      return;
    }

    // Close play time records after status is safely persisted.
    // Failures here are non-fatal — SeasonReport already handles unclosed PTRs as a fallback.
    await mutations.closeAllOpenPlayTimeRecords(endGameTime);
    try {
      await closeActivePlayTimeRecords(playTimeRecords, endGameTime, undefined, game.id, mutations);
    } catch (error) {
      console.error('[handleEndGame] Cross-device PTR closing failed (non-fatal, game already completed):', error);
    } finally {
      manuallyPausedRef.current = false;
    }
  };

  // Confirmation-gated wrappers for manual button clicks — the raw handlers are
  // still used by the auto-timer so it never blocks on a dialog.
  const handleHalftimeWithConfirm = async () => {
    const confirmed = await confirm({
      title: 'End First Half?',
      message: 'This will stop the first half and move to halftime.',
      confirmText: 'End First Half',
      variant: 'warning',
    });
    if (!confirmed) return;
    await handleHalftime();
  };

  const handleEndGameWithConfirm = async () => {
    const confirmed = await confirm({
      title: 'End Game?',
      message: 'This will permanently end the game and record final play times.',
      confirmText: 'End Game',
      variant: 'warning',
    });
    if (!confirmed) return;
    await handleEndGame();
  };

  // Timer hook - handles 500ms wall-clock tick, DB sync every 5s, auto-halftime/auto-end (fixes #31)
  const { resetAnchor } = useGameTimer({
    game,
    gameState,
    halfLengthSeconds,
    currentTime,
    setCurrentTime,
    isRunning,
    gamePlan,
    plannedRotations,
    onHalftime: handleHalftime,
    onEndGame: handleEndGame,
    userId,
  });

  // Reset tab when game status changes.
  // scheduled → stay/go to 'plan' (no live data needed)
  // in-progress / halftime → auto-switch from 'plan' to 'field' on transition; keep other tabs
  // completed → reset to 'field' (no tab nav shown, but keep state clean)
  useEffect(() => {
    if (gameState.status === 'scheduled') {
      setActiveTab('plan');
    } else if (gameState.status === 'in-progress' || gameState.status === 'halftime') {
      setActiveTab(prev => prev === 'plan' ? 'field' : prev);
    } else {
      setActiveTab('field');
    }
  }, [gameState.status]);

  // Clean up shared queue when the game completes, or when a half ends (delete
  // any remaining queued substitutions). A sub queued but never executed
  // before the half ended would otherwise linger indefinitely (QueuedSubstitution
  // has no half field and is never cleared on this transition), and its
  // playerId is excluded from every position picker in SubstitutionPanel
  // regardless of position, making that player unassignable at halftime.
  useEffect(() => {
    if (gameState.status !== 'completed' && gameState.status !== 'halftime') return;
    if (queuedSubstitutions.length === 0) return;

    for (const item of queuedSubstitutions) {
      void mutations.deleteQueuedSubstitution(item.id).catch((err) => {
        console.warn('[GameManagement] Failed to clean up queued substitution on status change:', err);
      });
    }
  // Only run when status transitions to 'completed' or 'halftime'
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameState.status]);

  useEffect(() => {
    if (gameState.status === 'in-progress' && activeTab === 'notes') {
      void refetchCoachProfiles();
    }
  }, [gameState.status, activeTab, refetchCoachProfiles]);

  const requestSubstitution = async (position: FormationPosition) => {
    if (lockedPositionIds.has(position.id)) {
      const overrideConfirmed = await confirm({
        title: 'Position locked',
        message: `${position.positionName} is locked because its player was sent off, so the team plays a player down. Assign a player anyway?`,
        confirmText: 'Assign anyway',
        cancelText: 'Keep it empty',
        variant: 'warning',
      });
      if (!overrideConfirmed) return;
    } else if (
      !lineup.some(l => l.positionId === position.id && l.isStarter)
      && exceedsPlayersDownCap(
        new Set(lineup.filter(l => l.isStarter).map(l => l.positionId)).size,
        team.maxPlayersOnField || positions.length,
        playersDown,
      )
    ) {
      const overrideConfirmed = await confirm({
        title: 'Field is full',
        message: `The team is ${playersDown} player${playersDown === 1 ? '' : 's'} down after a red card, so no more players can take the field. Move a player off first (for example, the one covering goal), or add this player anyway?`,
        confirmText: 'Add anyway',
        cancelText: 'Cancel',
        variant: 'warning',
      });
      if (!overrideConfirmed) return;
    }
    setSubstitutionRequest(position);
  };

  const handleSubstitute = (position: FormationPosition) => {
    void requestSubstitution(position);
  };

  const handleQueueSubstitution = (playerId: string, positionId: string) => {
    if (sentOffPlayerIds.has(playerId)) {
      showWarning("This player was sent off and cannot return to the game");
      return;
    }
    if (lockedPositionIds.has(positionId)) {
      showWarning("That position is locked after a red card");
      return;
    }
    // Duplicate check against merged queue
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

    // Generate deterministic id for this enqueue (game+player uniqueness)
    const newId = crypto.randomUUID();
    const newItem: SubQueue = { id: newId, playerId, positionId, createdAt: new Date().toISOString() };

    // Optimistic add
    pendingOptimisticAddsRef.current.set(newId, newItem);
    setOptimisticAddIds(prev => new Set([...prev, newId]));

    // Persist to backend; on failure, roll back optimistic add
    void mutations.createQueuedSubstitution({
      id: newId,
      gameId: game.id,
      playerId,
      positionId,
      coaches: team.coaches,
    }).catch((error) => {
      pendingOptimisticAddsRef.current.delete(newId);
      setOptimisticAddIds(prev => { const next = new Set(prev); next.delete(newId); return next; });
      handleApiError(error, 'Failed to queue substitution');
    });
  };

  const handleRemoveFromQueue = useCallback((queueId: string) => {
    // Optimistic remove
    setOptimisticRemoveIds(prev => new Set([...prev, queueId]));
    pendingOptimisticAddsRef.current.delete(queueId);

    void mutations.deleteQueuedSubstitution(queueId).catch((error) => {
      // Rollback optimistic remove on failure
      setOptimisticRemoveIds(prev => { const next = new Set(prev); next.delete(queueId); return next; });
      handleApiError(error, 'Failed to remove from substitution queue');
    });
  }, [mutations]);

  const openLiveNoteModal = useCallback((intent: OpenLiveNoteIntent, trigger: HTMLElement | null) => {
    liveNoteModalReturnFocusRef.current = trigger;
    setLiveNoteModalState((previous) => ({
      isOpen: true,
      requestId: previous.requestId + 1,
      intent,
    }));
  }, []);

  const closeLiveNoteModal = useCallback(() => {
    setLiveNoteModalState((previous) => ({
      ...previous,
      isOpen: false,
    }));
    window.setTimeout(() => {
      liveNoteModalReturnFocusRef.current?.focus({ preventScroll: true });
    }, 0);
  }, []);

  const handleAddTestTime = useCallback((minutes: number) => {
    setCurrentTime((previousTime) => {
      const newTime = previousTime + minutes * 60;
      resetAnchor(newTime);
      return newTime;
    });
  }, [resetAnchor]);

  const openCreatePreGameNote = () => {
    setPreGameNoteMode('create');
    setPreGameNoteDraft(null);
    setIsPreGameNoteModalOpen(true);
  };

  const openEditPreGameNote = (note: { id?: string; notes?: string | null; playerId?: string | null }) => {
    setPreGameNoteMode('edit');
    setPreGameNoteDraft(note);
    setIsPreGameNoteModalOpen(true);
  };

  const closePreGameNoteModal = () => {
    setIsPreGameNoteModalOpen(false);
  };

  const handleSubmitPreGameNote = async (payload: { notes: string; playerId: string | null }) => {
    try {
      if (preGameNoteMode === 'edit' && preGameNoteDraft?.id) {
        await mutations.updateGameNote(preGameNoteDraft.id, {
          notes: payload.notes,
          playerId: payload.playerId,
        });
        setNotesRefreshKey(k => k + 1);
        return;
      }

      await mutations.createGameNote({
        gameId: game.id,
        noteType: 'coaching-point',
        playerId: payload.playerId,
        gameSeconds: null,
        half: null,
        notes: payload.notes,
        timestamp: new Date().toISOString(),
        coaches: team.coaches,
      });
      setNotesRefreshKey(k => k + 1);
    } catch (error) {
      handleApiError(error, preGameNoteMode === 'edit' ? 'Failed to update pre-game note' : 'Failed to create pre-game note');
      throw error;
    }
  };

  const handleDeletePreGameNote = async (note: { id?: string }) => {
    if (!note.id) {
      showWarning('Unable to delete note: missing note id.');
      return;
    }

    const confirmed = await confirm({
      title: 'Delete Coaching Point',
      message: 'Delete this coaching point? This action cannot be undone.',
      confirmText: 'Delete',
      variant: 'danger',
    });
    if (!confirmed) return;

    try {
      await mutations.deleteGameNote(note.id);
    } catch (error) {
      handleApiError(error, 'Failed to delete pre-game note');
    }
  };

  const closeInjuryModal = useCallback(() => {
    if (isInjuryMutationPending) {
      return;
    }
    setInjuryModalOpen(false);
  }, [isInjuryMutationPending]);

  useEffect(() => {
    if (!injuryModalOpen) {
      if (injuryModalReturnFocusRef.current) {
        injuryModalReturnFocusRef.current.focus({ preventScroll: true });
      }
      return;
    }

    injuryModalHeadingRef.current?.focus();
    const modal = injuryModalRef.current;
    if (!modal) {
      return;
    }

    const focusableSelectors = [
      'button:not(:disabled)',
      '[href]',
      'input:not(:disabled)',
      'select:not(:disabled)',
      'textarea:not(:disabled)',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isInjuryMutationPending) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        closeInjuryModal();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusable = Array.from(modal.querySelectorAll<HTMLElement>(focusableSelectors));
      if (focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }

      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    modal.addEventListener('keydown', onKeyDown);
    return () => {
      modal.removeEventListener('keydown', onKeyDown);
    };
  }, [closeInjuryModal, injuryModalOpen, isInjuryMutationPending]);

  const deleteGameButton = (
    <div className="delete-game-section">
      <button
        onClick={async () => {
          const confirmed = await confirm({
            title: 'Delete Game',
            message: 'Are you sure you want to delete this game? This action cannot be undone.',
            confirmText: 'Delete',
            variant: 'danger',
          });
          if (!confirmed) return;
          try {
            await deleteGameCascade(game.id);
            trackEvent(AnalyticsEvents.GAME_DELETED.category, AnalyticsEvents.GAME_DELETED.action);
            onBack();
          } catch (error) {
            console.error('Failed to delete game', error);
            showError(error instanceof Error ? error.message : 'Failed to delete game');
          }
        }}
        className="btn-delete-game"
      >
        Delete Game
      </button>
    </div>
  );

  const handleAddGuestPlayer = async (values: GuestPlayerFieldValues): Promise<boolean> => {
    if (!userId) {
      showError('User not authenticated');
      return false;
    }
    // The opener is gated at render time, but the modal can outlive that state
    // (connection drops, co-coach starts the game).
    if (!isOnline || gameState.status !== 'scheduled') {
      showWarning(!isOnline ? 'Reconnect to add a guest player' : 'Guest players can only be added before the game starts');
      return false;
    }
    try {
      const { birthYear, jerseyNumber } = parseOptionalPlayerNumbers(values);
      await createPlayerOnRoster({
        team,
        currentUserId: userId,
        firstName: values.firstName,
        lastName: values.lastName,
        birthYear,
        jerseyNumber,
        preferredPositionIds: values.preferredPositionIds,
        isGuest: true,
        existingNumbers: players.flatMap(p => (p.playerNumber != null ? [p.playerNumber] : [])),
      });
    } catch (error) {
      if (error instanceof RosterValidationError) {
        showWarning(error.message);
      } else {
        handleApiError(error, 'Failed to add guest player');
      }
      return false;
    }
    trackEvent(AnalyticsEvents.GUEST_PLAYER_ADDED.category, AnalyticsEvents.GUEST_PLAYER_ADDED.action);
    if (plannedRotations.length > 0) {
      showWarning('Guest player added. Recalculate rotations to include them.');
    } else {
      showSuccess('Guest player added');
    }
    return true;
  };

  // Only offered pregame: the two-step Player + TeamRoster create can't be queued offline.
  const guestPlayerAction = gameState.status === 'scheduled'
    ? {
        onOpen: () => setIsAddGuestModalOpen(true),
        disabledReason: !isOnline
          ? 'Reconnect to add a guest player'
          : !userId
            ? 'Loading your account…'
            : undefined,
      }
    : undefined;

  const sharedLineupPanelProps = {
    guestPlayerAction,
    gameState,
    game,
    team,
    players: gameState.status === 'completed' ? effectivePlayers : eligiblePlayers,
    lockedPositionIds,
    positions,
    lineup,
    playTimeRecords,
    currentTime,
    onSubstitute: handleSubstitute,
    mutations,
    currentUserId: userId,
    viewMode: lineupViewMode,
    onViewModeChange: handleLineupViewModeChange,
    onResetViewPreference: handleResetLineupViewPreference,
  };

  // Separate from sharedLineupPanelProps, which is also spread into the two
  // PlanTab mounts above — PlanTabProps has nothing to do with lineup removal,
  // so only the three LineupPanel mount sites below receive this pair.
  const lineupRemovalProps = {
    pendingRemovalIds,
    onPendingRemovalChange: setPendingRemovalIds,
  };

  const sharedGoalTrackerProps = {
    gameState,
    game,
    team,
    players,
    positions,
    goals,
    shots,
    saves,
    currentTime,
    playTimeRecords,
    lineup,
    mutations,
  };

  // Phase 2 PR A — pinned stat bar: a single shared useShotOutcomeFlow()
  // call, passed to both ShotOutcomeTriggerButtons (mounted inside
  // .game-stat-bar) and ShotOutcomeModal (mounted as a sibling, outside
  // .game-stat-bar's DOM subtree) when version === 'new' and the game is
  // in-progress. Called unconditionally (hooks rule) — its render output is
  // only used under that gated condition; 'classic' mode and the
  // pregame/completed layouts keep mounting the unsplit <ShotOutcomeEntry>,
  // which owns its own independent useShotOutcomeFlow() call.
  const shotOutcomeFlow = useShotOutcomeFlow(sharedGoalTrackerProps);

  const sharedNotesPanelProps = {
    gameState,
    game,
    team,
    players,
    gameNotes,
    currentTime,
    mutations,
    currentUserId: userId,
    profileMap,
    lineup,
    playTimeRecords,
    positions,
    sentOffPlayerIds,
    onSendOffRecorded: handleSendOffRecorded,
    onNoteSaved: () => setNotesRefreshKey(k => k + 1),
  };

  const preGameNotes = gameNotes.filter(
    (note) => note.gameSeconds == null && note.half == null
  );

  // [architect, Major (M2)] 150 is shared with the pre-existing
  // .field-tab__action-bar/.pregame-start-cta/.halftime-start-cta — this
  // modifier repositions those three (bottom: var(--game-stat-bar-height))
  // whenever chrome is hidden, rather than letting .game-stat-bar collide
  // with them at the hardcoded bottom: 4rem they assume the bottom-nav is
  // still reserving. Applied for all three gate-able states defensively,
  // even though the stat bar itself only ever mounts during in-progress.
  const isChromeHidden = uiVersion === 'new' // UI-VERSION-CLASSIC
    && (gameState.status === 'in-progress' || gameState.status === 'halftime');

  return (
    <AvailabilityProvider availabilities={playerAvailabilities}>
      <div className={`game-management${isChromeHidden ? ' game-management--chrome-hidden' : ''}`}>
        <ArchivedTeamBanner team={team} />

        {/* Always-visible sticky command band */}
        <CommandBand
          gameState={gameState}
          onBack={onBack}
          currentTime={currentTime}
          isRunning={isRunning}
          halfLengthSeconds={halfLengthSeconds}
          gamePlan={gamePlan}
          plannedRotations={visibleRotations}
          players={players}
          playersDown={playersDown}
          onPauseTimer={handlePauseTimer}
          onResumeTimer={handleResumeTimer}
          onShowRotationModal={() => { setRotationModalOpen(true); trackEvent(AnalyticsEvents.ROTATION_WIDGET_OPENED.category, AnalyticsEvents.ROTATION_WIDGET_OPENED.action); }}
          onAddNote={(trigger) => openLiveNoteModal({ source: 'command-band', defaultType: 'other' }, trigger)}
          onStartGame={handleStartGame}
          isStartPending={isStartingGame}
        />

        {/* Phase 2 PR A — shot-outcome modal, kept as a sibling OUTSIDE
            .game-stat-bar's DOM subtree (never nested inside it) so it
            falls outside that element's position: fixed; z-index: 150
            stacking context. Only mounted under 'new' + in-progress — the
            'classic' path and pregame/completed layouts keep rendering the
            unsplit <ShotOutcomeEntry> (trigger+modal together) inline. */}
        {uiVersion === 'new' && gameState.status === 'in-progress' && ( // UI-VERSION-CLASSIC
          <ShotOutcomeModal flow={shotOutcomeFlow} />
        )}

        {/* Rotation and late-arrival modals (always mounted for in-progress) */}
        <RotationWidget
          gameState={gameState}
          players={players}
          positions={positions}
          gamePlan={gamePlan}
          plannedRotations={visibleRotations}
          currentTime={currentTime}
          lineup={lineup}
          playTimeRecords={playTimeRecords}
          substitutionQueue={substitutionQueue}
          onQueueSubstitution={handleQueueSubstitution}
          isRotationModalOpen={rotationModalOpen}
          onOpenRotationModal={() => { setRotationModalOpen(true); trackEvent(AnalyticsEvents.ROTATION_WIDGET_OPENED.category, AnalyticsEvents.ROTATION_WIDGET_OPENED.action); }}
          onCloseRotationModal={() => setRotationModalOpen(false)}
          onRecalculateRotations={handleRecalculateRotations}
          isRecalculating={isRecalculating}
          getPlanConflicts={getPlanConflicts}
        />

        {/* Substitution modal (always mounted) */}
        <SubstitutionPanel
          gameState={gameState}
          game={game}
          team={team}
          players={eligiblePlayers}
          positions={positions}
          lineup={lineup}
          playTimeRecords={playTimeRecords}
          currentTime={currentTime}
          substitutionQueue={substitutionQueue}
          onQueueAdd={handleQueueSubstitution}
          onQueueRemove={handleRemoveFromQueue}
          substitutionRequest={substitutionRequest}
          onSubstitutionRequestHandled={() => setSubstitutionRequest(null)}
          mutations={mutations}
        />

        {/* ── PRE-GAME ─────────────────────────────────────────────── */}
        {gameState.status === 'scheduled' && (
          <>
            <OfflineBanner isOnline={isOnline} pendingCount={pendingMutationCount} isSyncing={isSyncing} />
            <TabNav
              activeTab={activeTab}
              onTabChange={setActiveTab}
              substitutionQueueCount={substitutionQueue.length}
              tabPanelIdPrefix="game-tab-panel"
            />

            {activeTab === 'plan' && (
              <div
                className="pregame-layout game-tab-content game-tab-content--page-scroll"
                role="tabpanel"
                id="game-tab-panel-plan"
                aria-labelledby="game-tab-panel-tab-plan"
                tabIndex={0}
              >
                {/* Edit Game trigger or inline edit form */}
                {!isEditingGame ? (
                  <button
                    ref={editGameButtonRef}
                    className="btn-secondary btn-edit-game-trigger"
                    onClick={handleOpenEditGame}
                  >
                    ✏️ Edit Game
                  </button>
                ) : (
                  <div className="create-form" ref={editFormRef}>
                    <h3>Edit Game</h3>
                    <input
                      type="text"
                      placeholder="Opponent Team Name *"
                      value={editGameOpponent}
                      onChange={(e) => setEditGameOpponent(e.target.value)}
                      maxLength={100}
                    />
                    <input
                      type="datetime-local"
                      value={editGameDate}
                      onChange={(e) => setEditGameDate(e.target.value)}
                    />
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={editGameIsHome}
                        onChange={(e) => setEditGameIsHome(e.target.checked)}
                      />
                      Home Game
                    </label>
                    <div className="form-actions">
                      <button
                        onClick={handleSaveGameEdit}
                        className="btn-primary"
                        disabled={isSavingGameEdit}
                      >
                        {isSavingGameEdit ? 'Saving…' : 'Save Changes'}
                      </button>
                      <button
                        onClick={handleCancelGameEdit}
                        className="btn-secondary"
                        disabled={isSavingGameEdit}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {missingRolePositions.length > 0 ? (
                  <div className="plan-conflict-banner" role="alert">
                    <h4>Formation Needs Role Assignment</h4>
                    <p>
                      This formation has {missingRolePositions.length} position{missingRolePositions.length === 1 ? '' : 's'} without
                      an assigned role. Assign a role (Goalkeeper, Defender, Midfielder, or Forward) to every position
                      before planning rotations.
                    </p>
                    <Link to={uiVersion === 'new' ? '/manage/formations' : '/manage?section=formations'} className="btn-primary">
                      Go to Formation Editor
                    </Link>
                  </div>
                ) : (
                  <PlanTab
                    readOnly={false}
                    gamePlan={gamePlan}
                    plannedRotations={plannedRotations}
                    planConflicts={getPlanConflicts()}
                    isRecalculating={isRecalculating}
                    onRecalculateRotations={handleRecalculateRotations}
                    onHalfLengthChange={handleHalfLengthChange}
                    onIntervalChange={handleIntervalChange}
                    onGenerateRotations={handleRecalculateRotations}
                    onEnsureRotationSchedule={handleEnsureRotationSchedule}
                    onUpdatePlannedRotations={handleUpdatePlannedRotations}
                    isGamePlanSynced={isGamePlanSynced}
                    isLineupSynced={isLineupSynced}
                    arePlannedRotationsLoaded={arePlannedRotationsLoaded}
                    isCopyModalOpen={isCopyModalOpen}
                    previousGamesWithPlans={previousGamesWithPlans ?? undefined}
                    onOpenCopyModal={handleOpenCopyModal}
                    onCloseCopyModal={() => setIsCopyModalOpen(false)}
                    onCopyFromGame={handleCopyFromGame}
                    isCopyingPlan={isCopyingPlan}
                    isOnline={isOnline}
                    lineupTemplates={lineupTemplates.templates}
                    lineupTemplatesError={lineupTemplates.loadError}
                    onRefreshLineupTemplates={lineupTemplates.refresh}
                    onSaveLineupTemplate={async (input) => {
                      await lineupTemplates.saveTemplate(input);
                      trackEvent(AnalyticsEvents.SAVE_LINEUP_TEMPLATE.category, AnalyticsEvents.SAVE_LINEUP_TEMPLATE.action);
                    }}
                    onRenameLineupTemplate={lineupTemplates.renameTemplate}
                    onDeleteLineupTemplate={lineupTemplates.deleteTemplate}
                    onApplyLineupTemplate={handleApplyLineupTemplate}
                    {...sharedLineupPanelProps}
                  />
                )}

                {!isEditingGame && (
                  <div className="pregame-start-cta">
                    <button onClick={handleStartGame} className="btn-primary btn-large" disabled={isStartingGame}>
                      {isStartingGame ? 'Starting...' : 'Start Game'}
                    </button>
                  </div>
                )}

                {!isEditingGame && deleteGameButton}
              </div>
            )}

            {activeTab === 'field' && (
              <div
                className="field-tab game-tab-content game-tab-content--page-scroll"
                role="tabpanel"
                id="game-tab-panel-field"
                aria-labelledby="game-tab-panel-tab-field"
                tabIndex={0}
              >
                <LineupPanel
                  {...sharedLineupPanelProps}
                  {...lineupRemovalProps}
                  hideAvailablePlayers={true}
                />
              </div>
            )}

            {activeTab === 'bench' && (
              <div
                className="game-tab-content"
                role="tabpanel"
                id="game-tab-panel-bench"
                aria-labelledby="game-tab-panel-tab-bench"
                tabIndex={0}
              >
                <BenchTab
                  players={eligiblePlayers}
                  lineup={lineup}
                  playTimeRecords={playTimeRecords}
                  currentTime={currentTime}
                  halfLengthSeconds={halfLengthSeconds}
                  gameId={game.id}
                  coaches={Array.isArray(team.coaches) ? team.coaches : undefined}
                  playerAvailabilities={playerAvailabilities}
                  mutations={mutations}
                  isOnline={isOnline}
                  allowSubstitution={false}
                  onSelectPlayer={() => undefined}
                />
              </div>
            )}

            {activeTab === 'notes' && (
              <div
                className="game-tab-content"
                role="tabpanel"
                id="game-tab-panel-notes"
                aria-labelledby="game-tab-panel-tab-notes"
                tabIndex={0}
              >
                <SegmentedTabs
                  items={NOTES_SECTION_VIEWS}
                  activeKey={notesSectionView}
                  onChange={setNotesSectionView}
                  idPrefix="game-tab-panel-notes-scheduled-section"
                  ariaLabel="Notes section"
                />
                {notesSectionView === 'gamelog' && (
                  <div
                    role="tabpanel"
                    id="game-tab-panel-notes-scheduled-section-subview-panel-gamelog"
                    aria-labelledby="game-tab-panel-notes-scheduled-section-subview-tab-gamelog"
                  >
                    <ShotOutcomeEntry {...sharedGoalTrackerProps} />
                    <StatsSubViewTabs
                      activeSubView={statSubView}
                      onChange={setStatSubView}
                      idPrefix="game-tab-panel-goals-scheduled"
                    />
                    <div
                      role="tabpanel"
                      id={`game-tab-panel-goals-scheduled-subview-panel-${statSubView}`}
                      aria-labelledby={`game-tab-panel-goals-scheduled-subview-tab-${statSubView}`}
                    >
                      {statSubView === 'goals' && <GoalTracker {...sharedGoalTrackerProps} />}
                      {statSubView !== 'goals' && (
                        <ShotSaveTracker {...sharedGoalTrackerProps} statView={statSubView} />
                      )}
                    </div>
                  </div>
                )}
                {notesSectionView === 'notes' && (
                  <PreGameNotesPanel
                    gameStatus={gameState.status}
                    notes={preGameNotes}
                    players={players}
                    onAdd={openCreatePreGameNote}
                    onEdit={openEditPreGameNote}
                    onDelete={handleDeletePreGameNote}
                    isReadOnly={false}
                    profileMap={profileMap}
                  />
                )}
              </div>
            )}
          </>
        )}

        {/* ── IN-PROGRESS ──────────────────────────────────────────── */}
        {gameState.status === 'in-progress' && (
          <>
            <OfflineBanner isOnline={isOnline} pendingCount={pendingMutationCount} isSyncing={isSyncing} />
            <TabNav
              activeTab={activeTab}
              onTabChange={setActiveTab}
              substitutionQueueCount={substitutionQueue.length}
              tabPanelIdPrefix="game-tab-panel"
            />

            {activeTab === 'plan' && (
              <div
                className="game-tab-content"
                role="tabpanel"
                id="game-tab-panel-plan"
                aria-labelledby="game-tab-panel-tab-plan"
                tabIndex={0}
              >
                {missingRolePositions.length > 0 ? (
                  <div className="plan-conflict-banner" role="alert">
                    <h4>Formation Needs Role Assignment</h4>
                    <p>
                      This formation has {missingRolePositions.length} position{missingRolePositions.length === 1 ? '' : 's'} without
                      an assigned role. Assign a role (Goalkeeper, Defender, Midfielder, or Forward) to every position
                      before planning rotations.
                    </p>
                    <Link to={uiVersion === 'new' ? '/manage/formations' : '/manage?section=formations'} className="btn-primary">
                      Go to Formation Editor
                    </Link>
                  </div>
                ) : (
                  <PlanTab
                    readOnly={true}
                    gamePlan={gamePlan}
                    plannedRotations={plannedRotations}
                    planConflicts={getPlanConflicts()}
                    isRecalculating={isRecalculating}
                    onRecalculateRotations={handleRecalculateRotations}
                    {...sharedLineupPanelProps}
                  />
                )}
              </div>
            )}

            {activeTab === 'field' && (
              <div
                className="field-tab game-tab-content game-tab-content--page-scroll"
                role="tabpanel"
                id="game-tab-panel-field"
                aria-labelledby="game-tab-panel-tab-field"
                tabIndex={0}
              >
                <LineupPanel
                  {...sharedLineupPanelProps}
                  {...lineupRemovalProps}
                  hideAvailablePlayers={true}
                />
                {import.meta.env.DEV && (
                  <div className="testing-controls">
                    <span className="testing-label">Testing:</span>
                    <button
                      onClick={() => handleAddTestTime(1)}
                      className="btn-test-time"
                      title="Add 1 minute for testing"
                    >
                      +1 min
                    </button>
                    <button
                      onClick={() => handleAddTestTime(5)}
                      className="btn-test-time"
                      title="Add 5 minutes for testing"
                    >
                      +5 min
                    </button>
                  </div>
                )}
                <div className="field-tab__action-bar" ref={fieldActionBarRef}>
                  {gameState.currentHalf === 1 && (
                    <button onClick={handleHalftimeWithConfirm} className="btn-secondary">
                      End First Half
                    </button>
                  )}
                  {gameState.currentHalf === 2 && (
                    <button onClick={handleEndGameWithConfirm} className="btn-secondary">
                      End Game
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'bench' && (
              <div
                className="game-tab-content"
                role="tabpanel"
                id="game-tab-panel-bench"
                aria-labelledby="game-tab-panel-tab-bench"
                tabIndex={0}
              >
                <BenchTab
                  players={effectivePlayers}
                  lineup={lineup}
                  playTimeRecords={playTimeRecords}
                  currentTime={currentTime}
                  halfLengthSeconds={halfLengthSeconds}
                  gameId={game.id}
                  coaches={Array.isArray(team.coaches) ? team.coaches : undefined}
                  currentHalf={gameState.currentHalf ?? 1}
                  playerAvailabilities={playerAvailabilities}
                  mutations={mutations}
                  isOnline={isOnline}
                  onSelectPlayer={() => {
                    const emptyPosition = positions.find(
                      pos => !lockedPositionIds.has(pos.id) && !lineup.some(l => l.positionId === pos.id && l.isStarter)
                    );
                    const targetPosition = emptyPosition ?? positions[0];
                    if (targetPosition) setSubstitutionRequest(targetPosition);
                  }}
                />
              </div>
            )}

            {activeTab === 'notes' && (
              <div
                className="game-tab-content"
                role="tabpanel"
                id="game-tab-panel-notes"
                aria-labelledby="game-tab-panel-tab-notes"
                tabIndex={0}
              >
                <SegmentedTabs
                  items={NOTES_SECTION_VIEWS}
                  activeKey={notesSectionView}
                  onChange={setNotesSectionView}
                  idPrefix="game-tab-panel-notes-in-progress-section"
                  ariaLabel="Notes section"
                />
                {notesSectionView === 'gamelog' && (
                  <div
                    role="tabpanel"
                    id="game-tab-panel-notes-in-progress-section-subview-panel-gamelog"
                    aria-labelledby="game-tab-panel-notes-in-progress-section-subview-tab-gamelog"
                  >
                    {uiVersion === 'classic' && ( // UI-VERSION-CLASSIC
                      <ShotOutcomeEntry {...sharedGoalTrackerProps} />
                    )}
                    <StatsSubViewTabs
                      activeSubView={statSubView}
                      onChange={setStatSubView}
                      idPrefix="game-tab-panel-goals-in-progress"
                    />
                    <div
                      role="tabpanel"
                      id={`game-tab-panel-goals-in-progress-subview-panel-${statSubView}`}
                      aria-labelledby={`game-tab-panel-goals-in-progress-subview-tab-${statSubView}`}
                    >
                      {statSubView === 'goals' && <GoalTracker {...sharedGoalTrackerProps} />}
                      {statSubView !== 'goals' && (
                        <ShotSaveTracker {...sharedGoalTrackerProps} statView={statSubView} />
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Pinned stat-logging bottom bar ('new' only) — visible from
                every in-game tab, replacing the Goals-tab-only mount above.
                Shares the one useShotOutcomeFlow() call (shotOutcomeFlow)
                with <ShotOutcomeModal>, mounted as a sibling outside this
                bar's DOM subtree (see above, right after CommandBand). */}
            {uiVersion === 'new' && ( // UI-VERSION-CLASSIC
              <div className="game-stat-bar" ref={gameStatBarRef}>
                <ShotOutcomeTriggerButtons flow={shotOutcomeFlow} />
              </div>
            )}

          </>
        )}

        {/* ── HALFTIME ─────────────────────────────────────────────── */}
        {gameState.status === 'halftime' && (
          <div className="halftime-layout">
            <OfflineBanner isOnline={isOnline} pendingCount={pendingMutationCount} isSyncing={isSyncing} />
            <GameTimer
              gameState={gameState}
              game={game}
              team={team}
              players={players}
              positions={positions}
              currentTime={currentTime}
              isRunning={isRunning}
              halfLengthSeconds={halfLengthSeconds}
              gamePlan={gamePlan}
              plannedRotations={plannedRotations}
              lineup={lineup}
              isRecalculating={isRecalculating}
              hidePrimaryCta={true}
              onStartGame={handleStartGame}
              onPauseTimer={handlePauseTimer}
              onResumeTimer={handleResumeTimer}
              onHalftime={handleHalftimeWithConfirm}
              onStartSecondHalf={handleStartSecondHalf}
              onEndGame={handleEndGameWithConfirm}
              onAddTestTime={handleAddTestTime}
              onRecalculateRotations={handleRecalculateRotations}
              onApplyHalftimeSubs={handleApplyHalftimeSubs}
              getPlanConflicts={getPlanConflicts}
            />
            <LineupPanel {...sharedLineupPanelProps} {...lineupRemovalProps} />
            {uiVersion === 'new' && (
              <HalftimeLineupSummary
                lineup={lineup.filter((l) => !sentOffPlayerIds.has(l.playerId))}
                positions={positions.filter((position) => !lockedPositionIds.has(position.id))}
                pendingRemovalIds={pendingRemovalIds}
                maxPlayersOnField={team.maxPlayersOnField - playersDown}
              />
            )}
            <div className="halftime-actions">
              <button
                onClick={() => {
                  injuryModalReturnFocusRef.current = document.activeElement instanceof HTMLElement
                    ? document.activeElement
                    : null;
                  setInjuryModalOpen(true);
                }}
                className="btn-secondary"
              >
                Manage Injuries
              </button>
              <button
                onClick={(event) => openLiveNoteModal({ source: 'halftime-action', defaultType: 'other' }, event.currentTarget)}
                className="btn-secondary"
              >
                Add note
              </button>
            </div>
            <div className="halftime-start-cta" ref={halftimeStartCtaRef}>
              <button onClick={handleStartSecondHalf} className="btn-primary btn-large">
                Start Second Half
              </button>
            </div>
          </div>
        )}

        {/* ── COMPLETED ────────────────────────────────────────────── */}
        {gameState.status === 'completed' && (
          <div className="completed-layout">
            <CompletedGameStats
              shots={shots}
              opponentName={gameState.opponent ?? 'Opponent'}
              sendOffs={completedSendOffs}
            />
            <CompletedPlayTimeSummary
              players={players}
              playTimeRecords={playTimeRecords}
              gameEndSeconds={gameState.elapsedSeconds ?? 0}
            />
            <CompletedGameTimeline
              players={players}
              playTimeRecords={playTimeRecords}
              goals={goals}
              positions={positions}
              gameEndSeconds={gameState.elapsedSeconds ?? 0}
              halfLengthSeconds={halfLengthSeconds}
            />
            <ShotOutcomeEntry {...sharedGoalTrackerProps} />
            <StatsSubViewTabs
              activeSubView={statSubView}
              onChange={setStatSubView}
              idPrefix="game-tab-panel-goals-completed"
            />
            <div
              role="tabpanel"
              id={`game-tab-panel-goals-completed-subview-panel-${statSubView}`}
              aria-labelledby={`game-tab-panel-goals-completed-subview-tab-${statSubView}`}
            >
              {statSubView === 'goals' && <GoalTracker {...sharedGoalTrackerProps} />}
              {statSubView !== 'goals' && (
                <ShotSaveTracker {...sharedGoalTrackerProps} statView={statSubView} />
              )}
            </div>
            <PreGameNotesPanel
              gameStatus={gameState.status}
              notes={preGameNotes}
              players={players}
              onAdd={openCreatePreGameNote}
              onEdit={openEditPreGameNote}
              onDelete={handleDeletePreGameNote}
              isReadOnly={false}
              profileMap={profileMap}
            />
          </div>
        )}

        <PlayerNotesPanel
          {...sharedNotesPanelProps}
          showPanelContent={
            (gameState.status === 'scheduled' && activeTab === 'notes')
            || (gameState.status === 'in-progress' && activeTab === 'notes' && notesSectionView === 'notes')
            || gameState.status === 'completed'
          }
          isNoteModalOpen={liveNoteModalState.isOpen}
          noteModalRequestId={liveNoteModalState.requestId}
          noteModalIntent={liveNoteModalState.intent}
          onRequestOpenNote={openLiveNoteModal}
          onRequestCloseNote={closeLiveNoteModal}
        />

        {gameState.status === 'completed' && (
          <div className="completed-footer">
            <Link to={`/reports/${team.id}`} className="btn-link completed-report-link__anchor">
              View Full Season Report →
            </Link>
            <EmailSummaryButton gameId={game.id} />
            {deleteGameButton}
          </div>
        )}

        {injuryModalOpen && gameState.status === 'halftime' && (
          <div className="modal-overlay" onClick={closeInjuryModal}>
            <div
              ref={injuryModalRef}
              className="modal-content halftime-injury-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="halftime-injury-modal-title"
              aria-describedby="halftime-injury-modal-description"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="halftime-injury-modal__header">
                <h3 id="halftime-injury-modal-title" tabIndex={-1} ref={injuryModalHeadingRef}>Manage Injuries</h3>
                <p className="modal-subtitle" id="halftime-injury-modal-description">
                  Mark injured players unavailable for substitutions and rotations until recovered.
                </p>
              </div>
              <BenchTab
                players={effectivePlayers}
                lineup={lineup}
                playTimeRecords={playTimeRecords}
                currentTime={currentTime}
                halfLengthSeconds={halfLengthSeconds}
                gameId={game.id}
                coaches={Array.isArray(team.coaches) ? team.coaches : undefined}
                playerAvailabilities={playerAvailabilities}
                mutations={mutations}
                isOnline={isOnline}
                allowSubstitution={false}
                onInjuryMutationPendingChange={setIsInjuryMutationPending}
                onSelectPlayer={() => undefined}
              />
              <div className="form-actions">
                <button className="btn-primary" onClick={closeInjuryModal} disabled={isInjuryMutationPending}>
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        <AddGuestPlayerModal
          isOpen={isAddGuestModalOpen}
          positions={positions}
          onClose={() => setIsAddGuestModalOpen(false)}
          onSubmit={handleAddGuestPlayer}
        />

        <CreateEditNoteModal
          isOpen={isPreGameNoteModalOpen}
          mode={preGameNoteMode}
          players={players}
          initialNote={preGameNoteMode === 'edit' && preGameNoteDraft?.id
            ? {
                playerId: preGameNoteDraft.playerId ?? null,
                notes: preGameNoteDraft.notes ?? '',
              }
            : null}
          onClose={closePreGameNoteModal}
          onSubmit={handleSubmitPreGameNote}
        />

      </div>
    </AvailabilityProvider>
  );
}
