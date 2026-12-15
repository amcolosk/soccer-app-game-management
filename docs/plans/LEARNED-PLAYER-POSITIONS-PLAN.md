# Implementation Plan: Learned Player Positions

## Risk tier

**Tier 2 (high-risk)** per `.claude/skills/dev-pipeline/SKILL.md`'s mechanical file-list rule: this plan modifies `src/utils/playTimeCalculations.ts` and `src/services/rotationPlannerService.ts`, both explicitly named on the Tier 2 high-risk file list (alongside `gameTimeUtils.ts`/`gameCalculations.ts`/`amplify/**`). Treat this as Tier 2 even though no schema/Lambda/authorization boundary is crossed — the skill's rule is file-path-based, not blast-radius-based, and these two files sit under heavy existing test coverage (goalkeeper attribution, score derivation, fair-rotation backtracking) that a careless change could silently regress. Run the full Tier 2 pipeline: plan → architecture review → UI review (required — see below) → implement → parallel validation + security + UI re-review → `npm run knip` / `npm run check:bundle-size` → `npm run test:e2e:smoke` → `npm run gate:commit`.

**UI review required on both the plan and the implementation.** This change adds a new visual "learned/habit" hint to several existing screens (`PlannerLineupView.tsx`, `LineupBuilder.tsx`, `SubstitutionPanel.tsx`, `LineupShapeView.tsx`, `BenchTab.tsx`) alongside the existing hand-set "preferred" hint — a real, if small, UI/interaction-pattern change that must be checked against `docs/specs/UI-SPEC.md` and app-wide dark-mode/token conventions.

## Overview

Add season-derived "learned position" ranking per player, computed purely from existing `PlayTimeRecord` history, and use it as a fallback wherever the app currently reads `TeamRoster.preferredPositions` directly — but only when a player has no hand-set `preferredPositions`. Hand-set preferences always win unmodified. No schema, Lambda, or authorization changes. No cross-formation fallback, no "variety" nudging — pure habit reinforcement, and a formation change (new season, new formation) cold-starts the learned ranking by design (`positionId`s from the old formation simply won't match the new `FormationPosition` set and are filtered out).

**Sources verified against current code** (as of this plan's writing): `src/utils/playTimeCalculations.ts` (702 lines, pure helpers + their doc-comment style), `src/services/rotationPlannerService.ts` (preferred-positions map at lines ~130–156, single call site at `src/components/GameManagement/GameManagement.tsx:1275`), `src/components/GameManagement/PlannerLineupView.tsx` (`getPreferredPositionLabels`/`getSortedPlayersForPosition` at lines ~187–228), `src/components/LineupBuilder.tsx` (preferred-position reads at lines ~70–158, sole mount site `src/components/GameManagement/LineupPanel.tsx:568`), `src/components/GameManagement/SubstitutionPanel.tsx` (`recommendedPlayers` filter at lines ~516–524), `src/components/SeasonReport.tsx` (`fetchPlayTimeForGame` paginated-index-query pattern, lines ~250–357), `src/utils/formationUtils.ts` (no existing preferred-positions string-parsing helper there — only `scrubDeletedPositionPreferences`, which operates on the string but doesn't parse/rank it — so the new resolver stays in `playTimeCalculations.ts` instead, per the "keep it near existing helpers, your call" latitude in scope), `src/components/GameManagement/shape/lineupInteractionAdapter.ts` and `LineupShapeView.tsx`, `src/components/GameManagement/BenchTab.tsx` — all confirmed (round-1 architecture review) as additional live readers of hand-set/effective preferred positions that must agree with the other consumers.

This revision incorporates round-1 architecture-review findings E1–E10 in full; nothing from that review is left open. It also incorporates round-1 UI-review findings A–G in full (see each affected item below, and the two new shared-module items, Items 13a/13b).

## Data model / API impact

**None at the Amplify/GraphQL level.** No `amplify/data/resource.ts` change, no new Lambda, no new GraphQL operation/field, no `coaches[]` authorization surface touched. Every new function is a pure, in-memory computation over `PlayTimeRecord`/`Game`/`FormationPosition` data every coach already has `allow.ownersDefinedIn('coaches')` read access to. The only "new" data access is wiring up a *client-side fetch* of `PlayTimeRecord` history that two screens don't currently load — reusing the existing `listPlayTimeRecordsByGameId` GSI query and its existing authorization — plus a new one-shot `listGamesByTeamId` GSI query in `GameManagement.tsx` (see Item 12), both existing query shapes, not new ones.

**TypeScript-only data shape addition:** `PlayerWithRoster` (in `src/types/schema.ts`) gains a new optional field `learnedPositionIds?: string[]`. This is a purely client-side, in-memory field — it is never written to `TeamRoster.preferredPositions` or any other stored field, and it is not part of the Amplify schema. See Item 2.

---

## File-by-file change list

### 1. `src/utils/playTimeCalculations.ts` (modified)

Add, in the same file, same doc-comment rigor as existing functions (explain "why," not "what" — follow the style of `getCurrentGoalkeeperId`'s precondition/precedent comment block):

```ts
/** Minimum distinct games a player must have logged play time at a given
 * FormationPosition before that position counts as "learned" for them.
 * Named/exported so product can tune it without hunting for a magic number;
 * 2 was chosen because a single game is indistinguishable from "coach just
 * tried them there once" — the whole point of this feature is to reinforce
 * an established habit, not a one-off experiment. */
export const MIN_LEARNED_POSITION_GAMES = 2;

/** Maximum number of learned positions returned per player, after the
 * minimum-sample filter. Without a cap, a true utility player who has
 * logged qualifying minutes at four or five positions would surface as
 * "preferred" everywhere at once, which dilutes the whole point of the hint
 * (reinforcing a player's *main* habit, not listing everywhere they've ever
 * played). 2 mirrors MIN_LEARNED_POSITION_GAMES's own reasoning: a short,
 * confident list is more useful than an exhaustive one. */
export const MAX_LEARNED_POSITIONS = 2;

/** Half-life, in games-ago rank (not calendar days), used to decay older
 * games' influence on the learned-position score. Games-ago rather than
 * calendar-day decay is deliberate: game cadence varies wildly (weekly in
 * season, months during a break), and a calendar-day half-life would make a
 * team's very first recent game after an off-season count for almost
 * nothing, which is exactly backwards for "what does this player usually
 * play." Ranking by gameDate descending and decaying by that rank keeps the
 * signal tied to "how many games has it been," which matches how coaches
 * actually think about a player's recent habit. */
export const LEARNED_POSITION_HALF_LIFE_GAMES = 7;

/** Floor applied to the decay multiplier so a player's very old games still
 * count a little rather than rounding to exactly zero -- e.g. a player with
 * heavy early-season minutes at RB who hasn't played there in the last ~15
 * games should still show some residual signal rather than exactly zero.
 * Teams are scoped to one season (a new team is created each season, so
 * there is no cross-season history to decay against), so with a 7-game
 * half-life this floor is effectively inert for most within-season spans --
 * most players' games-ago rank within a single season won't get far enough
 * out for the floor to matter. That's fine and expected: the floor exists
 * for the long tail, not as the main lever. */
const LEARNED_POSITION_DECAY_FLOOR = 0.05;

export interface LearnedPositionScore {
  positionId: string;
  score: number;
}

/**
 * Derive each player's learned FormationPosition ranking from PlayTimeRecord
 * history already provided by the caller, weighted by (minutes played) *
 * (recency decay).
 *
 * Scope is entirely caller-controlled: this function ranks exactly the
 * `games` it is given and nothing else. The caller is responsible for
 * passing only completed games (and for excluding the currently in-progress
 * game) -- see GameManagement.tsx's wiring (Item 12) for where that
 * filtering happens. There is no `asOfDate`/date-boundary parameter here;
 * "what's in scope" is entirely defined by which games the caller includes.
 *
 * Normalization is also the caller's responsibility: `records` must already
 * be run through the existing `normalizeCompletedGamesRecords(records,
 * completedGameEndSecondsMap)` helper (the same one `SeasonReport.tsx`
 * already uses) before being passed in here, so a PlayTimeRecord that was
 * still open at game-end (e.g. a keeper who played the full match without
 * an explicit substitution-out record) is converted to a closed record with
 * the game's actual end time first. This function itself never special-cases
 * "this record happens to still be open" -- a record that is still open
 * after normalization (which, given completed-games-only input, should only
 * happen for a genuinely live/in-progress game's record slipping through) is
 * simply skipped, same as today.
 *
 * Dual-id tolerance: PlayTimeRecord.positionId is schema-typed as
 * belongsTo('FieldPosition', ...) but every current-era write path actually
 * stores FormationPosition ids there (see getCurrentGoalkeeperId's comment
 * block above, and formationUtils.ts). `formationPositionIds` is the
 * caller's current team's FormationPosition id set; any record whose
 * positionId isn't in that set is silently skipped rather than crashing --
 * this is what lets old teams' stale FieldPosition ids (and, deliberately,
 * last season's now-defunct FormationPosition ids after a formation change)
 * fall out of the ranking instead of polluting it. This is also the
 * mechanism by which a formation change (e.g. 7v7 -> 9v9 next season) cold-
 * starts learned positions: old positionIds simply never match the new set.
 * This is an accepted tradeoff (teams are scoped to one season), not a bug
 * -- do not add cross-formation/role-level fallback to work around it.
 *
 * Recency: games are ranked by gameDate descending (most recent = rank 0);
 * a null gameDate sorts as oldest (same convention used elsewhere in this
 * file), with ties broken by `id` for determinism. Each record's weight is
 * multiplied by
 * max(LEARNED_POSITION_DECAY_FLOOR, 0.5 ^ (rank / LEARNED_POSITION_HALF_LIFE_GAMES)).
 * A record whose gameId isn't found among the passed-in `games` is skipped
 * (can't rank it).
 *
 * Minutes: (endGameSeconds - startGameSeconds) / 60, computed only after the
 * caller's normalization step above has resolved any open records.
 *
 * Minimum-sample threshold: a (player, position) pair only appears in the
 * returned ranking once it has play time from at least
 * MIN_LEARNED_POSITION_GAMES distinct games at that position (counted
 * before any decay weighting is applied -- decay affects score/ordering,
 * not whether the sample qualifies at all).
 *
 * Top-N cap: after the minimum-sample filter, each player's array is
 * truncated to the top MAX_LEARNED_POSITIONS entries by score (see constant
 * doc above) -- a player's returned array is never longer than that.
 *
 * Deliberately NOT implemented: nothing here ever prefers a position
 * because a player hasn't played it recently, or penalizes a position
 * because the player HAS played it recently elsewhere -- there is no
 * variety-seeking signal anywhere in this function. Each position's score
 * depends only on that position's own records; recency decay never causes
 * one position's score to move because of a different position's records.
 * Recency only ever increases confidence in what a player already does
 * most; it never redirects them toward something else. See the dedicated
 * guard test in playTimeCalculations.test.ts, which pins exact numeric
 * output rather than a comparative assertion.
 *
 * @returns Map of playerId -> array of {positionId, score}, sorted score
 * descending, length at most MAX_LEARNED_POSITIONS. Players with no
 * qualifying history get no entry (cold start; callers must handle an
 * absent key, not assume an empty array).
 */
export function getLearnedPositions(
  records: PlayTimeRecord[],
  games: Array<Pick<Game, 'id' | 'gameDate'>>,
  formationPositionIds: Set<string>,
): Map<string, LearnedPositionScore[]> { ... }
```

Implementation sketch (for the coding agent, not prescriptive line-by-line):
1. Rank `games` by `gameDate` descending (null `gameDate` sorts oldest; ties broken by `id` for determinism, same convention as other functions in this file); build `gameId -> rank` and `gameId -> decayMultiplier` maps once, up front (O(games log games), not recomputed per record).
2. Filter `records` to: `positionId != null && formationPositionIds.has(positionId)`, `endGameSeconds != null` (closed only — the caller has already normalized open-but-completed-game records before calling this function, per the doc-comment above), `gameId` present in the rank map.
3. Accumulate, per `(playerId, positionId)`: `totalMinutesRaw` (undecayed, for the threshold) tracked via a `Set<gameId>` per pair to count distinct games, and `scoreSum = Σ minutes * decayMultiplier`.
4. Drop any `(playerId, positionId)` pair whose distinct-game count `< MIN_LEARNED_POSITION_GAMES`.
5. Group remaining pairs by `playerId`, sort each player's array by `score` descending (tie-break by `positionId` for determinism), truncate to the first `MAX_LEARNED_POSITIONS` entries, build the `Map`.

Add a second new function, same file (co-located with the preferred-positions readers it unifies, since `formationUtils.ts` has no parsing helper to sit next to):

```ts
/**
 * The single source of truth for "which FormationPosition ids should this
 * player be treated as preferring" -- every current and future UI/algorithm
 * call site should call this instead of reading TeamRoster.preferredPositions
 * directly. Hand-set preference always wins, verbatim, when present: if
 * `preferredPositions` is a non-empty string, it is parsed with
 * `.split(',').map(s => s.trim()).filter(Boolean)` -- NOT filtered against
 * the current FormationPosition id set -- and the resulting tokens are
 * returned unmodified; `learnedPositionIds` is not consulted at all (not
 * even as a tie-break). Returning hand-set tokens verbatim (including
 * legacy name/abbreviation tokens, not just current-era FormationPosition
 * ids) is required so existing callers that match hand-set preferences
 * against a position's id, name, OR abbreviation (e.g.
 * SubstitutionPanel.tsx) keep matching exactly as they do today -- filtering
 * against the FormationPosition id set here would silently break that.
 *
 * Only when a player has NO hand-set preference does this fall back to
 * `learnedPositionIds` (already resolved to a plain string[] by the caller,
 * in score-descending order, capped at MAX_LEARNED_POSITIONS -- see
 * getLearnedPositions). Returns an empty array for a player with neither.
 */
export function getEffectivePreferredPositions(
  preferredPositions: string | null | undefined,
  learnedPositionIds: string[] | undefined,
): { positionIds: string[]; source: 'hand-set' | 'learned' | 'none' } { ... }
```

Returning a `source` tag (not just a bare `string[]`) is required, not optional — it's what lets the UI integration points (below) render the "hand-set" vs "learned/habit" visual distinction without re-deriving it themselves from the two raw inputs a second time.

New tests in `src/utils/playTimeCalculations.test.ts` (colocated, existing convention), covering at minimum:
- Recency weighting: two positions with equal total raw minutes but different game-recency distributions rank in the expected order (more-recent-weighted position scores higher).
- Minimum-sample threshold: 1 game at a position is excluded even with high minutes; 2 distinct games (even short ones) qualifies.
- Dual-id tolerance: records whose `positionId` is a legacy `FieldPosition` id (absent from `formationPositionIds`) are skipped, not counted, and don't throw.
- Multiple positions for one player: both appear, correctly ordered by score.
- Top-N cap (E7): a player with qualifying history (>= MIN_LEARNED_POSITION_GAMES) at 4 distinct positions returns only the top 2 (`MAX_LEARNED_POSITIONS`) by score.
- Normalized open record (E5): a keeper with a single PlayTimeRecord that is open (`endGameSeconds` null) in an otherwise-completed game, after being run through `normalizeCompletedGamesRecords` with that game's actual end time, counts for the full game's minutes once normalized — i.e. the test exercises the full caller contract (normalize, then call `getLearnedPositions`), not `getLearnedPositions` alone on a still-open record.
- Cold start: no history (or all history filtered out) returns a `Map` with no entry for that player — explicitly assert `.has(playerId) === false`, not an empty array, since callers must branch on absence.
- **Guard test (exact-value regression guard, not comparative):** construct a fixture where a player has records at position A (fewer games, more recent) and position B (more games, older), compute the expected score for each position by hand from the documented formula (`Σ minutes * decayMultiplier` per position, using the fixture's exact minutes/ranks), and assert `getLearnedPositions` returns those exact numeric scores for both A and B. Because each position's score is computed strictly from that position's own records by construction, pinning exact values for both proves there is no cross-position interaction (no "due for variety" boost) — a vague "B still outranks A" assertion would not prove this. Name the test something unambiguous, e.g. `'computes each position's score independently, with no cross-position recency interaction'`.
- `getEffectivePreferredPositions`: hand-set non-empty string wins verbatim even when learned data exists and disagrees; empty/null hand-set string falls back to learned; neither present returns `{ positionIds: [], source: 'none' }`; **(risk 4 regression test)** when hand-set is non-empty, the returned `positionIds` exactly equal the hand-set string's parsed tokens verbatim — including a legacy name/abbreviation token that is not a current `FormationPosition` id — proving no FormationPosition-id filtering is applied to the hand-set branch.

### 2. `src/types/schema.ts` (modified)

Add a new optional field to the `PlayerWithRoster` interface:

```ts
interface PlayerWithRoster {
  // ...existing fields unchanged...
  /** Client-side-only, in-memory learned-position fallback ids (already
   * resolved via getLearnedPositions + capped at MAX_LEARNED_POSITIONS),
   * populated by GameManagement.tsx's `effectivePlayers` memo (see Item 12).
   * Never written to TeamRoster.preferredPositions or any stored field, and
   * never present on the raw roster records returned by a direct
   * TeamRoster/Player query — only on the derived objects GameManagement
   * constructs for its descendants. */
  learnedPositionIds?: string[];
}
```

This field is additive and optional, so every existing construction site of `PlayerWithRoster` that doesn't set it remains valid.

**Explicitly excluded from this plan:** the hand-set preferred-position *editors* — `src/components/TeamPage.tsx`, `src/components/Management.tsx`/`managementReducers.ts`, and `src/utils/formationActions.ts` — read and write the stored `preferredPositions` string directly and must continue to do so unchanged. None of them should ever see or be passed `learnedPositionIds`/`effectivePlayers`; they edit the coach's explicit, hand-set choice, and mixing in inferred/learned data there would risk a learned id accidentally being persisted as if it were hand-set.

### 3. `src/hooks/useTeamPlayTimeHistory.ts` (new)

Extracts `SeasonReport.tsx`'s `fetchPlayTimeForGame` paginated `listPlayTimeRecordsByGameId` helper (lines ~250–357) into a shared, reusable hook, rather than duplicating that ~100-line parsing/pagination logic a second time at the new call site (`GameManagement.tsx`).

Shape:
```ts
export interface UseTeamPlayTimeHistoryResult {
  playTimeRecords: PlayTimeRecord[];
  isLoading: boolean;
  error: Error | null;
}

/**
 * Fetches, one-shot, the full PlayTimeRecord history for every game in
 * `gameIds`, via the same paginated listPlayTimeRecordsByGameId GSI query
 * SeasonReport.tsx already uses -- extracted here so this feature's call
 * site (and any future one) doesn't re-implement that page-shape-sniffing
 * parse logic (models-vs-queries client ambiguity, string-vs-object
 * payload) a second time.
 */
export function useTeamPlayTimeHistory(gameIds: string[]): UseTeamPlayTimeHistoryResult
```

- First, extract the actual fetch-one-game's-records logic out of `SeasonReport.tsx`'s closure into a standalone exported function at `src/utils/fetchPlayTimeRecordsForGame.ts` (new, tiny file: just the `fetchPlayTimeForGame` function body, using a shared module-level `generateClient<Schema>()`, consistent with `rotationPlannerService.ts`'s own top-level `const client = generateClient<Schema>()` precedent). `SeasonReport.tsx` is then updated to import and call this extracted function instead of defining it inline — this is a refactor of existing working code, so keep the extraction mechanical (copy the body verbatim, change nothing else) to avoid any behavior drift in `SeasonReport.tsx`'s own existing tests.
- `useTeamPlayTimeHistory` itself: given `gameIds`, calls `fetchPlayTimeRecordsForGame` for each in parallel (`Promise.all`, same pattern as `SeasonReport.tsx`'s `loadGameData`), re-fetches whenever the `gameIds` array's *contents* change (compare by a stable key, e.g. sorted-join, not reference identity, to avoid a re-fetch loop from a new-array-same-contents re-render), and exposes `{ playTimeRecords, isLoading, error }`. No `observeQuery` subscription — this is a one-shot-per-gameIds-change fetch, matching `SeasonReport.tsx`'s own existing "avoid unfiltered observeQuery scans" rationale (comment at `SeasonReport.tsx:240-242`), not a live-updating feed.
- **Degradation contract (E3):** `isLoading`/`error` must never surface as a banner or block the game screen — a coach can be offline on the sideline, and this data source is a nice-to-have hint, not a requirement. On error, callers treat it exactly like "no learned data yet" (empty `playTimeRecords`), nothing more.
- New colocated test: `src/hooks/useTeamPlayTimeHistory.test.ts` — mocks the extracted fetch function, asserts parallel fetch across multiple gameIds, re-fetch on gameIds-contents change, stable output on unrelated re-render (same gameIds, different array reference), and that an error leaves `playTimeRecords` as `[]` without throwing.
- New colocated test: `src/utils/fetchPlayTimeRecordsForGame.test.ts` (or fold into the hook's test if trivial) — covers the page-shape parsing paths already implicitly covered by `SeasonReport.test.tsx` today; check whether `SeasonReport.test.tsx` has tests specifically exercising the models-vs-queries/string-vs-object payload branches, and add the missing shape-variant cases here if not.

### 4. `src/components/SeasonReport.tsx` (modified — mechanical refactor only)

Replace the inline `fetchPlayTimeForGame` function definition (lines ~250–357) with an import of the newly extracted `fetchPlayTimeRecordsForGame` from `src/utils/fetchPlayTimeRecordsForGame.ts` (Item 3). No behavior change intended. Existing `SeasonReport.test.tsx` must continue passing unmodified.

### 5. `src/services/rotationPlannerService.ts` (modified)

**No `playTimeHistory`/`games` additions to `RotationOptions`.** History-fetching and learned-position computation happen entirely in `GameManagement.tsx` (Item 12); `rotationPlannerService.ts` never touches raw `PlayTimeRecord`/`Game` data for this feature at all — this avoids duplicating the "which games are in scope, has this been normalized" logic that already lives in Item 1/Item 12, and keeps this file's inputs to exactly what it already understands (roster + preference data).

- `SimpleRoster` (the per-player shape this service already consumes) gets one new **optional** field:
  ```ts
  interface SimpleRoster {
    // ...existing fields unchanged...
    /** Learned-position fallback ids (already resolved + capped by the
     * caller via getLearnedPositions/effectivePlayers), used only when this
     * player has no hand-set preferredPositions. Optional -- omitting it
     * reproduces today's hand-set-only behavior exactly, no special-casing
     * needed. */
    learnedPositionIds?: string[];
  }
  ```
- `preferredPositionsMap` construction (lines ~130–142) becomes, per player: `getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds).positionIds` — a pure per-player call, no `getLearnedPositions` call and no `games`/`playTimeHistory` inputs anywhere in this file.
- **Call site** (`GameManagement.tsx`, ~lines 1148–1153, where `players` is mapped into `SimpleRoster[]`): the mapping is updated to read from `effectivePlayers` (Item 12) and copy `learnedPositionIds` across, e.g. `{ ...existingMappedFields, learnedPositionIds: player.learnedPositionIds }`.
- **Design decision (E4) — goalkeeper logic stays hand-set-only:** the learned fallback feeds ONLY the outfield `prefersPosition` scoring used by the general backtracking search (via `preferredPositionsMap`, above). `isGkPreferred`, `isGkOnlyPlayer`, the TC-09 "no eligible goalies" warning, and the `gkLocked` halftime-fill logic must all continue to read `player.preferredPositions` **directly** (unchanged from today's code), never through `getEffectivePreferredPositions`/`preferredPositionsMap`. Rationale: goalkeeper assignment is safety- and fairness-sensitive (who plays keeper has real physical/parent-relations stakes) in a way outfield rotation slots are not; the request behind this feature was to reduce repetitive manual clicking for lineup-building convenience, not to let an inferred signal start auto-swapping who plays keeper or silently suppress the "no eligible goalies" warning a coach needs to see. A learned GK habit MAY still be surfaced as a UI hint in LineupBuilder/PlannerLineupView/etc. (Items 6–11) — only `rotationPlannerService.ts`'s GK-locking/auto-fill decision logic is hand-set-only.
- Existing `calculateFairRotations` unit tests (confirm exact filename, likely `rotationPlannerService.test.ts`) are unaffected since `learnedPositionIds` is optional and defaults to today's behavior — but add new tests:
  - Learned fallback changes an outfield assignment when a player has no `preferredPositions` but strong learned history at a position that's actually open to fill.
  - Hand-set `preferredPositions` is NOT overridden by contradicting learned history even when learned history is strong.
  - **Regression-pin test, realistic fixture (E2):** run `calculateFairRotations` with `learnedPositionIds` absent on a realistic, pre-existing roster/formation fixture (not just empty/trivial input) and compare the output byte-for-byte against a pre-change snapshot of the same fixture, proving the optional field truly defaults to today's exact behavior.
  - **GK-safety tests (E4), both required:**
    1. A team where every goalkeeper-eligible player has no hand-set `preferredPositions` but does have learned GK history still produces the TC-09 "no eligible goalies" warning when appropriate, and the halftime `gkLocked` fill never auto-swaps a keeper based on learned data alone.
    2. A player whose only signal is learned-GK history (no hand-set GK preference) is never treated as `isGkOnlyPlayer`.

### 6. `src/components/LineupBuilder.tsx` (modified)

- Sole mount site is `src/components/GameManagement/LineupPanel.tsx:568`. Preferred-position reads at lines ~73, 149–150, 158 (`getPreferredPositionsText`, the bench-sort comparator, the per-option star marker) currently call `player.preferredPositions.split(',')...` inline, with equivalent trim/filter logic each time (confirmed identical across all three call sites in this file — see Risk 8's corrected note below; the file that actually differs is `SubstitutionPanel.tsx`, Item 8/E6).
- This component receives `effectivePlayers` (not raw `players`) from its ancestor chain (`LineupPanel.tsx` ← `GameManagement.tsx`, Item 12) — no new prop is added here; the players this component already receives now simply carry an optional `learnedPositionIds` field (Item 2). Replace all three inline `.split(',')` call sites with a single shared call to `getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds)`, consuming `.positionIds` where the current code consumes the raw split array, and `.source` for the visual distinction — per Finding A (below), this file uses `formatPreferredPositionLabel`/`PREFERRED_POSITION_MARK` (Item 13a) only, not the shared `PreferredPositionBadge` component (Item 13b).
- **UI-review Finding A (Major) — this file is the one exception to the shared-component approach used everywhere else in this plan.** The `⭐` star marker (~line 161) is rendered as plain text inside a native `<option>` element. `<option>` elements cannot carry a CSS class, color, or a reliably-honored `aria-label`/`aria-hidden` — so the CSS-token "lighter variant" approach used by every other consumer (Items 7–11) does not work here, and `PreferredPositionBadge` (Item 13b) must NOT be used in this file. Instead, use plain-text-only distinction, sourced from `formatPreferredPositionLabel`/`PREFERRED_POSITION_MARK` (Item 13a) and nothing else:
  - Hand-set: `★ #12 Name (ABBR)` (filled star, U+2605).
  - Learned: `☆ #12 Name (usual ABBR)` (hollow star, U+2606) — the word "usual" is the load-bearing, non-color distinction here (Finding E), since no icon-shape/color/ARIA combination beyond the plain text itself can be relied on inside an `<option>`.
  - Low-cost bonus (nice-to-have, not accessibility-load-bearing): add `title="Based on recent play history, not a set preference"` on the learned `<option>`.
  - Both the star glyph and the "(ABBR)"/"(usual ABBR)" suffix are produced by a single call to `formatPreferredPositionLabel(abbr, source)` (Item 13a) — don't hand-roll the glyph/suffix string a second time in this file.
- **UI-review Finding F (Minor, mobile-width note):** "(usual ABBR)" is longer than today's "(ABBR)". At implementation time, check at a 375px viewport that `<option>` text isn't cut off by common mobile browsers' native `<select>` rendering — `<option>` text can't be CSS-truncated, so this is a manual visual check, not a CSS fix.
- Existing `LineupBuilder.test.tsx` (27 existing `<LineupBuilder>` render call sites per repo grep) — audit whether any of them pass `preferredPositions` strings specifically to assert the star/label behavior; these must keep passing with no `learnedPositionIds` on the passed-in players (should be a no-op per the optional-field/empty-fallback design). If any test currently mocks a *resolved* preferred-positions list rather than a raw string (over-mocking the thing this plan is changing underneath), flag it specifically. Add a new assertion that a learned-only player's option renders as `☆ ... (usual ABBR)` with the `title` attribute set, and a hand-set player's option renders as `★ ... (ABBR)` with no `title`.

### 7. `src/components/GameManagement/PlannerLineupView.tsx` (modified)

- `getPreferredPositionLabels` and `getSortedPlayersForPosition` (~lines 187–228) currently call the local `parsePreferredPositions` helper directly on `player.preferredPositions`. Replace both call sites' direct reads with `getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds)` — this component also receives `effectivePlayers` from its ancestor (via `PlanTab.tsx` ← `GameManagement.tsx`, confirmed mount chain, Item 12), so no new prop is needed; the existing `players` prop's elements now simply carry the optional `learnedPositionIds` field.
- `getPreferredPositionLabels`'s rendered label needs the hand-set/learned visual distinction, using the `source` tag from `getEffectivePreferredPositions` — render it via the shared `PreferredPositionBadge` component (Item 13b), keeping the existing `.planner-lineup-view__preferred-positions` wrapper class around/alongside the badge (Finding D) rather than replacing it.
- **UI-review Finding F (Minor, mobile-width note):** "(usual ABBR)" is longer than today's "(ABBR)" — at implementation time, check player rows don't overflow/wrap awkwardly at a 375px viewport with the longer learned label.
- Existing `PlannerLineupView.test.tsx` (confirm exists) — same audit as Item 6: confirm existing assertions over hand-set-string behavior are unaffected when `learnedPositionIds` is absent. Add a new assertion that a learned-only player's label renders `PreferredPositionBadge` with `source="learned"` (hollow-star icon, `aria-hidden` on the glyph, descriptive `aria-label` on the container) and a hand-set player's renders `source="hand-set"`.

### 8. `src/components/GameManagement/SubstitutionPanel.tsx` (modified)

- `recommendedPlayers` filter (~lines 516–524) currently matches a candidate player's preferred-position tokens against the target position three ways — **confirmed by architecture review (E6), not left to implementation-time verification:** `positionIds.some(token => token === substitutionPosition.id || token === positionName || token === positionAbbr)`. The predicate itself is unchanged; only the source of `positionIds` changes, from `p.preferredPositions.split(', ')...` to `getEffectivePreferredPositions(p.preferredPositions, p.learnedPositionIds).positionIds`.
- Because `getEffectivePreferredPositions`'s hand-set branch returns tokens **verbatim** (`.split(',').map(s => s.trim()).filter(Boolean)`, not filtered against the current `FormationPosition` id set — see Item 1), legacy name/abbreviation tokens continue to match this three-way predicate exactly as they do today.
- **Documented, accepted, benign behavior change:** today's code splits on `', '` (comma+space); `getEffectivePreferredPositions` splits on `','` then trims. A hand-set string stored with no space after a comma (e.g. `"a,b"`) would not split correctly under today's `', '` split in this one file, but will now split and match correctly. This is a minor fix-in-passing, not a regression — call it out explicitly in the PR/implementation notes.
- This component also receives `effectivePlayers` from `GameManagement.tsx` (Item 12) — no new prop beyond what the ancestor chain already threads.
- **UI-review Finding B (Major):** the current plan only changed the filter feeding the "⭐ Recommended Players" list, with no per-player visual distinction. Once learned data can add players to that list, some names there would have no explicit coach choice behind them, which today's single group-level "Prefer this position" framing would misrepresent. Fix, per UI review: keep the single list (do not split into hand-set/learned sub-sections — mobile vertical space doesn't support it); instead render the shared `PreferredPositionBadge` (Item 13b) next to each player's name in the recommended list, using that specific player's own resolved `source` from `getEffectivePreferredPositions(p.preferredPositions, p.learnedPositionIds)`. This means `source` must be threaded into this file's JSX per-player (not just consumed internally to build the existing boolean `positionIds.some(...)` filter) — each rendered row needs its own `getEffectivePreferredPositions` call (or the already-computed result reused) to get `source` for the badge, in addition to the existing filter use.
- New tests: (1) the parse-equivalence/benign-change test from Risk 8/E9 (below), targeted specifically at this file's `', '` vs `','`-split difference, not `LineupBuilder.tsx` (whose three parses were already confirmed identical). (2) A player whose hand-set preference is stored as a legacy abbreviation token (not a current `FormationPosition` id) still appears in `recommendedPlayers` after the swap — proving the verbatim, unfiltered hand-set pass-through is preserved end-to-end through this component's three-way match. (3) **Finding B:** a recommended-list row for a hand-set player renders `PreferredPositionBadge` with `source="hand-set"`, and a row for a learned-only player renders `source="learned"`, within the same single list (no sub-section split).
- Existing `SubstitutionPanel.test.tsx` — audit `recommendedPlayers` tests for ones that assumed the old `', '` split; these should still pass (comma+space inputs parse identically under both), but confirm.

### 9. `src/components/GameManagement/shape/lineupInteractionAdapter.ts` (modified)

- This file currently has its own `parsePreferredPositionIds` helper feeding `playerPreferredForPosition` and the bench comparator used by `LineupShapeView.tsx`/`BenchTab.tsx`. Replace that local helper's call sites with `getEffectivePreferredPositions(player.preferredPositions, player.learnedPositionIds).positionIds` (removing the now-redundant local parse logic, or keeping it only as a thin wrapper if other non-preference parsing lives in the same function — confirm at implementation time which is the case).
- `playerPreferredForPosition`'s parameter type and the bench comparator's `Pick<>` player-shape types both gain `learnedPositionIds?: string[]` alongside the existing `preferredPositions` field they already pick.
- Add and export a new helper, co-located here (adapter-layer, since it's purely a UI-fit classification, not a scoring primitive): `getPreferredPositionFit(player: { preferredPositions?: string | null; learnedPositionIds?: string[] }, positionId: string): 'hand-set' | 'learned' | null` — calls `getEffectivePreferredPositions`, returns `source` when `positionIds.includes(positionId)` (after resolving the position's id/name/abbreviation the same three-way way `SubstitutionPanel.tsx` does, for consistency with Item 8, unless `LineupShapeView.tsx`'s existing "Fit" badge only ever compares by id today — confirm and match the existing comparison, don't widen it silently), else `null`.
- New/updated tests in `lineupInteractionAdapter.test.ts`: `playerPreferredForPosition`/bench comparator behavior is unchanged when `learnedPositionIds` is absent; `getPreferredPositionFit` returns `'hand-set'`, `'learned'`, and `null` correctly for the three respective cases.

### 10. `src/components/GameManagement/shape/LineupShapeView.tsx` (modified)

- The "Fit" badge (~lines 504–511, 542–553) currently derives its hand-set-preferred indicator from the player's raw `preferredPositions`. Switch it to call the new `getPreferredPositionFit` helper (Item 9) and render the shared `PreferredPositionBadge` (Item 13b) for `'hand-set'`/`'learned'`, no badge for `null` — keep the existing `.lineup-shape-view__bench-fit` (or equivalent) wrapper class around/alongside the shared badge (Finding D) rather than replacing it.
- Receives `effectivePlayers` via its existing ancestor chain (`GameManagement.tsx`, Item 12) — no new prop plumbing beyond the `learnedPositionIds` field already riding along on each player object.

### 11. `src/components/GameManagement/BenchTab.tsx` (modified)

- Sorts/renders bench players using `lineupInteractionAdapter.ts`'s bench comparator (Item 9). Once that comparator's `Pick<>` type and logic account for `learnedPositionIds`, the sort reorder itself needs no further changes beyond receiving `effectivePlayers` through its existing props chain from `GameManagement.tsx` (Item 12) — confirm at implementation time that this file doesn't also have its own separate inline preferred-position read that bypasses the adapter (if it does, route it through the same adapter call for consistency).
- **UI-review Finding C (Major) — a visual addition is required here, not optional/follow-up.** A sort-order-only change with zero visible cue is a real coach-confusion risk (a bench player silently promoted by learned data) and would leave this surface inconsistent with the other four. This is render-only — no new data plumbing is needed, since `getPreferredPositionFit` (Item 9) already returns the right `'hand-set' | 'learned' | null` union: for any bench player whose position in the current sort order is attributable to learned data for the position in question (i.e., wherever `sortBenchPlayersByPriority`/the bench comparator resolves `source === 'learned'` via `lineupInteractionAdapter.ts`'s `getPreferredPositionFit` helper), render a compact version of the shared marker next to that player's row — just the hollow-star icon (☆) plus `aria-label`, no "(usual ABBR)" text, given the tight row width. Use `PreferredPositionBadge` (Item 13b) in a compact mode (e.g. an `compact` prop that suppresses the text label and renders only the icon+aria-label), or a minimal inline use of `PREFERRED_POSITION_MARK.learned` wrapped the same `aria-hidden`/`aria-label` way the badge component does — implementation detail, but the icon+aria-label pairing and the `.preferred-position-badge--learned` styling must still come from the shared module, not a new one-off marker.
- Existing `BenchTab.test.tsx` (confirm exists) — audit for assertions tied to bench ordering by hand-set preference; must be unaffected when `learnedPositionIds` is absent. Add a new assertion (Finding C) that a bench player promoted into their sorted position by learned data (per `getPreferredPositionFit` returning `'learned'`) renders the compact hollow-star marker with its `aria-label`, and that a hand-set-promoted or unrelated-position bench player does not render it.

### 12. Shared data wiring: `src/components/GameManagement/GameManagement.tsx` (modified)

`GameManagement.tsx` is the common ancestor of every consumer above (`LineupPanel`→`LineupBuilder`, `PlanTab`→`PlannerLineupView`, `SubstitutionPanel`, `LineupShapeView`, `BenchTab`) — the single place this plan computes learned positions and derives `effectivePlayers` once, rather than each consumer independently resolving the same data.

- **Team games fetch (E3):** fetch the team's games via the existing `listGamesByTeamId` GSI query (**not** `Game.list({ filter: { teamId } })`, a full scan used elsewhere in this codebase only for an on-demand modal and not appropriate here), one-shot, keyed on `team.id` (re-fetch only if `team.id` changes, not on every render). Filter the result to `status === 'completed'` and exclude the current in-progress game (by id). From that filtered set, build `completedGames: Array<{ id: string; gameDate: string | null; elapsedSeconds: number }>` — pass exactly this `{ id, gameDate, elapsedSeconds }` shape (no more) to both `useTeamPlayTimeHistory`'s `gameIds` input and to `getLearnedPositions`.
- **Normalization (E5):** build a `completedGameEndSecondsMap` from `completedGames`' `elapsedSeconds`, and run the records returned by `useTeamPlayTimeHistory(completedGames.map(g => g.id))` through the existing `normalizeCompletedGamesRecords(records, completedGameEndSecondsMap)` helper before passing them to `getLearnedPositions` — the same pattern `SeasonReport.tsx` already uses.
- **Stability (E8):** `formationPositionIds` must itself be memoized: `const formationPositionIds = useMemo(() => new Set(positions.map(p => p.id)), [positions])`. The `completedGames` list (and the gameIds key derived from it) must likewise be referentially stable across renders that don't actually change the underlying team/game data — in particular, `completedGames`/`formationPositionIds`/the learned-positions memo below must **not** recompute on every per-second game-clock tick, and must **not** be re-triggered by every `useGameSubscriptions` emission. This is a correctness requirement (Risk 1), not a style preference: a naive implementation that rebuilds `completedGames` as a fresh array/`formationPositionIds` as a fresh `Set` on every render would recompute `getLearnedPositions` every second for no reason.
- Compute once, memoized:
  ```ts
  const learnedPositionsByPlayer = useMemo(
    () => getLearnedPositions(normalizedRecords, completedGames, formationPositionIds),
    [normalizedRecords, completedGames, formationPositionIds]
  );
  const effectivePlayers = useMemo(
    () => players.map(p => ({
      ...p,
      learnedPositionIds: learnedPositionsByPlayer.get(p.id)?.map(s => s.positionId),
    })),
    [players, learnedPositionsByPlayer]
  );
  ```
  `eligiblePlayers` (wherever it's currently derived from `players`) must itself be derived from `effectivePlayers`, not from `players` directly, so the `learnedPositionIds` field survives into every downstream filter.
- Pass `effectivePlayers` (not `players`) everywhere `players`/`eligiblePlayers` are passed today — to `LineupPanel`/`LineupBuilder` (Item 6), `PlanTab`/`PlannerLineupView` (Item 7), `SubstitutionPanel` (Item 8), `LineupShapeView` (Item 10), and `BenchTab` (Item 11). No separate `learnedPositionsByPlayer` prop is threaded down anywhere — the data rides along on each player object instead.
- **Rotation-planner call site** (~lines 1148–1153, Item 5): when mapping `players`/`effectivePlayers` into `SimpleRoster[]`, copy `learnedPositionIds` across from `effectivePlayers`.
- **Degradation (E3):** `useTeamPlayTimeHistory`'s `isLoading`/`error` must never surface a banner or block rendering — on error or while loading, `playTimeRecords` is treated as `[]`, `learnedPositionsByPlayer` ends up empty, `effectivePlayers` is identical to `players` with `learnedPositionIds: undefined`, and every downstream consumer already treats an absent/empty `learnedPositionIds` as "no hint" (Risk 9).

### 13. `src/App.css` (modified, append-only per `CLAUDE.md` convention)

**Resolved by UI review (Finding D): token choice is fixed, not left open.** Append, once, at the bottom of the file:
- `.preferred-position-badge` (base class) + `.preferred-position-badge--hand-set` / `.preferred-position-badge--learned` modifier classes, backing the new shared `PreferredPositionBadge` component (Item 13b). `--learned` uses `var(--text-secondary)` for its text/icon color — confirmed by UI review as the correct existing token. Do **not** use any `--status-*` token for this: those are semantically reserved for system/feed-status badges elsewhere (§5.7 of UI-SPEC.md) and using one here would blur an unrelated category. `--hand-set` keeps today's default (full-strength) text color/weight; add CSS for it only if it needs anything beyond the existing default styling already applied at each call site.
- Each consuming file (`PlannerLineupView.tsx`'s `.planner-lineup-view__preferred-positions`, `LineupShapeView.tsx`'s `.lineup-shape-view__bench-fit`, `SubstitutionPanel.tsx`'s recommended-list row, `BenchTab.tsx`'s compact marker) keeps its own existing wrapper class around/alongside the shared badge rather than replacing it — this preserves each surface's existing layout/spacing and only swaps in the shared inner badge markup/color. This CSS is added once, here, not duplicated per component.
- This is CSS support for the shared component (Item 13b) — `LineupBuilder.tsx`'s `<option>` text (Finding A) needs no CSS at all, since `<option>` can't carry classes; it is deliberately excluded from this section's scope.

### 13a. `src/utils/preferredPositionDisplay.ts` (new)

**New file, introduced by UI review (Finding D)** to give the four plain-JSX consumers (`PlannerLineupView.tsx`, `LineupShapeView.tsx`, `SubstitutionPanel.tsx`, `BenchTab.tsx`) and the one `<option>`-based consumer (`LineupBuilder.tsx`, Finding A) a single shared source for the icon/label convention, instead of each file inventing its own. Pure module, no JSX — sits conceptually next to `playTimeCalculations.ts`/`getEffectivePreferredPositions` (Item 1).

```ts
export const PREFERRED_POSITION_MARK = { 'hand-set': '★', 'learned': '☆' } as const;

/** '(ABBR)' for hand-set, '(usual ABBR)' for learned — the word "usual" is
 * part of the required non-color distinction (WCAG 1.4.1, Finding E), not
 * cosmetic. */
export function formatPreferredPositionLabel(
  abbr: string,
  source: 'hand-set' | 'learned',
): string;
```

- `LineupBuilder.tsx` (Item 6) uses only this module — `PREFERRED_POSITION_MARK`/`formatPreferredPositionLabel` — never `PreferredPositionBadge` (Item 13b), per Finding A's `<option>` constraint.
- `PreferredPositionBadge` (Item 13b) uses this module internally for its own icon/label, so the two files share the single source of truth for the glyphs and wording rather than each defining them independently.
- New colocated test `src/utils/preferredPositionDisplay.test.ts`: `formatPreferredPositionLabel`'s two branches (`'hand-set'` → `'(ABBR)'`, `'learned'` → `'(usual ABBR)'`), and that `PREFERRED_POSITION_MARK` has exactly the two expected glyphs.

### 13b. `src/components/shared/PreferredPositionBadge.tsx` (new)

**New shared presentational component, introduced by UI review (Finding D).** `src/components/shared/` already exists in this codebase (confirmed) as the cross-cutting shared-components location, so this file is added there rather than creating a new folder.

```ts
export interface PreferredPositionBadgeProps {
  abbr: string;
  source: 'hand-set' | 'learned';
  /** Compact mode (Finding C, BenchTab.tsx): renders only the icon + aria-label, no "(ABBR)"/"(usual ABBR)" text. */
  compact?: boolean;
}

export function PreferredPositionBadge(props: PreferredPositionBadgeProps): JSX.Element;
```

- Renders a span with base class `.preferred-position-badge` plus `.preferred-position-badge--hand-set` or `.preferred-position-badge--learned` (Item 13, CSS). Internally calls `formatPreferredPositionLabel`/`PREFERRED_POSITION_MARK` from Item 13a for the icon/label text — no duplicated glyph/wording logic.
- **Accessibility (Finding E):** the star glyph itself is wrapped in `aria-hidden="true"`; the containing element carries a descriptive `aria-label` only when `source === 'learned'` (e.g. `"Usual position, based on recent games"` or similar) — a hand-set badge needs no extra `aria-label` beyond its own visible text, since "★ (ABBR)" alone is unambiguous and matches today's existing behavior. This satisfies the "icon shape + wording + color together, never color alone" requirement (Finding E) for every surface that uses this component.
- Used by: `PlannerLineupView.tsx` (Item 7), `LineupShapeView.tsx`'s Fit badge (Item 10), `SubstitutionPanel.tsx` (Item 8, Finding B), `BenchTab.tsx` in compact mode (Item 11, Finding C). **Not** used by `LineupBuilder.tsx` (Finding A — `<option>` elements can't host a React component's markup/classes/ARIA attributes).
- New colocated test `src/components/shared/PreferredPositionBadge.test.tsx`: renders the correct icon (★/☆), the correct class modifier, and the correct `aria-label` presence/absence per `source`; `compact` mode omits the "(ABBR)"/"(usual ABBR)" text but still renders the icon and (for `learned`) the `aria-label`.

### 14. `README.md` (modified — required doc update)

The Features list should gain a short mention: rotation planning and substitution suggestions now factor in each player's season-long position history as a fallback when no hand-set preference exists (no new data model entity is added, so this is a Features-section line; the Data Model summary doesn't need a touch since no model/field is added at the Amplify level).

### 15. `docs/specs/UI-SPEC.md` (modified — required doc update)

**Resolved by UI review (Finding G) — applied verbatim (round-1 UI review), new §5.8, immediately after §5.7 Status Badges:**

> **Hand-set vs. learned position indicators.** Wherever the app shows a player's preferred position (planner lineup view, in-game lineup builder, substitution recommendations, lineup-shape "Fit" badge, bench ordering), a hand-set preference (`TeamRoster.preferredPositions` explicitly set by the coach) is always shown with a filled star (★) and full-strength text color. When no hand-set preference exists but the player has a qualifying season history at a position (≥2 distinct games, see `MIN_LEARNED_POSITION_GAMES`), the same slot shows a hollow star (☆), `--text-secondary` color, and the word "usual" inserted into the label (e.g. "(usual LB)" vs "(LB)") — hand-set and learned are never merged or shown together for the same player/position. The icon-shape difference plus the wording are both required (not color alone), for WCAG 1.4.1 compliance. Bench ordering (`BenchTab.tsx`) shows a compact version of the same hollow-star marker next to any player promoted by learned data, so a reordered bench is never silent. Shared implementation: `src/utils/preferredPositionDisplay.ts` + `src/components/shared/PreferredPositionBadge.tsx` — new surfaces adding a preferred-position hint should reuse these rather than inventing a new marker.

Also document the `LineupBuilder.tsx` `<option>` exception (Finding A) immediately beneath it: plain-text-only `★ #12 Name (ABBR)` / `☆ #12 Name (usual ABBR)`, no CSS class/ARIA, since `<option>` elements can't carry them.

### 16. `src/help.ts` (modified — required doc update)

Around line ~441, the in-app help text currently states that preferred positions guide the rotation planner. Add one clause noting that when a player has no hand-set preference, the planner now also considers their recent season history as a fallback hint.

### 17. `docs/ARCHITECTURE.md` (modified — required doc update, plus one drive-by fix)

- Around line ~567 (the "key design decisions" paragraph on rotation planning), add one sentence describing the learned-position fallback: used only when a player has no hand-set preference, outfield-only (never goalkeeper locking/auto-fill — see Item 5/E4), derived purely from existing `PlayTimeRecord` history.
- **Pre-existing, unrelated doc bug fix noticed during this review (not part of this feature's behavior):** around line ~127, the doc currently states that `TeamRoster.preferredPositions` holds `FieldPosition` ids. It actually holds `FormationPosition` ids (confirmed by the schema comment and every current writer). Correct this line as a small drive-by fix, called out explicitly in the PR/commit as a pre-existing documentation bug fix, separate from this feature's own changes.

---

## Test strategy

**New pure-function unit tests** (primary coverage, per scope):
- `playTimeCalculations.test.ts`: all cases listed in Item 1 above (recency ordering, minimum-sample threshold, dual-id tolerance, multi-position ranking, top-N cap, normalized-open-record counting, cold start, the exact-value anti-variety guard test, `getEffectivePreferredPositions` hand-set-wins-verbatim/fallback/neither/risk-4-verbatim-tokens).
- `fetchPlayTimeRecordsForGame.test.ts` and/or `useTeamPlayTimeHistory.test.ts`: page-shape parsing variants (models vs. queries client, string vs. object payload), parallel multi-game fetch, re-fetch on `gameIds`-contents change, stability on same-contents-different-reference re-render, error degrades to empty data with no throw.
- `rotationPlannerService.test.ts` (confirm exact filename): learned-fallback changes an outfield assignment when applicable; hand-set preference is never overridden by learned data even when they disagree; the realistic-fixture regression-pin test (E2) comparing `learnedPositionIds`-absent output against a pre-change snapshot; the two GK-safety tests (E4): TC-09 warning still fires / no auto-swap with learned-only GK history, and a learned-only GK player is never `isGkOnlyPlayer`.
- `lineupInteractionAdapter.test.ts`: `playerPreferredForPosition`/bench comparator unaffected when `learnedPositionIds` absent; `getPreferredPositionFit` returns the three expected values.
- **`preferredPositionDisplay.test.ts` (new, Item 13a, UI-review Finding D):** `formatPreferredPositionLabel`'s two branches (`'hand-set'` → `(ABBR)`, `'learned'` → `(usual ABBR)`); `PREFERRED_POSITION_MARK` has exactly the two expected glyphs.
- **`PreferredPositionBadge.test.tsx` (new, Item 13b, UI-review Finding D):** renders the right icon/class/`aria-label` per `source`, including the hand-set case correctly having no extra `aria-label`; `compact` mode omits text but keeps the icon and (for `learned`) the `aria-label`.

**Existing-test audit (explicitly called out by the task, don't skip):**
- `LineupBuilder.test.tsx` — audit all ~27 render call sites for ones asserting the `⭐`/preferred-label behavior from `preferredPositions` strings; these must keep passing with no `learnedPositionIds` present (no-op fallback). Flag any test that mocks a *resolved* preferred-positions list rather than a raw string (over-mocking the thing this plan changes underneath). Add the new Finding A assertions (`★ ... (ABBR)` vs `☆ ... (usual ABBR)` with `title` set on the learned option).
- `PlannerLineupView.test.tsx` (confirm exists) — same audit for `getPreferredPositionLabels`/`getSortedPlayersForPosition` tests, plus the new `PreferredPositionBadge` `source` assertion.
- `SubstitutionPanel.test.tsx` — same audit for `recommendedPlayers` tests, plus the targeted `', '`-vs-`','`-split parse-equivalence test (E6/E9), the legacy-abbreviation-token test (E6), and the Finding B per-row badge assertion within the single list.
- `lineupInteractionAdapter.test.ts` — audit existing bench-sort/`playerPreferredForPosition` assertions for compatibility with the type change (`learnedPositionIds` added to the `Pick<>` shapes).
- `BenchTab.test.tsx` — the new Finding C assertion: a learned-promoted bench player renders the compact hollow-star marker with its `aria-label`; a hand-set-promoted or unrelated player does not.
- `SeasonReport.test.tsx` — confirm the `fetchPlayTimeForGame` extraction (Item 4) doesn't change any currently-passing assertion.
- `GameManagement.test.tsx`/related — confirm the new `listGamesByTeamId` fetch + `useTeamPlayTimeHistory` call in `GameManagement.tsx` doesn't break existing tests that mount it without a full `Game`/`PlayTimeRecord` mock surface (must degrade gracefully: empty/mocked-away data in, empty learned map out, same as "no learned data" today), and that no existing test asserts on render-count/effect-count in a way that a new memoized fetch would break.
- `LineupShapeView.test.tsx` / `BenchTab.test.tsx` (confirm exist) — audit for assertions tied to the "Fit" badge or bench ordering that could be affected by routing through `getPreferredPositionFit`/the updated comparator.

**E2E:** per Tier 2's mandatory rule, run `npm run test:e2e:smoke` before the commit gate since this is UI-impacting. No new e2e spec is required by scope (the integration points are existing screens gaining a fallback data source + a visual hint, not a new flow) — but if `ui-reviewer`'s implementation-stage review flags the new visual hint as worth a dedicated assertion, add one.

---

## Risks and edge cases — resolution status

All nine risks identified in this plan's first draft were addressed by architecture review round 1 (E1–E10); status against each:

1. **`GameManagement.tsx` churn from a new team-wide fetch.** Resolved by E3 (one-shot `listGamesByTeamId` fetch keyed on `team.id`, not per-render) + E8 (`formationPositionIds`/`completedGames`/the learned-positions memo are all stabilized and explicitly required not to recompute on a per-second timer tick or `useGameSubscriptions` emission).
2. **Dual-id tolerance correctness (`formationPositionIds` must be the team's *current*, live set).** Already resolved: `formationPositionIds` is derived from the team's live, memoized `positions` prop (Item 12), not a cached/stale set.
3. **Decay-floor/half-life constants are a product-tuning risk.** Accepted as tunable named-constant defaults (half-life 7, floor 0.05); E7 additionally caps the per-player result count (`MAX_LEARNED_POSITIONS = 2`) to limit how diluted the hint can get regardless of the decay curve.
4. **`getEffectivePreferredPositions` must never leak learned data into the hand-set branch.** Resolved by an explicit regression test (Item 1): when hand-set is non-empty, returned `positionIds` exactly equal the hand-set string's parsed tokens verbatim, proving no union/merge with learned data occurs.
5. **`getLearnedPositions` must be computed once per rotation call, not once per search candidate.** Resolved structurally by E2: `rotationPlannerService.ts` never calls `getLearnedPositions` at all anymore — it's computed exactly once in `GameManagement.tsx` and arrives pre-resolved as `learnedPositionIds` on each `SimpleRoster` entry, so there is no way for the search loop to recompute it.
6. **Regression-pin test fixture realism.** Resolved by E2's explicit requirement that the regression-pin test run on a realistic, pre-existing fixture (not a trivial empty-input case), comparing against a pre-change snapshot.
7. **Comparison-semantics mismatch across UI integration points (id vs. abbreviation).** Resolved by E6: `SubstitutionPanel.tsx`'s three-way id/name/abbreviation match is confirmed and preserved by `getEffectivePreferredPositions`'s verbatim hand-set pass-through; no implementation-time guessing required.
8. **Parse-logic consolidation risk across inline `.split()` call sites.** Fixed framing per E9: `LineupBuilder.tsx`'s three parses were already identical (`split(',').map(trim)`) and needed no reconciliation; the actual differing parse (`split(', ')`, comma+space) is in `SubstitutionPanel.tsx` (~line 518), `gameCalculations.ts`'s `togglePreferredPosition` (~line 177), `TeamPage.tsx` (~lines 518, 521), and `managementReducers.ts` (~line 321). This plan's scope only changes the *reading* side (`SubstitutionPanel.tsx`, via `getEffectivePreferredPositions`'s verbatim comma-split); the *writing* side (`gameCalculations.ts`, `TeamPage.tsx`, `managementReducers.ts`) is untouched and out of scope, since those edit the hand-set string and format it consistently with each other already — only the one reading call site in `SubstitutionPanel.tsx` is affected by this plan, and its parse-equivalence test (Item 8) targets that file specifically.
9. **Cold-start/loading state must be silent.** Resolved and unchanged: an absent `learnedPositionIds` (cold start, loading, or fetch error) means "no hint" everywhere downstream, with no loading spinner or error banner at any of the five UI integration points — explicitly required by E3's degradation contract on `useTeamPlayTimeHistory`.
