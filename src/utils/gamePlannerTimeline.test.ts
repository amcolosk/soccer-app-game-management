import { describe, it, expect } from "vitest";
import { parsePlannedSubstitutions } from "./gamePlannerTimeline";

// Phase 2 PR A (item 2 — CommandBand rotation avatar chips) exports this
// helper so CommandBand.tsx can reuse it instead of adding a 7th duplicate
// parser (see rotationConflictUtils.ts's pre-existing local copy). No test
// file for gamePlannerTimeline.ts existed before this change (deviation
// from the plan, which assumed one did) -- this is a new file covering only
// the newly-exported function, not a retrofit of the rest of the module.
describe("parsePlannedSubstitutions", () => {
  it("parses valid JSON into an array of PlannedSubstitution", () => {
    const json = JSON.stringify([
      { playerOutId: "p1", playerInId: "p2", positionId: "pos1" },
    ]);
    expect(parsePlannedSubstitutions(json)).toEqual([
      { playerOutId: "p1", playerInId: "p2", positionId: "pos1" },
    ]);
  });

  it("returns [] for malformed JSON", () => {
    expect(parsePlannedSubstitutions("{not valid json")).toEqual([]);
  });

  it("returns [] for null input", () => {
    expect(parsePlannedSubstitutions(null as unknown as string)).toEqual([]);
  });

  it("returns [] for undefined input", () => {
    expect(parsePlannedSubstitutions(undefined as unknown as string)).toEqual([]);
  });

  it("returns [] for non-array JSON (e.g. an object)", () => {
    expect(parsePlannedSubstitutions(JSON.stringify({ foo: "bar" }))).toEqual([]);
  });

  it("returns [] for an empty string", () => {
    expect(parsePlannedSubstitutions("")).toEqual([]);
  });
});
