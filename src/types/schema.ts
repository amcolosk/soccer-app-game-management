import type { Schema } from "../../amplify/data/resource";

// Data model types derived from Amplify schema
export type Team = Schema["Team"]["type"];
export type Game = Schema["Game"]["type"];
export type Player = Schema["Player"]["type"];
export type TeamRoster = Schema["TeamRoster"]["type"];
export type Formation = Schema["Formation"]["type"];
export type FormationPosition = Schema["FormationPosition"]["type"];
export type FormationPositionRole = NonNullable<FormationPosition["role"]>;
export type FieldPosition = Schema["FieldPosition"]["type"];
export type LineupAssignment = Schema["LineupAssignment"]["type"];
export type PlayTimeRecord = Schema["PlayTimeRecord"]["type"];
export type Goal = Schema["Goal"]["type"];
export type Shot = Schema["Shot"]["type"];
export type Save = Schema["Save"]["type"];
export type GameNote = Schema["GameNote"]["type"];
export type GamePlan = Schema["GamePlan"]["type"];
export type PlannedRotation = Schema["PlannedRotation"]["type"];
export type PlayerAvailability = Schema["PlayerAvailability"]["type"];
export type CalendarSyncResult = NonNullable<Schema["syncTeamCalendar"]["returnType"]>;
export type ShareLinkSummary = NonNullable<Schema["generateShareLink"]["returnType"]>;
export type FanGameViewResult = NonNullable<Schema["getFanGameView"]["returnType"]>;
export type StatTrackerViewResult = NonNullable<Schema["getStatTrackerView"]["returnType"]>;
export type StatTrackerPlayer = NonNullable<NonNullable<StatTrackerViewResult["roster"]>[number]>;
export type SubmitStatEventResult = NonNullable<Schema["submitStatEvent"]["returnType"]>;
export type EmailGameSummaryResult = NonNullable<Schema["emailGameSummary"]["returnType"]>;

// Domain interfaces
export interface PlayerWithRoster extends Player {
  playerNumber?: number;
  preferredPositions?: string;
  isGuest?: boolean;
  /** Client-side-only, in-memory learned-position fallback ids (already
   * resolved via getLearnedPositions + capped at MAX_LEARNED_POSITIONS),
   * populated by GameManagement.tsx's `effectivePlayers` memo (see Item 12).
   * Never written to TeamRoster.preferredPositions or any stored field, and
   * never present on the raw roster records returned by a direct
   * TeamRoster/Player query — only on the derived objects GameManagement
   * constructs for its descendants. */
  learnedPositionIds?: string[];
}

export interface PlannedSubstitution {
  playerOutId: string;
  playerInId: string;
  positionId: string;
}
