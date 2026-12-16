# Auto-Apply Rotation Settings Plan

Status: Draft, revision 1 (post architecture-review REJECT), ready for re-review (Tier 2)

## Revision note (what changed vs. the previous draft)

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
the second two are new findings from architecture review.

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

### 2. `gamePlan`-null ambiguity is a Critical data-integrity defect, not just a timing nuisance

The previous draft gated the mount auto-apply effect on `gamePlan == null`,
treating that as "no plan exists yet, safe to create one." That reasoning is
unsound: `gamePlan` is `null` both when no plan exists *and* when the
`GamePlan.observeQuery` subscription simply hasn't delivered its first
snapshot yet (see "Current behavior" above). `lineup` comes from a *separate*
subscription (`useAmplifyQuery('LineupAssignment', ...)`), so for a game that
**already has a saved plan** (and therefore already has `LineupAssignment`
rows written by `syncLineupFromGamePlan`), it's entirely possible for the
lineup subscription to deliver before the `GamePlan` one does. In that
window, the old mount effect would see `gamePlan == null`, `!isDirty`, and
`startingLineup.size > 0`, and call `savePlan()` — creating a **second**
`GamePlan` row for a game that already has one. Which row "wins" from then on
is nondeterministic (depends on subscription delivery order), and any
hand-edited plan on the real row is silently forked/corrupted.

Separately, even once that race is closed, `gamePlan == null` **never
actually fires for the single most common way a lineup gets built**: tapping
Start pills. `handleStartingLineupChange` → `planner.updateStartingLineup`
sets `isDirty` **and creates the `GamePlan` row** on the very first pill tap
(`useGamePlanner.ts:208-235`) — so by the time there's a real, seedable
lineup, `gamePlan` is already non-null (or `isDirty` is already true). The old
effect's "skip forever" ref would latch on that very first render with
rotations never generated, meaning requirement 1 never actually fires for
pill-tap-built lineups — only for a lineup that somehow appears via some
other path while `gamePlan` is still truly null.

**Fix:** stop using `gamePlan == null` as the eligibility signal entirely.
Use synced state instead:

- Expose two "has this subscription delivered its first truth yet" booleans
  from `useGameSubscriptions.ts`, threaded up through `GameManagement.tsx` to
  `PlanTab.tsx`:
  - `isGamePlanSynced: boolean` — `false` until the `GamePlan.observeQuery`
    subscription's `next` callback has fired at least once for the current
    `game.id` (regardless of `data.items.length`); `true` from then on. This
    requires the subscription handler to run on every `next`, not only when
    `data.items.length > 0` as today.
  - `isLineupSynced: boolean` — the existing `useAmplifyQuery` `isSynced`
    value for `LineupAssignment`, simply returned from the hook (it's already
    computed, just not exposed outside it today).
- Expose a third boolean, `arePlannedRotationsLoaded: boolean` — `true`
  immediately when `isGamePlanSynced` is true and there is no `GamePlan` row
  (zero `PlannedRotation` rows is then true by construction, since
  `PlannedRotation.gamePlanId` can't reference a plan that doesn't exist);
  otherwise `true` only once the `listAll<PlannedRotation>` call triggered
  for the *current* `gamePlan.id` has resolved at least once. Track this with
  a small piece of state (e.g. `plannedRotationsLoadedForPlanId: string |
  null`, set after the `listAll` in the existing `next` handler resolves,
  compared against `gamePlan?.id`).
- Change the mount-effect eligibility condition in `PlanTab.tsx` to:
  **`isGamePlanSynced && isLineupSynced && arePlannedRotationsLoaded &&
  plannedRotations.length === 0 && startingLineup.size >= fieldSize`**, where
  `fieldSize = team.maxPlayersOnField || positions.length` (same expression
  `GameManagement.tsx`'s own `maxPlayersForPlan` calculation uses) — i.e. "a
  `GamePlan` may or may not already exist, but it has zero `PlannedRotation`
  rows (the thing generation would actually clobber), and there's a
  **complete** starting lineup to seed from," not "no `GamePlan` row and any
  nonzero lineup." This fixes both defects: the duplicate-create race (a
  plan that already has rotations is never eligible, regardless of which
  subscription delivered first) and the pill-tap-first gap (a freshly
  pill-tapped `GamePlan` with a complete lineup and zero rotations *is*
  eligible, which is exactly the common case requirement 1 is asking for).
- Only latch the "attempted" ref (renamed `autoApplyAttemptedRef` for
  clarity) at the moment an attempt actually *starts* (i.e. inside the
  `if (eligible) { ref.current = true; void applyRotationSettingsAndGenerate(...); }`
  branch) — never on a transient `isDirty`/not-yet-synced render, so the
  effect keeps re-checking on every render until it either fires once or the
  game stops being scheduled/becomes read-only.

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
`handleEnsureRotationSchedule` already solves — reuse that exact pattern:

```ts
const handleRecalculateRotations = async (options?: GenerateRotationsOptions): Promise<boolean> => {
  let activePlan = gamePlan;
  if (!activePlan) {
    try {
      const result = await client.models.GamePlan.list({ filter: { gameId: { eq: game.id } } });
      activePlan = (result.data?.[0] ?? null) as import('./types').GamePlan | null;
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

### 4. Pre-existing `coaches[]` violation, made routine by this change

`savePlan`'s create branch writes `coaches: [user.userId]` only
(`useGamePlanner.ts:231` area) and `normalizeAndCreateRotationSchedule`'s
`PlannedRotation.create` writes `coaches: [coachId]` only
(`GameManagement.tsx:320`) — both should populate `coaches` from the team's
existing `coaches` array per `CLAUDE.md`'s authorization rule. This is a
**pre-existing bug independent of this feature**: today a human has to
deliberately tap Start/HT pills or Save to trigger it, so on a co-coached
team it's rare and easy to miss. Auto-apply makes it routine — the instant
two co-coaches both open a fresh scheduled game and the mount effect fires,
each coach's `savePlan` call creates (or `normalizeAndCreateRotationSchedule`
writes rotations into) a `GamePlan`/`PlannedRotation` set visible only to
whichever single coach's session created it, producing two silent per-coach
forks of the same game's plan. Because this feature is what turns a rare
edge case into an every-fresh-game occurrence, this plan fixes it as part of
this change (see file-by-file section 1 and 3 below) rather than leaving it
for a separate defect ticket.

## File-by-file changes

### 1. `src/components/GameManagement/hooks/useGameSubscriptions.ts`

- In the `GamePlan.observeQuery` subscription's `next` handler (currently
  lines ~561-580), run on **every** `next` call, not only when
  `data.items.length > 0`:
  - Set a new `isGamePlanSynced` state to `true` unconditionally (first call
    only needs to flip it; subsequent calls are harmless no-ops via React's
    bail-out-on-same-value).
  - When `data.items.length === 0`: explicitly `setGamePlan(null)` (so a
    plan that gets deleted/never existed is reflected, not just left at
    whatever it was) and reset `currentGamePlanId`/the planned-rotations
    "loaded for plan id" tracker described next, since there's no plan to
    load rotations for — treat this case as "rotations loaded: true, zero
    rows" immediately.
  - When `data.items.length > 0` (existing branch): after the `listAll<PlannedRotation>`
    call resolves successfully, set a new `plannedRotationsLoadedForPlanId`
    state to `plan.id` (guarded by the existing `rotationPushSeqRef` staleness
    check already in this code, so a superseded resolution doesn't stomp a
    fresher one).
- Derive and return `arePlannedRotationsLoaded: boolean` as
  `isGamePlanSynced && (gamePlan === null || plannedRotationsLoadedForPlanId === gamePlan.id)`.
- Return `isGamePlanSynced` and the existing `isLineupSynced` (currently
  computed at line 255 but not returned) from this hook's return object
  (lines ~762-779).
- No other behavior changes in this file. (`isPlayTimeRecordsSynced` stays
  internal-only — not needed by this feature.)

### 2. `src/components/GameManagement/hooks/useGamePlanner.ts`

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
    (see file 3) wraps its call in `try/catch`.
  - Use `overrides?.rotationIntervalMinutes ?? draft.rotationIntervalMinutes`
    everywhere the create/update payload is built (both the `create` and
    `update` branches).
- **Fix the pre-existing `coaches[]` violation** (problem 4 above): in the
  `create` branch, populate `coaches` as the union of `team.coaches` and the
  current user's id —
  `coaches: Array.from(new Set([...(team.coaches || []), user.userId]))` —
  instead of `coaches: [user.userId]`. `team` is already a parameter to this
  hook, no new prop threading needed.
- Update `UseGamePlannerResult`'s type to match the new `savePlan` signature.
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
  "Key design problems," problem 3 above — fetch `GamePlan.list({ filter: {
  gameId: { eq: game.id } } })` when the closure's `gamePlan` is falsy, and
  use the resolved `activePlan` (not `gamePlan`) for the rest of the
  function body (the `gamePlan.startingLineup`/`gamePlan.rotationIntervalMinutes`
  reads at lines ~1270 and ~1310, and the `normalizeAndCreateRotationSchedule`
  call at line ~1314). Delete the now-unnecessary `onEnsureRotationSchedule`
  call from any new caller (this plan's callers don't call it — see file 4).
- **Add a `trigger?: 'manual' | 'auto'` field to `GenerateRotationsOptions`**
  (defined in `PlanTab.tsx`, consumed here), defaulting to `'manual'` when
  omitted (every existing call site is unaffected). When `trigger === 'auto'`:
  - Skip the `showSuccess('Rotations recalculated...')` call on the success
    path (line ~1413) and the `showWarning('No available players...')` call
    on the no-lineup early-return path (line ~1304) — an auto-triggered
    generate on a fresh game showing an unprompted toast is confusing, not
    helpful, and the no-lineup path in particular is an *expected*, silent
    no-op for auto-apply (the mount effect's own eligibility check already
    requires a complete lineup, but the dial handler's auto-apply calls this
    same function and a team's availability could have changed in between).
  - Still fire `trackEvent(AnalyticsEvents.ROTATION_RECALCULATED.category,
    AnalyticsEvents.ROTATION_RECALCULATED.action, 'auto')` — i.e. keep the
    event (auto-apply success is still useful telemetry) but pass `'auto'` as
    the existing optional `label` parameter (`trackEvent(category, action,
    label?)` already supports this, confirmed in `src/utils/analytics.ts`) so
    manual vs. auto-triggered recalculations are distinguishable downstream
    instead of silently merging into one undifferentiated event.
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
  optional/undefined-safe) rather than wiring unused values.

### 4. `src/components/GameManagement/PlanTab.tsx`

- Add `isGamePlanSynced`, `isLineupSynced`, `arePlannedRotationsLoaded` to
  `PlanTabProps` (all `boolean`, optional with safe defaults — `false` for
  the two synced flags and `false` for the loaded flag if ever omitted, so a
  caller that doesn't pass them — i.e. nothing yet in this codebase other
  than the pregame mount this plan adds them to — can never accidentally
  satisfy the eligibility check).
- Add `trigger?: 'manual' | 'auto'` to the `GenerateRotationsOptions`
  interface (consumed by `GameManagement.tsx`, see file 3).
- **New shared helper** `applyRotationSettingsAndGenerate(minutes: number)`
  (`useCallback`), used by both the mount-effect (req 1) and the dial (req 2).
  No deferred ref — `onGenerateRotations` is awaited directly once `savePlan`
  confirms it actually wrote:
  ```ts
  const [isApplyingIntensity, setIsApplyingIntensity] = useState(false);

  const applyRotationSettingsAndGenerate = useCallback(async (minutes: number) => {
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
      await onGenerateRotations({ skipConfirm: true, trigger: 'auto', plannerSnapshot: snapshot });
    } catch (err) {
      // savePlan can reject (status-changed-during-save, create failure); surface via
      // the existing error toast path rather than letting the rejection propagate unhandled.
      const msg = err instanceof Error ? err.message : String(err);
      showError(msg);
    } finally {
      setIsApplyingIntensity(false);
    }
  }, [isScheduled, readOnly, onGenerateRotations, isApplyingIntensity, planner, effectiveHalftimeLineup, halfLengthInput]);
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

- **Req 1 — auto-apply on mount.** New `useRef<boolean>(false)` guard
  (`autoApplyAttemptedRef`) plus a `useEffect`:
  ```ts
  const fieldSize = team.maxPlayersOnField || positions.length;

  useEffect(() => {
    if (version !== "new" || !isScheduled || readOnly) return;
    if (autoApplyAttemptedRef.current) return;
    if (!isGamePlanSynced || !isLineupSynced || !arePlannedRotationsLoaded) return;
    if (plannedRotations.length > 0) return; // a plan with rotations already exists; never touch it
    if (planner.draft.startingLineup.size < fieldSize) return; // lineup not complete yet; keep re-checking
    autoApplyAttemptedRef.current = true; // latch only now that an attempt is actually starting
    void applyRotationSettingsAndGenerate(
      mapIntensityToRotationInterval("normal", halfLengthInput)
    );
  }, [
    version, isScheduled, readOnly,
    isGamePlanSynced, isLineupSynced, arePlannedRotationsLoaded,
    plannedRotations.length, planner.draft.startingLineup.size, fieldSize,
    halfLengthInput, applyRotationSettingsAndGenerate,
  ]);
  ```
  Notes:
  - Eligibility no longer depends on `gamePlan == null` or `planner.isDirty`
    at all — it depends only on the three synced flags, zero existing
    `PlannedRotation` rows, and a **complete** starting lineup
    (`size >= fieldSize`, not `size > 0`). This is what fixes both the
    Critical duplicate-plan defect and the Major pill-tap-first gap (see
    "Key design problems," problem 2).
  - `planner.isDirty` is no longer part of the guard: once eligibility is
    `plannedRotations.length === 0` (rotation rows, the thing generation
    actually clobbers) rather than "no unsaved draft," a dirty-but-unsaved
    interval edit on an otherwise-still-rotation-less plan is *supposed* to
    be picked up and generated from — that's the whole point of req 1 firing
    on the pill-tap-created-`GamePlan` path. The one residual gap this
    still leaves (a never-saved "Every (min)" draft edit lost on remount) is
    pre-existing and documented under Risks, Minor 12.
  - The ref is latched only inside the branch that actually calls
    `applyRotationSettingsAndGenerate` — a render where any of the synced
    flags is still `false`, or the lineup is still incomplete, does **not**
    latch "done," so the effect keeps re-evaluating on every subsequent
    render (cheap boolean/length comparisons) until it either fires once or
    the game stops being scheduled/becomes read-only.
  - Deliberately does **not** reset the ref to `false` on failure (e.g.
    offline, `savePlan` throwing). A permanent "attempted" state avoids a
    retry-on-every-render storm. The coach's existing fallbacks (manual
    lineup edit, the relabeled "Regenerate Rotations" button) remain
    available and unaffected.

- **Req 2 — dial auto-apply.** Replace the dial `onClick` from directly
  calling `handleRotationIntervalChange` to a new handler:
  ```ts
  const handleIntensitySelect = useCallback((intensity: RotationIntensity) => {
    if (!isScheduled || readOnly || isApplyingIntensity) return;
    const minutes = mapIntensityToRotationInterval(intensity, halfLengthInput);
    void (async () => {
      await planner.updateRotationInterval(minutes); // local UI sync only
      await applyRotationSettingsAndGenerate(minutes);
    })();
  }, [isScheduled, readOnly, isApplyingIntensity, halfLengthInput, planner, applyRotationSettingsAndGenerate]);
  ```
  Dial button `onClick={() => handleIntensitySelect(intensity)}` and
  `disabled={isApplyingIntensity || isRecalculating}` on each dial option
  (the `isApplyingIntensity || isRecalculating` guard is the concurrency
  protection called for in problem 4's discussion above — required, not
  optional). Leave the Advanced "Every (min)"/half-length steppers' handlers
  (`handleRotationIntervalChange`, `saveHalfLength`) **untouched** — they
  keep today's draft-only-until-Save (interval) / immediate-save (half
  length, unchanged, already immediate via `onHalfLengthChange`) behavior,
  per requirement 3.

- **Req 3 — Save Plan visibility.** Change the unconditional Save Plan
  `<button>` (currently right after the version ternary, ~line 1421) to:
  ```tsx
  {(version !== "new" || advancedTimingOpen) && (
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
  renders it only while `advancedTimingOpen` is true — i.e. only while a
  coach is in the manual half-length/interval panel, which is exactly where
  manual edits that still need an explicit save (per requirement 3's second
  sentence) live. `isApplyingIntensity` added to `disabled` purely as
  defense-in-depth (the button is usually not even rendered while a dial
  auto-apply is mid-flight, since that requires the disclosure open at the
  same time, but the two are independent toggles so this isn't guaranteed).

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
    `skipConfirm` or `trigger: 'auto'`), just reframed as a "rebalance" action
    rather than a required first step.
  - Soften the two empty-state strings (`hasNoPlans` / `!hasNoPlans &&
    effectivePlannedRotations.length === 0`) for `version === "new"` only,
    since they should now be rare/transient (visible only in the brief
    window before auto-apply fires, or if it never fires because there's no
    complete lineup yet) — e.g. "Setting up your rotation plan…" / "Assign a
    starting lineup to generate your rotation plan." Exact copy left to the
    coding agent; keep `version === "classic"`'s copy unchanged.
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
  that a plan auto-generates (with the "Normally" preset) on first load of a
  scheduled, plan-less-or-rotation-less game with a **complete** starting
  lineup, before any tap — add a new bullet or fold into this one. Also
  rename references to match the req 4 relabel ("Regenerate Rotations").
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
  secondary-styled now, it's conditionally rendered — only while "Rotation
  timing (advanced)" is open.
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
- **Empty States table (line ~687):** the shared "No plan generated" row
  ("Tap 'Auto-Generate' to create a balanced rotation, or build one
  manually.") needs a `'new'`-mode-only variant reflecting the softened
  empty-state copy from file 4's Req 4 bullet (e.g. "Setting up your rotation
  plan…" / "Assign a starting lineup to generate your rotation plan.") —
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
- Keep the `test.setTimeout(240000)` and the `TEST_DATA.team.halfLength`-based
  interval math comment (20-minute half → "Normally" → 6-minute interval) —
  unaffected by this change.

### 7. Tests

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
- `src/components/GameManagement/GameManagement.test.tsx`:
  - Add a case: `handleRecalculateRotations` called while the component's
    `gamePlan` state is still `null` but a `GamePlan` row already exists in
    the mocked Amplify client (simulating the subscription-lag race) —
    asserts it fetches via `client.models.GamePlan.list` and proceeds instead
    of returning `false`.
  - Add a case: `handleRecalculateRotations({ trigger: 'auto' })` does not
    call `showSuccess`/`showWarning` and fires `trackEvent` with label
    `'auto'`; `handleRecalculateRotations()` (default/`'manual'`) keeps
    today's toasts and fires `trackEvent` with no label (or `'manual'`,
    whichever the implementation settles on — assert consistently with
    whatever the coding agent picks, not both).
  - Add a case: `normalizeAndCreateRotationSchedule`'s `PlannedRotation.create`
    calls are made with `coaches` equal to the union of `team.coaches` and
    the resolved coach id, not a single-id array — directly exercises the
    second `coaches[]` fix.
  - Smoke assertion (kept from prior draft): the pregame `<PlanTab>` mount
    still receives `onGenerateRotations={handleRecalculateRotations}`
    unchanged, as a regression guard against an accidental prop-wiring
    change during implementation. Also assert the pregame mount receives the
    three new synced props and the read-only mount does not.
- `src/components/GameManagement/PlanTab.test.tsx` — this file mocks
  `useGamePlanner` entirely via a `mockPlannerResult` object (confirmed by
  reading the file), **not** a real hook + mocked Amplify client as the
  prior draft incorrectly suggested. Assertions below are corrected to match
  that pattern:
  - New version, scheduled, no `gamePlan`, `isGamePlanSynced`/`isLineupSynced`/
    `arePlannedRotationsLoaded` all `true`, zero `plannedRotations`, and a
    **complete** starting lineup (`startingLineupAssignments`/`lineup` with
    `isStarter` rows covering every position): mounting `PlanTab` calls
    `mockPlannerResult.savePlan` with `{ rotationIntervalMinutes: N }` where
    `N === mapIntensityToRotationInterval('normal', halfLengthInput)`, and
    (once that mocked call resolves `true`) calls `onGenerateRotations`
    exactly once with `skipConfirm: true`, `trigger: 'auto'`, and a matching
    `plannerSnapshot.rotationIntervalMinutes`.
  - Mount guard: any of the three synced flags `false` → mounting does not
    call `savePlan`/`onGenerateRotations`, even with a complete lineup and no
    `gamePlan`.
  - Mount guard: `plannedRotations` non-empty (even with no `gamePlan` row
    returned, i.e. a theoretically-inconsistent prop combination used just
    to prove the guard reads rotations and not `gamePlan`) → mounting does
    not auto-apply.
  - Mount guard: incomplete starting lineup (`size < fieldSize`) → mounting
    does not auto-apply; once the `lineup` prop changes to complete on a
    subsequent render (synced flags still true, still zero rotations), it
    fires then, exactly once (assert via a `rerender`, not a fresh mount).
  - Mount guard: `mockPlannerResult.savePlan` resolving to `false` (simulate
    an in-flight guard) → `onGenerateRotations` is **not** called.
  - Dial click (`version === 'new'`): clicking "Lightly"/"Often" calls
    `mockPlannerResult.updateRotationInterval` with the mapped minutes, then
    `mockPlannerResult.savePlan` with `{ rotationIntervalMinutes: <mapped> }`,
    then (on `true`) `onGenerateRotations` with `skipConfirm: true`,
    `trigger: 'auto'`, and a matching `plannerSnapshot`.
  - Dial click while `isApplyingIntensity` would be true (simulate by making
    the mocked `savePlan` an unresolved promise and firing a second click
    before it settles): second click is a no-op — `savePlan` is called only
    once.
  - Save Plan button visibility: `version === 'new'`, `advancedTimingOpen`
    false → button absent; toggling the disclosure open renders it;
    `version === 'classic'` → button always present regardless of any
    disclosure state (classic has no disclosure at all — assert unaffected).
  - "Regenerate Rotations" label assertion for `version === 'new'` vs.
    "Generate Rotations" unchanged for `version === 'classic'`
    (**previous-draft line numbers ~1561-1600 are approximate — the coding
    agent should locate these by the existing button-label test cases, not
    assume exact line numbers survive this revision's other edits**).
  - **Existing new-mode cases that already set up a scheduled game with both
    a lineup and (implicitly) default synced-prop values will now ALSO
    trigger mount auto-apply once these props are added**, since the new
    props default to values that could make them eligible depending on what
    each test's mocked `plannedRotations`/`lineup` look like. Audit each
    existing new-mode test around the `onGenerateRotations` call-count
    assertions (previously noted near line ~934) and either (a) explicitly
    pass synced props as `false` for tests that don't care about auto-apply
    (keeps old call-count assertions valid), or (b) update the assertion to
    account for the extra auto-triggered call where a test's existing setup
    does happen to satisfy the new eligibility condition. Empty-state text
    assertions (previously noted near line ~1127) need updating to the
    softened `'new'`-mode copy from file 4's Req 4 bullet.

## Risks / edge cases

- **Residual gap (Minor, explicit accepted behavior — flagged for
  ui-reviewer sign-off per architecture review Minor 12):** a coach can edit
  the Advanced "Every (min)" draft-only stepper on a plan that still has zero
  `PlannedRotation` rows (e.g. right after the very first pill tap, before
  auto-apply has run), then collapse the "Rotation timing (advanced)"
  disclosure. That edit stays unsaved (draft-only, per requirement 3's second
  sentence), the dial shows "Custom," and Save Plan is now hidden with no way
  to save without reopening Advanced. If the coach then navigates away and
  back, `useGamePlanner`'s draft state re-initializes from the (still
  rotation-less) `GamePlan`, the unsaved edit is lost, and the mount effect's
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
(`useGameSubscriptions.test.ts` if one exists / or `GameManagement.test.tsx`
for the new synced-signal plumbing, `useGamePlanner.test.ts`,
`PlanTab.test.tsx`, `GameManagement.test.tsx`), following this repo's
existing jsdom + mocked-Amplify-client / mocked-hook patterns already used in
those files (see file 7 above for the specific corrected cases, including
the `PlanTab.test.tsx` mocking-pattern correction). E2E coverage: update the
one existing Playwright case that breaks under req 3
(`e2e/game-planner.spec.ts`, file 6 above) rather than adding new E2E
coverage — no other `e2e/` spec was found (grepped) to exercise the Plan tab
auto-generation path, and Tier 2 sign-off doesn't require net-new E2E
coverage beyond fixing what this change breaks.

## Open items for architecture re-review

- Confirm the `savePlan(overrides)` signature **and return-type** change
  (now `Promise<boolean>` instead of `Promise<void>`) doesn't collide with
  any other caller of `useGamePlanner.savePlan` outside `PlanTab.tsx` — a
  repo-wide grep (re-confirmed this revision) still found only the one call
  site inside `PlanTab.tsx`'s `handleSavePlan`, which is updated in this
  revision to handle the new boolean return (it already only needs to know
  "did it save," which it can treat as success/failure, consistent with
  existing behavior since `handleSavePlan` doesn't currently branch on
  `savePlan`'s resolution value at all beyond the existing `try/catch`).
- Confirm the `GamePlan.observeQuery`-next-handler change in
  `useGameSubscriptions.ts` (running unconditionally rather than only on
  `data.items.length > 0`, and explicitly `setGamePlan(null)` on an empty
  snapshot) doesn't change behavior for any other consumer of `gamePlan` from
  this hook beyond `PlanTab`/`GameManagement` — a repo-wide grep for
  `.gamePlan` consumption found only `GameManagement.tsx` (which already
  treats `gamePlan === null` as "no plan" in every other call site, so an
  explicit `setGamePlan(null)` on a confirmed-empty snapshot is a
  tightening/correctness improvement, not a behavior change for those sites)
  and `PlanTab.tsx` itself (the subject of this plan) — worth the reviewer
  double-checking before implementation, since this is the one change in
  this revision that touches a subscription handler already relied upon by
  several existing features (play-time, lineup sync, halftime projection).
- Confirm the "Regenerate Rotations" relabel + softened empty-state copy
  doesn't conflict with any UI-review-pending copy/strings work already in
  flight elsewhere in this branch.
