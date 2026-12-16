# Auto-Apply Rotation Settings Plan

Status: **UI review round 1 fixes applied (revision 3) — ready for UI review
round 2, not implementation yet (Tier 2).** Round 2 architecture review
verdict was REJECT, but with small, mechanical required fixes (A1–A6),
approved by the product owner (Andrew) to be applied directly into this
document without a third architecture review round (see "Revision 2 note"
below). UI review round 1 then found 4 Major findings (U1–U4 below), all now
resolved in this revision. This document is the design implementation
(coding-agent) works from. No further `architect-reviewer` round is expected
unless something material changes during implementation — if it does,
re-review only the affected section, not the whole plan. Next steps: a
second `ui-reviewer` pass (expected to be the last before implementation per
the task that requested this revision), then implementation.

## Revision 3 note (UI review round 1 — required fixes U1–U4)

UI review round 1 found 4 Major findings, all addressed directly in this
document (no separate round-1-vs-round-2 split needed — this was the only
expected revision round before a second UI-reviewer pass):

- **U1:** `GenerateRotationsOptions.trigger` is now a three-way
  `'manual' | 'auto-mount' | 'auto-dial'` instead of a two-way
  `'manual' | 'auto'`. The mount effect's call keeps today's fully-silent
  behavior (relabeled `'auto-mount'`); the dial handler's call (relabeled
  `'auto-dial'`) still suppresses the generic recalculate toast but now shows
  its own distinct, brief success toast naming the chosen intensity. See
  "Key design problems," problem 3, and files 3/4 below.
- **U2:** an `aria-live="polite"` status element is added to the
  `rotation-settings-card` in `PlanTab.tsx`, reusing this file's existing
  `role="status" aria-live="polite"` pattern (already used at
  `plan-conflict-banner`, `plan-tab__generated-summary`, and the copy-plan
  status line), so a screen-reader user gets a non-visual confirmation after
  both the mount-triggered and dial-triggered auto-apply paths, independent
  of whether a visible toast also fires. See file 4 below.
- **U3:** the Save Plan visibility condition is changed from
  `version !== "new" || advancedTimingOpen` to
  `version !== "new" || advancedTimingOpen || planner.isDirty`, so the button
  doesn't vanish while there's an actual unsaved change pending just because
  the Advanced disclosure happens to be collapsed. See Req 3 and file 4
  below.
- **U4:** the Req 4 empty-state copy mapping is restated as an explicit
  state-to-copy table (not an ordered list to infer from), and the Risks
  section's wording is reconciled to match it exactly — both sections now
  agree: `hasNoPlans` gets lineup-first copy, the transient
  `!hasNoPlans && zero rotations` state gets in-progress copy.

Two Minor notes from the same review round were folded in where cheap:
- The aria-live region from U2 is judged sufficient as the "something
  happened" signal for sighted users too (it's a status line directly under
  the dial, not purely off-screen text), so no separate visual pulse/highlight
  on the Rotation Timeline is added. Noted as a deliberate decision, not an
  oversight — see file 4 below.
- `isApplyingIntensity`'s disabled state now also shows "Applying…" text on
  the specific dial button that was tapped (not just a generic disabled
  state across all three), since the cost is one extra piece of local state
  the handler already has available. See Req 2/file 4 below.

## Revision 2 note (round 2 architecture review — required fixes A1–A6)

Round 2 rejected revision 1 on one structural issue (A1) plus five smaller,
mechanical fixes (A2–A6). All six are now baked into this document as the
final design:

- **A1 (structural):** the mount auto-apply effect no longer treats
  `gamePlan == null` or "any `GamePlan` state" as part of its own creation
  responsibility in any sense that implies it originates a row — it fires
  only once a `GamePlan` **already exists** (synced, non-null), has a
  **complete** starting lineup, and has **zero** `PlannedRotation` rows. It
  **never calls a GamePlan-creating path itself.** This lines up with the
  realistic common case: the pill-tap-first lineup-building path already
  creates the `GamePlan` on the very first Start-pill tap via
  `useGamePlanner.ts`'s `updateStartingLineup`, so by the time a lineup is
  complete, a `GamePlan` already exists — auto-apply's job is just to notice
  "plan exists, lineup complete, zero rotations" and generate+save the
  schedule onto it. A genuinely blank scheduled game with zero lineup taps
  yet will not auto-generate anything until the first pill tap creates the
  plan — intended, not a gap (there's no one to rotate yet anyway). See the
  rewritten "Key design problems," problem 2, and file 4 below.
- **A2:** `isGamePlanSynced` is driven by the observeQuery snapshot's own
  `data.isSynced` flag, not set unconditionally true on first emission.
  `setGamePlan(null)` only happens on a snapshot where `data.isSynced ===
  true && items.length === 0` — never on an unsynced partial/empty page,
  mirroring the existing `#213` comment pattern for the sibling
  `PlannedRotation` subscription around `useGameSubscriptions.ts:568-569`.
- **A3:** `useGamePlanner.ts` gains a reactive `isMutating` boolean (state,
  not just the existing `mutationInFlightRef`), set/cleared alongside the ref
  in all three mutators (`updateStartingLineup`, `updateHalftimeLineup`,
  `savePlan`). The mount effect requires `!planner.isMutating` and includes
  it in its dependency array, so it re-fires once an in-flight mutation
  clears instead of latching "attempted" forever against a transient busy
  state.
- **A4:** the "rotations loaded" signal is also set from a **synced**
  `PlannedRotation` subscription push for the current `gamePlan.id`
  (`data.isSynced === true`), not only from a `listAll()` resolution — a
  `listAll()` result discarded as superseded by the staleness/sequence check
  must still mark that plan id's rotations as loaded, since a fresher
  subscription push already populated the rows.
- **A5:** the `coaches` union fix
  (`Array.from(new Set([...(team.coaches||[]), user.userId]))`) is applied to
  every `GamePlan`/`PlannedRotation` create call site this feature touches or
  makes routine — confirmed still needed at `useGamePlanner.ts`'s
  `updateStartingLineup` (~line 231) and `updateHalftimeLineup` (~line 292)
  **in addition to** `savePlan`'s create branch and
  `normalizeAndCreateRotationSchedule` (already in revision 1). Under A1,
  the pill-tap path is what actually creates the `GamePlan`, so these two
  call sites are now the primary ones, not an edge case.
- **A6 (three Minor fixes):**
  - m1: `applyRotationSettingsAndGenerate`'s catch block must not call
    `showError` again — `savePlan` already does that (and rethrows) on
    failure; a second toast would double up.
  - m2: any new `GamePlan.list({filter:{gameId}})` fallback lookup (e.g.
    `handleRecalculateRotations`'s self-heal path) must use `listAll`
    (paginate every page), not a single unindexed-scan page, mirroring the
    existing `#213`-referenced pagination helper.
  - m3: the rewritten `e2e/game-planner.spec.ts` case needs a deterministic
    wait between the preset tap and `page.reload()` (e.g. wait for the dial
    buttons to re-enable once `isApplyingIntensity` clears, or wait for the
    specific network response) — not a fixed sleep.

Everything else approved in round 2 is unchanged: the `savePlan(overrides)` +
`Promise<boolean>` contract, `handleRecalculateRotations`'s self-heal via
`GamePlan` lookup (now via `listAll` per m2), the auto-trigger
toast/analytics suppression (now split two ways per U1 above — see Revision 3
note), Save Plan gated on `advancedTimingOpen` (now also on `planner.isDirty`
per U3 — see Revision 3 note), the "Regenerate Rotations" relabel, the
post-generate-summary scope decision, and the accepted Minor 12 residual gap
(unsaved Advanced-stepper draft lost on remount).

## Revision 1 note (what changed vs. the original draft, round 1 review)

The architect reviewer rejected the previous draft for one Critical
data-integrity defect (mount-effect could create a duplicate `GamePlan`),
several Major gaps (eligibility never actually fires for the common
pill-tap-first path; the deferred-ref generate had no time bound and could
fire against a stale snapshot; `GameManagement.tsx` does need changes;
`savePlan` could silently no-op while a stale-interval generate ran anyway;
auto-apply turns a pre-existing `coaches[]` bug into a routine co-coach
plan-fork), a missing E2E update, and incomplete UI-SPEC coverage. This
revision:

1. Replaces the mount-effect eligibility test with synced, race-proof
   signals (`isGamePlanSynced`, `isLineupSynced`, `arePlannedRotationsLoaded`)
   threaded `useGameSubscriptions.ts` → `GameManagement.tsx` → `PlanTab.tsx`,
   and changes the eligibility condition itself to "both synced, zero
   `PlannedRotation` rows loaded for whatever plan state exists, starting
   lineup **complete**" instead of "`gamePlan == null`".
2. Deletes the deferred-ref/effect design entirely. `handleRecalculateRotations`
   now self-heals a stale-`gamePlan`-prop race by fetching the fresh plan
   directly (the same pattern `handleEnsureRotationSchedule` already uses),
   so callers never need to wait on a subscription round-trip.
3. Adds a `trigger: 'auto' | 'manual'` field to `GenerateRotationsOptions`
   to suppress the recalculate toast/mis-tagged analytics event on
   auto-triggered calls.
4. Changes `savePlan`'s return type to `Promise<boolean>` (saved vs.
   skipped-because-in-flight) and makes the generate step conditional on it;
   makes the in-flight guard around save+generate mandatory, not optional.
5. Fixes the pre-existing `coaches[]` CLAUDE.md violation in `savePlan`'s
   create branch and in `normalizeAndCreateRotationSchedule`'s
   `PlannedRotation.create` calls, since auto-apply is what turns this from a
   rare, deliberate-Save-tap bug into a routine one.
6. Adds `GameManagement.tsx` to the file-by-file list (it does need changes)
   and removes the "no changes required" claim.
7. Adds `e2e/game-planner.spec.ts` to the file-by-file list with a rewritten
   test case (the existing case drives "Save Plan" from outside the Advanced
   disclosure, which will no longer render there).
8. Completes the UI-SPEC.md edit list (§7.7 Sections list, pre-plan guidance
   fallback copy, post-generate summary scope decision, Empty States
   `'new'`-only variant) and corrects the test-plan to match
   `PlanTab.test.tsx`'s actual mocking pattern and to account for existing
   cases that will now also trigger mount auto-apply.

All other parts of the previous draft (requirements recap, the two
closure/subscription-staleness diagnoses, the `savePlan(overrides)` idea,
the dial handler shape, Save Plan visibility gating, and the
Generate→Regenerate relabel decision) were confirmed correct by the reviewer
and are kept, with the fixes above layered in.

## Risk tier

**Tier 2.** Per `CLAUDE.md`, Tier 2 is triggered by anything touching
`rotationPlannerService.ts`'s call path or plan-generation orchestration.
This change doesn't edit `rotationPlannerService.ts` itself, but it changes
*when and how often* `calculateFairRotations` gets invoked (every dial tap,
plus once automatically per fresh game), changes `useGamePlanner.ts`'s
persistence contract (`savePlan` gains an override parameter and a new
return type), and changes `GameManagement.tsx`'s rotation-generation
orchestration (`handleRecalculateRotations`'s `GamePlan` lookup, a new
silent/auto mode, and a `coaches[]` authorization fix touching
`PlannedRotation.create`). That's squarely the orchestration-of-generation
carve-out — full plan → architecture review → implement → validation+security
review → commit gate sequence, not the lean Tier 1 path. No `amplify/` or
schema files are touched (confirmed by reading `PlanTab.tsx`,
`useGamePlanner.ts`, `useGameSubscriptions.ts`, `GameManagement.tsx` — all
client-side mutations against the existing `GamePlan`/`PlannedRotation`
models; no new fields, models, or Lambda changes).

## Context / requirements recap

Product owner (verbatim, see task) wants, for UI version `'new'` only
(`version === 'classic'` is untouched throughout this plan):

1. A freshly-scheduled game's Plan tab should auto-generate and auto-save a
   "Normally" rotation plan with zero taps, as soon as there's a seedable
   starting lineup.
2. Tapping Lightly/Normally/Often should immediately regenerate and persist
   — not just update local draft state pending a manual Generate/Save.
3. The standalone "Save Plan" button should only render when the "Rotation
   timing (advanced)" disclosure (`advancedTimingOpen`) is open.
4. Decide what happens to "Generate Rotations" / "Copy from game" now that
   auto-generate-on-load exists — decision below (unchanged from prior
   draft: relabel to "Regenerate Rotations", keep the button).
5. Never auto-generate over a plan the coach has already started hand-editing.
6. Only applies pre-game (`isScheduled && !readOnly`).

## Current behavior (confirmed by reading the code)

- `src/components/GameManagement/PlanTab.tsx`: the `rotation-settings-card`
  renders (new version) a 3-option intensity dial whose `onClick` calls
  `handleRotationIntervalChange` → `planner.updateRotationInterval` (draft-only,
  no API call) + `onIntervalChange` (currently a **no-op** —
  `GameManagement.tsx:1565-1568`, comment says "Rotation interval persistence
  is managed by the useGamePlanner hook inside PlanTab", i.e. only on Save
  Plan). The Save Plan `<button>` (lines 1421-1427) is rendered unconditionally
  for both `version==='new'` and `'classic'`, outside the version ternary.
  "Generate Rotations"/"Copy from game" render in a `plan-tab__generate-row`
  sibling to the availability grid for `'new'`, or inside the settings card for
  `'classic'`.
- `src/components/GameManagement/hooks/useGamePlanner.ts`: `updateStartingLineup`
  and `updateHalftimeLineup` persist **immediately** (fetch-fresh-game-status
  guard, create-or-update `GamePlan`) — **and this is the common lineup-building
  path**: `handleStartingLineupChange` in `PlanTab.tsx` calls
  `planner.updateStartingLineup` on the very first Start-pill tap
  (`useGamePlanner.ts:208-235`), which sets `isDirty` immediately **and**
  creates the first `GamePlan` row immediately — before the coach ever reaches
  a "complete" lineup or taps anything else. `updateRotationInterval` is the
  odd one out — draft-only, just `setDraft`/`setDirtyKeys`, no network call at
  all. `savePlan()` persists `draft.rotationIntervalMinutes` +
  `draft.startingLineup` + `draft.halftimeLineup` as a single snapshot, reading
  `draft` from its own `useCallback` closure — i.e. whatever `draft` was at
  the render where this particular `savePlan` function identity was created.
  `savePlan`'s create branch currently writes `coaches: [user.userId]` only
  (line ~370) — a pre-existing `coaches[]` CLAUDE.md violation (see "Key
  design problem" below, item 4).
- `src/components/GameManagement/hooks/useGameSubscriptions.ts`: `gamePlan`
  starts `null` (line 250) and is only ever set once the `GamePlan.observeQuery`
  subscription's `next` callback fires **with `data.items.length > 0`**
  (lines 559-580) — a `next` callback with `data.items.length === 0` (the
  normal "confirmed no plan exists yet" case for `observeQuery`) currently
  updates nothing. **This means `gamePlan === null` is ambiguous between "no
  plan exists" and "subscription hasn't delivered its first snapshot yet"** —
  there is no existing signal to tell the two apart. `lineup` comes from a
  separate `useAmplifyQuery('LineupAssignment', ...)` call (line 255) that
  *does* already expose `isSynced` (`isLineupSynced`), but today that value is
  only consumed locally inside this hook (for `playTimeRecords`/duplicate
  detection) and is **not** returned from the hook at all. `plannedRotations`
  is populated via a `listAll<PlannedRotation>` call triggered only inside the
  `GamePlan.observeQuery` `next` handler when `data.items.length > 0`
  (lines 568-578) — so for a game whose plan already exists, there is a window
  after the `GamePlan` row's own subscription delivery but before that
  `listAll` resolves where `plannedRotations` is still `[]` even though real
  rows exist in the database.
- `src/components/GameManagement/GameManagement.tsx`:
  `handleRecalculateRotations` (passed as both `onRecalculateRotations` and
  `onGenerateRotations`) **early-returns `false` if `!gamePlan`**
  (line 1226) — it cannot create the first `GamePlan`, only mutate an
  existing one's `PlannedRotation` rows, and today has no fallback fetch for
  the "plan was just created but this component's `gamePlan` state hasn't
  caught up yet" race. (`handleEnsureRotationSchedule`, a sibling function a
  few lines down, already solves exactly this race for its own purpose via a
  direct `GamePlan.list({ filter: { gameId: ... } })` fetch when its `gamePlan`
  closure value is falsy — lines 1423-1448.) It reads
  `options?.plannerSnapshot?.rotationIntervalMinutes ?? (gamePlan.rotationIntervalMinutes || 10)`
  (line 1310) and similarly for `halfLengthMinutes`/lineups — so a caller can
  override every input via `plannerSnapshot` and bypass GameManagement's
  possibly-stale `gamePlan.rotationIntervalMinutes`/`gamePlan.startingLineup`
  state, **except** the `!gamePlan` null-check itself, which is unconditional.
  On success it unconditionally calls `showSuccess('Rotations recalculated
  based on current availability! Review each rotation to verify.')` and fires
  `trackEvent(AnalyticsEvents.ROTATION_RECALCULATED...)` (line 1413); on the
  no-available-players early return it calls `showWarning(...)` (line 1304).
  There is **no** existing guard against concurrent/overlapping calls to this
  function — `setIsRecalculating(true)` (line 1239) is set but never checked
  at entry, so nothing stops two overlapping invocations today (the previous
  draft incorrectly claimed a guard exists here; corrected). Phase A of this
  function (`normalizeAndCreateRotationSchedule`) already creates/prunes
  `PlannedRotation` schedule rows to match whatever
  `rotationIntervalMinutes`/`halfLengthMinutes` were passed — a separate
  `onEnsureRotationSchedule` call is redundant whenever `onGenerateRotations`
  is about to run anyway. `normalizeAndCreateRotationSchedule`'s
  `PlannedRotation.create` call (line ~320) writes `coaches: [coachId]`
  (a single coach id, not `team.coaches`) — the same pre-existing
  `coaches[]` CLAUDE.md violation as `savePlan`'s create branch.
- Default `rotationIntervalMinutes` with no `GamePlan` is hardcoded `10` in
  `useGamePlanner.ts` (lines 140, 427, 463). This equals "Normal" via
  `inferIntensityFromRotationSettings` **only** when `halfLengthMinutes` is
  such that `getRotationsPerHalf(halfLength, 10) === 2`. For the app's default
  30-min half, `mapIntensityToRotationInterval('normal', 30) = floor(30/3) =
  10` — matches. For other supported half lengths (20/25/35/40/45, per
  `rotationIntensityUtils.ts`'s own comment), the hardcoded `10` default does
  **not** necessarily equal the "Normal" preset's derived interval (e.g. a
  20-min-half team's "Normal" is `floor(20/3) = 6`, not `10`). **This plan
  does not rely on the hook's hardcoded default** — the auto-apply path always
  computes the interval explicitly via `mapIntensityToRotationInterval('normal',
  halfLengthInput)` so "starts with Normally applied" holds for every team's
  half length, not just the common 30-minute case.

## Key design problems to solve

Four problems make a naive "update interval, save, generate" sequence wrong,
not just untidy. The first two are the previously-identified closure races;
the second two are new findings from architecture review. **Problem 2 below
is the FINAL, round-2 design (A1/A2/A4) — it supersedes the round-1 text
that gated eligibility on "a `GamePlan` may or may not already exist."**

### 1. `savePlan` closure staleness

`planner.savePlan` is a `useCallback` closed over `draft` from the *current
render*. Calling `planner.updateRotationInterval(x)` schedules a state update
but does not synchronously re-render before the next line runs in the same
handler — so a subsequent `planner.savePlan()` call in the same handler
invocation persists the **pre-click** `rotationIntervalMinutes`, not `x`.
This is guaranteed by how the closures are constructed, every time.

**Fix:** give `useGamePlanner.savePlan` an optional override parameter so a
caller can hand it the authoritative just-chosen value instead of relying on
`draft`:

```ts
savePlan: (overrides?: { rotationIntervalMinutes?: number }) => Promise<boolean>
```

Internally, every place `savePlan` currently reads
`draft.rotationIntervalMinutes` to build the create/update payload uses
`overrides?.rotationIntervalMinutes ?? draft.rotationIntervalMinutes`
instead. All existing call sites (the manual "Save Plan" button) call
`savePlan()` with no argument — unchanged behavior except the return type
(see problem 3 below for why that changed).

### 2. `gamePlan`-null ambiguity, and the structural fix (A1/A2/A4 — FINAL)

The round-1 draft gated the mount auto-apply effect on `gamePlan == null`,
treating that as "no plan exists yet, safe to create one." That reasoning was
unsound for two reasons, and round 2's required structural fix (A1) resolves
both by changing what "eligible" even means, not just how it's detected.

**Why `gamePlan == null` was wrong:** `gamePlan` is `null` both when no plan
exists *and* when the `GamePlan.observeQuery` subscription simply hasn't
delivered its first snapshot yet (see "Current behavior" above). `lineup`
comes from a *separate* subscription (`useAmplifyQuery('LineupAssignment',
...)`), so for a game that **already has a saved plan** (and therefore
already has `LineupAssignment` rows written by `syncLineupFromGamePlan`),
it's entirely possible for the lineup subscription to deliver before the
`GamePlan` one does. In that window, a naive mount effect would see
`gamePlan == null`, `!isDirty`, and `startingLineup.size > 0`, and call
`savePlan()` — creating a **second** `GamePlan` row for a game that already
has one. Separately, even once that race is closed, `gamePlan == null`
**never actually fires for the single most common way a lineup gets built**:
tapping Start pills. `handleStartingLineupChange` →
`planner.updateStartingLineup` sets `isDirty` **and creates the `GamePlan`
row** on the very first pill tap (`useGamePlanner.ts:208-235`) — so by the
time there's a real, seedable lineup, `gamePlan` is already non-null.

**A1 — the structural fix (adopted as-is per round 2):** stop treating the
mount effect as something that might ever need to create a `GamePlan`. It
never does. Instead, its only job is: notice that a `GamePlan` **already
exists** (synced, non-null), has zero `PlannedRotation` rows, and has a
**complete** starting lineup — then generate+save the rotation schedule onto
that existing plan. The pill-tap-first path already created the `GamePlan`
on the first Start-pill tap via `updateStartingLineup`; by the time the
lineup is complete, that `GamePlan` row exists. So:

- **Eligibility condition (final):** `isGamePlanSynced && gamePlan != null &&
  isLineupSynced && arePlannedRotationsLoaded && plannedRotations.length ===
  0 && startingLineup.size >= fieldSize`, where `fieldSize =
  team.maxPlayersOnField || positions.length` (same expression
  `GameManagement.tsx`'s own `maxPlayersForPlan` calculation uses).
  `gamePlan != null` is now an explicit, required part of the condition, not
  an afterthought — a `GamePlan` must already exist before the effect does
  anything.
- **Invariant, stated explicitly: the mount effect never creates a
  `GamePlan`.** It never calls `savePlan`'s create branch via any path that
  could originate a new row, and it never calls any other
  `GamePlan`-creating API. If `gamePlan` is `null` (truly no plan yet — a
  blank scheduled game with zero lineup taps), the effect is simply
  ineligible and does nothing; the first Start-pill tap (via
  `updateStartingLineup`) is what creates the plan, and once the lineup
  reaches completeness on a subsequent render with the plan now synced
  non-null and zero rotations, the effect becomes eligible and generates the
  schedule onto that already-existing row. The call inside
  `applyRotationSettingsAndGenerate` is `planner.savePlan({
  rotationIntervalMinutes })` against an **existing** plan — an update, not a
  create — for every path the mount effect can reach.
- **Consequence (by design, not a gap):** a truly blank scheduled game with
  zero lineup taps never auto-generates anything, because there is no
  `GamePlan` yet for the effect to act on. This is fine — there's no
  starting lineup to rotate yet either way. See Risks below, restated
  explicitly per round 2.

**A2 — `isGamePlanSynced` must track the observeQuery's own `isSynced`, not
first-emission:**

- `isGamePlanSynced: boolean` — driven directly by the `GamePlan.observeQuery`
  snapshot's own `data.isSynced` flag (not set unconditionally `true` on the
  first `next` call, which round 1 incorrectly proposed). `GamePlan` has no
  `gameId` secondary index, so `observeQuery({ filter: { gameId } })` is an
  unindexed filtered scan that can emit multiple partial pages before
  `isSynced` flips `true` — identical documented behavior to the existing
  `#213` comment for the sibling `PlannedRotation` subscription around
  `useGameSubscriptions.ts:568-569`; mirror that comment's pattern here.
  `isGamePlanSynced` becomes (and stays) `true` only once a `next` snapshot
  arrives with `data.isSynced === true`.
- `setGamePlan(null)` is only ever called on a snapshot where
  `data.isSynced === true && items.length === 0` — never on an unsynced
  partial/empty page. An unsynced page with `items.length === 0` leaves
  `gamePlan` exactly as it was (don't touch it) and leaves
  `isGamePlanSynced` `false`.
- `isLineupSynced: boolean` — the existing `useAmplifyQuery` `isSynced`
  value for `LineupAssignment`, simply returned from the hook (it's already
  computed, just not exposed outside it today).

**A4 — the "rotations loaded" signal must also be set from a synced
subscription push, not only from `listAll()`:**

- Expose `arePlannedRotationsLoaded: boolean` — `true` immediately when
  `isGamePlanSynced` is `true` and `gamePlan === null` (zero rows is then
  true by construction — nothing can reference a plan that doesn't exist);
  otherwise `true` once *either* of two things happens for the *current*
  `gamePlan.id`:
  1. the `listAll<PlannedRotation>` call triggered for that plan id resolves
     (round-1 behavior, kept), **or**
  2. a `PlannedRotation.observeQuery`/subscription `next` snapshot for that
     plan id arrives with `data.isSynced === true` (new, A4) — because a
     `listAll()` result can be discarded as superseded by the existing
     staleness/sequence check (`rotationPushSeqRef`) when a subscription push
     for the same plan arrives first, and if `listAll()` resolving were the
     *only* path that sets the loaded flag, a discarded `listAll()` leaves it
     `false` forever in that race.
  Track with the same `plannedRotationsLoadedForPlanId: string | null` state
  as round 1, but set it from **both** paths above, each compared against
  `gamePlan?.id`. Critically: **when a `listAll` result is discarded as
  superseded by `rotationPushSeqRef`, still mark that plan id's rotations as
  loaded** (a fresher subscription push already populated the rows, so
  "loaded" is true regardless of which path wins the race) — don't let the
  discard also discard the loaded flag.
- This fixes the duplicate-create race from round 1's framing (a plan that
  already has rotations is never eligible, regardless of which subscription
  delivered first) and, combined with A1, makes the pill-tap-first path the
  one and only way the effect becomes eligible (a freshly pill-tapped
  `GamePlan` with a complete lineup and zero rotations *is* eligible, which
  is exactly the common case requirement 1 is asking for).

**A3 — the effect must require `!planner.isMutating` and re-fire once it
clears (latching discipline):** only latch the "attempted" ref (named
`autoApplyAttemptedRef`) at the moment an attempt actually *starts* (inside
the `if (eligible) { ref.current = true; void
applyRotationSettingsAndGenerate(...); }` branch) — never on a transient
not-yet-synced/mutating render, and the eligibility check itself must also
require `!planner.isMutating` (see file 2/4 below for the new reactive
`isMutating` state this depends on) so the effect doesn't spuriously
attempt-and-latch while `updateStartingLineup`'s own mutation (the one that
*created* the `GamePlan` the effect is about to act on) is still in flight.
If `savePlan`/the generate call returns `false` or throws because it was
skipped for an in-flight reason, the ref must not be left latched as if a
real attempt occurred — either don't latch until the attempt actually
completes, or explicitly un-latch it on that specific failure mode, so the
effect's dependency array (which includes `isMutating`) gets a genuine
retry once the busy state clears instead of a permanent skip.

### 3. The deferred-generate design was the wrong fix — delete it, fix the real gap in `GameManagement.tsx`

The previous draft handled "`onGenerateRotations` can't run before `gamePlan`
exists" (the `!gamePlan` early-return) by stashing the generate snapshot in a
ref and firing it later from a `useEffect` watching the `gamePlan` prop. This
has no time bound: if the coach edits availability, the lineup, or taps a
different intensity preset before that effect ever fires, the deferred
generate still runs later against the **stale** captured snapshot, with
`skipConfirm: true`, silently overwriting whatever the coach did in the
meantime.

**Fix:** delete `pendingGenerateSnapshotRef` and its effect entirely. Instead,
make `handleRecalculateRotations` itself resilient to the same race
`handleEnsureRotationSchedule` already solves — reuse that exact pattern,
**using `listAll` rather than a single-page `list` call (A6/m2)**: a plain
`client.models.GamePlan.list({ filter: { gameId } })` call is a single
unindexed-scan page (no `gameId` secondary index on `GamePlan`, same
limitation noted in problem 2/A2 above) and can miss an existing plan sitting
on page 2+. Mirror whatever pagination helper the existing
`#213`-referenced code already uses for this model (likely a small
`listAll<GamePlan>`-style loop over `nextToken`, matching the one already
used for `PlannedRotation` in `useGameSubscriptions.ts`):

```ts
const handleRecalculateRotations = async (options?: GenerateRotationsOptions): Promise<boolean> => {
  let activePlan = gamePlan;
  if (!activePlan) {
    try {
      const results = await listAll<GamePlan>((nextToken) =>
        client.models.GamePlan.list({ filter: { gameId: { eq: game.id } }, nextToken })
      );
      activePlan = (results[0] ?? null) as import('./types').GamePlan | null;
    } catch {
      // fall through to the existing no-plan guard below
    }
  }
  if (!activePlan) return false;
  // ...use `activePlan` everywhere the function body currently reads `gamePlan`...
};
```

This removes the need for any deferred/two-phase design in `PlanTab.tsx`:
`applyRotationSettingsAndGenerate` can call `onGenerateRotations` synchronously
right after `savePlan` resolves, in every case (first-ever auto-apply
included), because `handleRecalculateRotations` now fetches the authoritative
plan itself instead of trusting a possibly-stale `gamePlan` prop. It also
closes this exact race for every other existing caller of
`handleRecalculateRotations` (the manual "Regenerate Rotations" button),
which had the identical latent bug today — just rarely hit, since a human
tapping the button after a manual Save is more likely to have waited for a
re-render than code calling it programmatically in the same tick.

### 4. Pre-existing `coaches[]` violation, made routine by this change (A5 — scope expanded in round 2)

Four create call sites write a single coach id instead of the team's
`coaches` union, all violating `CLAUDE.md`'s authorization rule:

1. `savePlan`'s create branch — `coaches: [user.userId]` only
   (`useGamePlanner.ts:231` area).
2. `normalizeAndCreateRotationSchedule`'s `PlannedRotation.create` —
   `coaches: [coachId]` only (`GameManagement.tsx:320`).
3. **(A5, new in round 2)** `updateStartingLineup`'s `GamePlan.create` call
   (`useGamePlanner.ts` ~line 231) — same single-id pattern.
4. **(A5, new in round 2)** `updateHalftimeLineup`'s `GamePlan.create` call
   (`useGamePlanner.ts` ~line 292) — same single-id pattern.

Call sites 3 and 4 were flagged in round 1 as "edge case" coverage, but under
the A1 structural design, **they are now the primary call sites that
matter** — the pill-tap-first path (`updateStartingLineup`) is what actually
creates the `GamePlan` that the mount effect later acts on, and
`updateHalftimeLineup` can likewise originate the first `GamePlan` row if a
coach fills in the halftime lineup before the starting one. All four are
**pre-existing bugs independent of this feature**: today a human has to
deliberately tap Start/HT pills or Save to trigger any of them, so on a
co-coached team they're rare and easy to miss. Auto-apply (and the A1 design
in particular, since it relies on the pill-tap path as the sole `GamePlan`
creation entry point) makes call sites 3/4 routine — the instant two
co-coaches both open a fresh scheduled game and start tapping Start pills,
whichever coach's tap creates the `GamePlan` row locks the other one out of
it via `coaches[]`, and the mount effect later generates rotations onto a
plan the second coach can't see/edit. Because this feature is what turns a
rare edge case into an every-fresh-game occurrence, this plan fixes all four
as part of this change (see file-by-file sections 1–3 below) rather than
leaving them for a separate defect ticket. All four use the same fix:
`coaches: Array.from(new Set([...(team.coaches || []), <this coach's id>]))`.

## File-by-file changes

### 1. `src/components/GameManagement/hooks/useGameSubscriptions.ts` (A2/A4 — FINAL)

- In the `GamePlan.observeQuery` subscription's `next` handler (currently
  lines ~561-580), run on **every** `next` call, not only when
  `data.items.length > 0`:
  - **(A2)** Set `isGamePlanSynced` from the snapshot's own `data.isSynced`
    flag — `setIsGamePlanSynced(data.isSynced)` — **not** set unconditionally
    `true` on first emission. `GamePlan` has no `gameId` secondary index, so
    this `observeQuery({ filter: { gameId } })` is an unindexed filtered scan
    that can emit multiple partial pages before `isSynced` flips `true`,
    identical to the documented behavior at the existing `#213` comment for
    the sibling `PlannedRotation` subscription a few hundred lines below
    (~lines 568-569 in the pre-change file) — read that comment and mirror
    its pattern exactly here.
  - **(A2)** `setGamePlan(null)` only when `data.isSynced === true &&
    data.items.length === 0` — never on an unsynced partial/empty page. An
    unsynced empty page leaves `gamePlan` untouched (don't null it out) and
    leaves `isGamePlanSynced` `false` per the point above. When this
    synced-empty condition is met: also reset `currentGamePlanId`/the
    planned-rotations "loaded for plan id" tracker described next, since
    there's no plan to load rotations for — treat this case as "rotations
    loaded: true, zero rows" immediately.
  - When `data.isSynced === true && data.items.length > 0` (existing branch,
    now gated on `isSynced` too): trigger the `listAll<PlannedRotation>` call
    for `plan.id` as today; **(A4)** after it resolves successfully, set
    `plannedRotationsLoadedForPlanId` to `plan.id`, guarded by the existing
    `rotationPushSeqRef` staleness check already in this code — **but when
    that staleness check finds this `listAll` resolution superseded by a
    fresher event, still set `plannedRotationsLoadedForPlanId` to `plan.id`**
    (don't skip the loaded-flag update just because the staleness check
    discarded the `listAll` payload itself — a fresher subscription push, per
    the next bullet, already populated the rows, so "loaded" is true either
    way).
  - **(A4, new)** In the sibling `PlannedRotation.observeQuery` subscription's
    own `next` handler (the one the existing `#213` comment already documents
    a few lines below the `GamePlan` handler), when a snapshot arrives with
    `data.isSynced === true` for the *current* `gamePlan.id`: also set
    `plannedRotationsLoadedForPlanId` to that plan id (in addition to
    whatever it already does with the rotation rows themselves). This closes
    the race where a subscription push arrives and populates
    `plannedRotations` before/instead of the `listAll()` call above resolving
    — without this, if the `listAll()` is the *only* path setting the loaded
    flag and its resolution gets discarded as superseded, the loaded flag
    could stay `false` forever even though real rows are already in state.
- Derive and return `arePlannedRotationsLoaded: boolean` as
  `isGamePlanSynced && (gamePlan === null || plannedRotationsLoadedForPlanId === gamePlan.id)`
  — unchanged formula from round 1, now fed by the two write-paths above
  instead of one.
- Return `isGamePlanSynced` and the existing `isLineupSynced` (currently
  computed at line 255 but not returned) from this hook's return object
  (lines ~762-779).
- No other behavior changes in this file. (`isPlayTimeRecordsSynced` stays
  internal-only — not needed by this feature.)

### 2. `src/components/GameManagement/hooks/useGamePlanner.ts` (A3/A5 — FINAL)

- Change `savePlan`'s signature to
  `savePlan: (overrides?: { rotationIntervalMinutes?: number }) => Promise<boolean>`.
  - Returns `false` (no-op, matching today's silent early-return) when
    `mutationInFlightRef.current` is already `true` at entry — **do not**
    throw; this is a normal "someone else's save/generate is already in
    flight" signal, not an error.
  - Returns `true` after a successful create/update (existing happy path,
    just with an explicit return added).
  - Continues to `throw` (existing behavior, unchanged) on a genuine failure
    (status-changed-during-save, create failure, etc.) — callers that
    `void savePlan()` today are unaffected; the new caller in `PlanTab.tsx`
    (see file 4) wraps its call in `try/catch`.
  - Use `overrides?.rotationIntervalMinutes ?? draft.rotationIntervalMinutes`
    everywhere the create/update payload is built (both the `create` and
    `update` branches).
- **(A3, new) Add a reactive `isMutating: boolean` state**, distinct from
  the existing `mutationInFlightRef` (which stays, for the synchronous
  re-entrancy check inside each mutator's own body — a ref read has no
  render latency, which is still needed for correctness at the very top of
  each mutator). `isMutating` is `useState`-backed so consumers outside this
  hook (the `PlanTab.tsx` mount effect, file 4) can react to it changing via
  a normal dependency array — a ref alone is invisible to React's render
  cycle and can't be depended on to re-trigger an effect. Set
  `setIsMutating(true)`/`setIsMutating(false)` alongside every
  `mutationInFlightRef.current = true/false` assignment, in all three
  mutators:
  - `updateStartingLineup`
  - `updateHalftimeLineup`
  - `savePlan`
  Expose `isMutating` on the hook's return object (`UseGamePlannerResult`).
- **(A5) Fix the pre-existing `coaches[]` violation at all three
  `GamePlan.create` call sites in this file** (problem 4 above; scope
  expanded in round 2 — these are now the primary call sites, not an edge
  case, since the A1 design relies on the pill-tap path to originate the
  `GamePlan` the mount effect later acts on):
  - `savePlan`'s `create` branch (~line 231 pre-change) —
    `coaches: Array.from(new Set([...(team.coaches || []), user.userId]))`
    instead of `coaches: [user.userId]`.
  - `updateStartingLineup`'s `GamePlan.create` call (~line 231) — same fix,
    same expression.
  - `updateHalftimeLineup`'s `GamePlan.create` call (~line 292) — same fix,
    same expression.
  `team` is already a parameter to this hook, no new prop threading needed.
- Update `UseGamePlannerResult`'s type to match the new `savePlan` signature
  and the new `isMutating` field.
- **Do not** change `updateRotationInterval` to immediately persist. It must
  stay draft-only/local, because requirement 3 explicitly wants manual
  Advanced-panel edits (the "Every (min)" stepper) to remain
  pending-until-explicit-Save — only the dial's presets get the new
  auto-apply treatment. Conflating the two would make every keystroke in the
  Advanced "Every (min)" input persist+regenerate, which is not what was
  asked and is a worse UX (debounce-free network call per digit).

### 3. `src/components/GameManagement/GameManagement.tsx`

This file **does need changes** (correcting the previous draft's claim that
it didn't):

- **`handleRecalculateRotations`:** replace the unconditional
  `if (!gamePlan) return false;` with the fresh-fetch fallback shown in
  "Key design problems," problem 3 above — fetch via a **paginated
  `listAll`-style call** (A6/m2 — not a single-page `list`) filtered on
  `gameId` when the closure's `gamePlan` is falsy, and use the resolved
  `activePlan` (not `gamePlan`) for the rest of the function body (the
  `gamePlan.startingLineup`/`gamePlan.rotationIntervalMinutes` reads at lines
  ~1270 and ~1310, and the `normalizeAndCreateRotationSchedule` call at line
  ~1314). Delete the now-unnecessary `onEnsureRotationSchedule` call from any
  new caller (this plan's callers don't call it — see file 4).
- **(U1, revised) Add a `trigger?: 'manual' | 'auto-mount' | 'auto-dial'`
  field to `GenerateRotationsOptions`** (defined in `PlanTab.tsx`, consumed
  here), defaulting to `'manual'` when omitted (every existing call site is
  unaffected). The toast/analytics suppression now branches three ways
  instead of two:
  - **`trigger === 'auto-mount'`** (the mount effect's fully-silent,
    unsolicited background call): skip the
    `showSuccess('Rotations recalculated...')` call on the success path
    (line ~1413) **and** the `showWarning('No available players...')` call on
    the no-lineup early-return path (line ~1304) — nothing the coach asked
    for, so no toast of any kind. The no-lineup path in particular is an
    *expected*, silent no-op for the mount effect (its own eligibility check
    already requires a complete lineup; see below for why the dial path
    still reaches this same early-return).
  - **`trigger === 'auto-dial'`** (a deliberate, explicit dial tap): skip the
    same `showSuccess('Rotations recalculated...')` call on the success path
    — that generic copy doesn't fit a dial tap, and `PlanTab.tsx`'s own
    handler shows a distinct, intensity-named success toast instead (see
    file 4 below) — but **still** call `showWarning('No available
    players...')` on the no-lineup early-return path: a team's availability
    could have changed between the dial tap and this call resolving, and
    unlike the mount effect, a dial tap is something the coach explicitly
    asked for, so a warning that nothing happened is useful feedback here,
    not noise.
  - **`trigger === 'manual'`** (or omitted): unchanged — both `showSuccess`
    and `showWarning` fire exactly as today.
  - In all three cases, still fire
    `trackEvent(AnalyticsEvents.ROTATION_RECALCULATED.category,
    AnalyticsEvents.ROTATION_RECALCULATED.action, label)` with `label` set to
    the trigger value itself (`'auto-mount'`, `'auto-dial'`, or omitted for
    manual) — i.e. keep the event (auto-apply success is still useful
    telemetry) but pass the specific trigger as the existing optional `label`
    parameter (`trackEvent(category, action, label?)` already supports this,
    confirmed in `src/utils/analytics.ts`) so manual, mount-triggered, and
    dial-triggered recalculations are distinguishable downstream instead of
    merging into one undifferentiated `'auto'` bucket.
  - This correction supersedes the previous draft's claim that an
    `isRecalculating`-based guard already exists on this function — it
    doesn't (`setIsRecalculating(true)` at line 1239 is set but never
    checked at entry). This plan does not add a function-level guard here;
    double-invocation protection for the auto-apply paths specifically is
    handled in `PlanTab.tsx` via the mandatory `isApplyingIntensity` state
    (file 4). The pre-existing lack of a guard for other callers (e.g. rapid
    manual button taps) is unchanged by this plan — not a new regression,
    noted under Risks below.
- **Fix the pre-existing `coaches[]` violation** in
  `normalizeAndCreateRotationSchedule`'s `PlannedRotation.create` call
  (line ~320): change `coaches: [coachId]` to
  `coaches: Array.from(new Set([...(team.coaches || []), coachId]))` — `team`
  is already a parameter to this function.
- `onIntervalChange`'s current no-op (lines ~1565-1568) stays a no-op —
  rotation interval persistence remains `useGamePlanner`'s job, now via the
  new `savePlan(overrides)` path called from `PlanTab.tsx`.
- Thread the three new synced signals from `useGameSubscriptions` through to
  the pregame (non-readOnly) `<PlanTab>` mount (~line 2892) as new props
  (`isGamePlanSynced`, `isLineupSynced`, `arePlannedRotationsLoaded`). The
  second, `readOnly={true}` `<PlanTab>` mount (~line 3049) does not need
  them — the new effects are all gated on `!readOnly` in `PlanTab.tsx`, so
  passing them there would be inert; omit them from that call site (props
  optional/undefined-safe) rather than wiring unused values. (`isMutating`,
  A3, is **not** threaded through `GameManagement.tsx` — it comes from
  `planner` directly inside `PlanTab.tsx`, since `useGamePlanner` is
  instantiated inside `PlanTab.tsx`, not here; see file 4.)

### 4. `src/components/GameManagement/PlanTab.tsx`

- Add `isGamePlanSynced`, `isLineupSynced`, `arePlannedRotationsLoaded` to
  `PlanTabProps` (all `boolean`, optional with safe defaults — `false` for
  the two synced flags and `false` for the loaded flag if ever omitted, so a
  caller that doesn't pass them — i.e. nothing yet in this codebase other
  than the pregame mount this plan adds them to — can never accidentally
  satisfy the eligibility check).
- **(U1, revised)** Add `trigger?: 'manual' | 'auto-mount' | 'auto-dial'` to
  the `GenerateRotationsOptions` interface (consumed by `GameManagement.tsx`,
  see file 3).
- **New shared helper** `applyRotationSettingsAndGenerate(minutes: number,
  trigger: 'auto-mount' | 'auto-dial', intensityLabel?: string)`
  (`useCallback`), used by both the mount-effect (req 1, calls with
  `'auto-mount'`, no `intensityLabel`) and the dial (req 2, calls with
  `'auto-dial'` and the tapped preset's display label, e.g. `'Lightly'` /
  `'Normally'` / `'Often'`). No deferred ref — `onGenerateRotations` is
  awaited directly once `savePlan` confirms it actually wrote. **(A6/m1,
  final):** the `catch` block must **not** call `showError` — `savePlan`
  itself already calls `showError` and rethrows on failure
  (`useGamePlanner.ts` ~lines 395-399), so a second `showError` here would
  double-toast the same failure. Just log (or silently swallow) and let the
  attempt end. **(U1/U2, new)** on success, branch the feedback by `trigger`:
  `'auto-dial'` shows its own distinct success toast naming the chosen
  intensity (not the generic "Rotations recalculated..." copy, which
  `GameManagement.tsx` already suppresses for both auto triggers per file 3);
  `'auto-mount'` shows no toast at all (unchanged, fully silent). **Both**
  auto triggers set the new `aria-live` status message (U2) regardless of
  whether a visible toast also fired, so a screen-reader user always gets a
  non-visual confirmation of either path:
  ```ts
  const [isApplyingIntensity, setIsApplyingIntensity] = useState(false);
  const [pendingIntensityButton, setPendingIntensityButton] = useState<RotationIntensity | null>(null); // U1/Minor b: which dial button is mid-flight, for its own "Applying…" label
  const [liveStatusMessage, setLiveStatusMessage] = useState(''); // U2: aria-live="polite" announcement text
  const pendingLiveCountRef = useRef(false); // U2: set true right after an auto-apply's generate call resolves, so the refinement effect below knows to append a fresh rotation count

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
      // savePlan already calls showError + rethrows on failure (useGamePlanner.ts
      // ~395-399) — do NOT call showError again here, that would double-toast the
      // same failure. Just log and let the attempt end; the mount effect's A3
      // isMutating-gated re-fire (or the manual "Regenerate Rotations" button)
      // remains the recovery path.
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
  ```
  Also call `planner.updateRotationInterval(minutes)` alongside (see dial
  handler below) so the dial's active-highlight and the Advanced "Every
  (min)" display update immediately without waiting on the subscription —
  this is pure local UI state and doesn't fight the override fix above. (Note
  the known dial-flicker artifact this produces — see Risks, Minor 8.)
  `isApplyingIntensity` is **required**, not a "consider adding" nicety — it
  is the only thing preventing two overlapping
  `applyRotationSettingsAndGenerate` calls (e.g. a rapid Lightly→Often
  double-tap) from racing two `savePlan`+generate sequences against each
  other; wire it into the dial's `disabled` prop (below) and leave it set for
  the full save-then-generate duration, not just the save half.
- **(U2, new) `aria-live` status element in the `rotation-settings-card`.**
  Reuse this file's existing `role="status" aria-live="polite"` pattern
  (already used for `plan-conflict-banner`, `plan-tab__generated-summary`,
  and the copy-plan status line — confirmed by reading `PlanTab.tsx`; don't
  invent a new pattern) rather than a bare `.sr-only` span, for consistency
  with the rest of this file:
  ```tsx
  <div className="sr-only" role="status" aria-live="polite">{liveStatusMessage}</div>
  ```
  rendered once inside `rotation-settings-card` (near the dial), using the
  existing `.sr-only` class already defined in `src/App.css` (confirmed
  present, no new CSS needed). This is visually hidden by design — Minor (a)
  below explains why no separate visible cue is added on top of it. Clear
  `liveStatusMessage` back to `''` is **not** required between triggers (a
  fresh message string naturally replaces the old one and most screen
  readers announce the new text either way); leaving the last message in
  place after it's been announced is harmless.
- **(Minor (a), decision recorded):** the `aria-live` region from U2 is
  judged sufficient as the sighted-user "something happened" signal too — it
  sits directly under the dial as a `role="status"` line, not purely
  off-screen text, and a toast already exists for the dial path (U1). No
  separate visual pulse/highlight on the Rotation Timeline is added for this
  change. If a future round wants a stronger visual cue for the mount-effect
  path specifically (which has no toast by design), that's a follow-up, not
  required here.
- **(Minor (b), decision recorded):** `isApplyingIntensity`'s disabled state
  now also surfaces "Applying…" text on the specific dial button that was
  tapped, via the new `pendingIntensityButton` state set in the dial handler
  (file 4, Req 2 below) and read by each dial button's label
  (`pendingIntensityButton === intensity ? 'Applying…' : label`) — cheap,
  low-risk, so it's included rather than left as a "consider adding" note.
  The other two (non-tapped) dial buttons stay disabled with their normal
  label (no "Applying…" text on a button that wasn't pressed).

- **Req 1 — auto-apply on mount (A1/A3 — FINAL design).** New
  `useRef<boolean>(false)` guard (`autoApplyAttemptedRef`) plus a
  `useEffect`. **Invariant, stated explicitly: this effect never creates a
  `GamePlan`.** It requires `gamePlan != null` as part of eligibility and
  only ever calls `applyRotationSettingsAndGenerate`, whose `savePlan({
  rotationIntervalMinutes })` call runs against that already-existing plan
  (an update, not a create) — because by the time this condition is true,
  the pill-tap path (`updateStartingLineup`) has already created the row.
  If `gamePlan` is still `null` (a genuinely blank scheduled game, zero
  lineup taps yet), the effect is simply ineligible and does nothing; there
  is no code path in this effect that originates a `GamePlan`.
  ```ts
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
  ```
  Notes:
  - **Eligibility condition (final):** three synced flags true, `gamePlan !=
    null` (A1 — a plan must already exist), zero existing `PlannedRotation`
    rows, a **complete** starting lineup (`size >= fieldSize`, not `size >
    0`), and `!planner.isMutating` (A3). This is what fixes the Critical
    duplicate-plan defect (a plan that already has rotations is never
    eligible, regardless of which subscription delivered first; and the
    effect can never itself originate a row since it requires one to already
    exist) and closes the Major pill-tap-first gap (a freshly pill-tapped
    `GamePlan` with a complete lineup and zero rotations *is* eligible,
    which is exactly the common case requirement 1 is asking for).
  - **(A3)** `planner.isMutating` is in the dependency array specifically so
    the effect **re-fires** once an in-flight mutation clears, rather than
    permanently skipping: if the effect's render happens to catch
    `isMutating === true` (e.g. the very pill-tap mutation that just created
    `gamePlan` hasn't resolved its own `setIsMutating(false)` yet), the ref
    is **not** latched on that render (the `if (planner.isMutating) return;`
    guard is checked before the latch), so the next render after `isMutating`
    flips back to `false` re-evaluates eligibility fresh and can still fire.
  - `planner.isDirty` is not part of the guard: once eligibility is
    `plannedRotations.length === 0` (rotation rows, the thing generation
    actually clobbers) rather than "no unsaved draft," a dirty-but-unsaved
    interval edit on an otherwise-still-rotation-less plan is *supposed* to
    be picked up and generated from — that's the whole point of req 1 firing
    on the pill-tap-created-`GamePlan` path. The one residual gap this
    still leaves (a never-saved "Every (min)" draft edit lost on remount) is
    pre-existing and documented under Risks, Minor 12.
  - The ref is latched only inside the branch that actually calls
    `applyRotationSettingsAndGenerate` — a render where any of the synced
    flags is still `false`, `gamePlan` is still `null`, the lineup is still
    incomplete, or `planner.isMutating` is still `true`, does **not** latch
    "done," so the effect keeps re-evaluating on every subsequent render
    (cheap boolean/length comparisons) until it either fires once or the
    game stops being scheduled/becomes read-only.
  - Deliberately does **not** reset the ref to `false` on a genuine failure
    (e.g. offline, `savePlan` throwing for a reason other than the in-flight
    skip) — a permanent "attempted" state avoids a retry-on-every-render
    storm for a real error. The coach's existing fallbacks (manual lineup
    edit, the relabeled "Regenerate Rotations" button) remain available and
    unaffected. The **one** case that must not leave the ref permanently
    latched against a transient condition is the in-flight/`isMutating` skip
    above — which this design handles by never latching in the first place
    (the `isMutating` check runs, and returns, before the latch line), not
    by latching-then-unlatching.

- **Req 2 — dial auto-apply.** Replace the dial `onClick` from directly
  calling `handleRotationIntervalChange` to a new handler. **(U1/Minor b,
  revised)** the handler now passes `'auto-dial'` plus the tapped preset's
  display label (reuse whatever label lookup the dial buttons already render
  their own text from — "Lightly"/"Normally"/"Often" — don't invent a second
  mapping) through to the shared helper, and tracks which specific button is
  mid-flight for its own "Applying…" label (Minor (b)):
  ```ts
  const handleIntensitySelect = useCallback((intensity: RotationIntensity, label: string) => {
    if (!isScheduled || readOnly || isApplyingIntensity) return;
    const minutes = mapIntensityToRotationInterval(intensity, halfLengthInput);
    setPendingIntensityButton(intensity); // Minor (b): which button shows "Applying…"
    void (async () => {
      await planner.updateRotationInterval(minutes); // local UI sync only
      await applyRotationSettingsAndGenerate(minutes, 'auto-dial', label);
    })();
  }, [isScheduled, readOnly, isApplyingIntensity, halfLengthInput, planner, applyRotationSettingsAndGenerate]);
  ```
  Dial button `onClick={() => handleIntensitySelect(intensity, label)}` and
  `disabled={isApplyingIntensity || isRecalculating}` on each dial option
  (the `isApplyingIntensity || isRecalculating` guard is the concurrency
  protection called for in problem 4's discussion above — required, not
  optional). **(Minor (b))** each button's rendered text becomes
  `pendingIntensityButton === intensity ? 'Applying…' : label` — only the
  tapped button shows "Applying…"; the other two stay disabled with their
  normal label. `applyRotationSettingsAndGenerate`'s `finally` block (file 4
  above) already resets `pendingIntensityButton` to `null` alongside
  `isApplyingIntensity`. Leave the Advanced "Every (min)"/half-length steppers' handlers
  (`handleRotationIntervalChange`, `saveHalfLength`) **untouched** — they
  keep today's draft-only-until-Save (interval) / immediate-save (half
  length, unchanged, already immediate via `onHalfLengthChange`) behavior,
  per requirement 3.

- **(U3, revised) Req 3 — Save Plan visibility.** Change the unconditional
  Save Plan `<button>` (currently right after the version ternary, ~line
  1421) to:
  ```tsx
  {(version !== "new" || advancedTimingOpen || planner.isDirty) && (
    <button
      onClick={handleSavePlan}
      disabled={isSavingPlan || isRecalculating || isApplyingIntensity || (!!gamePlan && !planner.isDirty && !hasPendingHalfLengthSave)}
      className={version === "new" ? "btn-secondary plan-tab__save-btn" : "btn-primary plan-tab__save-btn"}
    >
      {isSavingPlan ? "Saving Plan..." : "Save Plan"}
    </button>
  )}
  ```
  `version === "classic"` always renders it (unchanged). `version === "new"`
  renders it while `advancedTimingOpen` is true **or** while
  `planner.isDirty` is true — i.e. it's visible both while a coach is in the
  manual half-length/interval panel (where manual edits per requirement 3's
  second sentence are made) **and** whenever there's an actual unsaved
  change pending, even after the disclosure is collapsed. **(U3 fix — the
  gap this closes):** without the `|| planner.isDirty` clause, a coach who
  edits the Advanced "Every (min)" stepper and then collapses the disclosure
  loses the Save Plan button entirely while their edit is still unsaved and
  dirty, with no way to save it short of reopening Advanced. With the fix,
  collapsing the disclosure while dirty keeps the button visible; it only
  disappears once there's genuinely nothing to save (not dirty) and the
  coach isn't in the advanced panel — which still satisfies requirement 3's
  literal intent (don't show Save Plan when there's nothing to save and the
  coach isn't in the advanced panel). `isApplyingIntensity` added to
  `disabled` purely as defense-in-depth (the button can now render during a
  dial auto-apply if `planner.isDirty` happens to be true for an unrelated
  reason, e.g. a still-unsaved Advanced edit coexisting with a dial tap in
  flight).

- **Req 4 — Generate/Regenerate button, decision (unchanged from prior
  draft).** Keep the button, but for `version === "new"` only:
  - Relabel from "Generate Rotations" to **"Regenerate Rotations"** (keep
    "Generating…"/"Regenerating…" busy-label symmetric with existing
    `isRecalculating` pattern). Rationale: by the time a coach can see this
    button, a plan has very likely already been auto-generated (req 1) or
    just got regenerated by their last dial tap (req 2); this button's
    remaining job is recomputing fair substitutions after a *manual* edit
    that auto-apply doesn't cover (availability toggles in the grid,
    starting-lineup pill reassignment, locked positions/send-offs) — i.e. the
    same underlying call (`handleRecalculateRotations`/`onGenerateRotations`
    with its confirm dialog, since `handleGenerateClick` doesn't pass
    `skipConfirm` or an auto `trigger`), just reframed as a "rebalance" action
    rather than a required first step.
  - **(U4, revised) Soften the two empty-state strings for `version === "new"`
    only**, since they should now be rare/transient (visible only in the
    brief window before auto-apply fires, or if it never fires because
    there's no complete lineup yet). Stated as an exact state-to-copy table
    — not an ordered list to infer from — so the coding agent cannot
    misassign the mapping (this table is authoritative and matches the Risks
    section's A1-consequence bullet below; the two must not drift apart
    again):

    | State | Meaning | Copy (`'new'` only) |
    |---|---|---|
    | `hasNoPlans` | no `GamePlan` row exists yet — under A1's invariant, nothing can happen until the coach taps a Start pill | "Assign a starting lineup to generate your rotation plan automatically." (lineup-first language — there is no plan yet, so copy implying one exists and is "loading" would be wrong) |
    | `!hasNoPlans && effectivePlannedRotations.length === 0` | a `GamePlan` row already exists, but rotation eligibility is still resolving (e.g. waiting on synced-signal/`listAll` resolution) | "Setting up your rotation plan…" (in-progress language — a plan exists, something is actively happening) |

    Exact copy wording beyond the table's intent is left to the coding
    agent; the state→meaning→copy-category mapping itself is not. Keep
    `version === "classic"`'s copy unchanged.
  - "Copy from game" is unaffected — still useful any time (its own
    confirm-free one-shot replace-everything path), keep as-is for both
    versions.
  - **Post-generate summary scope decision (closes Minor 11's open
    question):** the post-generate summary (§7.7.1) stays armed **only** by
    `handleGenerateClick`'s explicit, confirm-gated path — i.e. it continues
    to *not* render after a mount auto-apply or a dial-triggered generate.
    Rationale: the summary's purpose is confirming the outcome of a
    deliberate action the coach just took; an auto-apply the coach didn't
    explicitly ask for showing an unprompted summary block would read as
    more surprising chrome, not confirmation, right as the tab loads. This
    is stated explicitly here (not left implicit) per the `ui-reviewer`'s
    flagged focus area in Minor 11/12.
  - This is a judgment call made explicit here per the task's req 4 ask —
    not left ambiguous for the coding agent: **keep the button, relabel +
    reframe it, do not remove it.**

### 5. `docs/specs/UI-SPEC.md`

§7.7's top-level "Sections" list (lines ~535-544) and §7.7.1's `'new'`-mode
bullets (lines ~601-671) currently describe exactly the pre-auto-apply
behavior being changed here and must be updated as part of this change, not
left stale:

- **Sections list (item 5/6 and the Interface Mode note, lines ~539-544):**
  item 6 currently reads "Save Plan button — persists `GamePlan` +
  `PlannedRotation` records" as an always-present section; update to note
  that under `'new'` mode it is conditionally rendered (only while "Rotation
  timing (advanced)" is open — req 3), and that item 5 ("Auto-Generate
  button") is relabeled "Regenerate Rotations" under `'new'` mode since a
  plan is now auto-generated well before a coach would reach for it. The
  "sections 5–6 above are reordered" note needs a added clause that section
  6 is also conditionally hidden, not just reordered.
- **"Generate Rotations moves out of the setup card..." bullet:** add a note
  that a plan auto-generates (with the "Normally" preset) once a scheduled
  game has a `GamePlan` with a **complete** starting lineup and zero
  `PlannedRotation` rows yet — in practice, moments after the coach's first
  Start-pill tap creates that plan, with no separate "create a plan" tap
  required (A1: the mount effect only ever generates onto an
  already-existing plan, it never creates one itself) — add a new bullet or
  fold into this one. Also rename references to match the req 4 relabel
  ("Regenerate Rotations").
- **"Lightly/Normally/Often segmented control..." bullet's** last two
  sentences ("Changing intensity after rotations have already been generated
  for the plan clears the mismatched generated rotations... regenerate
  rotations after switching presets.") describe the **old** manual-regenerate
  requirement and must be rewritten: picking a preset now immediately
  persists and regenerates on its own — there is no separate "regenerate
  after switching presets" step left for the coach to do. Add the documented
  decision from "INFORMATIONAL" below (no confirm dialog on a dial tap, even
  over hand-edited rotations).
- **"Save Plan becomes secondary-styled... since Generate is now the primary
  action" bullet:** needs updating for requirement 3: Save Plan is not just
  secondary-styled now, it's conditionally rendered — while "Rotation timing
  (advanced)" is open **or** while there's an unsaved change pending
  (`planner.isDirty`), per U3 — not solely gated on the disclosure's open
  state.
- **(U1, new) dial feedback bullet:** add a note to the
  "Lightly/Normally/Often segmented control..." bullet (or as its own new
  bullet) that a dial tap shows its own distinct, brief success toast naming
  the chosen intensity (e.g. "Rotation plan updated — Normally") rather than
  the generic recalculate toast, which stays suppressed for both auto
  triggers; the mount-triggered auto-apply (req 1) remains fully silent
  (no toast at all).
- **(U2, new) accessibility bullet:** add a note (new bullet, or folded into
  §7.7's accessibility notes if one already exists for this section) that
  both the mount-triggered and dial-triggered auto-apply paths announce an
  outcome via an `aria-live="polite"` status element in the
  `rotation-settings-card`, independent of whether a visible toast also
  fires — so a screen-reader user is never left with zero feedback after
  either trigger.
- **Post-generate summary bullet (lines ~660-665):** add the explicit
  statement from file 4's "Req 4" section above — auto-apply and
  dial-triggered generates do **not** arm/show the summary; only an explicit
  "Regenerate Rotations" click does.
- **"Pre-plan guidance" fallback copy (line ~601, in the Fallback copy
  matrix):** `"Set your lineup and schedule, then create your plan."` is
  stale once auto-apply exists for `'new'` mode — a `'new'`-mode coach
  building a lineup will usually never see this state at all (auto-apply
  fires once the lineup is complete). Add a `'new'`-mode-specific note that
  this fallback copy now only appears transiently before a complete lineup
  exists, or soften its wording to match (e.g. "Assign a starting lineup to
  generate your rotation plan automatically.") — `'classic'` keeps the
  existing copy unchanged.
- **(U4, revised) Empty States table (line ~687):** the shared "No plan
  generated" row ("Tap 'Auto-Generate' to create a balanced rotation, or
  build one manually.") needs two `'new'`-mode-only variant rows reflecting
  file 4's Req 4 state-to-copy table (U4) exactly — same state→copy pinning,
  reproduced here so the two tables can't drift apart:
  - `hasNoPlans` → "Assign a starting lineup to generate your rotation plan
    automatically."
  - `!hasNoPlans && effectivePlannedRotations.length === 0` → "Setting up
    your rotation plan…"
  `'classic'`'s row is unaffected (its explicit-generate flow still matches
  the existing copy as-is) and keeps the original row text.
- Add the "Regenerate Rotations" relabel to any other place in this section
  that still says "Generate Rotations" for `'new'` mode specifically.
- This remains the only spec doc requiring an update for this change: it has
  no new user-facing *capability* or data-model entity (no README.md
  Features/Data Model section edit needed — this changes *when* an existing
  capability activates, not what exists), and it's purely a client-side
  interaction-pattern change confined to this one screen's section of
  UI-SPEC.md.

### 6. `e2e/game-planner.spec.ts`

The existing "Rotation-intensity dial: tapping a preset and saving persists
the mapped interval to GamePlan" test (lines ~335-362) clicks `Save Plan`
**without first opening the "Rotation timing (advanced)" disclosure**. Under
req 3, that button no longer renders outside the disclosure in `'new'` mode
— this test breaks. Rewrite it to match the new auto-apply behavior instead
of driving an explicit Save-Plan click:

- Tap a preset (e.g. "Normally").
- Assert `aria-pressed="true"` on that preset and that the dial itself
  persists (no explicit Save Plan click needed — persistence is now
  automatic per req 2).
- Reload the page, reopen the planner, and assert the interval value
  survived (same final assertions as today: re-open "Rotation timing
  (advanced)" and check `#rotation-interval-input`'s value) — this is what
  proves the value came from the persisted `GamePlan`, not in-memory draft
  state, exactly as the original test's comment intended, just without the
  now-removed manual Save Plan step.
- **(A6/m3, final) Deterministic wait between the tap and `page.reload()`:**
  do **not** insert a fixed `page.waitForTimeout(...)` sleep between tapping
  the preset and reloading — that races the save and is a flakiness source.
  Instead wait on a concrete, observable signal that the save+generate
  sequence has actually completed before reloading — either:
  - wait for the dial buttons to re-enable once `isApplyingIntensity` clears
    (e.g. `await expect(page.getByRole('button', { name: 'Normally' })).toBeEnabled()`,
    or assert on the `disabled` attribute flipping back off), or
  - wait for the specific underlying network response (e.g.
    `page.waitForResponse(...)` matched on the AppSync endpoint/operation
    name for the `GamePlan` update), whichever the coding agent finds more
    stable against this suite's existing patterns.
  Pick one pattern and use it consistently; this is required, not optional —
  round 2 flagged a fixed sleep here as a concrete flakiness risk.
- Keep the `test.setTimeout(240000)` and the `TEST_DATA.team.halfLength`-based
  interval math comment (20-minute half → "Normally" → 6-minute interval) —
  unaffected by this change.

### 7. Tests (A2–A5 cases added — FINAL)

- `src/components/GameManagement/hooks/useGamePlanner.test.ts`:
  - Add a case: `savePlan({ rotationIntervalMinutes: N })` persists `N` to
    the created/updated `GamePlan`, not `draft.rotationIntervalMinutes`, even
    when they differ (directly exercises the closure-staleness fix), and
    resolves to `true`.
  - Add a case: `savePlan()` with no argument keeps today's behavior
    (persists `draft.rotationIntervalMinutes`) and resolves to `true` —
    regression guard for existing manual Save Plan callers.
  - Add a case: when `mutationInFlightRef` is already set (simulate an
    overlapping call), `savePlan()` resolves to `false` and performs no
    mutation.
  - Add a case: the `create` branch's `GamePlan.create` call is made with
    `coaches` equal to the union of `team.coaches` and the current user's
    id, not `[user.userId]` alone — directly exercises the `coaches[]` fix
    (problem 4).
  - **(A3, new)** Add a case: `isMutating` is `false` at rest, becomes `true`
    synchronously once `updateStartingLineup`/`updateHalftimeLineup`/
    `savePlan` is invoked (before the underlying promise resolves), and
    returns to `false` after it settles (success or failure) — directly
    exercises the new reactive state existing independently of
    `mutationInFlightRef`.
  - **(A5, new)** Add a case: `updateStartingLineup`'s `GamePlan.create` call
    is made with `coaches` equal to the union of `team.coaches` and the
    current user's id, not a single-id array.
  - **(A5, new)** Add a case: `updateHalftimeLineup`'s `GamePlan.create` call
    is made with `coaches` equal to the union of `team.coaches` and the
    current user's id, not a single-id array.
- `src/components/GameManagement/GameManagement.test.tsx`:
  - Add a case: `handleRecalculateRotations` called while the component's
    `gamePlan` state is still `null` but a `GamePlan` row already exists in
    the mocked Amplify client (simulating the subscription-lag race) —
    asserts it fetches via the paginated `listAll`-style lookup (A6/m2, not
    a single-page `list`) and proceeds instead of returning `false`.
  - **(A6/m2, new)** Add a case: the `GamePlan` fallback lookup pages
    correctly — mock the client to return the matching `GamePlan` only on
    page 2+ (a `nextToken`-bearing first page with zero matching items, then
    a second page containing the row) and assert
    `handleRecalculateRotations` still finds and uses it, proving the
    pagination loop (not a single-page `list` call) is what's wired in.
  - **(U1, revised)** Add a case: `handleRecalculateRotations({ trigger:
    'auto-mount' })` does not call `showSuccess` **or** `showWarning` and
    fires `trackEvent` with label `'auto-mount'`.
  - **(U1, new)** Add a case: `handleRecalculateRotations({ trigger:
    'auto-dial' })` does not call `showSuccess`, but **does** call
    `showWarning` on the no-available-players early-return path, and fires
    `trackEvent` with label `'auto-dial'` — directly exercises the
    mount-vs-dial toast split (U1).
  - Add a case: `handleRecalculateRotations()` (default/`'manual'`) keeps
    today's toasts (`showSuccess` and `showWarning`, as applicable) and
    fires `trackEvent` with no label (or `'manual'`, whichever the
    implementation settles on — assert consistently with whatever the coding
    agent picks, not both).
  - Add a case: `normalizeAndCreateRotationSchedule`'s `PlannedRotation.create`
    calls are made with `coaches` equal to the union of `team.coaches` and
    the resolved coach id, not a single-id array — directly exercises the
    second `coaches[]` fix.
  - Smoke assertion (kept from prior draft): the pregame `<PlanTab>` mount
    still receives `onGenerateRotations={handleRecalculateRotations}`
    unchanged, as a regression guard against an accidental prop-wiring
    change during implementation. Also assert the pregame mount receives the
    three new synced props and the read-only mount does not.
- `src/components/GameManagement/hooks/useGameSubscriptions.test.ts` (or
  wherever this hook's existing subscription tests live — locate by the
  existing `#213`-referenced `PlannedRotation` test cases, don't assume a
  new file is needed):
  - **(A2, new)** Add a case: an `observeQuery` `next` snapshot with
    `data.isSynced === false && data.items.length === 0` does **not** call
    `setGamePlan(null)` and does **not** flip `isGamePlanSynced` to `true` —
    directly exercises the "unsynced empty page is not the same as confirmed
    no-plan" fix. A subsequent snapshot with `data.isSynced === true &&
    data.items.length === 0` then does both.
  - **(A2, new)** Add a case: given an existing non-null `gamePlan`, an
    unsynced partial-page `next` snapshot (any `items.length`, `isSynced:
    false`) leaves `gamePlan` unchanged (not nulled, not replaced) — proves
    the hook never treats a partial unsynced page as authoritative.
  - **(A4, new)** Add a case: a `listAll<PlannedRotation>` resolution for
    `gamePlan.id` that arrives **after** a synced `PlannedRotation`
    subscription push for the same plan id (so the staleness/sequence check
    discards the `listAll` payload as superseded) still results in
    `plannedRotationsLoadedForPlanId === gamePlan.id` (i.e.
    `arePlannedRotationsLoaded` is `true`) — directly exercises the fix for
    the race where a discarded `listAll` must not also discard the loaded
    flag.
  - **(A4, new)** Add a case: a synced `PlannedRotation` subscription push
    (`data.isSynced === true`) for the current `gamePlan.id`, with no
    `listAll` call involved at all, alone sets
    `plannedRotationsLoadedForPlanId` to that plan id.
- `src/components/GameManagement/PlanTab.test.tsx` — this file mocks
  `useGamePlanner` entirely via a `mockPlannerResult` object (confirmed by
  reading the file), **not** a real hook + mocked Amplify client as the
  prior draft incorrectly suggested. Assertions below are corrected to match
  that pattern, and updated for A1/A3 (a `gamePlan` prop is now required for
  eligibility, and `mockPlannerResult.isMutating` is now part of the guard):
  - New version, scheduled, **non-null `gamePlan`** (A1: eligibility now
    requires an existing plan — a case with `gamePlan: null` must NOT
    auto-apply even with everything else eligible, see below),
    `isGamePlanSynced`/`isLineupSynced`/`arePlannedRotationsLoaded` all
    `true`, `mockPlannerResult.isMutating` `false`, zero `plannedRotations`,
    and a **complete** starting lineup (`startingLineupAssignments`/`lineup`
    with `isStarter` rows covering every position): mounting `PlanTab` calls
    `mockPlannerResult.savePlan` with `{ rotationIntervalMinutes: N }` where
    `N === mapIntensityToRotationInterval('normal', halfLengthInput)`, and
    (once that mocked call resolves `true`) calls `onGenerateRotations`
    exactly once with `skipConfirm: true`, `trigger: 'auto-mount'`, and a
    matching `plannerSnapshot.rotationIntervalMinutes`. **(U1/U2, new)**
    asserts no `showSuccess` toast fires for this path, and the aria-live
    status element's text updates to a message indicating a plan was
    generated (e.g. matching `/generated/i`) once the generate call resolves.
  - **(A1, new)** Mount guard: `gamePlan: null`, with everything else
    eligible (synced flags true, zero `plannedRotations`, complete lineup,
    `isMutating: false`) → mounting does **not** call
    `savePlan`/`onGenerateRotations` — directly exercises the invariant that
    the effect never creates a `GamePlan` and requires one to already exist.
    Separately, assert there is no code path in the component that calls any
    `GamePlan`-creating function from this effect (i.e. `savePlan` is only
    ever invoked here with a pre-existing non-null `gamePlan` in scope).
  - Mount guard: any of the three synced flags `false` → mounting does not
    call `savePlan`/`onGenerateRotations`, even with a complete lineup and a
    non-null `gamePlan`.
  - Mount guard: `plannedRotations` non-empty (even with a non-null
    `gamePlan`, to isolate this guard from the A1 `gamePlan != null` guard)
    → mounting does not auto-apply.
  - Mount guard: incomplete starting lineup (`size < fieldSize`) → mounting
    does not auto-apply; once the `lineup` prop changes to complete on a
    subsequent render (synced flags still true, `gamePlan` still non-null,
    still zero rotations), it fires then, exactly once (assert via a
    `rerender`, not a fresh mount).
  - Mount guard: `mockPlannerResult.savePlan` resolving to `false` (simulate
    an in-flight guard) → `onGenerateRotations` is **not** called.
  - **(A3, new)** Mount guard: `mockPlannerResult.isMutating: true` with
    everything else eligible → mounting does not auto-apply (the ref is not
    latched); re-render with `isMutating` flipped to `false` (props/mock
    updated, nothing else changed) → the effect re-evaluates and fires
    exactly once — directly exercises "the effect re-fires once an in-flight
    mutation clears" rather than permanently skipping.
  - Dial click (`version === 'new'`): clicking "Lightly"/"Often" calls
    `mockPlannerResult.updateRotationInterval` with the mapped minutes, then
    `mockPlannerResult.savePlan` with `{ rotationIntervalMinutes: <mapped> }`,
    then (on `true`) `onGenerateRotations` with `skipConfirm: true`,
    `trigger: 'auto-dial'`, and a matching `plannerSnapshot`. **(U1, new)**
    also asserts `showSuccess` is called exactly once with text naming the
    tapped intensity (e.g. matching `/Lightly/`/`/Often/`) — the dial's own
    distinct success toast, not the generic "Rotations recalculated..."
    copy. **(U2, new)** also asserts the aria-live status element's text
    updates to a message naming the tapped intensity (e.g. matching
    `/Often/`) once the generate call resolves — independent of the toast
    assertion above, directly exercising that both feedback paths fire for
    the dial trigger.
  - Dial click while `isApplyingIntensity` would be true (simulate by making
    the mocked `savePlan` an unresolved promise and firing a second click
    before it settles): second click is a no-op — `savePlan` is called only
    once. **(Minor (b), new)** also asserts the tapped button's own label
    reads "Applying…" while mid-flight, and the other two dial buttons keep
    their normal labels (just `disabled`).
  - **(A6/m1, new)** Add a case: `mockPlannerResult.savePlan` rejecting
    inside `applyRotationSettingsAndGenerate` results in exactly **one**
    `showError` call (from `savePlan`'s own existing error path, mocked), not
    two — directly exercises that the helper's `catch` block doesn't
    double-toast.
  - **(U3, revised) Save Plan button visibility test cases:**
    - `version === 'new'`, `advancedTimingOpen` false, `planner.isDirty`
      false → button absent (unchanged baseline: nothing to save, not in
      the advanced panel).
    - `version === 'new'`, `advancedTimingOpen` false, `planner.isDirty`
      **true** → button **present** (U3's fix — this is the "dirty while
      collapsed now shows the button" case that closes the Major 3 gap).
    - `version === 'new'`, toggling `advancedTimingOpen` open (with
      `isDirty` false) → button renders (unchanged baseline behavior).
    - `version === 'classic'` → button always present regardless of any
      disclosure or dirty state (classic has no disclosure at all — assert
      unaffected).
  - "Regenerate Rotations" label assertion for `version === 'new'` vs.
    "Generate Rotations" unchanged for `version === 'classic'`
    (**previous-draft line numbers ~1561-1600 are approximate — the coding
    agent should locate these by the existing button-label test cases, not
    assume exact line numbers survive this revision's other edits**).
  - **Existing new-mode cases that already set up a scheduled game with both
    a lineup and (implicitly) default synced-prop values will now ALSO
    trigger mount auto-apply once these props are added**, since the new
    props default to values that could make them eligible depending on what
    each test's mocked `gamePlan`/`plannedRotations`/`lineup` look like
    (note, under A1, this specifically requires a non-null `gamePlan` in the
    test's setup — a test with no `gamePlan` mocked is unaffected). Audit
    each existing new-mode test around the `onGenerateRotations` call-count
    assertions (previously noted near line ~934) and either (a) explicitly
    pass synced props as `false` for tests that don't care about auto-apply
    (keeps old call-count assertions valid), or (b) update the assertion to
    account for the extra auto-triggered call where a test's existing setup
    does happen to satisfy the new eligibility condition. Empty-state text
    assertions (previously noted near line ~1127) need updating to the
    softened `'new'`-mode copy from file 4's Req 4 state-to-copy table
    (U4) — specifically, assert `hasNoPlans` renders the lineup-first
    string and `!hasNoPlans && zero rotations` renders the in-progress
    string, not the reverse.

## Risks / edge cases

- **(A1 consequence, explicit/by design, not a gap):** a truly blank
  scheduled game — `version === 'new'`, pre-game, and **zero** lineup taps
  of any kind yet (no Start pill, no halftime pill) — will not auto-generate
  a rotation plan, because no `GamePlan` row exists yet for the mount effect
  to act on, and the effect's A1 invariant is that it never creates one
  itself. Nothing is wrong here: with zero players placed in the starting
  lineup, there is no one to rotate yet regardless of whether a `GamePlan`
  row exists. The very first Start-pill tap (`updateStartingLineup`) creates
  the `GamePlan`; once the lineup subsequently becomes complete (same tap,
  if it's the last position, or a later one), the mount effect becomes
  eligible on that render and fires. Call out explicitly for `ui-reviewer`
  sign-off: the empty-state copy (file 4, Req 4) must read correctly for
  this exact state (a scheduled game with literally no `GamePlan` yet, not
  just one with a rotation-less plan) — e.g. "Assign a starting lineup to
  generate your rotation plan automatically," not language implying a plan
  already exists and is just waiting on rotations. **(U4)** this is exactly
  the `hasNoPlans` row of file 4 Req 4's state-to-copy table — the two
  sections are now pinned to agree; if either is edited in a future
  revision, update both together.
- **Residual gap (Minor, explicit accepted behavior — flagged for
  ui-reviewer sign-off per architecture review Minor 12; narrowed further by
  U3):** a coach can edit the Advanced "Every (min)" draft-only stepper on a
  plan that still has zero `PlannedRotation` rows (e.g. right after the very
  first pill tap, before auto-apply has run), then collapse the "Rotation
  timing (advanced)" disclosure. That edit stays unsaved (draft-only, per
  requirement 3's second sentence) and the dial shows "Custom." **Per U3,
  Save Plan no longer disappears in this scenario** — `planner.isDirty` is
  true, so the button stays visible and the coach has a clear, standing
  chance to save without reopening Advanced (this closes the "disappears
  while dirty" half of the original gap). The remaining exposure is narrower:
  if the coach navigates away (and the component unmounts) **without**
  clicking that still-visible Save Plan button, `useGamePlanner`'s draft
  state re-initializes from the (still rotation-less) `GamePlan` on return,
  the unsaved edit is lost, and the mount effect's
  eligibility condition is now satisfied (zero rotations, complete lineup) —
  so instead of a blank state, the tab auto-applies "Normally" over the
  coach's never-saved custom value. This matches the owner's literal ask
  (requirement 1's "should start with Normally applied" is unconditional on
  "unless a draft edit happened in between") and is strictly narrower than
  the prior draft's version of this gap — per architecture review's answer
  to focus question 5, a **saved** custom interval is fully protected once
  it exists, because saving it writes `PlannedRotation` rows via
  `onEnsureRotationSchedule`/the generate call, which immediately makes
  `plannedRotations.length === 0` false and permanently ineligible for
  auto-apply from then on. Only a truly never-saved draft is at risk, same
  residual exposure as today's pre-existing "draft lost on remount"
  behavior, now paired with an auto-apply-over-blank instead of a blank
  state. State this explicitly as intended/accepted and flag it for the
  `ui-reviewer`'s explicit sign-off rather than leaving it implicit.
- **Availability-subscription race (pre-existing, not introduced by this
  plan):** if `playerAvailabilities`' `observeQuery` hasn't delivered its
  initial snapshot yet at the exact moment auto-apply fires,
  `getPlayerAvailability` in `GameManagement.tsx` defaults missing players to
  `'available'`, so a player who was previously marked unavailable could be
  transiently included in the very first auto-generated plan. Self-corrects
  on the next regenerate (manual button, or next dial tap); this is the same
  race the existing manual "Generate Rotations"/"Regenerate Rotations" button
  already has today — not a new regression, just now reachable automatically
  instead of only on a deliberate click. Not fixing in this plan; flagging
  for awareness.
- **Double-tap / overlapping generations:** rapid dial taps (Lightly →
  Often) are now prevented from racing two `applyRotationSettingsAndGenerate`
  calls by the **required** `isApplyingIntensity` disable-while-in-flight
  state (file 4) — this is the primary mitigation, not optional. A second
  layer, `handleRecalculateRotations`'s own `setIsRecalculating` state plus
  `useGamePlanner`'s `mutationInFlightRef`, still provides no entry-time
  guard against concurrent calls from *other* triggers (e.g. the manual
  "Regenerate Rotations" button clicked while a dial auto-apply from a
  moment ago is still resolving) — this is a pre-existing gap in
  `handleRecalculateRotations` itself (corrected in "Current behavior" above:
  the previous draft incorrectly claimed a guard already exists here), not
  newly introduced, and out of scope to fix generally in this plan.
- **Rapid double-taps and stale `plannedRotations` closures (pre-existing,
  more reachable now):** rapid dial taps could run Phase A
  (`normalizeAndCreateRotationSchedule`) against stale `plannedRotations`
  from `GameManagement`'s still-stale closure, risking orphan/duplicate rows
  until the next normalize — this was already possible via the manual button
  before this plan and is now more easily reachable via the dial. The
  `isApplyingIntensity` guard above prevents the dial from firing a second
  overlapping call itself, which substantially narrows (though doesn't
  perfectly eliminate, since `GameManagement`'s closure staleness is
  independent of `PlanTab`'s own in-flight guard) this specific risk.
  Suggest, as a possible follow-up (not required for this plan): keep the
  dial disabled until `plannedRotations`' *content* (not just the mutation
  promise) changes, not just until the mutation promise resolves.
- **Offline / pending-mutation state:** `planner.savePlan`/
  `client.models.GamePlan.create` go through Amplify's offline mutation
  queue like every other write in this app (per `useOfflineMutations`); the
  mount-effect's fire-once ref means a failed/queued auto-apply attempt is
  not retried automatically this session — the coach's existing fallbacks
  (manual lineup edit, "Regenerate Rotations" button once connectivity
  returns) remain available and unaffected by this plan. The new `try/catch`
  around `applyRotationSettingsAndGenerate`'s body ensures a rejected
  `savePlan` call surfaces via the existing error-toast path rather than an
  unhandled rejection.
- **Dial highlight flicker (Minor, known/accepted visual artifact):**
  `savePlan` clears `dirtyKeys` before the subscription delivers the updated
  `GamePlan`, so the rehydrate effect in `useGamePlanner.ts` briefly resets
  `draft.rotationIntervalMinutes` back to the pre-tap value between the local
  `updateRotationInterval` call and the subscription's eventual confirmation
  (dial flips back then forward). The prior draft's claim that the local
  `updateRotationInterval` call alone keeps the dial "steady without waiting
  on the subscription" is not actually true, per architecture review — noted
  here as a known, accepted Minor visual artifact rather than fixed in this
  plan. (A follow-up fix, not required now: don't clear `dirtyKeys` for the
  interval key until fingerprints match, or keep a short-lived
  pending-interval override purely for display.)
- **Two-`<PlanTab>` mount instances:** `GameManagement.tsx` mounts `PlanTab`
  twice — once `readOnly={false}` (pregame tab) and once `readOnly={true}`
  (in-progress Plan sub-tab). Both pick up `isScheduled` from the same
  `game.status`, but the second is always `readOnly`, so the new effects
  (`isScheduled && !readOnly`-gated) never fire for it — confirmed no
  double-auto-apply from the two mounts. The second mount also doesn't
  receive the three new synced props (file 3), which is harmless since they
  default to `false` and the effect is already gated off by `readOnly`.
- **`version` can change at runtime** (UI Version toggle elsewhere in the
  app). If a coach is on `'classic'` when a game is created (no auto-apply,
  unaffected) and later switches to `'new'` for the same still-scheduled
  game whose plan (if any) still has zero `PlannedRotation` rows, the mount
  effect will fire on that first `'new'`-mode render of `PlanTab`, same as a
  fresh mount — this is correct/intended per requirement 1's scope
  (`version === 'new'` only), not a bug.
- **INFORMATIONAL, no fix required, document in UI-SPEC:** a dial tap on a
  plan with hand-edited rotations wipes them without a confirm dialog —
  matches the owner's "auto apply" ask and the existing schedule-change
  precedent elsewhere in the app (a manual Advanced-panel edit already
  clears/regenerates rotations the same way), but call it out explicitly in
  UI-SPEC so it's a documented decision, not a silent side effect.
- **INFORMATIONAL, no fix required:** `e2e/game-management-direct-note.mobile.spec.ts:271`
  does a case-insensitive substring match on
  `getByRole('button', { name: 'Generate Rotations' })`, which will still
  match the relabeled "Regenerate Rotations" button harmlessly (substring
  match) — no spec change needed there, just noted so it isn't a surprise
  during implementation/review.
- **Per-tap cost (no performance concern):** each dial tap now costs roughly
  2 `Game.get` calls, 1 `GamePlan.update`, the `normalizeAndCreateRotationSchedule`
  `PlannedRotation` reconciliation writes, and one client-side
  `calculateFairRotations` run — no timer/`PlayTimeRecord` involvement, and
  this is the same per-call cost the manual "Regenerate Rotations" button
  already has today, just reachable with one tap instead of two
  (dial-select + explicit Generate).

## Test strategy summary

Primarily Vitest unit/integration tests colocated with the touched files
(`useGameSubscriptions.test.ts`/the hook's existing subscription test file
for the new synced-signal plumbing — A2/A4, `useGamePlanner.test.ts` — A3/A5,
`PlanTab.test.tsx` — A1/A3/A6-m1/U1/U2/U3, `GameManagement.test.tsx` —
A6-m2/U1), following this repo's existing jsdom + mocked-Amplify-client /
mocked-hook patterns already used in those files (see file 7 above for the
specific corrected and newly-added cases, including the `PlanTab.test.tsx`
mocking-pattern correction, all A2–A5 additions, the three-way
`trigger`/toast-split cases (U1), the `aria-live` assertions (U2), and the
revised Save Plan visibility matrix (U3)). E2E coverage: update
the one existing Playwright case that breaks under req 3
(`e2e/game-planner.spec.ts`, file 6 above), now with a deterministic wait
(A6/m3) instead of a fixed sleep, rather than adding new E2E coverage — no
other `e2e/` spec was found (grepped) to exercise the Plan tab
auto-generation path, and Tier 2 sign-off doesn't require net-new E2E
coverage beyond fixing what this change breaks.

## Status: final — no further architecture review round expected

Round 2's REJECT verdict's required fixes (A1 structural + A2–A6 mechanical)
are now fully incorporated above as the final design. Round 1's "Open items
for architecture re-review" questions (the `savePlan(overrides)` return-type
collision check, the `GamePlan.observeQuery`-next-handler blast-radius check,
and the relabel/copy conflict check) were addressed by round 2's review and
are not reopened here. Per the product owner's (Andrew's) direction, no
third `architect-reviewer` round is expected unless implementation surfaces
something materially different from this design — in that case, re-review
only the affected section via the normal capped diff-vs-plan reconciliation
pass, not the whole document. **This status line refers only to the
architecture-review track and is unaffected by the UI-review track above:**
UI review round 1's 4 Major findings (U1–U4) are now resolved per the
"Revision 3 note" near the top of this document; this document is ready for
a **second** `ui-reviewer` pass (expected to be the last before
implementation, per the task that requested this revision), then
implementation (`coding-agent`).
