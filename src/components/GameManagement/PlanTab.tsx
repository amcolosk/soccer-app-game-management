import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import { PlayerAvailabilityGrid } from "../PlayerAvailabilityGrid";
import { PlannerLineupView } from "./PlannerLineupView";
import { AddGuestPlayerButton, type GuestPlayerAction } from "./AddGuestPlayerButton";
import { useGamePlanner } from "./hooks/useGamePlanner";
import { useConfirm } from "../ConfirmModal";
import { showError, showSuccess } from "../../utils/toast";
import { SaveTemplateModal } from "./SaveTemplateModal";
import { LineupTemplatesPanel } from "./LineupTemplatesPanel";
import {
  SKIP_REASON_LABEL,
  serializePlanToTemplate,
  type LineupTemplate,
  type LineupTemplateInput,
  type SkippedSlot,
  type TemplateMapResult,
} from "../../utils/planTemplateUtils";
import { useUIVersion } from "../../contexts/UIVersionContext";
import { generateCanonicalKey } from "../../utils/plannerKeyUtils";
import { calculatePlayTime } from "../../services/rotationPlannerService";
import type { PlannedSubstitution } from "../../services/rotationPlannerService";
import { buildRotationTimelineItems, reconcileSelectionKey } from "../../utils/gamePlannerTimeline";
import type { RotationTimelineItem } from "../../utils/gamePlannerTimeline";
import {
  inferIntensityFromRotationSettings,
  mapIntensityToRotationInterval,
} from "../../utils/rotationIntensityUtils";
import type { RotationIntensity } from "../../utils/rotationIntensityUtils";
import {
  applyRotationEditWithSameHalfCascade,
  computeLineupAtRotation,
  computeLineupDiff,
} from "../../utils/gamePlannerUtils";
import { exportRotationPlanLocally } from "./shape/exportRotationPlan";
import type { RotationPlanColumn } from "./shape/exportRotationPlan";
import {
  mergeHalftimeLineup,
  deriveExplicitOverrides,
  projectHalftimeRotation,
} from "../../utils/halftimeProjectionUtils";
import type {
  Game,
  Team,
  PlayerWithRoster,
  FormationPosition,
  LineupAssignment,
  PlayTimeRecord,
  GamePlan,
  PlannedRotation,
} from "./types";
import type { GameMutationInput } from "../../hooks/useOfflineMutations";

interface PlanConflict {
  playerId: string;
  playerName: string;
  status: string;
  type: 'starter' | 'rotation' | 'on-field' | 'halftime';
  rotationNumbers: number[];
}

export interface PlannedRotationsUpdateInput {
  expectedFingerprint: string;
  plannedRotations: PlannedRotation[];
}

export interface PlannerMutationResult {
  status: "ok" | "conflict";
  serverFingerprint: string;
  conflictReason?: string;
}

export interface PreviousGameSummary {
  id: string;
  opponent: string;
  gameDate: string | null;
}

export interface GenerateRotationsOptions {
  skipConfirm?: boolean;
  plannerSnapshot?: { startingLineup: Map<string, string>; halftimeLineup?: Map<string, string>; halfLengthMinutes: number; rotationIntervalMinutes: number };
  /**
   * U1: distinguishes a deliberate manual call (the default, including every
   * pre-existing call site) from the two auto-apply paths this feature adds, so
   * GameManagement.handleRecalculateRotations can branch its toast/analytics
   * behavior three ways. 'auto-mount': the mount effect's fully-silent background
   * call. 'auto-dial': a deliberate dial tap — still warns on no-available-players,
   * but the generic recalculate success toast is suppressed in favor of PlanTab's
   * own intensity-named toast.
   */
  trigger?: 'manual' | 'auto-mount' | 'auto-dial';
}

function applyUniqueAssignment(
  baseLineup: Map<string, string>,
  positionId: string,
  playerId: string
): Map<string, string> {
  const next = new Map(baseLineup);

  if (!playerId) {
    next.delete(positionId);
    return next;
  }

  const currentAtTarget = next.get(positionId);
  const existingPositions: string[] = [];
  for (const [posId, assignedId] of next.entries()) {
    if (assignedId === playerId && posId !== positionId) {
      existingPositions.push(posId);
    }
  }

  for (const posId of existingPositions) {
    next.delete(posId);
  }

  if (existingPositions.length > 0 && currentAtTarget && currentAtTarget !== playerId) {
    next.set(existingPositions[0], currentAtTarget);
  }

  next.set(positionId, playerId);
  return next;
}

interface PlanTabProps {
  /** When true, hides availability grid and mutation controls (for in-progress/halftime viewing). */
  readOnly: boolean;
  gamePlan: GamePlan | null;
  plannedRotations?: PlannedRotation[];
  planConflicts: PlanConflict[];
  isRecalculating: boolean;
  onRecalculateRotations: () => void;
  // Forwarded to PlayerAvailabilityGrid
  gameState: Game;
  game: Game;
  team: Team;
  players: PlayerWithRoster[];
  positions: FormationPosition[];
  lineup: LineupAssignment[];
  playTimeRecords: PlayTimeRecord[];
  currentTime: number;
  onSubstitute: (position: FormationPosition) => void;
  mutations: GameMutationInput;
  currentUserId?: string;
  viewMode?: "list" | "shape";
  onViewModeChange?: (mode: "list" | "shape") => void;
  onResetViewPreference?: () => void;
  /** Called when half length changes; GameManagement persists to Game record. Scheduled only. */
  onHalfLengthChange?: (minutes: number) => Promise<void>;
  /** Called when rotation interval changes; optional parent notification. */
  onIntervalChange?: (minutes: number) => Promise<void>;
  /** External halftime lineup override (Map<positionId, playerId>). Falls back to planner draft. */
  halftimeLineup?: Map<string, string>;
  /** External handler for halftime lineup changes. Falls back to planner.updateHalftimeLineup. */
  onHalftimeLineupChange?: (lineup: Map<string, string>) => Promise<void>;
  /**
   * Calls calculateFairRotations and persists PlannedRotations. Status-gated in parent.
   * Scheduled only. Resolves `true` only after a confirmed, successful write; resolves `false`
   * for every early-return case (no gamePlan, user cancels the confirm dialog, no available
   * players) so PlanTab can arm its post-generate summary only on a real write.
   */
  onGenerateRotations?: (options?: GenerateRotationsOptions) => Promise<boolean>;
  /** Reconciles rotation schedule rows without computing substitutions. Scheduled only. */
  onEnsureRotationSchedule?: (input: { halfLengthMinutes: number; rotationIntervalMinutes: number }) => Promise<void>;
  /** Canonical parent-owned PlannedRotation mutation entrypoint with precondition check. */
  onUpdatePlannedRotations?: (input: PlannedRotationsUpdateInput) => Promise<PlannerMutationResult>;
  /** Previous games that have a saved plan (for copy feature). undefined = loading, [] = none found. Scheduled only. */
  previousGamesWithPlans?: PreviousGameSummary[];
  isCopyModalOpen?: boolean;
  onOpenCopyModal?: () => void;
  onCloseCopyModal?: () => void;
  onCopyFromGame?: (sourceGameId: string) => Promise<void>;
  isCopyingPlan?: boolean;
  /** Pregame-only entry point for adding a guest player. */
  guestPlayerAction?: GuestPlayerAction;
  isOnline?: boolean;
  /** undefined = templates still loading. */
  lineupTemplates?: LineupTemplate[];
  lineupTemplatesError?: string | null;
  onRefreshLineupTemplates?: () => Promise<void>;
  onSaveLineupTemplate?: (input: LineupTemplateInput) => Promise<void>;
  onRenameLineupTemplate?: (id: string, name: string) => Promise<void>;
  onDeleteLineupTemplate?: (id: string) => Promise<void>;
  /** Writes both lineups in one GamePlan write and clears existing rotation substitutions. */
  onApplyLineupTemplate?: (applied: {
    startingLineup: Map<string, string>;
    halftimeLineup: Map<string, string> | null;
  }) => Promise<void>;
  /**
   * A1/A2/A3/A4: the mount auto-apply effect's own eligibility signals, threaded from
   * useGameSubscriptions via GameManagement. All default to `false` when omitted (e.g. the
   * readOnly mount doesn't pass them) so a caller that doesn't wire these up can never
   * accidentally satisfy eligibility.
   */
  isGamePlanSynced?: boolean;
  isLineupSynced?: boolean;
  arePlannedRotationsLoaded?: boolean;
}

/**
 * Cheap content fingerprint for a PlannedRotation[] set (rotation number, game minute, and
 * substitutions), used only to detect when the post-generate summary's underlying data has
 * actually changed from what was captured at the moment the coach clicked "Generate Rotations" —
 * not a security/consistency fingerprint (see useGamePlanner's remoteFingerprint for that).
 */
function computeRotationsContentFingerprint(rotations: PlannedRotation[]): string {
  return rotations
    .map((r) => `${r.rotationNumber ?? 0}:${r.gameMinute ?? 0}:${r.plannedSubstitutions ?? ""}`)
    .sort()
    .join("|");
}

export function PlanTab({
  readOnly,
  gamePlan,
  plannedRotations = [],
  planConflicts,
  isRecalculating,
  onRecalculateRotations,
  gameState,
  game,
  team,
  players,
  positions,
  lineup,
  viewMode,
  onViewModeChange,
  onHalfLengthChange,
  onIntervalChange,
  halftimeLineup: externalHalftimeLineup,
  onHalftimeLineupChange: externalOnHalftimeLineupChange,
  onGenerateRotations,
  onEnsureRotationSchedule,
  onUpdatePlannedRotations,
  previousGamesWithPlans,
  isCopyModalOpen = false,
  onOpenCopyModal,
  onCloseCopyModal,
  onCopyFromGame,
  isCopyingPlan = false,
  guestPlayerAction,
  isOnline = true,
  lineupTemplates,
  lineupTemplatesError = null,
  onRefreshLineupTemplates,
  onSaveLineupTemplate,
  onRenameLineupTemplate,
  onDeleteLineupTemplate,
  onApplyLineupTemplate,
  isGamePlanSynced = false,
  isLineupSynced = false,
  arePlannedRotationsLoaded = false,
}: PlanTabProps) {
  const lineupPlayerIds = lineup.filter(l => l.isStarter).map(l => l.playerId);
  const isScheduled = game.status === "scheduled";

  const startingLineupAssignments = useMemo(
    () => lineup.filter(l => l.isStarter),
    [lineup]
  );

  const planner = useGamePlanner(game, team, gamePlan, plannedRotations, startingLineupAssignments);
  const confirm = useConfirm();
  const { version } = useUIVersion();

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ State Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const [rotationConflictMessage, setRotationConflictMessage] = useState<string | null>(null);
  const [rotationErrorMessage, setRotationErrorMessage] = useState<string | null>(null);
  const [cascadeAffectedLabels, setCascadeAffectedLabels] = useState<string[] | null>(null);
  const [localRotationOverrides, setLocalRotationOverrides] = useState<Map<string, PlannedRotation>>(new Map());
  // `new`-version-only: "Rotation timing (advanced)" collapsible, default closed.
  const [advancedTimingOpen, setAdvancedTimingOpen] = useState(false);
  // `new`-version-only: post-generate summary. Armed only on a confirmed, successful
  // onGenerateRotations resolution; the summary itself only renders once `plannedRotations`'
  // content fingerprint has moved on from what was captured at click time (see
  // computeRotationsContentFingerprint above) — never from the handler's boolean return value.
  const [justGeneratedRotations, setJustGeneratedRotations] = useState(false);
  const [fingerprintAtGenerateClick, setFingerprintAtGenerateClick] = useState<string | null>(null);
  // Fresh snapshot taken the moment the post-generate summary is first shown (i.e. once the
  // generated data has actually landed in `plannedRotations`) — NOT the pre-click snapshot above.
  // The summary stays visible only while the current fingerprint still equals this baseline, so it
  // disappears the instant anything changes afterward (a manual edit, another coach's change)
  // instead of being pinned open forever by a stale pre-click comparison.
  const [summaryBaselineFingerprint, setSummaryBaselineFingerprint] = useState<string | null>(null);

  const derivedHalfLength = (gameState.halfLengthMinutes ?? team.halfLengthMinutes) || 30;
  const [halfLengthInput, setHalfLengthInput] = useState<number>(derivedHalfLength);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Refs Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const timelineContainerRef = useRef<HTMLDivElement>(null);
  const selectedPillRef = useRef<HTMLButtonElement>(null);
  const timelineItemsRef = useRef<RotationTimelineItem[]>([]);
  const rotationSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRotationPayloadRef = useRef<{ rotations: PlannedRotation[]; fingerprint: string; changedNumbers: number[] } | null>(null);
  const pendingAfterInflightRef = useRef<{ rotations: PlannedRotation[]; fingerprint: string; changedNumbers: number[] } | null>(null);
  const rotationWriteInflightRef = useRef(false);
  const cascadeIndicatorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const halfLengthEditingRef = useRef(false);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Sync half-length from subscription Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  useEffect(() => {
    if (!halfLengthEditingRef.current) {
      setHalfLengthInput(derivedHalfLength);
    }
  }, [derivedHalfLength]);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Effective planned rotations (local overrides merged with server) Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const effectivePlannedRotations = useMemo(() => {
    if (localRotationOverrides.size === 0) {
      return [...plannedRotations].sort((a, b) => {
        const byRotationNumber = (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0);
        if (byRotationNumber !== 0) return byRotationNumber;
        return (a.gameMinute ?? 0) - (b.gameMinute ?? 0);
      });
    }

    const mergedByKey = new Map<string, PlannedRotation>();
    for (const rotation of plannedRotations) {
      try {
        mergedByKey.set(generateCanonicalKey(rotation.half, rotation.gameMinute, false), rotation);
      } catch {
        // Ignore malformed rows.
      }
    }

    for (const [key, override] of localRotationOverrides.entries()) {
      mergedByKey.set(key, override);
    }

    return Array.from(mergedByKey.values()).sort((a, b) => {
      const byRotationNumber = (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0);
      if (byRotationNumber !== 0) return byRotationNumber;
      return (a.gameMinute ?? 0) - (b.gameMinute ?? 0);
    });
  }, [localRotationOverrides, plannedRotations]);

  // Evict local overrides once the server confirms them.
  useEffect(() => {
    if (localRotationOverrides.size === 0) return;

    const serverByKey = new Map<string, PlannedRotation>();
    for (const rotation of plannedRotations) {
      try {
        serverByKey.set(generateCanonicalKey(rotation.half, rotation.gameMinute, false), rotation);
      } catch {
        // Ignore malformed rows.
      }
    }

    setLocalRotationOverrides((previous) => {
      let changed = false;
      const next = new Map(previous);

      for (const [key, override] of previous.entries()) {
        const serverRotation = serverByKey.get(key);
        if (!serverRotation) {
          next.delete(key);
          changed = true;
          continue;
        }
        if (serverRotation.plannedSubstitutions === override.plannedSubstitutions) {
          next.delete(key);
          changed = true;
        }
      }

      return changed ? next : previous;
    });
  }, [localRotationOverrides, plannedRotations]);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Derived rotation counts Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const rotationsPerHalf =
    halfLengthInput > 0 && planner.draft.rotationIntervalMinutes > 0
      ? Math.max(0, Math.floor(halfLengthInput / planner.draft.rotationIntervalMinutes) - 1)
      : 0;
  const halftimeRotationNumber = rotationsPerHalf + 1;

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Timeline Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const timelineItems = useMemo(
    () => buildRotationTimelineItems(effectivePlannedRotations, halftimeRotationNumber),
    [effectivePlannedRotations, halftimeRotationNumber]
  );

  const selectedKeyCandidate = planner.draft.selectedTimelineKey || timelineItems[0]?.key || "starting";
  const selectedKey = reconcileSelectionKey(timelineItems, selectedKeyCandidate);

  useEffect(() => {
    if (selectedKey !== planner.draft.selectedTimelineKey) {
      planner.selectTimelineKey(selectedKey);
    }
    // planner.selectTimelineKey is stable (no deps in its useCallback); only re-run when the
    // derived key or the stored key actually changes to avoid spurious resets.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, planner.draft.selectedTimelineKey]);

  const selectedTimelineItem = useMemo(
    () => timelineItems.find((item) => item.key === selectedKey) ?? null,
    [selectedKey, timelineItems]
  );

  const selectedRotation = selectedTimelineItem?.rotation ?? null;
  const isStartingSelected = selectedTimelineItem?.variant === 'starting';
  const isHalftimeSelected = selectedTimelineItem?.variant === 'halftime';
  const hasNoPlans = !gamePlan;

  // Keep ref in sync for async callbacks.
  useEffect(() => {
    timelineItemsRef.current = timelineItems;
  }, [timelineItems]);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ H2 seeding Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const isSelectedH2 = selectedTimelineItem?.rotation?.half === 2;

  // Explicit halftime overrides from persisted data/draft (may be partial).
  const explicitHalftimeLineup = externalHalftimeLineup ?? planner.draft.halftimeLineup;

  // H2-only rows for computing lineups seeded from halftime.
  const h2RotationRows = useMemo(
    () =>
      effectivePlannedRotations
        .filter((r) => r.half === 2)
        .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0))
        .map((r) => ({
          rotationNumber: r.rotationNumber ?? 0,
          plannedSubstitutions: (r.plannedSubstitutions as string) ?? "[]",
        })),
    [effectivePlannedRotations]
  );

  const h1RotationRows = useMemo(
    () =>
      effectivePlannedRotations
        .filter((r) => r.half === 1)
        .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0))
        .map((r) => ({
          rotationNumber: r.rotationNumber ?? 0,
          plannedSubstitutions: (r.plannedSubstitutions as string) ?? "[]",
        })),
    [effectivePlannedRotations]
  );

  const endOfFirstHalfLineup = useMemo(() => {
    if (h1RotationRows.length === 0) {
      return new Map(planner.draft.startingLineup);
    }
    const lastH1RotationNumber = h1RotationRows[h1RotationRows.length - 1].rotationNumber;
    return computeLineupAtRotation(planner.draft.startingLineup, h1RotationRows, lastH1RotationNumber);
  }, [planner.draft.startingLineup, h1RotationRows]);

  // H2 must always start from a full lineup: end-of-H1 plus any explicit halftime overrides.
  // explicit override contract: missing key => inherit, non-empty => override, "" => clear
  const effectiveHalftimeLineup = useMemo(
    () => mergeHalftimeLineup(endOfFirstHalfLineup, explicitHalftimeLineup),
    [endOfFirstHalfLineup, explicitHalftimeLineup]
  );

  // ─── Lineup templates ────────────────────────────────────────────────────────
  const [copyModalTab, setCopyModalTab] = useState<"games" | "templates">("games");
  const [templateModal, setTemplateModal] = useState<{ mode: "save" } | { mode: "rename"; template: LineupTemplate } | null>(null);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [skippedTemplateSlots, setSkippedTemplateSlots] = useState<SkippedSlot[] | null>(null);

  const templatesSupported = !!onSaveLineupTemplate && !!onApplyLineupTemplate;
  const isTeamArchived = team.status === "archived";
  const templateWritesBlockedReason = !isOnline
    ? "You're offline. Reconnect to use templates."
    : isTeamArchived
      ? "This team is archived. Templates are read-only."
      : null;
  const applyBlockedReason =
    templateWritesBlockedReason ??
    (planner.isDirty
      ? "Save or discard your unsaved plan changes before applying a template."
      : players.length === 0 || positions.length === 0
        ? "Roster and positions are still loading."
        : null);
  const saveTemplateDisabledReason =
    templateWritesBlockedReason ??
    (planner.isDirty
      ? "Save your plan changes first."
      : !gamePlan || planner.draft.startingLineup.size === 0
        ? "Set a starting lineup and save the plan first."
        : null);

  const handleSubmitTemplate = async (name: string) => {
    if (!templateModal) return;
    if (templateModal.mode === "save") {
      await onSaveLineupTemplate?.(
        serializePlanToTemplate({
          name,
          formationId: team.formationId,
          startingLineup: planner.draft.startingLineup,
          effectiveHalftimeLineup,
          positionIds: positions.map((p) => p.id),
        })
      );
      showSuccess("Template saved");
    } else {
      await onRenameLineupTemplate?.(templateModal.template.id, name);
    }
  };

  const handleDeleteTemplate = async (template: LineupTemplate) => {
    const confirmed = await confirm({
      title: "Delete Template?",
      message: `Delete "${template.name}"? Games that already loaded it are not affected. This cannot be undone.`,
      confirmText: "Delete",
      variant: "danger",
    });
    if (!confirmed) return;
    try {
      await onDeleteLineupTemplate?.(template.id);
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to delete template");
    }
  };

  const handleApplyTemplate = async (_template: LineupTemplate, mapped: TemplateMapResult) => {
    if (!onApplyLineupTemplate) return;
    if (gamePlan) {
      const confirmed = await confirm({
        title: "Replace Existing Plan?",
        message: "This will replace your starting and halftime lineups and clear all rotation substitutions. This cannot be undone.",
        confirmText: "Replace",
        variant: "warning",
      });
      if (!confirmed) return;
    }
    setIsApplyingTemplate(true);
    try {
      await onApplyLineupTemplate({
        startingLineup: mapped.startingLineup,
        halftimeLineup: mapped.halftimeLineup,
      });
      setSkippedTemplateSlots(mapped.skipped.length > 0 ? mapped.skipped : null);
      showSuccess("Lineup applied. Rotations cleared \u2014 tap Generate Rotations.");
      onCloseCopyModal?.();
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to apply template");
    } finally {
      setIsApplyingTemplate(false);
    }
  };

  const rotationRowsForLineup = useMemo(
    () =>
      [...effectivePlannedRotations]
        .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0))
        .map((rotation) => ({
          rotationNumber: rotation.rotationNumber ?? 0,
          plannedSubstitutions: (rotation.plannedSubstitutions as string) ?? "[]",
        })),
    [effectivePlannedRotations]
  );

  const selectedRotationNumber = selectedRotation?.rotationNumber ?? null;

  // Lineup state just BEFORE the selected rotation (seed for diff computation).
  const selectedRotationBeforeLineup = useMemo(() => {
    if (!selectedRotationNumber || selectedRotationNumber <= 0) {
      return new Map(isSelectedH2 ? effectiveHalftimeLineup : planner.draft.startingLineup);
    }
    if (isSelectedH2) {
      return computeLineupAtRotation(effectiveHalftimeLineup, h2RotationRows, selectedRotationNumber - 1);
    }
    return computeLineupAtRotation(planner.draft.startingLineup, rotationRowsForLineup, selectedRotationNumber - 1);
  }, [isSelectedH2, planner.draft.startingLineup, effectiveHalftimeLineup, rotationRowsForLineup, h2RotationRows, selectedRotationNumber]);

  // Lineup state AT the selected rotation (shown in PlannerLineupView).
  const selectedRotationCurrentLineup = useMemo(() => {
    if (!selectedRotationNumber || selectedRotationNumber <= 0) {
      return new Map(isSelectedH2 ? effectiveHalftimeLineup : planner.draft.startingLineup);
    }
    if (isSelectedH2) {
      return computeLineupAtRotation(effectiveHalftimeLineup, h2RotationRows, selectedRotationNumber);
    }
    return computeLineupAtRotation(planner.draft.startingLineup, rotationRowsForLineup, selectedRotationNumber);
  }, [isSelectedH2, planner.draft.startingLineup, effectiveHalftimeLineup, rotationRowsForLineup, h2RotationRows, selectedRotationNumber]);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Computed game parameters Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const halfLengthMinutes = halfLengthInput;
  const hasPendingHalfLengthSave = isScheduled && !readOnly && halfLengthInput !== derivedHalfLength;
  const totalGameMinutes = Math.max(0, halfLengthMinutes * 2);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Synthetic HT sentinel for projected play time Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  const syntheticHtRotation = useMemo(() => {
    if (endOfFirstHalfLineup.size === 0) return null;
    const payload = projectHalftimeRotation(endOfFirstHalfLineup, effectiveHalftimeLineup);
    // Skip sentinel if no actual HT changes - empty subs corrupt play-time calc (gameMinute: 0)
    let htSubs: unknown[] = [];
    try { htSubs = JSON.parse(payload.plannedSubstitutions as string) as unknown[]; } catch { /* ignore */ }
    if (htSubs.length === 0) return null;
    return {
      ...payload,
      id: "",
      gamePlanId: gamePlan?.id ?? "",
      coaches: team.coaches ?? [],
    } as unknown as PlannedRotation;
  }, [endOfFirstHalfLineup, effectiveHalftimeLineup, gamePlan?.id, team.coaches]);

  const effectivePlannedRotationsWithHt = useMemo(() => {
    const htExists = effectivePlannedRotations.some(
      (r) => r.rotationNumber === halftimeRotationNumber
    );
    if (htExists || !syntheticHtRotation) return effectivePlannedRotations;
    return [...effectivePlannedRotations, {
      ...syntheticHtRotation,
      rotationNumber: halftimeRotationNumber,
    }].sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0));
  }, [effectivePlannedRotations, halftimeRotationNumber, syntheticHtRotation]);

  // Projected play time rows (rendered at the bottom).
  const projectedPlayTimeRows = useMemo(() => {
    const playerNameById = new Map<string, string>();
    for (const player of players) {
      const displayName = `${player.firstName ?? ''} ${player.lastName ?? ''}`.trim() || player.id;
      playerNameById.set(player.id, displayName);
    }

    const startingLineupArr = Array.from(planner.draft.startingLineup.entries())
      .filter(([, playerId]) => Boolean(playerId))
      .map(([positionId, playerId]) => ({ positionId, playerId }));

    const sanitizedRotations = effectivePlannedRotationsWithHt.map((rotation) => {
      try {
        const parsed = JSON.parse((rotation.plannedSubstitutions as string) ?? "[]");
        if (Array.isArray(parsed)) return rotation;
      } catch {
        // Fall through.
      }
      return { ...rotation, plannedSubstitutions: "[]" };
    });

    // Issue #119: Normalize the HT rotation for play-time projection.
    // (a) The stored PlannedRotation may have stale or empty plannedSubstitutions when the
    //     halftime lineup was changed via the lineup builder after rotations were generated.
    // (b) The synthetic HT sentinel has gameMinute:0 — normalize to halfLengthMinutes so
    //     calculatePlayTime computes correct segment durations in both H1 and H2.
    const projectionRotations = sanitizedRotations.map((rotation) => {
      if (rotation.rotationNumber !== halftimeRotationNumber) return rotation;
      return {
        ...rotation,
        gameMinute: halfLengthMinutes,
        ...(syntheticHtRotation !== null
          ? { plannedSubstitutions: syntheticHtRotation.plannedSubstitutions }
          : {}),
      };
    });

    const playTimeMap = calculatePlayTime(
      projectionRotations,
      startingLineupArr,
      planner.draft.rotationIntervalMinutes,
      totalGameMinutes
    );

    // Fallback: when no players have play time yet, show all available players with 0m.
    if (playTimeMap.size === 0 && players.length > 0) {
      for (const player of players) {
        playTimeMap.set(player.id, { playerId: player.id, totalMinutes: 0, rotations: [] });
      }
    }

    const rows = Array.from(playTimeMap.values()).map((pt) => ({
      playerId: pt.playerId,
      playerName: playerNameById.get(pt.playerId) ?? `Unknown Player (${pt.playerId})`,  
      totalMinutes: pt.totalMinutes,
      barPercent: 0,
    }));

    const maxMinutes = Math.max(...rows.map((r) => r.totalMinutes), 1);
    for (const row of rows) {
      row.barPercent = Math.round((row.totalMinutes / maxMinutes) * 100);
    }

    return rows.sort((a, b) => b.totalMinutes - a.totalMinutes);
  }, [players, planner.draft.startingLineup, planner.draft.rotationIntervalMinutes, effectivePlannedRotationsWithHt, totalGameMinutes, halfLengthMinutes, syntheticHtRotation, halftimeRotationNumber]);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Callbacks Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

  /** Persists rotation changes to server with in-flight guard and re-schedule on concurrency. */
  const persistRotationChange = useCallback(async (payload: { rotations: PlannedRotation[]; fingerprint: string; changedNumbers: number[] }) => {
    if (rotationWriteInflightRef.current) {
      pendingAfterInflightRef.current = payload;
      return;
    }
    if (!onUpdatePlannedRotations) return;

    rotationWriteInflightRef.current = true;
    try {
      const result = await onUpdatePlannedRotations({
        expectedFingerprint: payload.fingerprint,
        plannedRotations: payload.rotations,
      });

      if (result.status === "conflict") {
        setRotationConflictMessage(result.conflictReason ?? "Plan changed remotely. Review latest data and retry.");
        setLocalRotationOverrides((prev) => {
          const next = new Map(prev);
          for (const rotation of payload.rotations) {
            try { next.delete(generateCanonicalKey(rotation.half, rotation.gameMinute, false)); } catch { /* ignore */ }
          }
          return next;
        });
      } else {
        setRotationConflictMessage(null);
        setRotationErrorMessage(null);
        const affectedLabels = payload.changedNumbers
          .slice(1)
          .map((rotNum) => {
            const item = timelineItemsRef.current.find((i) => i.rotation?.rotationNumber === rotNum);
            return item?.label ?? `R${rotNum}`;
          });
        if (affectedLabels.length > 0) setCascadeAffectedLabels(affectedLabels);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to save rotation.";
      setRotationErrorMessage(message);
      setLocalRotationOverrides((prev) => {
        const next = new Map(prev);
        for (const rotation of payload.rotations) {
          try { next.delete(generateCanonicalKey(rotation.half, rotation.gameMinute, false)); } catch { /* ignore */ }
        }
        return next;
      });
    } finally {
      rotationWriteInflightRef.current = false;
      const pending = pendingAfterInflightRef.current;
      if (pending) {
        pendingAfterInflightRef.current = null;
        void persistRotationChange(pending);
      }
    }
  }, [onUpdatePlannedRotations]);

  /** Immediate-save for starting lineup position assignment. */
  const handleStartingLineupChange = useCallback(
    async (positionId: string, playerId: string) => {
      if (!isScheduled || readOnly) return;
      const newLineup = applyUniqueAssignment(planner.draft.startingLineup, positionId, playerId);
      await planner.updateStartingLineup(newLineup);
    },
    [isScheduled, readOnly, planner]
  );

  /**
   * Internal: persists a new effective halftime lineup via the explicit-override contract.
   * Derives the minimal override map (including "" sentinels for cleared positions),
   * saves it, and cascades H2 rotations so playerOutId labels stay consistent.
   */
  const applyHalftimeLineupChange = useCallback(
    async (nextEffectiveLineup: Map<string, string>) => {
      // Derive minimal explicit overrides; "" = explicit clear sentinel.
      const nextExplicitOverrides = deriveExplicitOverrides(nextEffectiveLineup, endOfFirstHalfLineup);
      if (externalOnHalftimeLineupChange) {
        await externalOnHalftimeLineupChange(nextExplicitOverrides);
      } else {
        await planner.updateHalftimeLineup(nextExplicitOverrides);
      }
      // Cascade H2 rotations so their playerOutId values stay consistent with the
      // new halftime lineup. Without this, stale subs overwrite the new halftime
      // assignment when H2 lineups are computed. (Rule 1.4 — halftime is the only
      // GK substitution point.)
      if (onUpdatePlannedRotations) {
        const sortedH2 = effectivePlannedRotations
          .filter((r) => r.half === 2)
          .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0));
        if (sortedH2.length > 0) {
          const firstH2 = sortedH2[0];
          let firstH2Subs: PlannedSubstitution[] = [];
          try {
            const parsed = JSON.parse((firstH2.plannedSubstitutions as string) ?? "[]");
            if (Array.isArray(parsed)) firstH2Subs = parsed as PlannedSubstitution[];
          } catch {
            // Leave empty — cascade still rebinds downstream rotations.
          }
          // Rebind each sub's playerOutId to whoever is NOW in that position.
          // Use "" for cleared positions so stale playerOut labels do not persist.
          const reboundFirstH2Subs = firstH2Subs.map((sub) => ({
            ...sub,
            playerOutId: nextEffectiveLineup.get(sub.positionId) ?? "",
          }));
          const cascadeResult = applyRotationEditWithSameHalfCascade(
            planner.draft.startingLineup,
            effectivePlannedRotations,
            firstH2.rotationNumber ?? 0,
            reboundFirstH2Subs,
            nextEffectiveLineup,
          );
          if (cascadeResult.changedRotationNumbers.length > 0) {
            setLocalRotationOverrides((prev) => {
              const next = new Map(prev);
              for (const rotNum of cascadeResult.changedRotationNumbers) {
                const updated = cascadeResult.rotations.find((r) => r.rotationNumber === rotNum);
                if (!updated) continue;
                try {
                  const key = generateCanonicalKey(updated.half, updated.gameMinute, false);
                  const serverRot = plannedRotations.find((r) => r.rotationNumber === rotNum);
                  if (serverRot?.plannedSubstitutions === updated.plannedSubstitutions) {
                    next.delete(key);
                  } else {
                    next.set(key, updated);
                  }
                } catch {
                  /* ignore malformed keys */
                }
              }
              return next;
            });
            void persistRotationChange({
              rotations: cascadeResult.rotations,
              fingerprint: planner.remoteFingerprint,
              changedNumbers: cascadeResult.changedRotationNumbers,
            });
          }
        }
      }
    },
    [
      endOfFirstHalfLineup,
      externalOnHalftimeLineupChange,
      planner,
      onUpdatePlannedRotations,
      effectivePlannedRotations,
      plannedRotations,
      persistRotationChange,
    ]
  );

  /** Immediate-save for halftime lineup position assignment. */
  const handleHtPositionChange = useCallback(
    async (positionId: string, playerId: string) => {
      if (!isScheduled || readOnly) return;
      const nextEffectiveLineup = applyUniqueAssignment(effectiveHalftimeLineup, positionId, playerId);
      await applyHalftimeLineupChange(nextEffectiveLineup);
    },
    [isScheduled, readOnly, effectiveHalftimeLineup, applyHalftimeLineupChange]
  );

  /** Clears all halftime position assignments after confirmation. Halftime-only. */
  const handleClearHalftimeLineup = useCallback(async () => {
    if (!isScheduled || readOnly) return;
    const confirmed = await confirm({
      title: "Clear Halftime Lineup",
      message: "Remove all players from the halftime lineup? H2 rotations will also be updated.",
      confirmText: "Clear All",
      variant: "warning",
    });
    if (!confirmed) return;
    await applyHalftimeLineupChange(new Map());
  }, [isScheduled, readOnly, confirm, applyHalftimeLineupChange]);

  /** Debounced (300 ms) immediate-save for rotation slot changes. */
  const handleRotationPositionChange = useCallback(
    (positionId: string, playerId: string) => {
      if (!isScheduled || readOnly || selectedRotationNumber == null || !onUpdatePlannedRotations) return;
      const newRotationLineup = applyUniqueAssignment(selectedRotationCurrentLineup, positionId, playerId);
      const editedSubs = computeLineupDiff(selectedRotationBeforeLineup, newRotationLineup);

      // H2 cascade seed: project halftime lineup from H1 rotations + HT override.
      let h2CascadeSeed: Map<string, string> | undefined;
      if (isSelectedH2) {
        const seed = new Map(endOfFirstHalfLineup);
        for (const [posId, pid] of effectiveHalftimeLineup.entries()) {
          if (pid) { seed.set(posId, pid); } else { seed.delete(posId); }
        }
        h2CascadeSeed = seed.size > 0 ? seed : undefined;
      }

      const cascadeResult = applyRotationEditWithSameHalfCascade(
        planner.draft.startingLineup,
        effectivePlannedRotations,
        selectedRotationNumber,
        editedSubs,
        h2CascadeSeed ?? effectiveHalftimeLineup,
      );

      setLocalRotationOverrides((prev) => {
        const next = new Map(prev);
        for (const rotNum of cascadeResult.changedRotationNumbers) {
          const updated = cascadeResult.rotations.find((r) => r.rotationNumber === rotNum);
          if (!updated) continue;
          try {
            const key = generateCanonicalKey(updated.half, updated.gameMinute, false);
            const serverRot = plannedRotations.find((r) => r.rotationNumber === rotNum);
            if (serverRot?.plannedSubstitutions === updated.plannedSubstitutions) { next.delete(key); } else { next.set(key, updated); }
          } catch { /* ignore */ }
        }
        return next;
      });

      const newPayload = {
        rotations: cascadeResult.rotations,
        fingerprint: planner.remoteFingerprint,
        changedNumbers: cascadeResult.changedRotationNumbers,
      };
      pendingRotationPayloadRef.current = newPayload;
      if (rotationSaveTimerRef.current !== null) clearTimeout(rotationSaveTimerRef.current);
      rotationSaveTimerRef.current = setTimeout(() => {
        rotationSaveTimerRef.current = null;
        const p = pendingRotationPayloadRef.current;
        if (p) { pendingRotationPayloadRef.current = null; void persistRotationChange(p); }
      }, 300);
    },
    [
      isScheduled, readOnly, selectedRotationNumber, onUpdatePlannedRotations,
      selectedRotationCurrentLineup, selectedRotationBeforeLineup,
      isSelectedH2, planner.draft.startingLineup, planner.remoteFingerprint,
      effectivePlannedRotations, effectiveHalftimeLineup, plannedRotations, persistRotationChange,
      endOfFirstHalfLineup,
    ]
  );

  /** Resets a rotation back to its last server-confirmed state. */
  const handleResetRotation = useCallback(
    async (rotationNumber: number) => {
      if (!isScheduled || readOnly || !onUpdatePlannedRotations) return;
      const originalRotation = plannedRotations.find((r) => r.rotationNumber === rotationNumber);
      if (!originalRotation) return;
      if (rotationSaveTimerRef.current !== null) {
        clearTimeout(rotationSaveTimerRef.current);
        rotationSaveTimerRef.current = null;
        pendingRotationPayloadRef.current = null;
      }
      try {
        const result = await onUpdatePlannedRotations({
          expectedFingerprint: planner.remoteFingerprint,
          plannedRotations: effectivePlannedRotations.map((r) =>
            r.rotationNumber === rotationNumber ? originalRotation : r
          ),
        });
        if (result.status === "ok") {
          setLocalRotationOverrides((prev) => {
            const next = new Map(prev);
            try { next.delete(generateCanonicalKey(originalRotation.half, originalRotation.gameMinute, false)); } catch { /* ignore */ }
            return next;
          });
          setCascadeAffectedLabels(null);
        }
      } catch (err) {
        setRotationErrorMessage(err instanceof Error ? err.message : "Failed to reset rotation.");
      }
    },
    [isScheduled, readOnly, onUpdatePlannedRotations, plannedRotations, effectivePlannedRotations, planner.remoteFingerprint]
  );

  // Auto-clear cascade indicator after 4 seconds.
  useEffect(() => {
    if (!cascadeAffectedLabels) return;
    if (cascadeIndicatorTimerRef.current) clearTimeout(cascadeIndicatorTimerRef.current);
    cascadeIndicatorTimerRef.current = setTimeout(() => { setCascadeAffectedLabels(null); }, 4000);
    return () => { if (cascadeIndicatorTimerRef.current) clearTimeout(cascadeIndicatorTimerRef.current); };
  }, [cascadeAffectedLabels]);

  const handleSavePlan = useCallback(async () => {
    if (!isScheduled || readOnly) return;
    setIsSavingPlan(true);
    try {
      // Capture immutable snapshots before any async work.
      const snapshotHalfLength = Math.max(1, Math.min(99, halfLengthInput));
      const snapshotInterval = planner.draft.rotationIntervalMinutes;
      const hasPendingHalfLengthChange = halfLengthInput !== derivedHalfLength;
      const hasPendingRotationIntervalChange =
        planner.draft.rotationIntervalMinutes !== (gamePlan?.rotationIntervalMinutes ?? 10);
      const scheduleAffectingChange = hasPendingHalfLengthChange || hasPendingRotationIntervalChange;
      if (hasPendingHalfLengthChange) {
        halfLengthEditingRef.current = false;
        setHalfLengthInput(snapshotHalfLength);
        if (onHalfLengthChange) {
          await onHalfLengthChange(snapshotHalfLength);
        }
      }
      const isNewPlan = !gamePlan;
      if (planner.isDirty || isNewPlan) {
        await planner.savePlan();
      }

      if ((scheduleAffectingChange || isNewPlan) && onEnsureRotationSchedule) {
        await onEnsureRotationSchedule({ halfLengthMinutes: snapshotHalfLength, rotationIntervalMinutes: snapshotInterval });
      }
    } finally {
      setIsSavingPlan(false);
    }
  }, [
    isScheduled,
    readOnly,
    gamePlan,
    planner,
    halfLengthInput,
    derivedHalfLength,
    onHalfLengthChange,
    onEnsureRotationSchedule,
  ]);

  const handleRotationIntervalChange = useCallback(
    async (minutes: number) => {
      if (!isScheduled || readOnly) return;
      const clamped = Math.max(1, Math.min(99, minutes));
      await planner.updateRotationInterval(clamped);
      if (onIntervalChange) {
        await onIntervalChange(clamped);
      }
    },
    [isScheduled, planner, onIntervalChange, readOnly]
  );

  const saveHalfLength = useCallback(
    async (value: number) => {
      if (game.status !== 'scheduled') return;
      const clamped = Math.max(1, Math.min(99, value));
      setHalfLengthInput(clamped);
      if (onHalfLengthChange) {
        await onHalfLengthChange(clamped);
      }
    },
    [game.status, onHalfLengthChange]
  );

  const handleResetHalfLengthToDefault = useCallback(async () => {
    await saveHalfLength(team.halfLengthMinutes ?? 30);
  }, [saveHalfLength, team.halfLengthMinutes]);

  // ─── Auto-apply rotation settings (Req 1/2) ──────────────────────────────
  // Both the mount effect (Req 1, below) and the dial (Req 2, below) funnel
  // through this one helper so save-then-generate-then-feedback stays a single
  // code path. See docs/plans/AUTO-APPLY-ROTATION-PLAN.md.
  const [isApplyingIntensity, setIsApplyingIntensity] = useState(false);
  // U1/Minor b: which dial button is mid-flight, for its own "Applying…" label.
  const [pendingIntensityButton, setPendingIntensityButton] = useState<RotationIntensity | null>(null);
  // U2: aria-live="polite" announcement text for both auto-apply paths.
  const [liveStatusMessage, setLiveStatusMessage] = useState('');
  // U2: set true right after an auto-apply's generate call resolves, so the
  // refinement effect below knows to append a fresh rotation count.
  const pendingLiveCountRef = useRef(false);
  // A1/A3: latches once the mount effect's auto-apply attempt actually starts.
  const autoApplyAttemptedRef = useRef(false);

  const applyRotationSettingsAndGenerate = useCallback(async (
    minutes: number,
    trigger: 'auto-mount' | 'auto-dial',
    intensityLabel?: string,
  ) => {
    if (!isScheduled || readOnly || !onGenerateRotations || isApplyingIntensity) return;
    setIsApplyingIntensity(true);
    try {
      const saved = await planner.savePlan({ rotationIntervalMinutes: minutes });
      if (!saved) return; // another save/generate was already in flight; abort cleanly
      const snapshot = {
        startingLineup: new Map(planner.draft.startingLineup),
        halftimeLineup: new Map(effectiveHalftimeLineup),
        halfLengthMinutes: halfLengthInput,
        rotationIntervalMinutes: minutes,
      };
      await onGenerateRotations({ skipConfirm: true, trigger, plannerSnapshot: snapshot });
      // U1: distinct, trigger-specific success feedback — the dial gets its own
      // brief toast naming the intensity; the mount effect stays fully silent
      // (GameManagement.tsx already suppresses the generic recalculate toast
      // for both auto triggers per file 3 — this is the ONLY visible success
      // toast for the dial path).
      if (trigger === 'auto-dial' && intensityLabel) {
        showSuccess(`Rotation plan updated — ${intensityLabel}`);
      }
      // U2: aria-live announcement for BOTH auto paths, independent of the
      // toast above. Rotation count isn't known synchronously here (the
      // generate call's effects land via the `plannedRotations` subscription
      // on a later render) — set an immediate message without a count, then
      // let the effect below (watching `plannedRotations.length`) refine it
      // once the fresher count arrives.
      setLiveStatusMessage(
        trigger === 'auto-dial'
          ? `Rotation plan updated to ${intensityLabel ?? 'selected intensity'}`
          : 'Rotation plan generated'
      );
      pendingLiveCountRef.current = true; // tell the refinement effect below a count update is expected
    } catch (err) {
      // savePlan already calls showError + rethrows on failure (useGamePlanner.ts) —
      // do NOT call showError again here, that would double-toast the same failure.
      // Just log and let the attempt end; the mount effect's A3 isMutating-gated
      // re-fire (or the manual "Regenerate Rotations" button) remains the recovery path.
      console.error('applyRotationSettingsAndGenerate failed', err);
    } finally {
      setIsApplyingIntensity(false);
      setPendingIntensityButton(null);
    }
  }, [isScheduled, readOnly, onGenerateRotations, isApplyingIntensity, planner, effectiveHalftimeLineup, halfLengthInput]);

  // U2 refinement: once a generate just ran (pendingLiveCountRef) and a fresh
  // plannedRotations count lands, append it to the live message so screen
  // readers get the count without the helper having to block on the
  // subscription round-trip. Doesn't re-fire on unrelated rotation-count
  // changes (e.g. a manual "Regenerate Rotations" click), only right after an
  // auto-apply path set the flag.
  useEffect(() => {
    if (!pendingLiveCountRef.current) return;
    pendingLiveCountRef.current = false;
    setLiveStatusMessage((prev) => `${prev}, ${plannedRotations.length} rotations`);
  }, [plannedRotations.length]);

  // Req 1 — auto-apply on mount (A1/A3 — FINAL design). Invariant, stated
  // explicitly: this effect never creates a GamePlan. It requires
  // `gamePlan != null` as part of eligibility and only ever calls
  // applyRotationSettingsAndGenerate, whose savePlan({ rotationIntervalMinutes })
  // call runs against that already-existing plan (an update, not a create) —
  // because by the time this condition is true, the pill-tap path
  // (updateStartingLineup) has already created the row. If `gamePlan` is still
  // `null` (a genuinely blank scheduled game, zero lineup taps yet), the effect
  // is simply ineligible and does nothing; there is no code path in this effect
  // that originates a GamePlan.
  const fieldSize = team.maxPlayersOnField || positions.length;

  useEffect(() => {
    if (version !== "new" || !isScheduled || readOnly) return;
    if (autoApplyAttemptedRef.current) return;
    if (!isGamePlanSynced || !isLineupSynced || !arePlannedRotationsLoaded) return;
    if (gamePlan == null) return; // no plan exists yet — nothing to generate onto; this effect never creates one
    if (plannedRotations.length > 0) return; // a plan with rotations already exists; never touch it
    if (planner.draft.startingLineup.size < fieldSize) return; // lineup not complete yet; keep re-checking
    if (planner.isMutating) return; // A3: a mutator (e.g. the pill tap that just created `gamePlan`) is still in flight
    autoApplyAttemptedRef.current = true; // latch only now that an attempt is actually starting
    void applyRotationSettingsAndGenerate(
      mapIntensityToRotationInterval("normal", halfLengthInput),
      'auto-mount' // U1: fully-silent background trigger — no toast, aria-live only
    );
  }, [
    version, isScheduled, readOnly,
    isGamePlanSynced, isLineupSynced, arePlannedRotationsLoaded,
    gamePlan, plannedRotations.length, planner.draft.startingLineup.size, fieldSize,
    planner.isMutating, halfLengthInput, applyRotationSettingsAndGenerate,
  ]);

  // Req 2 — dial auto-apply. Passes the tapped preset's display label through
  // to the shared helper so it can show its own distinct success toast, and
  // tracks which specific button is mid-flight for its own "Applying…" label.
  const handleIntensitySelect = useCallback((intensity: RotationIntensity, label: string) => {
    if (!isScheduled || readOnly || isApplyingIntensity) return;
    const minutes = mapIntensityToRotationInterval(intensity, halfLengthInput);
    setPendingIntensityButton(intensity); // Minor (b): which button shows "Applying…"
    void (async () => {
      try {
        await planner.updateRotationInterval(minutes); // local UI sync only
        await applyRotationSettingsAndGenerate(minutes, 'auto-dial', label);
      } finally {
        // applyRotationSettingsAndGenerate already clears this on its own
        // success/failure paths, but if updateRotationInterval itself throws
        // (or applyRotationSettingsAndGenerate's own early-return guard fires
        // before its try block), nothing else would — leaving this button
        // stuck on "Applying…" forever.
        setPendingIntensityButton(null);
      }
    })();
  }, [isScheduled, readOnly, isApplyingIntensity, halfLengthInput, planner, applyRotationSettingsAndGenerate]);

  /**
   * Triggers rotation generation and, only once it resolves `true` (a confirmed, successful
   * write), captures the pre-click fingerprint of `plannedRotations` so the post-generate
   * summary can detect when the server/subscription has actually caught up (`new` version only).
   */
  const handleGenerateClick = useCallback(() => {
    if (!onGenerateRotations) return;
    const fingerprintBeforeClick = computeRotationsContentFingerprint(plannedRotations);
    void onGenerateRotations({
      plannerSnapshot: {
        startingLineup: new Map(planner.draft.startingLineup),
        halftimeLineup: new Map(effectiveHalftimeLineup),
        halfLengthMinutes: halfLengthInput,
        rotationIntervalMinutes: planner.draft.rotationIntervalMinutes,
      },
    }).then((succeeded) => {
      if (succeeded) {
        setFingerprintAtGenerateClick(fingerprintBeforeClick);
        setJustGeneratedRotations(true);
      }
    });
  }, [onGenerateRotations, plannedRotations, planner.draft.startingLineup, effectiveHalftimeLineup, halfLengthInput, planner.draft.rotationIntervalMinutes]);

  const currentRotationsFingerprint = useMemo(
    () => computeRotationsContentFingerprint(plannedRotations),
    [plannedRotations]
  );

  // Once the just-clicked generate's data has landed (current fingerprint has moved on from the
  // pre-click snapshot), capture that as the new baseline the summary will be compared against
  // going forward — detecting "arrival" is a one-time transition, not an ongoing comparison.
  useEffect(() => {
    if (
      justGeneratedRotations &&
      fingerprintAtGenerateClick !== null &&
      currentRotationsFingerprint !== fingerprintAtGenerateClick
    ) {
      setSummaryBaselineFingerprint(currentRotationsFingerprint);
      setJustGeneratedRotations(false);
      setFingerprintAtGenerateClick(null);
    }
  }, [justGeneratedRotations, fingerprintAtGenerateClick, currentRotationsFingerprint]);

  // Once anything changes the content away from the baseline captured above (a manual edit,
  // another coach's change), forget the baseline so the summary doesn't reappear by coincidence.
  useEffect(() => {
    if (summaryBaselineFingerprint !== null && currentRotationsFingerprint !== summaryBaselineFingerprint) {
      setSummaryBaselineFingerprint(null);
    }
  }, [summaryBaselineFingerprint, currentRotationsFingerprint]);

  const showGeneratedSummary =
    version === "new" &&
    summaryBaselineFingerprint !== null &&
    currentRotationsFingerprint === summaryBaselineFingerprint;

  const generatedSummaryRows = useMemo(() => {
    if (!showGeneratedSummary) return [];
    return [...plannedRotations]
      .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0))
      .map((rotation) => {
        let subCount = 0;
        try {
          const parsed = JSON.parse((rotation.plannedSubstitutions as string) ?? "[]");
          if (Array.isArray(parsed)) subCount = parsed.length;
        } catch {
          // Leave subCount at 0 for malformed rows.
        }
        const timelineItem = timelineItems.find(
          (item) => item.rotation?.rotationNumber === rotation.rotationNumber
        );
        return {
          rotationNumber: rotation.rotationNumber ?? 0,
          gameMinute: rotation.gameMinute ?? 0,
          subCount,
          timelineKey: timelineItem?.key ?? null,
          label: timelineItem?.label ?? `R${rotation.rotationNumber ?? 0}`,
        };
      });
  }, [showGeneratedSummary, plannedRotations, timelineItems]);

  /** Exports the current rotation plan as a CSV file and triggers a browser download. */
  const handleExportPlan = useCallback(() => {
    if (!gamePlan) return;

    const exportHalfLength = Math.max(1, halfLengthInput || derivedHalfLength || 30);

    const h1Rotations = effectivePlannedRotations
      .filter((r) => r.half === 1)
      .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0));
    const h2Rotations = effectivePlannedRotations
      .filter((r) => r.half === 2)
      .sort((a, b) => (a.rotationNumber ?? 0) - (b.rotationNumber ?? 0));
    const h2VisibleRotations = h2Rotations.filter((r) => {
      if (typeof r.gameMinute !== "number") return true;
      return r.gameMinute > exportHalfLength;
    });

    const h1Rows = h1Rotations.map((r) => ({
      rotationNumber: r.rotationNumber ?? 0,
      plannedSubstitutions: (r.plannedSubstitutions as string) ?? "[]",
    }));
    const h2Rows = h2Rotations.map((r) => ({
      rotationNumber: r.rotationNumber ?? 0,
      plannedSubstitutions: (r.plannedSubstitutions as string) ?? "[]",
    }));

    const columns: RotationPlanColumn[] = [];
    columns.push({ label: "Start", lineup: new Map(planner.draft.startingLineup) });

    for (const [index, rot] of h1Rotations.entries()) {
      const rotNum = rot.rotationNumber ?? 0;
      const lineup = computeLineupAtRotation(planner.draft.startingLineup, h1Rows, rotNum);
      columns.push({ label: `R${index + 1} ${rot.gameMinute ?? "?"}′`, lineup });
    }

    columns.push({ label: `HT ${exportHalfLength}′`, lineup: new Map(effectiveHalftimeLineup) });

    const h2LabelOffset = h1Rotations.length;
    for (const [index, rot] of h2VisibleRotations.entries()) {
      const rotNum = rot.rotationNumber ?? 0;
      const lineup = computeLineupAtRotation(effectiveHalftimeLineup, h2Rows, rotNum);
      columns.push({ label: `R${h2LabelOffset + index + 1} ${rot.gameMinute ?? "?"}′`, lineup });
    }

    const playersById = new Map<string, string>();
    for (const player of players) {
      playersById.set(
        player.id,
        `${player.firstName ?? ""} ${player.lastName ?? ""}`.trim() || player.id
      );
    }

    exportRotationPlanLocally({
      fileStem: `game-${game.id}`,
      positions: positions.map((p) => ({
        id: p.id,
        positionName: p.positionName ?? p.abbreviation ?? p.id,
      })),
      columns,
      playTimeRows: projectedPlayTimeRows.map((r) => ({
        playerName: r.playerName,
        totalMinutes: r.totalMinutes,
      })),
      playersById,
    });
  }, [
    gamePlan,
    planner.draft.startingLineup,
    effectivePlannedRotations,
    effectiveHalftimeLineup,
    players,
    positions,
    projectedPlayTimeRows,
    game.id,
    halfLengthInput,
    derivedHalfLength,
  ]);

  const requestTimelineSelection = useCallback((nextKey: string): boolean => {
    if (nextKey === selectedKey) return true;

    // Flush any pending debounced rotation write before navigating away.
    if (rotationSaveTimerRef.current !== null) {
      clearTimeout(rotationSaveTimerRef.current);
      rotationSaveTimerRef.current = null;
      const payload = pendingRotationPayloadRef.current;
      if (payload) {
        pendingRotationPayloadRef.current = null;
        void persistRotationChange(payload);
      }
    }

    planner.selectTimelineKey(nextKey);
    return true;
  }, [planner, selectedKey, persistRotationChange]);

  const handleTimelineKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!selectedKey || timelineItems.length === 0) return;

    const keys = timelineItems.map((item) => item.key);
    const currentIndex = keys.indexOf(selectedKey);
    let nextIndex = currentIndex;

    if (e.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % keys.length;
      e.preventDefault();
    } else if (e.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + keys.length) % keys.length;
      e.preventDefault();
    } else if (e.key === "Home") {
      nextIndex = 0;
      e.preventDefault();
    } else if (e.key === "End") {
      nextIndex = keys.length - 1;
      e.preventDefault();
    }

    if (nextIndex !== currentIndex) {
      const nextKey = keys[nextIndex];
      const didSelect = requestTimelineSelection(nextKey);
      if (!didSelect) return;
      setTimeout(() => {
        const pill = timelineContainerRef.current?.querySelector(
          `[data-timeline-key="${nextKey}"]`
        ) as HTMLButtonElement;
        if (pill) {
          pill.focus({ preventScroll: true });
          pill.scrollIntoView({ inline: "nearest", block: "nearest" });
        }
      }, 0);
    }
  }, [selectedKey, timelineItems, requestTimelineSelection]);

  // Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Render Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬
  return (
    <div className="plan-tab">
      {/* 1. Read-only banner */}
      {readOnly && (
        <div className="plan-tab__readonly-banner" role="note">
          Game in progress &mdash; plan is read-only during live play.
        </div>
      )}

      {/* 2. Rotation Settings card */}
      {isScheduled && !readOnly && (
        <div className="rotation-settings-card">
          <h3>Rotation Settings</h3>

          {version === "new" ? (
            <>
              {(() => {
                const activeIntensity = inferIntensityFromRotationSettings(
                  planner.draft.rotationIntervalMinutes,
                  halfLengthInput,
                );
                const INTENSITY_OPTIONS: { intensity: RotationIntensity; label: string }[] = [
                  { intensity: "light", label: "Lightly" },
                  { intensity: "normal", label: "Normally" },
                  { intensity: "often", label: "Often" },
                ];
                return (
                  <div className="rotation-intensity-dial">
                    <div
                      className="rotation-intensity-dial__options"
                      role="group"
                      aria-label="Rotation frequency"
                    >
                      {INTENSITY_OPTIONS.map(({ intensity, label }) => (
                        <button
                          key={intensity}
                          type="button"
                          className={`rotation-intensity-dial__option${
                            activeIntensity === intensity ? " rotation-intensity-dial__option--active" : ""
                          }`}
                          aria-pressed={activeIntensity === intensity}
                          disabled={isApplyingIntensity || isRecalculating}
                          onClick={() => handleIntensitySelect(intensity, label)}
                        >
                          {pendingIntensityButton === intensity ? "Applying…" : label}
                        </button>
                      ))}
                    </div>
                    {activeIntensity === undefined && (
                      <p className="rotation-intensity-dial__custom-note">
                        Custom &mdash; see Advanced settings below for your exact values.
                      </p>
                    )}
                    {/* U2: aria-live status region for both auto-apply paths (mount + dial),
                        reusing this file's existing role="status" aria-live="polite" pattern. */}
                    <div className="sr-only" role="status" aria-live="polite">{liveStatusMessage}</div>
                  </div>
                );
              })()}
            <div className="rotation-advanced-disclosure">
              <button
                type="button"
                className="btn-secondary rotation-advanced-toggle"
                aria-expanded={advancedTimingOpen}
                onClick={() => setAdvancedTimingOpen((prev) => !prev)}
              >
                Rotation timing (advanced) {advancedTimingOpen ? "▲" : "▼"}
              </button>
              {advancedTimingOpen && (
                <div className="rotation-advanced-content">
                  <div className="rotation-stepper-row">
                    <div className="rotation-stepper">
                      <label htmlFor="half-length-input" className="planner-setup-label">
                        Half length (minutes)
                      </label>
                      <div className="rotation-stepper-controls">
                        <button
                          type="button"
                          className="rotation-stepper-btn"
                          aria-label="Decrease half length"
                          onClick={() => void saveHalfLength(halfLengthInput - 1)}
                          disabled={halfLengthInput <= 1}
                        >
                          &minus;
                        </button>
                        <input
                          id="half-length-input"
                          type="number"
                          min="1"
                          max="99"
                          inputMode="numeric"
                          value={halfLengthInput}
                          className="rotation-stepper-input"
                          onChange={(e) => {
                            const val = parseInt(e.currentTarget.value, 10);
                            if (!isNaN(val)) setHalfLengthInput(val);
                          }}
                          onBlur={(e) => {
                            const val = parseInt(e.currentTarget.value, 10);
                            if (!isNaN(val)) void saveHalfLength(val);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              halfLengthEditingRef.current = false;
                              void saveHalfLength(halfLengthInput);
                              e.currentTarget.blur();
                            }
                          }}
                          onFocus={() => { halfLengthEditingRef.current = true; }}
                        />
                        <button
                          type="button"
                          className="rotation-stepper-btn"
                          aria-label="Increase half length"
                          onClick={() => void saveHalfLength(halfLengthInput + 1)}
                          disabled={halfLengthInput >= 99}
                        >
                          +
                        </button>
                      </div>
                    </div>
                    {halfLengthInput !== (team.halfLengthMinutes ?? 30) && (
                      <button
                        type="button"
                        className="half-length-reset-btn"
                        onClick={handleResetHalfLengthToDefault}
                      >
                        Reset to team default ({team.halfLengthMinutes ?? 30} min)
                      </button>
                    )}
                  </div>

                  <div className="rotation-stepper-row">
                    <div className="rotation-stepper">
                      <label className="planner-setup-label">Rotations / half</label>
                      <div className="rotation-stepper-controls" aria-live="polite">
                        <span className="rotation-derived-value">
                          {rotationsPerHalf}
                        </span>
                      </div>
                    </div>

                    <div className="rotation-stepper">
                      <label htmlFor="rotation-interval-input" className="planner-setup-label">
                        Every (min)
                      </label>
                      <div className="rotation-stepper-controls">
                        <button
                          type="button"
                          className="rotation-stepper-btn"
                          aria-label="Decrease rotation interval"
                          onClick={() => void handleRotationIntervalChange(planner.draft.rotationIntervalMinutes - 1)}
                          disabled={planner.draft.rotationIntervalMinutes <= 1}
                        >
                          &minus;
                        </button>
                        <input
                          id="rotation-interval-input"
                          type="number"
                          min="1"
                          max="99"
                          inputMode="numeric"
                          value={planner.draft.rotationIntervalMinutes}
                          className="rotation-stepper-input"
                          onChange={(e) => {
                            const val = parseInt(e.currentTarget.value, 10);
                            if (!isNaN(val)) {
                              void handleRotationIntervalChange(val);
                            }
                          }}
                          onBlur={(e) => {
                            const val = parseInt(e.currentTarget.value, 10);
                            if (!isNaN(val)) void handleRotationIntervalChange(val);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              const val = parseInt(e.currentTarget.value, 10);
                              if (!isNaN(val)) void handleRotationIntervalChange(val);
                              e.currentTarget.blur();
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="rotation-stepper-btn"
                          aria-label="Increase rotation interval"
                          onClick={() => void handleRotationIntervalChange(planner.draft.rotationIntervalMinutes + 1)}
                          disabled={planner.draft.rotationIntervalMinutes >= 99}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            </>
          ) : (
            // UI-VERSION-CLASSIC: Half length / Every (min) always visible, no disclosure.
            <>
              <div className="rotation-stepper-row">
                <div className="rotation-stepper">
                  <label htmlFor="half-length-input" className="planner-setup-label">
                    Half length (minutes)
                  </label>
                  <div className="rotation-stepper-controls">
                    <button
                      type="button"
                      className="rotation-stepper-btn"
                      aria-label="Decrease half length"
                      onClick={() => void saveHalfLength(halfLengthInput - 1)}
                      disabled={halfLengthInput <= 1}
                    >
                      &minus;
                    </button>
                    <input
                      id="half-length-input"
                      type="number"
                      min="1"
                      max="99"
                      inputMode="numeric"
                      value={halfLengthInput}
                      className="rotation-stepper-input"
                      onChange={(e) => {
                        const val = parseInt(e.currentTarget.value, 10);
                        if (!isNaN(val)) setHalfLengthInput(val);
                      }}
                      onBlur={(e) => {
                        const val = parseInt(e.currentTarget.value, 10);
                        if (!isNaN(val)) void saveHalfLength(val);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          halfLengthEditingRef.current = false;
                          void saveHalfLength(halfLengthInput);
                          e.currentTarget.blur();
                        }
                      }}
                      onFocus={() => { halfLengthEditingRef.current = true; }}
                    />
                    <button
                      type="button"
                      className="rotation-stepper-btn"
                      aria-label="Increase half length"
                      onClick={() => void saveHalfLength(halfLengthInput + 1)}
                      disabled={halfLengthInput >= 99}
                    >
                      +
                    </button>
                  </div>
                </div>
                {halfLengthInput !== (team.halfLengthMinutes ?? 30) && (
                  <button
                    type="button"
                    className="half-length-reset-btn"
                    onClick={handleResetHalfLengthToDefault}
                  >
                    Reset to team default ({team.halfLengthMinutes ?? 30} min)
                  </button>
                )}
              </div>

              <div className="rotation-stepper-row">
                <div className="rotation-stepper">
                  <label className="planner-setup-label">Rotations / half</label>
                  <div className="rotation-stepper-controls" aria-live="polite">
                    <span className="rotation-derived-value">
                      {rotationsPerHalf}
                    </span>
                  </div>
                </div>

                <div className="rotation-stepper">
                  <label htmlFor="rotation-interval-input" className="planner-setup-label">
                    Every (min)
                  </label>
                  <div className="rotation-stepper-controls">
                    <button
                      type="button"
                      className="rotation-stepper-btn"
                      aria-label="Decrease rotation interval"
                      onClick={() => void handleRotationIntervalChange(planner.draft.rotationIntervalMinutes - 1)}
                      disabled={planner.draft.rotationIntervalMinutes <= 1}
                    >
                      &minus;
                    </button>
                    <input
                      id="rotation-interval-input"
                      type="number"
                      min="1"
                      max="99"
                      inputMode="numeric"
                      value={planner.draft.rotationIntervalMinutes}
                      className="rotation-stepper-input"
                      onChange={(e) => {
                        const val = parseInt(e.currentTarget.value, 10);
                        if (!isNaN(val)) {
                          void handleRotationIntervalChange(val);
                        }
                      }}
                      onBlur={(e) => {
                        const val = parseInt(e.currentTarget.value, 10);
                        if (!isNaN(val)) void handleRotationIntervalChange(val);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          const val = parseInt(e.currentTarget.value, 10);
                          if (!isNaN(val)) void handleRotationIntervalChange(val);
                          e.currentTarget.blur();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="rotation-stepper-btn"
                      aria-label="Increase rotation interval"
                      onClick={() => void handleRotationIntervalChange(planner.draft.rotationIntervalMinutes + 1)}
                      disabled={planner.draft.rotationIntervalMinutes >= 99}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* U3: version === "classic" always renders this; version === "new" renders it only
              while the Advanced disclosure is open OR there's an actual unsaved change pending
              (planner.isDirty) — so it doesn't vanish while there's something to save just
              because the disclosure happens to be collapsed. */}
          {(version !== "new" || advancedTimingOpen || planner.isDirty) && (
            <button
              onClick={handleSavePlan}
              disabled={isSavingPlan || isRecalculating || isApplyingIntensity || (!!gamePlan && !planner.isDirty && !hasPendingHalfLengthSave)}
              className={version === "new" ? "btn-secondary plan-tab__save-btn" : "btn-primary plan-tab__save-btn"}
            >
              {isSavingPlan ? "Saving Plan..." : "Save Plan"}
            </button>
          )}

          {version === "classic" && (
            // UI-VERSION-CLASSIC: Generate/Copy stay inside the settings card, unchanged order.
            <>
              <p className="rotation-settings-section-label">Populate Rotations</p>

              {onGenerateRotations && (
                <button
                  onClick={handleGenerateClick}
                  disabled={isRecalculating}
                  className="btn-secondary plan-tab__generate-btn"
                >
                  {isRecalculating ? "Generating..." : "Generate Rotations"}
                </button>
              )}

              {!readOnly && onOpenCopyModal && (
                <button
                  type="button"
                  onClick={() => {
                    setCopyModalTab("games");
                    onOpenCopyModal();
                  }}
                  disabled={isCopyingPlan || isRecalculating}
                  className="btn-secondary plan-tab__generate-btn"
                >
                  Load plan
                </button>
              )}

              {!readOnly && templatesSupported && (
                <>
                  <button
                    type="button"
                    onClick={() => setTemplateModal({ mode: "save" })}
                    disabled={!!saveTemplateDisabledReason || isRecalculating}
                    aria-describedby={saveTemplateDisabledReason ? "save-template-hint" : undefined}
                    className="btn-secondary plan-tab__generate-btn"
                  >
                    Save as template
                  </button>
                  {saveTemplateDisabledReason && (
                    <p id="save-template-hint" className="plan-tab__template-hint">
                      {saveTemplateDisabledReason}
                    </p>
                  )}
                </>
              )}

              {hasNoPlans && (
                <p className="plan-tab__empty-state">
                  No plan yet. Set rotation settings and lineup to create your plan.
                </p>
              )}

              {!hasNoPlans && effectivePlannedRotations.length === 0 && (
                <p className="plan-tab__empty-state">
                  Configure schedule settings and save to create your timeline.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* 3. Conflict / error banners */}
      {rotationConflictMessage && (
        <div className="plan-conflict-banner" role="status" aria-live="polite">
          <h4>Plan Updated Elsewhere</h4>
          <p>{rotationConflictMessage}</p>
        </div>
      )}

      {rotationErrorMessage && (
        <div className="plan-conflict-banner" role="alert">
          <h4>Unable to Save Rotation</h4>
          <p>{rotationErrorMessage}</p>
        </div>
      )}

      {/* 4. Plan conflict banner */}
      {gamePlan && planConflicts.length > 0 && (
        <div className="plan-conflict-banner">
          <h4>&#9888;&#65039; Plan Conflicts</h4>
          <p>The following players are in the game plan but currently unavailable:</p>
          <ul>
            {planConflicts.map(c => (
              <li key={c.playerId}>
                <strong>{c.playerName}</strong> &mdash; {c.status}
                {c.type === 'starter' && ' (starting lineup)'}
                {c.type === 'halftime' && ' (halftime lineup)'}
                {c.rotationNumbers.length > 0 && ` \u00b7 Rotation${c.rotationNumbers.length > 1 ? 's' : ''} ${c.rotationNumbers.join(', ')}`}
              </li>
            ))}
          </ul>
          <p className="conflict-hint">Update availability or adjust the game plan before starting.</p>
          {!readOnly && (
            <button
              onClick={onRecalculateRotations}
              disabled={isRecalculating}
              className="btn-secondary"
              style={{ marginTop: '8px' }}
            >
              {isRecalculating ? '\u23f3 Recalculating...' : '\ud83d\udd04 Recalculate Rotations'}
            </button>
          )}
        </div>
      )}

      {skippedTemplateSlots && skippedTemplateSlots.length > 0 && (
        <div className="plan-conflict-banner" role="status">
          <h4>Some Template Slots Weren&apos;t Applied</h4>
          <ul>
            {skippedTemplateSlots.map((slot, i) => (
              <li key={`${slot.half}-${slot.positionId}-${i}`}>
                {slot.half === "starting" ? "Starting lineup" : "Halftime lineup"} &middot;{" "}
                {positions.find((p) => p.id === slot.positionId)?.abbreviation ?? "Unknown position"} &middot;{" "}
                {(() => {
                  const p = players.find((x) => x.id === slot.playerId);
                  return p ? `${p.firstName} ${p.lastName}` : "Former player";
                })()}
                : {SKIP_REASON_LABEL[slot.reason]}
              </li>
            ))}
          </ul>
          <button type="button" className="btn-secondary" onClick={() => setSkippedTemplateSlots(null)}>
            Dismiss
          </button>
        </div>
      )}

      {/* 5. Player Availability Grid */}
      {isScheduled && !readOnly && players.length > 0 && (
        <PlayerAvailabilityGrid
          players={players}
          gameId={game.id}
          coaches={team.coaches || []}
          lineupPlayerIds={lineupPlayerIds}
        />
      )}

      {/*
        5b. Generate Rotations + Copy (new version only) — a sibling of the availability grid
        above, NOT nested inside it, so this does not inherit the grid's `players.length > 0`
        guard. Still carries the `isScheduled && !readOnly` guard and (for the button itself)
        the `onGenerateRotations &&` guard.
      */}
      {version === "new" && isScheduled && !readOnly && (
        <div className="plan-tab__generate-row">
          <p className="rotation-settings-section-label">Populate Rotations</p>

          {/* Req 4: relabeled "Regenerate Rotations" for 'new' mode — by the time a coach can
              see this button, a plan has very likely already been auto-generated (Req 1) or just
              regenerated by their last dial tap (Req 2); this button's remaining job is
              rebalancing after a manual edit auto-apply doesn't cover. */}
          {onGenerateRotations && (
            <button
              onClick={handleGenerateClick}
              disabled={isRecalculating}
              className="btn-secondary plan-tab__generate-btn"
            >
              {isRecalculating ? "Regenerating..." : "Regenerate Rotations"}
            </button>
          )}

          {!readOnly && onOpenCopyModal && (
            <button
              type="button"
              onClick={() => {
                setCopyModalTab("games");
                onOpenCopyModal();
              }}
              disabled={isCopyingPlan || isRecalculating}
              className="btn-secondary plan-tab__generate-btn"
            >
              Load plan
            </button>
          )}

          {!readOnly && templatesSupported && (
            <>
              <button
                type="button"
                onClick={() => setTemplateModal({ mode: "save" })}
                disabled={!!saveTemplateDisabledReason || isRecalculating}
                aria-describedby={saveTemplateDisabledReason ? "save-template-hint-new" : undefined}
                className="btn-secondary plan-tab__generate-btn"
              >
                Save as template
              </button>
              {saveTemplateDisabledReason && (
                <p id="save-template-hint-new" className="plan-tab__template-hint">
                  {saveTemplateDisabledReason}
                </p>
              )}
            </>
          )}

          {/* U4: exact state-to-copy table (not to be swapped) — see the plan's Req 4 section.
              hasNoPlans: no GamePlan exists yet (A1 invariant — nothing can happen until the
              coach taps a Start pill), so lineup-first copy. !hasNoPlans && zero rotations: a
              plan already exists but rotation eligibility is still resolving, so in-progress copy. */}
          {hasNoPlans && (
            <p className="plan-tab__empty-state">
              Assign a starting lineup to generate your rotation plan automatically.
            </p>
          )}

          {!hasNoPlans && effectivePlannedRotations.length === 0 && (
            <p className="plan-tab__empty-state">
              Setting up your rotation plan…
            </p>
          )}

          {showGeneratedSummary && generatedSummaryRows.length > 0 && (
            <div className="plan-tab__generated-summary" role="status" aria-live="polite">
              <h4>Rotations generated</h4>
              <ul className="plan-tab__generated-summary-list">
                {generatedSummaryRows.map((row) => (
                  <li key={row.rotationNumber}>
                    <button
                      type="button"
                      className="plan-tab__generated-summary-row"
                      onClick={() => {
                        if (row.timelineKey) requestTimelineSelection(row.timelineKey);
                      }}
                      disabled={!row.timelineKey}
                    >
                      <span>{row.label} &middot; Minute {row.gameMinute}</span>
                      <span>{row.subCount} sub{row.subCount === 1 ? "" : "s"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 6. Timeline pills */}
      {timelineItems.length > 0 && (
        <div className="plan-tab__timeline-section">
          <h4>Plan Timeline</h4>
          <div
            ref={timelineContainerRef}
            className="planner-timeline-strip"
            role="tablist"
            aria-label="Plan timeline"
            onKeyDown={handleTimelineKeyDown}
          >
            {timelineItems.map((item) => {
              const isHalftime = item.selection === "halftime";
              const isPillSelected = item.key === selectedKey;
              const key = item.key;
              const pillarId = `plan-timeline-tab-${key}`;

              return (
                <button
                  key={key}
                  ref={isPillSelected ? selectedPillRef : null}
                  data-timeline-key={key}
                  id={pillarId}
                  role="tab"
                  aria-selected={isPillSelected}
                  aria-controls={`plan-timeline-panel-${key}`}
                  tabIndex={isPillSelected ? 0 : -1}
                  className={`planner-timeline-pill ${isPillSelected ? 'planner-timeline-pill--active' : ''} ${isHalftime ? 'planner-timeline-pill--halftime' : ''}`}
                  onClick={() => { requestTimelineSelection(key); }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 7. Timeline details panel Ã¢â‚¬â€ live lineup view driven by selected state */}
      {selectedKey && selectedTimelineItem && (
        <div
          id={`plan-timeline-panel-${selectedKey}`}
          role="tabpanel"
          aria-labelledby={`plan-timeline-tab-${selectedKey}`}
          className="plan-tab__timeline-panel"
        >
          {isStartingSelected ? (
            <div className="plan-tab__rotation-details">
              <div className="plan-tab__starting-header">
                <h4>Starting Formation</h4>
                {!readOnly && isScheduled && <AddGuestPlayerButton action={guestPlayerAction} />}
              </div>
              <PlannerLineupView
                displayLineup={planner.draft.startingLineup}
                positions={positions}
                players={players}
                onPositionAssign={!readOnly && isScheduled ? handleStartingLineupChange : undefined}
                isReadOnly={readOnly || !isScheduled}
                label="Starting lineup"
                viewMode={viewMode}
                onViewModeChange={onViewModeChange}
                game={game}
                team={team}
              />
            </div>
          ) : isHalftimeSelected ? (
            <div className="plan-tab__halftime-editor">
              <div className="plan-tab__halftime-header">
                <h4>Halftime Lineup</h4>
                {!readOnly && isScheduled && effectiveHalftimeLineup.size > 0 && (
                  <button
                    type="button"
                    className="btn-clear-lineup"
                    onClick={() => void handleClearHalftimeLineup()}
                  >
                    Clear All Positions
                  </button>
                )}
              </div>
              <PlannerLineupView
                displayLineup={effectiveHalftimeLineup}
                positions={positions}
                players={players}
                onPositionAssign={!readOnly && isScheduled ? handleHtPositionChange : undefined}
                isReadOnly={readOnly || !isScheduled}
                label="Halftime lineup"
                viewMode={viewMode}
                onViewModeChange={onViewModeChange}
                game={game}
                team={team}
              />
            </div>
          ) : (
            <div className="plan-tab__rotation-details">
              <h4>{selectedTimelineItem.label} &mdash; Minute {selectedRotation?.gameMinute ?? '?'}</h4>

              {cascadeAffectedLabels && cascadeAffectedLabels.length > 0 && (
                <p className="plan-tab__cascade-note" aria-live="polite">
                  Cascade updated: {cascadeAffectedLabels.join(', ')}
                </p>
              )}

              {selectedRotation && (
                <div className="plan-tab__subs-summary" aria-label="Rotation substitutions summary">
                  <h5>Who goes off/on</h5>
                  <RotationSubstitutionsList
                    substitutions={(selectedRotation.plannedSubstitutions as string) ?? "[]"}
                    players={players}
                    positions={positions}
                    beforeLineup={selectedRotationBeforeLineup}
                  />
                </div>
              )}

              <PlannerLineupView
                displayLineup={selectedRotationCurrentLineup}
                positions={positions}
                players={players}
                onPositionAssign={!readOnly && isScheduled ? handleRotationPositionChange : undefined}
                isReadOnly={readOnly || !isScheduled}
                label={`${selectedTimelineItem.label} lineup`}
                viewMode={viewMode}
                onViewModeChange={onViewModeChange}
                game={game}
                team={team}
              />

              {!readOnly && isScheduled && selectedRotation && (
                <>
                  <button
                    type="button"
                    className="btn-tertiary plan-tab__reset-rotation-btn"
                    onClick={() => void handleResetRotation(selectedRotation.rotationNumber)}
                    title="Revert this rotation to the last saved version from the server"
                  >
                    Reset to saved
                  </button>
                  <p className="plan-tab__reset-help">
                    Reverts this rotation to your last saved plan.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* 8. Projected play time Ã¢â‚¬â€ BOTTOM */}
      {projectedPlayTimeRows.length > 0 && (
        <div className="projected-playtime">
          <h4>Projected Play Time</h4>
          <div className="playtime-bars">
            {projectedPlayTimeRows.map((row) => (
              <div key={row.playerId} className="playtime-bar-container">
                <span className="playtime-label">{row.playerName}</span>
                <div className="playtime-bar-wrapper">
                  <div
                    className="playtime-bar"
                    style={{ width: `${row.barPercent}%` }}
                    aria-label={`Projected minutes for ${row.playerName}: ${row.totalMinutes} minutes`}
                  />
                </div>
                <span className="playtime-minutes">{row.totalMinutes}m</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 9. Export plan as CSV */}
      {gamePlan && (
        <button
          type="button"
          className="btn-secondary plan-tab__export-btn"
          onClick={handleExportPlan}
          disabled={effectivePlannedRotations.length === 0}
          title={
            effectivePlannedRotations.length === 0
              ? "No rotations to export yet"
              : undefined
          }
        >
          Export Plan as CSV
        </button>
      )}

      {/* 10. Copy-from-game modal */}
      {isCopyModalOpen && onCloseCopyModal && (
        <div
          className="modal-overlay"
          onClick={isCopyingPlan || isApplyingTemplate ? undefined : onCloseCopyModal}
          role="dialog"
          aria-modal="true"
          aria-labelledby="copy-plan-modal-title"
          aria-busy={isCopyingPlan || isApplyingTemplate}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h2 id="copy-plan-modal-title">Load Plan</h2>

            {templatesSupported && (
              <div className="copy-modal-tabs" role="group" aria-label="Plan source">
                <button
                  type="button"
                  aria-pressed={copyModalTab === "games"}
                  className={`copy-modal-tab${copyModalTab === "games" ? " is-active" : ""}`}
                  disabled={isCopyingPlan || isApplyingTemplate}
                  onClick={() => setCopyModalTab("games")}
                >
                  Previous games
                </button>
                <button
                  type="button"
                  aria-pressed={copyModalTab === "templates"}
                  className={`copy-modal-tab${copyModalTab === "templates" ? " is-active" : ""}`}
                  disabled={isCopyingPlan || isApplyingTemplate}
                  onClick={() => setCopyModalTab("templates")}
                >
                  Templates
                </button>
              </div>
            )}

            {isCopyingPlan && (
              <p aria-live="polite" className="copy-plan-status">Copying plan\u2026</p>
            )}

            {templatesSupported && copyModalTab === "templates" ? (
              <LineupTemplatesPanel
                templates={lineupTemplates}
                error={lineupTemplatesError}
                players={players}
                positions={positions}
                teamFormationId={team.formationId}
                applyBlockedReason={applyBlockedReason}
                canManage={!templateWritesBlockedReason}
                manageBlockedReason={templateWritesBlockedReason}
                onRetry={onRefreshLineupTemplates ? () => void onRefreshLineupTemplates() : undefined}
                isBusy={isApplyingTemplate}
                onApply={(t, mapped) => void handleApplyTemplate(t, mapped)}
                onRename={(t) => setTemplateModal({ mode: "rename", template: t })}
                onDelete={(t) => void handleDeleteTemplate(t)}
              />
            ) : (
            <div aria-live="polite">
              {previousGamesWithPlans === undefined ? (
                <p>Loading games\u2026</p>
              ) : previousGamesWithPlans.length === 0 ? (
                <p className="empty-state">No other games with plans found.</p>
              ) : (
                <ul className="previous-games-list">
                  {previousGamesWithPlans.map((g) => (
                    <li key={g.id}>
                      <button
                        type="button"
                        className="game-option"
                        disabled={isCopyingPlan || isApplyingTemplate}
                        onClick={() => void onCopyFromGame?.(g.id)}
                      >
                        <div className="game-info">
                          <strong>{g.opponent}</strong>
                          {g.gameDate && (
                            <span>{new Date(g.gameDate).toLocaleDateString()}</span>
                          )}
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            )}

            <button
              type="button"
              className="btn-secondary"
              onClick={onCloseCopyModal}
              disabled={isCopyingPlan || isApplyingTemplate}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {templateModal && (
        <SaveTemplateModal
          mode={templateModal.mode}
          initialName={templateModal.mode === "rename" ? templateModal.template.name : ""}
          onSubmit={handleSubmitTemplate}
          onClose={() => setTemplateModal(null)}
        />
      )}
    </div>
  );
}

// Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ Sub-components Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬

/**
 * Rotation Substitutions List Ã¢â‚¬â€ read-only summary of substitutions for a rotation.
 * Exported for consumers that want to display a sub diff alongside a lineup view.
 */
export interface RotationSubstitutionsListProps {
  substitutions: string; // JSON stringified PlannedSubstitution[]
  players: PlayerWithRoster[];
  positions: FormationPosition[];
  /** The lineup just before this rotation executes. Used to resolve blank playerOutId values. */
  beforeLineup?: Map<string, string>;
}

export function RotationSubstitutionsList({
  substitutions,
  players,
  positions,
  beforeLineup,
}: RotationSubstitutionsListProps) {
  const parsed = useMemo(() => {
    try {
      const value = JSON.parse(substitutions);
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }, [substitutions]);

  const playerMap = useMemo(
    () => new Map(players.map(p => [p.id, p])),
    [players]
  );
  const positionMap = useMemo(
    () => new Map(positions.map(p => [p.id, p])),
    [positions]
  );

  if (parsed.length === 0) {
    return <p className="plan-tab__empty-state">No substitutions scheduled.</p>;
  }

  return (
    <div className="rotation-subs-list">
      {parsed.map((sub: PlannedSubstitution, idx: number) => {
        // Prefer the computed before-lineup when present so chained substitutions show
        // the immediate outgoing player for this rotation; fall back to stored playerOutId.
        const resolvedPlayerOutId = beforeLineup?.get(sub.positionId) || sub.playerOutId || '';
        const playerOut = playerMap.get(resolvedPlayerOutId);
        const playerIn = playerMap.get(sub.playerInId);
        const position = positionMap.get(sub.positionId);
        const playerOutName = playerOut
          ? `${playerOut.firstName ?? ''} ${playerOut.lastName ?? ''}`.trim() || 'Unknown'
          : resolvedPlayerOutId ? 'Unknown' : '(unfilled)';
        const playerInName = playerIn
          ? `${playerIn.firstName ?? ''} ${playerIn.lastName ?? ''}`.trim() || 'Unknown'
          : sub.playerInId ? 'Unknown' : '(unfilled)';
        const posLabel = position?.abbreviation || position?.positionName || 'Pos';
        return (
          <div key={idx} className="rotation-subs-list__item">
            <span className="rotation-subs-list__label rotation-subs-list__label--out">OFF</span>
            <span className="rotation-subs-list__out">{playerOutName}</span>
            <span className="rotation-subs-list__arrow">&rarr;</span>
            <span className="rotation-subs-list__label rotation-subs-list__label--in">ON</span>
            <span className="rotation-subs-list__in">{playerInName}</span>
            <span className="rotation-subs-list__position">({posLabel})</span>
          </div>
        );
      })}
    </div>
  );
}

