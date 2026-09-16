# TeamTrack UI Specification

**Version:** 1.0
**Date:** 2026-03-01
**Audience:** Designer handoff
**App:** TeamTrack — Game Management for Coaches (PWA)

---

## Table of Contents

1. [Design Principles](#1-design-principles)
2. [Design Tokens](#2-design-tokens)
3. [Typography](#3-typography)
4. [Breakpoints & Layout Grid](#4-breakpoints--layout-grid)
5. [Component Library](#5-component-library)
6. [Navigation Shell](#6-navigation-shell)
7. [Screen Specs](#7-screen-specs)
   - [Landing Page (unauthenticated)](#71-landing-page-unauthenticated)
   - [Home — Games List](#72-home--games-list)
   - [Game Management — Scheduled](#73-game-management--scheduled-state)
   - [Game Management — In Progress](#74-game-management--in-progress-state)
   - [Game Management — Halftime](#75-game-management--halftime-state)
   - [Game Management — Completed](#76-game-management--completed-state)
   - [Game Planner](#77-game-planner)
   - [Season Reports](#78-season-reports)
   - [Manage (Teams, Players, Formations)](#79-manage)
   - [My Team Hub ('new' only)](#792-my-team-hub-new-only)
   - [Profile](#710-profile)
   - [Pre-Game Notes & Attribution](#711-pre-game-notes--attribution)
   - [Onboarding](#712-onboarding)
   - [Invitation Flow](#713-invitation-flow)
   - [Fan Mode (public, read-only)](#714-fan-mode-public-read-only)
   - [Sideline Stat Tracker (public, write)](#715-sideline-stat-tracker-public-write)
8. [Modal & Overlay Patterns](#8-modal--overlay-patterns)
9. [Help & Bug Report FAB](#9-help--bug-report-fab)
10. [z-index Stack](#10-z-index-stack)
11. [PWA / Platform Behavior](#11-pwa--platform-behavior)
12. [Issue #7 Fix — Pinch-to-Zoom Disabled](#12-issue-7-fix--pinch-to-zoom-disabled)

---

## 1. Design Principles

| Principle | Description |
|-----------|-------------|
| **Sideline-first** | The primary context is a coach standing on a grass sideline, one hand on a phone, partial attention. Every tap target must be reachable with a thumb, every label readable in direct sunlight. |
| **Glanceable** | Critical information (score, game clock, next rotation) is always visible without scrolling. |
| **Forgiving** | Destructive or irreversible actions (end game, delete player) always require confirmation. No accidental misclicks should cause data loss. |
| **Native feel** | The PWA mimics a native app: no browser chrome visible when installed, no pinch-to-zoom (issue #7), full-bleed layouts, smooth transitions. |
| **Minimal chrome** | Screen real estate is precious on a phone. Navigation is bottom-tab (always reachable by thumb). Headers are compact. |

---

## 2. Design Tokens

Defined in `src/index.css :root`. All components must use these variables — no hardcoded color values.

### Color Palette

| Token | Hex | Usage |
|-------|-----|-------|
| `--primary-green` | `#1a472a` | Primary actions, active nav, headings |
| `--light-green` | `#2d6d3f` | Hover state for primary-green elements |
| `--accent-green` | `#4caf50` | CTA buttons, success indicators |
| `--background` | `#f5f5f5` | App background (off-white) |
| `--card-background` | `#ffffff` | Card/panel surfaces |
| `--text-primary` | `#212121` | Body text, headings |
| `--text-secondary` | `#757575` | Captions, meta, placeholders |
| `--border-color` | `#e0e0e0` | Dividers, input borders, card outlines |
| `--danger-red` | `#d32f2f` | Delete actions, red card indicators, error states |
| `--hover-background` | `#f0f0f0` | Row hover, secondary button bg |

### Semantic Color Usage

| Context | Token |
|---------|-------|
| Active game badge | `--accent-green` bg, white text |
| Scheduled badge | `--border-color` bg, `--text-secondary` text |
| Completed badge | `--hover-background` bg, `--text-secondary` text |
| Halftime badge | amber `#f59e0b` bg, white text |
| Yellow card | `#ffc107` |
| Gold star | `#ffd700` |
| Red card | `--danger-red` |
| BETA badge | `#f59e0b` bg, white text |

---

## 3. Typography

**Font stack:** `Inter, system-ui, Avenir, Helvetica, Arial, sans-serif`

| Element | Size | Weight | Notes |
|---------|------|--------|-------|
| App name (h1) | `2em` | 700 | Landing only |
| Section heading (h2) | `1.5em` | 600 | With `margin-bottom: 1rem` |
| Card title (h3) | `1.1em` | 600 | |
| Body / input | `1em` | 400 | Inherits from `<body>` |
| Meta / caption | `0.85–0.95em` | 400 | `--text-secondary` |
| Button | `1em` | 500 | `font-family: inherit` |
| BETA badge | `0.65em` | 700 | Uppercase, letter-spacing 0.08em |

---

## 4. Breakpoints & Layout Grid

TeamTrack targets two form factors:

| Breakpoint | Width | Layout |
|------------|-------|--------|
| **Phone** | < 768px | Single-column, full-width, bottom nav |
| **Tablet** | ≥ 768px | Two-column where content allows; bottom nav persists |

### Phone Layout (< 768px)

- Content fills 100% viewport width with `16px` horizontal padding
- Bottom navigation always visible (60px tall, z-index 100). Exception: hidden during `in-progress`/`halftime` game states under Interface Mode `'new'`, replaced by the pinned `.game-stat-bar` — see §7.4/§7.5.
- App header: compact, `48px` tall. Same `'new'`-only exception as the bottom nav above.
- Tap targets: minimum `44 × 44px`
- Cards: full-width, stacked vertically

### Tablet Layout (≥ 768px)

Tablet breakpoint activates at `768px`. Suggested adaptations per screen:

| Screen | Phone | Tablet |
|--------|-------|--------|
| Games List | Single column cards | Two-column card grid (upcoming + active side by side) |
| Game Management | Full-width tabs | CommandBand spans full width; Lineup + Bench in two columns |
| Manage | Single-column lists | Master-detail (list left, form right) |
| Reports | Single-column table | Wider table with more visible columns |
| Landing | Stacked | Hero with side-by-side text + screenshot |

Bottom navigation persists on tablet (does not switch to sidebar nav in v1).

---

## 5. Component Library

### 5.1 Buttons

| Class | Background | Text | Use |
|-------|-----------|------|-----|
| `.btn-primary` | `--primary-green` | white | Primary action |
| `.btn-secondary` | `--hover-background` | `--text-primary` | Cancel / secondary |
| `.btn-delete` | transparent | `--danger-red` | Destructive (small icon button) |
| `.btn-back` | transparent | `--primary-green` | Back navigation |
| `.btn-signout` | transparent | `--text-secondary` | Sign out |
| `.cta-primary` | `--accent-green` | white | Landing page CTAs |
| `.cta-secondary` | rgba white | white | Landing page secondary CTA |

All buttons: `border-radius: 8px`, `padding: 0.7em 1.5em`, `font-size: 1em`, `transition: all 0.2s ease`. Disabled: `opacity: 0.5`, `cursor: not-allowed`.

### 5.2 Cards

- Background: `--card-background` (white)
- Border: `1px solid --border-color`
- Border-radius: `8–12px`
- Box-shadow: `0 2px 4px rgba(0,0,0,0.06)` (subtle elevation)
- Active game card: left border accent `4px solid --accent-green`
- Completed game card: muted (reduced opacity or grayscale treatment)

### 5.3 Inputs

- Border: `1px solid --border-color`, `border-radius: 6px`
- Focus: border becomes `--primary-green`, no outline ring
- Width: `100%` by default
- Font: inherits body

### 5.4 Empty States

Class `.empty-state`: centered, `--text-secondary` color, italic, `padding: 2em`.

Every list/collection screen must define an empty state. See screen specs below.

### 5.5 Toast Notifications

Positioned `top-center`, max-width `90vw`.
- Success: `--accent-green` tint, duration 2.5s
- Error: `--danger-red` tint, duration 4s

### 5.6 Confirmation Modals

Used for all irreversible actions. Pattern: overlay + centered card with title, message, and two buttons (`.btn-primary` confirm + `.btn-secondary` cancel). z-index 1000.

### 5.7 Status Badges

Inline pill badges on game cards:

| Status | Label | Style |
|--------|-------|-------|
| scheduled | `📅 Scheduled` | Gray pill |
| in-progress | `⚽ In Progress` | Green pill |
| halftime | `⏸️ Halftime` | Amber pill |
| completed | `✅ Completed` | Gray pill |

**Guest badge.** `GuestBadge` renders `.status-badge.status-badge--guest`, a neutral pill (`--hover-background` fill, `--text-secondary` text, `--border-color` border; note `.status-badge.unavailable` has no real color of its own). In space-constrained chips (`PlannerLineupView` bench/assigned chips, Management position tags) it renders as a compact "G" mark with a screen-reader-only "Guest" label. In `BenchTab` the badge order is Guest, Injured, status message. Guest players are added from Manage ▸ roster ("New guest player" mode or "Mark as guest" on an existing player) and from the pregame lineup (Field tab header, Plan tab next to "Starting Formation"), the latter only while the game is `scheduled`, not read-only, and online. A player without a jersey number shows no `#` and sorts last; the completed play-time summary shows "—".

`ShotSaveTracker`'s per-row shot-outcome badge (Goal/Saved/Blocked/Wide, §7.4/§13.2) reuses this same inline-pill visual language (`.status-badge`-style sizing/shape) with its own color coding rather than introducing a new badge shape — green for Goal, blue for Saved, gray/neutral for Blocked and Wide.

Pre-game Player Availability's exception pill (`.availability-exception-pill`, §7.3/§8 "Mark Unavailable" picker) likewise reuses this inline-pill visual language, with its own token-based color coding: absent -> error (red), injured -> warning (amber), late-arrival -> info (blue), using the `--status-error-*`/`--status-warning-*`/`--status-info-*` CSS custom property pairs rather than static hex. Unlike the shot-outcome badge, the exception pill is itself an interactive 44x44px tap target (tapping it reopens the status picker preselected to that player), so its hit-area is padded well beyond the compact `.status-badge` visual size.

### 5.8 Hand-set vs. learned position indicators

Wherever the app shows a player's preferred position (planner lineup view, in-game lineup builder, substitution recommendations, lineup-shape "Fit" badge, bench ordering), a hand-set preference (`TeamRoster.preferredPositions` explicitly set by the coach) is always shown with a filled star (★) and full-strength text color. When no hand-set preference exists but the player has a qualifying season history at a position (≥2 distinct games, see `MIN_LEARNED_POSITION_GAMES`), the same slot shows a hollow star (☆), `--text-secondary` color, and the word "usual" inserted into the label (e.g. "(usual LB)" vs "(LB)") — hand-set and learned are never merged or shown together for the same player/position. The icon-shape difference plus the wording are both required (not color alone), for WCAG 1.4.1 compliance. Bench ordering (`BenchTab.tsx`) shows a compact version of the same hollow-star marker next to any player promoted by learned data, so a reordered bench is never silent. Shared implementation: `src/utils/preferredPositionDisplay.ts` + `src/components/shared/PreferredPositionBadge.tsx` — new surfaces adding a preferred-position hint should reuse these rather than inventing a new marker.

**Exception — `LineupBuilder.tsx`'s native `<select>` `<option>` elements:** `<option>` text cannot carry CSS classes, color, or reliable `aria-label`/`aria-hidden` support, so this one surface uses plain-text-only distinction instead of the shared badge component: `★ #12 Name (ABBR)` for hand-set vs `☆ #12 Name (usual ABBR)` for learned, using only `formatPreferredPositionLabel`/`PREFERRED_POSITION_MARK` from `src/utils/preferredPositionDisplay.ts` (not `PreferredPositionBadge`). A `title` attribute ("Based on recent play history, not a set preference") is added to the learned `<option>` as a low-cost, non-load-bearing bonus.

`PlannerLineupView.tsx`'s per-position player-assignment `<select>` has the same `<option>` constraint and follows the same rule, with one difference: because the position is already fixed by the select itself, the full `(ABBR)` suffix would be redundant, so only the word "usual" is appended for the learned case — `★ #12 Name` for hand-set (no suffix, the unmarked/default case) vs `☆ #12 Name (usual)` for learned — using `PREFERRED_POSITION_MARK` directly (no `formatPreferredPositionLabel` call, since no abbreviation is shown).

---

## 6. Navigation Shell

### App Header (`AppLayout`)

- Height: ~`56px`
- Background: `--primary-green`
- Content: `⚽ TeamTrack` logo (h1) + tagline
- Visible on all authenticated screens inside `AppLayout`
- Hidden on: Game Management in-progress/halftime (CommandBand takes over visual prominence), Landing page, Invitation flow, Dev Dashboard

### Bottom Navigation

- Height: `60px`
- z-index: `100`
- Background: white, top border `1px solid --border-color`
- Active tab: `--primary-green` icon and label
- Inactive tab: `--text-secondary`
- Label: `0.75em`, below icon
- Gated behind `UIVersionContext` — `'classic'` and `'new'` render fully distinct tab sets from the exact same `<nav className="bottom-nav">`/`.nav-item` CSS classes (Phase 3 Item 1):

#### `'classic'` (unchanged)
- Four tabs: **Games** (⚽), **Reports** (📊), **Manage** (⚙️), **Profile** (👤)
- `/profile` is a labeled bottom-nav tab, always the ordinary full-page `<UserProfile />` route.

#### `'new'`
- Three tabs: **Today** (⚽, `/`), **My Team** (🛡, `/manage` — reuses the exact icon `Management.tsx`'s own primary "🛡 Teams" sub-tab already uses), **Stats** (📊, `/reports`). Profile is dropped from the tab bar entirely and moves to the top-right avatar below.
- "My Team" (`/manage`) now renders the Phase 3 Item 2 "My Team hub" (`TeamList.tsx` at the index route) — see "My Team Hub" below for the full route tree and composition. `'classic'`'s `/manage` is unchanged, still `Management.tsx`.
- **Avatar + profile slide-over:** a top-right `<button aria-label="Profile">` (👤) in `app-header`, hidden whenever chrome is hidden (same suppression `app-header`/`.bottom-nav` get mid-game). On click, navigates to `/profile` with `{ state: { backgroundLocation: location } }` — the standard React Router "background location" pattern, not local `useState` or a naive route watch. `App.tsx` renders `<Routes location={backgroundLocation ?? location}>` (both computed in, and gated on, `version === 'new'`), so the background route (e.g. Today, My Team, Stats) stays mounted underneath while the real browser URL becomes `/profile`. `App.tsx` — the one component in this tree whose own `useLocation()` reliably sees the real, un-overridden URL — also computes an `isProfileOverlayOpen` boolean and forwards it as a prop through `AppLayout` to `ProfileSlideOver`; neither of those two components derives this boolean itself via `useLocation()`, since both render *inside* the overridden `<Routes>` and would otherwise see the background location instead of `/profile`. `ProfileSlideOver` is a thin wrapper (edge-anchored side panel — see §8 cross-reference below) around unchanged `UserProfile.tsx` content; it renders `null` when closed (no data fetch) and `role="dialog" aria-modal="true" aria-label="Profile"` when open. Close (`×` button, Escape, or backdrop click) calls `navigate(-1)`. A direct deep link or hard refresh to `/profile`, or any visit under `'classic'`, always falls through to the ordinary full-page `<UserProfile />` route — both `backgroundLocation` and `isProfileOverlayOpen` are gated on `version === 'new'`, so toggling the Interface Mode toggle (inside `UserProfile.tsx`, reachable from either mount point) from `'new'` to `'classic'` while the slide-over is open immediately flips both to falsy on the next render, closing the overlay and resolving `/profile` to the full-page route with no stale-background window.
  - Focus-trap contract mirrors `Management.tsx`'s documented roster-add-modal pattern (Escape closes, focus returns to the triggering element on every dismiss path, full Tab/Shift+Tab cycle) with **one acknowledged, deliberate deviation**: initial focus lands on the panel container itself (`tabIndex={-1}` div), not a heading element as the cited precedent does — a legitimate, common ARIA-dialog pattern in its own right, not a defect.
  - At most one `.user-profile` DOM node ever exists at a time (full-page route XOR slide-over, never both) — the specific hazard the background-location pattern (rather than a naive `useLocation()`-watching modal) was designed to avoid.
  - Accepted, documented side effect: everything under `AppLayout` (including `trackPageView`'s analytics call) sees the *background* path while the slide-over is open, not `/profile` — a profile-overlay "view" is therefore never logged as a `/profile` page view in analytics. `NavLink` active-state and the live-game banner's route-suppression (below) seeing the background path is, by contrast, the desired behavior.
- **Live/imminent game override banner** (`LiveGameBanner`, mounted in `AppLayout` under `version === 'new'` only — `'classic'` pays zero subscription cost since the component isn't mounted at all):
  - Trigger rules: any `Game` with `status` `in-progress`/`halftime` ("live") beats any `scheduled` game starting within 15 minutes ("imminent"). Among multiple simultaneously live games (possible across multiple teams), the tie-break is by **elapsed game time, most-elapsed-first** (earliest-started game wins) — not alphabetical by team name, which would be an arbitrary, non-urgency-based ordering.
  - Route suppression: never rendered on `/` under `'new'` (Home's own existing Game Day banner already covers Today — the two selection rules are intentionally left unmerged, an explicit non-goal), on any `/game/*` path (avoids stacking with `.pregame-start-cta`/`.halftime-start-cta`, both z-index 150, which render even while chrome is visible), or on `/profile` (avoids the fixed banner overlapping `UserProfile.tsx`'s own sign-out/delete-account controls, which have no padding compensation reserved for it).
  - Fixed position: `position: fixed; bottom: calc(4rem + env(safe-area-inset-bottom, 0px)); left: 0; right: 0;` — directly above `.bottom-nav`. The `env(safe-area-inset-bottom, 0px)` term is a deliberate departure from its 150-tier siblings' bare `bottom: 4rem` (more correct on notched devices), not an inconsistency to reconcile.
  - z-index: `150`, shared with `.game-stat-bar`/`.field-tab__action-bar`/`.pregame-start-cta`/`.halftime-start-cta` — see §10 for the full table and shared-layer note.
  - Content-padding mechanism: because the banner is fixed and can render over scrollable list content on `/reports` and `/manage` (the only two routes where this matters — `/`, `/game/*`, and `/profile` are all route-suppressed), `LiveGameBanner.tsx` measures its own rendered `offsetHeight` on mount and on every resize (`useLayoutEffect` + `ResizeObserver`, mirroring the existing `--game-stat-bar-height`/`--chrome-bottom-reserved-height` pattern in §9.3) and writes it onto `document.documentElement` as `--live-game-banner-height`, removing the property when no banner renders or on unmount. The `/reports` and `/manage` content wrappers add `padding-bottom: var(--live-game-banner-height, 0px)` on top of their existing bottom-nav padding. This is deliberately **not** a boolean on/off class: the live and imminent variants render different content (and therefore different heights, including viewport-driven text wraps at narrow widths), and a single fixed value can't represent both — the measured property always reflects whichever variant is actually rendered.
  - Never shows a score — `Game.ourScore`/`opponentScore` are only written at creation/completion, never mid-game, so a live snapshot would just read "0–0" for the whole game. Shows status + elapsed time at minute granularity (e.g. "23'") only; the real live score is one tap away inside `GameManagement.tsx`.
  - Accessibility: the banner's root and its per-tick-updating elapsed-minute text use `aria-live="off"` (not `"polite"`) — the minute display re-derives roughly every minute for up to ~90 minutes per live game, and `"polite"` there would re-announce the full banner text on (near) every tick for the whole game. A separate, visually-hidden (`sr-only`) `aria-live="polite"` region, decoupled from the per-tick re-render, announces only on true state transitions (a game newly becoming live, the banner newly appearing, or the banner disappearing/switching which game it shows).

### Routes Outside AppLayout

- `/invite/:invitationId` — full screen, no bottom nav
- `/dev` — developer dashboard, full screen, no bottom nav
- `/watch/:token` — **Fan Mode** (public, read-only live game view; see §7.14). Unlike the two routes above, this one is outside the *auth gate* entirely, not just outside `AppLayout`'s chrome — there is no Cognito session, no `Authenticator.Provider`, and no coach identity at all on this route (see `src/AppRouter.tsx`).
- `/track/:token` — **Sideline Stat Tracker** (public, write; see §7.15). Same "outside the auth gate entirely" posture as `/watch/:token` above — this is the app's first unauthenticated **write** route.

---

## 7. Screen Specs

### 7.1 Landing Page (unauthenticated)

**Route:** `/` (before auth)
**File:** `src/components/LandingPage.tsx`

#### Header
- Sticky, white, box-shadow
- Left: `⚽ TeamTrack` + BETA badge
- Right: `Log In` ghost button (green border, green text → white on hover)

#### Hero Section
- Full-width green gradient (`--primary-green` → `--light-green`)
- **Phone:** stacked (text above, screenshot hidden below 600px)
- **Tablet/Desktop:** side-by-side — text left (max 600px), phone screenshot right (220px wide)
- Eyebrow: "Free during beta" (small caps)
- H1: "Fair play time for every player, every game." — `2.75rem`, bold
- Tagline: `1.15rem`, 0.9 opacity
- CTAs: `Get Started Free` (accent-green pill) + `Log In` (ghost pill)
- Beta disclaimer: `0.85rem`, 0.75 opacity

#### Feature Grid
- 6 cards in `auto-fit minmax(280px, 1fr)` grid
- Each: icon (2.25rem emoji) + h3 (primary-green) + body text

#### Screenshots
- 3-column grid on desktop, 2-column on tablet/mobile
- Phone-style screenshots with border-radius 20px, soft shadow

#### How It Works
- Numbered steps (1–4), green circle number
- max-width 800px, centered

#### CTA Section
- Green gradient (matches hero)
- BETA badge + h2 + body + `Create Free Account` pill button

#### Footer
- Dark (`#1a1a1a`) bg, muted text
- BETA note in amber

**Empty states:** N/A (marketing page, no data)

---

### 7.2 Home — Games List

**Route:** `/`
**File:** `src/components/Home.tsx`

#### Layout
- Content below app header, above bottom nav
- `16px` horizontal padding

#### Actions
- Top of page: `+ Schedule New Game` primary button (full-width on phone)
- Secondary, next to it: a single relabeled calendar-import slot — `📅 Import from calendar` before any team has a saved feed, `🔄 Sync now` once one exists (`hasAnyLinkedFeed`). One button, not two competing actions; never `.btn-primary`.

#### Create Game Form (inline, replaces button)
- Appears in-place when button tapped
- Fields: Team selector (dropdown), Opponent name (text), Date/time (datetime-local), Home Game (checkbox)
- Actions: `Create` (primary) + `Cancel` (secondary)
- Required fields: Team + Opponent (validation toast if missing)

#### Calendar Import Flow (inline, replaces the secondary button)
**File:** `src/components/Home.tsx`; full behavioral spec: [Calendar Feed Import plan](../plans/CALENDAR-FEED-GAME-IMPORT-PLAN.md), "Sync interaction flow" section.

- Tap trigger → button enters a busy state (`Checking…`), disabled (double-tap guard) → a dry-run reconciliation runs.
- **No-op result** (nothing would change): skips straight to a lightweight toast — no modal, so a routine "Sync now" isn't annoying.
- **Non-empty result**: an `Import Preview` slide-up sheet (bottom-anchored under 600px width) lists what will happen in plain language (created / updated / linked-from-hand-entry / cancelled / already-up-to-date counts) plus any warnings, with `Confirm` (primary, its own busy state) and `Cancel` (secondary, makes no mutation at all).
- On a real sync with `failedCount > 0`, the result toast is a **warning** toast (not success) and appends a "N game(s) failed to sync" clause; a non-empty `warnings` list appends a "(N warning(s))" clause.
- Errors (network, timeout, oversized file, parse failure, disallowed host) show plain-language toast copy; both the trigger and Confirm re-enable on failure.

#### Feed-Status Badges (Upcoming Games cards only)
Rendered by `renderFeedStatusBadges` alongside the status badge (§5.7), using the same pill convention rather than plain text:

| Condition | Badge | Priority |
|-----------|-------|----------|
| `game.externalCancelled` | `Cancelled by organizer` (`.status-feed-cancelled`) | Suppresses the row below on the same card |
| `game.externalHomeAwayUnverified` (and not cancelled) | `⚠ Verify home/away` (`.status-unverified-home-away`) | — |
| `game.externalAdoptedAt` set | `Linked from your entry` (`.import-adopted-tag`) | Durable — persisted field, survives reload; can co-occur with either badge above |

Imported games also show venue and "Arrive by" time in the card meta line when present (`locationName`, `arriveByTime`).

#### Game Day Banner (Phase 1 §3)
A single pinned CTA card rendered above the Active/Upcoming/Past sections (both Interface Modes —
not gated by the toggle) for the single most-imminent/active qualifying game: any live
(`in-progress`/`halftime`) game wins regardless of date, otherwise the earliest `scheduled` game whose
`gameDate` falls on today (local time), otherwise the banner doesn't render. Shows "📅 Game Day", the
team-vs-opponent title, and a primary button — "Resume Game" when the game is live, "Start Game"
otherwise — that navigates straight into Game Management for that game.

#### Game Sections (when games exist)

Games grouped into three sections, in display order:

1. **Active Games** — `in-progress` or `halftime` status
2. **Upcoming Games** — `scheduled` status
3. **Past Games** — `completed` status

Each game card:
- Status badge (top)
- Team name vs Opponent (h4)
- Home/Away icon + formatted date (meta line)
- Tap → navigate to game management

Upcoming game cards also show a `📋 Plan Game` action button (does not navigate to game, opens planner).

Active game cards: left-border accent treatment.

#### Empty States

| Condition | Message |
|-----------|---------|
| No games at all | "No games scheduled yet. Click the button above to schedule your first game, or go to the Manage tab to create seasons and teams." |
| Section empty (active/upcoming/past) | Section is hidden (not rendered) |

#### Tablet Adaptation
- Game cards in a 2-column grid
- Create form in a centered card (max-width 480px)

---

### 7.3 Game Management — Scheduled State

**Route:** `/game/:gameId`
**File:** `src/components/GameManagement/GameManagement.tsx`
**State block:** `scheduled`

#### Layout
- App header visible
- Pre-game layout: vertical stack

#### Components Rendered
1. **GameHeader** — opponent, date, home/away, team name
2. **PlayerAvailabilityGrid** — mark each roster player as Available / Absent / Late
3. **Plan Conflict Banner** — shown if a saved game plan conflicts with current availability; prompts coach to review planner
4. **Start Game button** — `.btn-primary`, starts timer, transitions to `in-progress`
5. **📋 Plan Game button** — navigates to game planner route

#### Empty States
| Condition | Message |
|-----------|---------|
| No players on roster | "No players on roster. Add players in the Manage tab." |
| No game plan | Plan conflict banner not shown; "Plan Game" CTA prominent |

---

### 7.4 Game Management — In Progress State

**Route:** `/game/:gameId`
**State block:** `in-progress`

#### Layout
- **CommandBand** — sticky top, z-index 200 (always visible)
- **TabNav** — sticky below CommandBand, z-index 190
- Tab content area fills remaining viewport height, scrollable
- **Layout — Interface Mode `'new'` (Phase 2 PR A):** `app-header`/`.bottom-nav` are hidden (via `GameChromeContext`) for the duration of the `in-progress` state, and a pinned `.game-stat-bar` (z-index 150, `position: fixed; bottom: 0`) is visible across all 5 tabs, holding `ShotOutcomeTriggerButtons`' "Log Shot – Us"/"Log Shot – {opponent}" buttons — no more tab-switch cost to log a shot. `'classic'` keeps today's behavior unchanged: header/nav visible, `ShotOutcomeEntry` (unsplit) reachable only via the Goals tab.

#### CommandBand Contents
- Score: `Home X – Y Away` (large, centered)
- Goal buttons: `+ Home Goal` / `+ Away Goal`
- Game clock (counting up)
- Rotation countdown: "Next rotation in X:XX"
- Rotation badge (`'new'` only): shows up to 2 jersey-number chips for players due to rotate in next, `+N` overflow beyond that, tapping either the badge or a chip opens `RotationWidget`'s modal. `'classic'`: countdown text only, unchanged.
- Direct note trigger: `Add note`

#### Direct Note Trigger (In Progress)
- The in-progress CommandBand includes an `Add note` action that opens the shared live-note modal without switching tabs.
- Narrow iPhone widths (375/390/430) use icon-only presentation for the note trigger.
- Direct-entry default note type is always `other` (display label: `Note`).
- Rotation badge and note trigger must coexist in the right cell with both hit targets staying at least `44 x 44px`.
- Collapse behavior at narrow widths (`'new'` only, adds the rotation chips as the first-to-collapse element ahead of the two pre-existing stages): rotation chips hide first, then the note-trigger label hides, then the rotation badge's helper text hides; icon button and rotation count remain visible throughout. (`'classic'`: no chips exist, so only the original two-stage sequence — note label, then helper text — applies, unchanged.)

#### Tabs (TabNav)

| Tab | Contents |
|-----|----------|
| **Plan** | `PlanTab` (read-only in this state) — rotation timeline and planned substitutions |
| **Field** | `LineupPanel` with `hideAvailablePlayers=true`; shows current field positions |
| **Bench** | `BenchTab` — bench players with play time, sorted by least time |
| **Goals** | `ShotOutcomeEntry`'s two entry buttons ("Log Shot – Us" / "Log Shot – {opponent}", see §13.2) mounted once above a `StatsSubViewTabs` segmented control (Goals / Shots / Saves, `aria-label="Goals sub-view"`), which switches between `GoalTracker` and `ShotSaveTracker` below it. Both trackers are now **list/edit/delete only** — creating a Goal, Shot, or Save always goes through the one shared `ShotOutcomeEntry` flow regardless of which sub-view is currently selected; the segmented control only changes which list is shown underneath. `ShotSaveTracker` renders a color-coded outcome badge per row (Goal/Saved/Blocked/Wide); its Edit action exposes an editable outcome control only when the row's current outcome is `BLOCKED`/`WIDE` (a read-only label otherwise) and is suppressed entirely on opponent-attributed rows (`Shot`/`Save` carry no `notes` field) — Delete remains available on every row. |
| **Notes** | `PlayerNotesPanel` — per-player annotations: ⭐ gold star, 🟨 yellow card, 🟥 red card, other. Saving a 🟥 red card against a player opens the shared confirm modal (§5.6, danger variant, "Send off") naming the position that will stay empty; confirming records the card, closes the player's play time and clears their lineup slot. A sent-off goalkeeper's confirm copy explains a field player must cover goal and the team stays one player short; the field is capped at full strength minus the active send-offs, so filling a further empty position asks for an override ("Field is full"). The command band shows a "🟥 N down" badge while any send-off is active, rotation recalculation plans for the smaller field, and the completed-game view lists each send-off with the minutes played a player down. |

#### Red-card send-off (locked position)
- A position vacated by a sent-off player renders as a red-bordered slot labelled "🟥 Sent off" (list view and shape view), visually distinct from a neutral gray "Empty" slot, and is never offered to the sub/assign pickers by default. At halftime a coach can still tap it; a confirm ("Position locked… Assign anyway?") guards the override for unusual rules. Mid-game, empty slots are not tappable (unchanged).
- A sent-off goalkeeper's position is not locked (a keeper is still required); the position the covering player leaves is the gap.
- Sent-off players are removed from the bench list, shape-view bench strip and every substitution picker until the send-off is rescinded.
- Planned halftime substitutions that target a locked position or a sent-off player are skipped with a warning.

#### Always-Mounted Modals (not in tabs)
- `RotationWidget` — slide-up modal for next planned rotation preview
- `SubstitutionPanel` — slide-up modal triggered by tapping a field position

#### Empty States
| Condition | Message |
|-----------|---------|
| No lineup assigned | "No lineup set. Tap a position to assign a player." |
| All players on field (no bench) | Bench tab: "All players are on the field." |

#### Timer Gap Confirmation
Reuses the standard confirmation modal pattern (§5.6), not a bespoke component. Appears on resume from a genuine app crash/relaunch on a device that had previously been running this game's timer — never on a normal app open (see `docs/specs/Game-Management-Spec.md` §3.6 for the full decision logic; a second coach opening an already-running game never sees this, regardless of how long the half has been running).

- **Title:** "Was play stopped?"
- **Message:** "The game clock advanced by about N minutes while this device was disconnected. Is that correct?"
- **Buttons:** `Yes, that's right` (`.btn-primary`) / `No, let me adjust` (`.btn-secondary`)
- Dismissing (Escape / overlay tap) behaves the same as `No, let me adjust` — never silently accepts the proposed time.
- Does **not** appear when the resumed elapsed time would trigger auto-halftime or auto-end-game — those stay silent per existing behavior (§3.4/§3.5 of the Game Management Spec).

---

### 7.5 Game Management — Halftime State

**Route:** `/game/:gameId`
**State block:** `halftime`

#### Layout
- CommandBand remains mounted (shows a "Halftime" status badge in place of the timer controls) — corrected from a pre-existing "No CommandBand (game is paused)" drift between this doc and the actual code, found while implementing Phase 2 PR A: `GameManagement.tsx` mounts `CommandBand` unconditionally across every `Game.status`, including `halftime`.
- App header visible (`'classic'`, or `'new'` outside the gated window — see below)
- **Layout — Interface Mode `'new'` (Phase 2 PR A):** same chrome-collapse as §7.4 — `app-header`/`.bottom-nav` are hidden for the duration of the `halftime` state. No `.game-stat-bar` is mounted here (no live stat logging happens at halftime); the Help FAB and the halftime "Start Second Half" CTA (`.halftime-start-cta`) reposition to clear each other via `--chrome-bottom-reserved-height`.
- **Halftime layout:** vertical stack

#### Components Rendered
1. **GameHeader** — scores, half indicator
2. **GameTimer** with `hidePrimaryCta=true` — shows elapsed time, Resume / End Half controls without the primary start button
3. **LineupPanel** — lineup review (available players shown for reassignment)
4. **HalftimeLineupSummary** (`version === 'new'` only, per the persisted Interface Mode toggle — see §7.10) — a compact, anomaly-only strip rendered between `LineupPanel` and the halftime action buttons. Shows one reassuring line ("All positions filled") when nothing is wrong, or one line per anomaly (an empty position, or fewer starters than `maxPlayersOnField` expects) otherwise. Carries `role="status"`/`aria-live="polite"` since its content changes while the screen stays mounted. Informational only — it can't predict `handleStartSecondHalf`'s async DB-fallback outcome, so an under-count flagged here may still resolve once the second half starts. Not rendered in `'classic'` mode.
5. **RotationWidget** (modal, triggered by coach)
6. **SubstitutionPanel** (modal, triggered by tapping position)

#### Notes
- Halftime is the window for deliberate lineup changes
- Timer is explicitly paused; coach taps "Start 2nd Half" to resume
- Halftime direct note entry surface-of-truth is the halftime action-row `Add note` control (not CommandBand).
- Halftime `Add note` opens the same shared live-note modal/editor/save path used by Notes tab and in-progress direct entry.
- A removal made at halftime that hasn't yet round-tripped through the lineup subscription (or is still queued offline) is excluded from second-half starter resolution and from the DB-fallback re-query alike — it can never be silently reinstated when the coach taps "Start Second Half".

---

### 7.6 Game Management — Completed State

**Route:** `/game/:gameId`
**State block:** `completed`

#### Layout
- App header visible
- Summary layout

#### Components Rendered
1. **GameHeader** — final score
2. Shots on Goal summary (us vs. opponent on-target counts; hidden when no shots were logged for the game)
3. Play time summary table (player → total minutes)
4. Game notes summary (gold stars, cards)
5. **Completed-footer actions**: `View Full Report` link → `/reports/:teamId`; **Email Game Summary button** — sends the current coach a game-summary email (opponent, score, goals, pre-game and in-game notes); shows a loading state while sending and a success/error toast on completion; delete-game button

---

### 7.7 Game Planner

**Route:** `/game/:gameId/plan`
**File:** `src/components/GamePlanner.tsx`

#### Purpose
Pre-game rotation planning. Coach marks availability then generates or manually edits a rotation schedule.

Primary editing flow is rotations-first: lineup editing is anchored to selected timeline pills (Start, HT, and rotations) rather than a separate lineup tab.

#### Layout
- App header visible
- Full-page vertical stack
- **No inline bug-report button in the sticky header.** Bug reporting is accessed via the global Help FAB (§9), which automatically attaches Game Planner debug context (rotation settings, player availability snapshot) when triggered from this screen.

#### Sections

1. **Player Availability** — same grid as scheduled state; changes here sync back to game
2. **Rotation Settings** — two coupled numeric steppers in the setup card (see §7.7.1 below)
3. **Rotation Timeline (single-select pills)** — always includes Start + HT, plus interval rotations when available
4. **Selected Details Panel** — only selected pill panel is mounted; contains the active lineup editor/summary for that pill
5. **Auto-Generate button** — runs fair rotation algorithm. Under Interface Mode `'new'`,
   relabeled **"Regenerate Rotations"** (see §7.7.1) since a plan now auto-generates well before
   a coach would reach for this button.
6. **Save Plan button** — persists `GamePlan` + `PlannedRotation` records. Under Interface Mode
   `'new'`, conditionally rendered (only while "Rotation timing (advanced)" is open, **or** while
   an unsaved change is pending — see §7.7.1) rather than always present.

**Interface Mode `'new'` (`useUIVersion()`, the persisted per-coach toggle described in §7.10):** sections 5–6 above are reordered,
section 6 is additionally conditionally hidden (not just reordered — see above), and
section 2's steppers are collapsed, as described in §7.7.1. `'classic'` keeps the layout above
unchanged.

#### Timeline-first editing model

- Start pill details contain the editable starting lineup builder.
- HT pill details contain the editable halftime lineup builder first, then substitutions/continuing-player summary.
- Rotation pill details contain per-rotation substitution details.
- Lineup editing does not require switching to a dedicated lineup tab.
- Default selection is Start on first load; one pill is always selected.

#### Selection and reconciliation contract

- Stable identity keys:
  - Start: `starting`
  - Halftime: `halftime`
  - Rotation: persisted rotation id (or deterministic synthetic key in pre-plan mode)
- Deterministic reconciliation after timeline recalculation:
  1. Keep current selection if key still exists.
  2. Else select Start.
  3. Else select first pill.

#### Pre-plan halftime draft lifecycle

- Before plan creation, halftime edits are local draft state.
- Halftime draft becomes dirty on first edit.
- Schedule changes that invalidate halftime baseline must present a warning with explicit keep/reset options.
- Keep retains draft and reconciles selection; reset clears dirty draft and regenerates fallback halftime lineup.
- On create plan, dirty halftime draft is persisted into `GamePlan.halftimeLineup`, and halftime diff semantics remain unchanged.

#### Accessibility and input behavior

- Timeline pills use single-select semantics (`tablist/tab` preferred, or equivalent radiogroup semantics).
- Keyboard behavior: Arrow keys move focus/selection, Home/End jump to bounds, Enter/Space select.
- Selected state is announced (`aria-selected=true`) and visually clear.
- Details region references selected pill via `aria-labelledby`.

#### Focus and scroll behavior

- Keyboard selection keeps focus on selected pill.
- Pointer/touch selection does not auto-shift focus into detail editors.
- On overflow timelines, selected pill scrolls into view.
- Selection changes avoid abrupt full-page jumps.

#### Mobile labels and fallback copy

Pill labels (narrow viewports):
- Start: `Start` (or `Start Lineup` when space permits)
- Halftime: `HT`
- Rotations: `R1`, `R2`, ...

Details heading labels:
- Start: `Starting Lineup`
- Halftime: `Halftime Lineup`
- Rotation: `Rotation N`

Fallback copy matrix:
- No players available: `Mark players as available above to generate a rotation plan.`
- Pre-plan guidance: `Set your lineup and schedule, then create your plan.` **Interface Mode
  `'new'` note:** this copy is stale once auto-apply exists for `'new'` mode — a `'new'`-mode
  coach building a lineup usually never sees this state at all (auto-apply fires once the
  lineup is complete, moments after the first Start-pill tap creates the `GamePlan`; see
  §7.7.1). It now appears only transiently before a complete lineup exists, under `'new'` mode
  effectively softened to match the Empty States table's `hasNoPlans` row below ("Assign a
  starting lineup to generate your rotation plan automatically."). `'classic'` keeps this exact
  copy unchanged.
- Halftime fallback guidance: `Halftime lineup is using the current projected lineup. Edit to customize before saving.`
- Timeline transient loading: `Loading timeline...`

#### 7.7.1 Rotation Settings Control

Three numeric steppers inside the setup card, arranged in two rows:

**Row 1 — Half length (full width):**

| Stepper | Label | Clamp | Notes |
|---------|-------|-------|-------|
| C | **Half length (min)** | `[1, 99]` | Per-game override; saves to `Game` immediately. When value ≠ team default, a small "Reset to team default (N min)" link appears below the stepper. |

**Row 2 — Coupled rotation inputs (side-by-side):**

| Stepper | Label | Behaviour |
|---------|-------|-----------|
| A | **Rotations / half** | Read-only, derived `<span>` (not an editable stepper) — displays `floor(halfLength ÷ interval) - 1`, recomputed on every change to either half length or interval |
| B | **Every (min)** | The one real editable rotation-timing input; editing sets `rotationIntervalMinutes` directly (clamped `[1, 99]`) |

- Steppers sit side-by-side with equal column width inside the setup card
- Label above each stepper; secondary text weight, 12 px
- `+` / `−` tap targets ≥ 44 × 44 px
- Direct keyboard entry via `<input type="number" inputmode="numeric">`
- Derived value in each stepper updates **instantly** on every change — no debounce
- Single source of truth persisted: `GamePlan.rotationIntervalMinutes` (no new schema field)
- Full coupling rules and clamp logic: `docs/specs/Game-Planner-Rotation-Input.md`

**Interface Mode `'new'` (`useUIVersion()`, the persisted per-coach toggle described in §7.10) — CTA reorder + advanced disclosure (Phase 1, §6) + auto-apply rotation settings (Phase 2):**
- A rotation plan now **auto-generates** (with the "Normally" preset) once a scheduled game has
  a `GamePlan` with a **complete** starting lineup and zero `PlannedRotation` rows yet. In
  practice this fires moments after the coach's first Start-pill tap creates that `GamePlan` row
  — there is no separate "create a plan" tap required. The mount effect driving this only ever
  generates onto an **already-existing** plan; it never creates a `GamePlan` itself (the
  pill-tap-first lineup-building path is what creates it).
- **Generate Rotations** moves out of the setup card and renders immediately below the Player
  Availability grid, as a sibling of the grid (not nested inside it — it does not inherit the
  grid's "no players" guard). It keeps the same `isScheduled && !readOnly` gating as the rest of
  the setup card, plus its own guard for when no generate handler is wired up. **Copy from
  game** stays directly next to Generate (not relocated). **Relabeled "Regenerate Rotations"**
  (busy label "Regenerating…", symmetric with the existing pattern) — since by the time a coach
  can see this button, a plan has very likely already been auto-generated or just regenerated by
  their last dial tap (below); this button's remaining job is rebalancing after a manual edit
  auto-apply doesn't cover (availability toggles, starting-lineup pill reassignment, locked
  positions/send-offs).
- Row 2's two coupled steppers (**Rotations / half** and **Every (min)**, including Row 1's
  **Half length**) collapse into a **"Rotation timing (advanced)"** disclosure inside the setup
  card, **closed by default** — most coaches never touch these, and leaving them open would
  crowd a 375px-wide screen already stacked with the availability grid, the relocated Generate
  button, and the post-generate summary below. Same controlled-component collapse pattern as
  §4/§7-8 (local state + `aria-expanded`), not native `<details>`.
- A **Lightly/Normally/Often segmented control** renders above the "Rotation timing (advanced)"
  disclosure, mapping onto the same `rotationIntervalMinutes` value the disclosure's "Every
  (min)" stepper edits directly — picking a preset is equivalent to typing the derived interval
  into that stepper by hand. The three presets target 1/2/3 rotations per half respectively,
  evenly spaced across the current half length to the nearest whole minute (a half length that
  doesn't divide evenly by the preset's target count may land a minute or two off perfectly even
  spacing — the existing stepper's own minute-granularity already has this property). No preset
  is highlighted when the current settings don't derive to exactly 1, 2, or 3 rotations per half
  (e.g. after a manual Advanced edit) — the disclosure's own numeric display always remains the
  source of truth for what's actually configured. When no preset is highlighted, an
  always-visible "Custom — see Advanced settings below for your exact values." note appears
  directly below the control, so the lack of a highlighted option reads as an intentional state
  rather than a broken control. **Tapping a preset now immediately persists and regenerates on
  its own** — picking Lightly/Normally/Often calls `savePlan` then regenerates rotations against
  the newly-chosen interval in one action; there is no separate "regenerate after switching
  presets" step left for the coach to do (this supersedes the prior, manual-regenerate-only
  behavior). This holds even over rotations the coach has already hand-edited — a dial tap wipes
  and replaces them without a confirm dialog, matching the same schedule-change precedent a
  manual Advanced-panel edit already has (documented here as a deliberate decision, not a silent
  side effect). On a successful dial-triggered regenerate, a distinct, brief success toast names
  the chosen intensity (e.g. "Rotation plan updated — Normally") instead of the generic
  recalculate toast, which stays suppressed for both the dial and the mount-triggered auto-apply
  below; the mount-triggered auto-apply itself remains fully silent (no toast at all).
- **Accessibility:** both the mount-triggered and dial-triggered auto-apply paths above announce
  their outcome via an `aria-live="polite"` status element inside the Rotation Settings card,
  independent of whether a visible toast also fires — so a screen-reader user is never left with
  zero feedback after either trigger, even for the toast-free mount path.
- **Save Plan** becomes secondary-styled (`btn-secondary`) instead of primary, since Generate is
  now the primary action a coach reaches for first. It is also **conditionally rendered**: visible
  while the "Rotation timing (advanced)" disclosure is open, **or** while there's an actual
  unsaved change pending (e.g. a not-yet-saved "Every (min)" edit), not solely gated on the
  disclosure's open state — so the button doesn't vanish while there's something to save just
  because the disclosure happens to be collapsed.
- After a successful Generate (confirmed write, not a cancelled/early-returned click), a compact
  **post-generate summary** appears below the Generate/Copy row: one row per rotation with its
  game minute and substitution count, derived from the live `PlannedRotation` data once it has
  actually updated (not from the click itself). Tapping a row jumps to that rotation's entry in
  the existing Rotation Timeline / Selected Details Panel (§7.7), the same navigation used by
  tapping a timeline pill directly. **This summary is armed only by an explicit "Regenerate
  Rotations" click** — it does not render after a mount-triggered auto-apply or a dial-triggered
  regenerate, since its purpose is confirming the outcome of a deliberate action the coach just
  took, not announcing something that happened automatically.
- `'classic'` mode is unchanged: Half length / Rotations-per-half / Every (min) remain always
  visible with no disclosure, Generate/Copy/Save Plan keep their original order and styling
  inside the setup card, and no post-generate summary is shown.
- `readOnly` mode (either Interface Mode): the entire setup card — steppers, disclosure, Save
  Plan, Generate, Copy — is not rendered, same as before this change; there is nothing to
  collapse or disclose when the plan can't be edited.

**Design tokens:**

| Element | Token |
|---------|-------|
| Stepper border | `--border-color` |
| Stepper value | `--text-primary` |
| `+` / `−` background | `--hover-background` |
| `+` / `−` active | `--primary-green`, white icon |
| Label | `--text-secondary` |

#### Lineup templates (scheduled games)

- **Save as template** (secondary button, Plan tab, `!readOnly` only): disabled with a one-line hint while the planner has unsaved edits, no plan exists yet, offline, or the team is archived. Opens a name modal (1-60 chars enforced by `maxLength`, placeholder "e.g. 2-3-1 standard"; validation errors keep the Save label and set `aria-invalid`/`aria-describedby`, and only a failed save changes the button to Retry). The disabled reason is linked with `aria-describedby`. Saves the starting lineup and the full effective halftime lineup; rotations are not saved.
- **Load plan** (secondary button, replaces "Copy from game"): opens one sheet with two source toggles (`aria-pressed` buttons in a `role="group"`, not a tablist), *Previous games* (existing copy behavior) and *Templates*; the sheet always opens on *Previous games*. The two sources load independently; a failure loading games does not hide templates.
- **Templates tab**: rows sorted by most recently updated; selecting a row shows a read-only preview (position abbreviation + player) and warnings. Each row shows inline Rename and Delete buttons (44px targets, no popover, so nothing is clipped by the scrolling list). Delete confirms and then parks focus on the panel; Rename reuses the name modal, which returns focus to the opener on close. When offline or on an archived team the buttons are replaced by a one-line reason. A load failure shows the error with a Retry button instead of the empty state.
- **Apply template**: disabled (with the reason shown) while the planner has unsaved edits, offline, archived team, roster/positions not loaded, template saved for a different formation, or none of its starters are on the roster. If a plan exists the standard "Replace Existing Plan?" confirmation appears and states that rotation substitutions will be cleared. On success a toast reads "Lineup applied. Rotations cleared - tap Generate Rotations." and any slots that could not be applied (player no longer on the roster, position missing, duplicate player) are listed (position, player name or "Former player", reason) in a dismissible banner. Informational warnings use the primary text colour with a left accent border; red is reserved for errors.
- Plan Conflicts also flags unavailable players in the effective halftime lineup, labelled "(halftime lineup)", before halftime only.

#### Empty States
| Condition | Message |
|-----------|---------|
| No saved templates | "No saved templates yet. Save your first one from this Plan tab." |
| No players available | "Mark players as available above to generate a rotation plan." |
| No plan generated (`'classic'`) | "Tap 'Auto-Generate' to create a balanced rotation, or build one manually." |
| No `GamePlan` yet (`'new'` only — `hasNoPlans`) | "Assign a starting lineup to generate your rotation plan automatically." — lineup-first language, since under the auto-apply invariant nothing can happen until the coach taps a Start pill; there is no plan yet, so copy implying one exists and is "loading" would be wrong. |
| `GamePlan` exists, zero rotations yet (`'new'` only — `!hasNoPlans && effectivePlannedRotations.length === 0`) | "Setting up your rotation plan…" — in-progress language: a plan exists, something is actively happening (waiting on synced-signal/`listAll` resolution before auto-apply fires). |

These two `'new'`-mode rows should be rare/transient in practice — visible only in the brief
window before auto-apply fires, or if it never fires because there's no complete lineup yet (see
the Pre-plan guidance fallback-copy note above, which is pinned to agree with the `hasNoPlans` row
here). `'classic'`'s row is unaffected (its explicit-generate flow still matches the existing copy
as-is).

#### Tablet Adaptation
- Availability grid + settings on left column
- Lineup + rotation timeline on right column

---

### 7.8 Season Reports

**Route:** `/reports` or `/reports/:teamId`
**File:** `src/components/SeasonReport.tsx`

#### Layout
- Team selector at top (dropdown if multiple teams)
- Summary stats row: W / L / D record, total games, total goals/assists/gold stars, and a Total Saves card (🧤, sums `calculateSavesByKeeper`'s `byKeeper` map; shows a "+N save(s) with no keeper on record" sublabel only when `unattributedCount > 0`)
- Player Statistics Toggle (below), then the Play Time table for the active view
- Per-player drill-down (tap row → expand or navigate to player detail)

#### Player Statistics Toggle (Issue #203)
**Component:** `src/components/SeasonReportStatsTabs.tsx`

A `role="tablist"` segmented control (`aria-label="Player statistics view"`) sits directly above the Player Statistics table, switching it between two views. Interaction mirrors `StatsSubViewTabs.tsx`: `role="tab"`, `aria-selected`, roving `tabIndex` (`0` on the active tab, `-1` otherwise), and `ArrowRight`/`ArrowLeft`/`Home`/`End` keyboard navigation.

| Tab | `aria-label` on the table | Columns |
|-----|---------------------------|---------|
| Field (default) | "Player season statistics" | Player, GP, Time, Goals, Assists, Stars, Yellow, Red, Shots, On Target, Wide, Blocked (12 columns) |
| Goalkeeper | "Goalkeeper season statistics" | Player, GP, Time, Saves, Goals Against, Save % (6 columns) |

- **Row omission rule**: the Goalkeeper tab shows only players who've logged GOALKEEPER-role play time this season (`hasGoalkeeperPlayTime`) — a non-keeper player is omitted entirely, never shown with dashes. Empty state when the filtered list is empty: "No players have logged goalkeeper time yet."
- **Dash/zero convention**: Field-tab attacking columns use `-` for a literal 0 (existing convention). Goalkeeper-tab Saves/Goals Against always show the real number, including literal `0` — a shutout is a real, notable stat, not an absence. Save % shows `—` specifically when `saves + goalsAgainst === 0`, even for a keeper-experienced player; otherwise it's `Math.round(savePercent * 100)}%`.
- Icons: 🧤 Saves, 👟 Shots, 🥅 Goals Against; Save %, On Target, Wide, Blocked stay plain-text headers (same convention as the existing GP/Time headers).

#### Player Detail Drill-down — Goalkeeper additions (Issue #203)
For a player with `hasGoalkeeperPlayTime`, the drill-down gains a compact keeper breakout card (3-up Saves / Goals Against / Save % mini-stat row, `.keeper-breakout-card`) positioned first, above "Play Time by Position". Two new full-width event-list cards (same `.event-list`/`.event-item` shape as Goals/Assists) are inserted after "Goals & Assists by Position" and before "Goals": a Saves list and a Shots list (Shots include the outcome label: Goal / On Target (Saved) / Wide / Blocked / "Outcome not recorded" for a null outcome).

Full drill-down order: keeper breakout card (conditional) → Play Time by Position → Goals & Assists by Position → Saves → Shots → Goals → Assists → Gold Stars → Yellow Cards → Red Cards.

A save is attributed to exactly one player: `calculateSavesByKeeper`'s single team-wide resolution pass (explicit `Save.playerId` first, else a time-window fallback against who occupied the GOALKEEPER-role position at that instant) is reused by the summary card, the Goalkeeper-tab column, and every player's Saves drill-down list — no per-player re-resolution.

#### Empty States
| Condition | Message |
|-----------|---------|
| No teams | "Create a team in the Manage tab to start tracking." |
| Team has no completed games | "No completed games yet. Play some games to see reports here." |
| Player has 0 minutes | Show row with 0:00 (don't hide — highlights absence from field) |
| No player has logged goalkeeper time | "No players have logged goalkeeper time yet." (Goalkeeper tab only) |

#### Tablet Adaptation
- Wider table with more columns visible (position breakdown inline)
- Player detail panel opens as right-column rather than full-screen

---

### 7.9 Manage

**`'classic'` only.** Under Interface Mode `'new'`, `/manage` renders the "My Team Hub" described below instead — this section (§7.9–§7.9.1) describes `'classic'`'s unchanged `Management.tsx`.

**Route:** `/manage`
**File:** `src/components/Management.tsx`

#### Sections (tabbed or accordion)
1. **🛡 Teams** — create/edit/archive teams (permanent delete only from Archived Teams); set name, formation, field size, max players
2. **📐 Formations** — select or edit formation templates (4-3-3, 4-4-2, etc.); define positions
3. **👤 Players** — add players to a team; set name, jersey number, preferred positions; swipe-to-delete
4. **🔗 Sharing** — manage which coaches have access to a team (see "Sharing & Permissions" below)
5. **⚙️ App** — app-level settings (not documented in detail here)

Each team card in the **Teams** tab that has a formation assigned shows an "Uses formation: {name} · Edit →"
cross-link below its roster count; tapping it jumps straight to that formation in the **Formations** tab
(`handleFormationCrossLink`), rather than requiring the coach to separately navigate tabs and search for it.

#### Empty States
| Condition | Message |
|-----------|---------|
| No teams | "No teams yet. Create your first team to get started." |
| No players on team | "No players on this team. Add players to build your roster." |
| No pending invitations | "No pending invitations." |

#### Tablet Adaptation
- Master list (left column) + detail/form (right column) pattern

#### Team Lifecycle Actions (Manage > Teams)
**File:** `src/components/Management.tsx`

- Active team card: shows only "Assign Owner" / "Owner Unassigned" when the team's owner is not in `coaches` (`isTeamOwnershipAssigned`); no Archive control on the card itself.
- Edit Team form (owner only): a bordered secondary row (`.form-lifecycle-actions`) below Update/Cancel with helper text and a single, muted "Archive" button (`.btn-archive-in-form`, styled like Sign Out rather than a primary/secondary form action), gated on `isTeamOwner` (evaluated against the override-merged team, not a stale snapshot).
- Reversible; shows the existing "Archive Team" confirm dialog before calling `archiveTeam`.
- Archiving from inside the edit form closes the form automatically (the team leaves Active Teams, so there's nothing left open to edit).
- Archived team card: unchanged — Restore Team / Assign Owner / Delete Permanently, no Edit affordance at all (see Calendar Feed Settings below, which already states this).
- **`'new'` addendum:** the claim above ("no Edit affordance at all") describes `'classic'` only. Under `'new'`, an archived team's `TeamPage` (reached by archiving from it, or a direct URL) remains visible and read-only rather than disappearing: `ArchivedTeamBanner` at the top, Formation/Roster write controls still rendered but `aria-disabled="true"` plus visible opacity-reduced styling plus a `title="Unavailable — this team is archived"` reason (both a CSS `pointer-events: none` block and a handler-level guard, not styling alone), `InvitationManagement`/`CalendarFeedSettings` not mounted at all (one-line explanatory note instead), and the `⋯` overflow menu still exposes Restore / Assign Owner / Delete Permanently per the gating rules below.

#### Add Player to Roster (Manage > Teams > expanded team card)
**File:** `src/components/Management.tsx`

- Opens as a modal overlay (`.modal-overlay`/`.modal-content`, standard dismiss pattern) rather than inline in the expanded team card — ships for everyone, not gated by Interface Mode. Keyboard contract — see §8.

### 7.9.1 Team Creation Form (Manage > Teams > Create New Team)
**File:** `src/components/Management.tsx` (`'classic'`); `src/components/MyTeam/TeamList.tsx` (`'new'`, same fields/logic via the shared `src/services/management/teamActions.ts`)

- **`'classic'` (Interface Mode toggle, §7.10):** unchanged from today — always-visible Team Name*, Max Players on Field*, Half Length (minutes)*, Sport, Game Format, Formation fields, in that order, no age-group select, no disclosure.
- **`'new'`:** always-visible fields are Team Name* and a new "Age group / format" `<select>`. Picking an age group fills `maxPlayersOnField`/`halfLengthMinutes` from the fixed lookup table below and writes them into the same draft fields the (now-hidden-by-default) Advanced inputs read from/write to — there is exactly one source of truth regardless of whether the coach ever opens Advanced. A one-line hint under the select reads "Auto-filled from age group — tap Advanced to adjust." for a coach whose league doesn't match any row.
  - **"Advanced settings ▼" disclosure** (closed by default, controlled-component pattern matching the Game Planner's "Rotation timing (advanced)" disclosure, §7.7.1): holds Max Players on Field, Half Length (minutes), Sport, Game Format, Formation — same five inputs as the classic form, same validation. Max Players/Half Length keep their `*` inside the opened section (both remain schema-required); only the collapsed-state summary omits the asterisk.
  - **Age-group → values lookup table:**

    | Age group / format | Players on field | Half length (min) |
    |---|---|---|
    | 7U and under (4v4, no goalkeeper) | 4 | 20 |
    | 8U (5v5, incl. goalkeeper) | 5 | 20 |
    | 9U–10U (7v7, incl. goalkeeper) | 7 | 25 |
    | 11U–12U (9v9, incl. goalkeeper) | 9 | 30 |
    | 13U–14U (11v11, incl. goalkeeper) | 11 | 35 |
    | 15U–16U (11v11, incl. goalkeeper) | 11 | 40 |
    | 17U–19U (11v11, incl. goalkeeper) | 11 | 45 |

  - **Preselection:** a returning coach (at least one other active team) opens the create form with the age-group select preselected to whichever preset is the closest match (`maxPlayersOnField` first, ties broken by closest `halfLengthMinutes`) to their most-recently-created active team. A first-time coach's select opens blank — `maxPlayers`/`halfLength` stay at the existing `DEFAULT_FORM_VALUES` baseline (7 players / 25 min) until the coach picks an age group or opens Advanced, so "team name only, tap Create" still produces exactly what it produces today.
  - **Formation/maxPlayers mismatch guard:** picking a new age group clears a `selectedFormation` whose player count no longer matches (covers both built-in templates and a coach's own saved "My Formations" entries); a submit-time guard independently blocks Create/Update with an error toast if a selected formation's player count still doesn't match Max Players on Field at submit time.

---

### 7.9.2 My Team Hub (`'new'` only)

**Routes:** `/manage` (`TeamList`), `/manage/:teamId` (`TeamPage`), `/manage/players` (`AllPlayersView`), `/manage/formations` (`FormationsLibrary`) — a single `Outlet`-based layout tree (`ManageRoute.tsx` → `MyTeamHub.tsx`), not query params. `'classic'`'s `?section=` convention on `/manage` is untouched (§7.9).
**Files:** `src/components/routes/ManageRoute.tsx`, `src/components/MyTeam/{MyTeamHub,TeamList,TeamPage,TeamOverflowMenu,AllPlayersView,FormationsLibrary}.tsx`

- **`TeamList` (`/manage`):** active/archived toggle (same two-state convention as `'classic'`'s Teams tab); active team cards are full-row `<Link>`s into `/manage/:teamId`; archived team cards are not links — they keep today's inline action row (Restore / Assign Owner / Delete Permanently, each gated per the rules below) since reaching an archived team's own page happens only by archiving *from* it or a direct URL. Create-team form is the same fields/age-group presets as `'classic'`'s (§7.9.1), calling the same `src/services/management/teamActions.ts`. Links to `/manage/players` and `/manage/formations`.
- **`TeamPage` (`/manage/:teamId`):** one scrolling composite page per team — header (`◀ Teams` back-link to `/manage`, team name as an `<h1 id="team-page-heading">`, `⋯` overflow-menu trigger shown only when at least one lifecycle action is available for this coach) — followed by a sticky mini-nav jump-link row ("Formation · Roster · Sharing · Calendar", active team only) and four `<h2>`-headed sections: **Formation** (current formation, "Edit layout"/"Change formation" exactly as `'classic'`'s Teams tab, now via `teamActions.updateTeamFormation`; "Used by N teams" text shown only when the formation is shared by more than one team), **Roster** (add/remove/edit players on this team, links to `/manage/players` for player creation), **Sharing** (mounts `InvitationManagement` unconditionally for an active team — no "select a team" step, since the team is already fixed by the route), **Calendar Feed Settings** (mounts `CalendarFeedSettings` unconditionally for an active team), plus an **Edit team details** section (name/max players/half length/sport/format, same `teamActions.updateTeam` mismatch guard as `'classic'`). The whole page is a `<main role="main" aria-labelledby="team-page-heading">` landmark — headings plus the mini-nav are the primary accessibility mechanism (no skip-link; a skip-link is for repeated chrome across pages, not within one page's own sections).
  - **Archived-team rendering:** see the `'new'` addendum under "Team Lifecycle Actions" in §7.9 above — banner, disabled-with-reason write controls (`aria-disabled` + `pointer-events: none` + `title`, backed by a handler-level guard against keyboard Enter/Space activation too), Sharing/Calendar not mounted.
  - **Cold-load / not-found handling:** gated on `isSynced` (from `useTeamManagementData`) so a bookmark or onboarding-redirect landing on `/manage/:teamId` before data has loaded shows a loading state, never a premature "not found." Only once synced and the team genuinely isn't in `teamsForDisplay` does it toast "Team not found or no longer accessible" and redirect to `/manage`. A coach who deletes their own team from its own `TeamPage` instead navigates to `/manage` with a success toast before the refresh fires, so a self-initiated delete never falls through the generic not-found path.
- **`⋯` overflow menu (`TeamOverflowMenu`):** reuses `ProfileSlideOver`'s overlay contract (§8) — focus-trap, Escape, return-focus-to-trigger. Per-action gating is sourced from the single `getTeamLifecycleActions(team, currentUserId)` helper (not reimplemented per surface): **Archive** (active teams only) and **Restore** (archived teams only) require the current coach to be the team's `ownerId`; **Assign Owner** shows only when the team has no owner currently in `coaches`; **Delete Permanently** (archived teams only) has **no owner gate** — any coach in the team's `coaches[]` can trigger it, matching the actual server-side `delete-team-safe` Lambda, which checks only `coaches[]` membership, not ownership. This asymmetry is deliberate and preserved exactly as `'classic'` already behaves, not harmonized to uniform owner-gating.
- **`AllPlayersView` (`/manage/players`):** reproduces `'classic'`'s Players-tab behavior exactly — every accessible player, assigned or not, full create/edit/delete, impact-aware delete confirmation — not a narrower "unassigned-only" filter. Reached directly from `TeamList`/`TeamPage`, and as the onboarding-nudge/checklist redirect target for step 3 (see "Onboarding Nudge"/"Quick Start Checklist" above).
- **`FormationsLibrary` (`/manage/formations`):** lists every formation accessible to the coach (shared-across-teams per `CLAUDE.md`'s data model), each annotated "Used by: Team A, Team B" or "Not used by any team," with edit, delete (`cascadeDeleteService.deleteFormationCascade`), and create-from-scratch. This is the resolved destination for `GameManagement.tsx`'s two "Go to Formation Editor" links under `'new'` (`'classic'` keeps its existing `/manage?section=formations` target).
- **Shared list-row structure:** `TeamList`, `AllPlayersView`, and `FormationsLibrary` all use one common `.manage-list-item` base class for their list rows (name, meta-line slot, action-row slot); only the meta-line content and actions differ per view.
- **Stale `'classic'` URLs under `'new'`:** a direct visit to `/manage?section=...` while Interface Mode is `'new'` redirects to the equivalent new-shape route (`ManageRoute.tsx`).

---

#### Calendar Feed Settings (Manage > Teams > edit a team)
**File:** `src/components/CalendarFeedSettings.tsx`

- Shown inside the active-team edit form only — never reachable for an archived team, since the archived-teams list offers only Restore / Assign Owner / Delete, no Edit.
- Link / Replace a feed URL: same dry-run preview → Confirm/Cancel pattern as the Home screen trigger (a separate implementation of the same UX contract, since this panel has no games list of its own to update).
- Status display: hostname only (`calendarFeedHost`), last synced, last error — the feed URL itself is never shown back once entered, by design (it's a Lambda-only secret).
- Unlink routes through the standard Confirmation Modal (§5.6) before calling `unlinkTeamCalendar` — it stops future syncing and clears status fields, but leaves already-imported games untouched.

#### Formation Visual Editor (Manage > Formations)
- Entry: launched from the formation row action Customize Layout; opens as a standalone modal/sheet.
- Container: centered modal at max `90vh`; editor canvas uses fixed `2:3` pitch aspect ratio with `touch-action: none` to prevent accidental browser gestures while dragging.
- Interaction: drag position nodes directly, mobile nudge controls move by 2%, and focused nodes support keyboard arrow movement by 2% with aria-live announcements.
- Actions: Save persists clamped integer coordinates (`1..99`) with optimistic lock on `layoutVersion`; Reset restores last-saved coordinates and clears dirty state; Cancel closes immediately when clean and prompts discard confirmation when dirty.
- States: loading state during position fetch, save error alert on write failure, conflict warning when `layoutVersion` mismatches, and unsaved-changes guard for close/backdrop attempts.

#### Sharing & Permissions (Manage > Sharing)
**File:** `src/components/InvitationManagement.tsx`

- **Entry:** Sharing tab → per-team list (active teams only) → "Manage Sharing" button → drill-in panel titled "Sharing & Permissions: {team name}".
- **Two headed groups** (Phase 1, §4): the page is split into "Coach & Parent Accounts" and "Public Links (no account)", each with an always-visible one-line description under its heading — these headings/descriptions never collapse, in either Interface Mode (the persisted per-coach toggle described in §7.10), so a coach who has never generated a public link still discovers it exists.
  - **"Coach & Parent Accounts"** contains regions 1–3 below.
  - **"Public Links (no account)"** contains region 4 below (the Generate buttons and the Stat Tracker hint move as one unit with it, same as before).
- **Four regions:**
  1. Invite-by-email form — email address + role (`Coach (Can edit)` / `Parent (Read-only)`). Below the form, a one-line disambiguation note clarifies that a Parent invite gets the same full `coaches[]` team access as a Coach invite once accepted, and points to the Fan link below for actual view-only sharing — this note exists because the pre-existing "(Read-only)" wording on the role `<option>` and on an accepted Parent invitation's role badge is inaccurate (tracked separately) and must not be repeated or reinforced by new copy. The group's own one-line description above the form ("Invite coaches to help manage this team, or add parents to your account.") avoids asserting a Parent gets read-only access, for the same reason.
  2. "Current Coaches" list — every coach on the team except the current signed-in user, each with a "Remove" button.
  3. "Pending Invitations" list — every `PENDING` `TeamInvitation` for the team, each with a "Cancel" button.
  4. **"Share Links"** — visually separated from regions 1–3 by a divider, since it's a materially different trust boundary (public/unauthenticated) than inviting a coach or parent. **Two independent link types**, each with its own generate/copy/revoke controls, stacked in the same region: the `FAN` link (`/watch/:token`, read-only live view — see §7.14) and the `STAT_TRACKER` link (`/track/:token`, write-capable helper stat entry — see §7.15). Each link type shows a label, a status badge once active (green "Read-only" on the Fan link; amber "Write access" alongside the Stat Tracker link's "(write access)" label — that wording is never softened), and an "Active"/"Not generated yet" status line that stays visible even when detail controls are collapsed (see below). When active, the detail controls are the link URL plus "Copy Link", "Replace", and "Revoke" buttons; when inactive, the one detail control is the "Generate {Fan|Stat Tracker} Link" button, which is never collapsible — a never-generated link's call-to-action always stays visible. Both link types can be active simultaneously with no interaction between them.
  - **Detail-control collapse — gated, `version === 'new'` only (Interface Mode toggle, the persisted per-coach toggle described in §7.10):** each link type has its OWN independent "Show {Fan|Stat Tracker} link details"/"Hide {Fan|Stat Tracker} link details" toggle (`aria-expanded`, controlled-component pattern matching `QuickStartChecklist.tsx` — no native `<details>`), rendered only once that specific link is active (a never-generated link has no toggle at all — see above). Collapsing one link type's detail controls (URL, Copy/Replace/Revoke) never affects the other link type's toggle state, visibility, or call-to-action — the goal is that tidying away a link a coach just finished setting up can never hide the other link type's existence or still-unused Generate CTA. Each toggle defaults to expanded once that link is active, and persists the coach's manual choice independently across `refreshShareLinks()` re-fetches (not recomputed back to the default once manually toggled). In `version === 'classic'`, there is no toggle for either link type — detail controls are always expanded, as before this change.
- **Confirmation:** "Remove", "Cancel", "Replace" (region 4, for either link type, when an active link of that type exists), and "Revoke" (region 4, for either link type) all route through the standard Confirmation Modal (§5.6) before the underlying call.
  - Remove: title "Revoke Access", message "Are you sure you want to revoke access for this coach?", `variant: 'danger'` — then calls `revokeCoachAccess` (Lambda-backed custom mutation as of issue #162; see `docs/SHARING-PERMISSIONS.md`).
  - Cancel: `variant: 'warning'` — then deletes the invitation directly (`client.models.TeamInvitation.delete`).
  - Share Link Replace (either type): title "Replace this link?", message "This replaces the current link — anyone still using it will lose access.", `variant: 'warning'` — then calls `generateShareLink` with the corresponding `type`.
  - Share Link Revoke (either type): title "Revoke this link?", message "Anyone using it will immediately lose access.", `variant: 'danger'` — then calls `revokeShareLink`. An explicit Revoke tap is at least as disruptive as Remove/Cancel above (it immediately cuts off anyone actively viewing/polling), so it gets the same confirmation treatment even though the original draft of this feature only covered Generate — more urgent for the `STAT_TRACKER` link specifically, since it's the write-capable one.
- **Message display:** a single success/error line rendered under the invite form (not per-item) — the same line is reused for invite-send, revoke, and cancel outcomes. Plain `<div>`, not an `aria-live` region (pre-existing, no fix proposed here).
- **Revoke rejection messages surfaced verbatim through that same message line** (`InvitationManagement.tsx` passes `error.message` straight through unchanged):
  - "Cannot revoke the team's last coach. Invite another coach first." — a team can never be revoked down to zero coaches.
  - "Cannot revoke coach access for an archived team. Restore the team first." — if attempted against an archived team.
  - "Access denied: caller is not a coach on this team" — the concurrent-revoke rejection; rare in practice (the caller normally already passed the team-active/team-membership check before this can fire), but still a real rejection path reachable through this same message line.
- **Sharing tab's active-teams-only rule is backend-enforced, not just client-side:** the team picker filters to active teams client-side, and `revokeCoachAccess`'s handler additionally rejects any call against an archived team server-side (`requireActive: true`) — see `docs/SHARING-PERMISSIONS.md`, "Security Model."

---

### 7.10 Profile

**Route:** `/profile`
**File:** `src/components/UserProfile.tsx`

#### Layout
- App header visible
- Content area with vertical stack

#### Sections

##### Profile Form
Coach profile for pre-game note attribution. Names visible only to coaches on the same team.

**Form fields (Phone: single column; Tablet: two-column):**

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| First Name | text | No | Auto-capitalize on input; trim on blur; max 50 chars; normalized to null if blank after trim |
| Last Name | text | No | Auto-capitalize on input; trim on blur; max 50 chars; normalized to null if blank after trim |
| Share last name with team coaches | toggle / checkbox | Yes | Default: on (true); when off, only first name shown in pre-game notes |

**Phone layout (< 768px):**
- Full-width single column
- Each field stacked vertically
- Input width: 100% with 16px padding
- Toggle sits below last name field
- Button row: Save Profile button (full-width primary) + Cancel button (full-width secondary, stacked below Save)
- Cancel button prompts "Discard changes?" confirmation if form is dirty (any field differs from saved state); confirm clears unsaved edits and returns to profile view

**Tablet layout (≥ 768px):**
- Two-column grid for first name + last name (side-by-side)
- Privacy toggle below, full-width
- Button row: Save (primary) + Cancel (secondary), side-by-side
- Form max-width: 500px, centered or left-aligned

**Input styling:**
- Border: `1px solid --border-color`
- Focus: border `--primary-green`, box-shadow `0 0 0 3px rgba(26, 71, 42, 0.1)`
- Font: inherit from body
- Touch target minimum: `44 × 44px` (including labels)
- Labels: `--text-primary`, `0.9em`, bold, `margin-bottom: 0.5em`

**Toggle styling (for privacy checkbox):**
- Style as checkbox with custom styling or toggle switch
- Touch target minimum: `44 × 44px`
- Checked state: `--primary-green` background or checkmark
- Label text: Share my last name with coaches (gray hint below if space available on phone)

**Normalization feedback:**
- When user leaves first/last name field: non-visible trim operation occurs
- If all whitespace was entered: field clears silently (normalized to null)
- No inline validation error (graceful normalization)
- Optional: subtle caption Names are trimmed on save

**Validation rules:**
- Save button is **disabled** when normalized `firstName` (after trim + blank-to-null) is empty or null
- Show inline caption below First Name field: "First name required" (`--text-secondary`, `0.85em`)
- Caption is cleared as soon as first name has non-whitespace text
- Last name and privacy toggle have no validation; both optional

**States and responses:**

| State | Display |
|-------|----------|
| **Idle/loaded** | Form fields prepopulated with current profile data (if exists); Save button enabled if firstName is non-blank, otherwise disabled |
| **Editing** | Fields accept input; Save button enabled/disabled based on firstName; no change persisted until Submit |
| **Loading (on Save)** | Save button disabled, shows spinner or Saving... text |
| **Success** | Toast notification Profile updated (success green, 2.5s) OR inline success message below form; focus remains on form |
| **Error** | Toast or inline error: Could not save profile. Please try again. (red, 4s); Save button re-enabled |
| **Conflict (concurrent edit)** | **Persistent inline alert** (not auto-dismiss) positioned above form: Your profile was updated elsewhere. + **Retry** button + **Discard** button. Editing remains enabled while conflict is shown. After successful Retry, alert clears and focus returns to First Name input. Discard button clears the conflict alert without refetching. |

**Accessibility:**
- Each input has associated `<label>` with `for` attribute
- Toggle has `aria-label` or associated label
- Submit button keyboard accessible (Enter to submit)
- Form has `role="form"` or standard `<form>` element
- Focus management: focus returns to Save button after successful submission
- Error/success messages announced via `aria-live="polite"`

##### Appearance (Theme toggle)
A pre-existing three-way `role="group"` toggle (Light / Dark / System), `useTheme()`, each option a
button with `aria-pressed` reflecting the active mode. Persisted per device; controls `--primary-green`/
`--card-background`/etc. CSS custom property values app-wide (`src/index.css`).

##### Interface Mode
A two-way `role="group"` toggle (Classic / New), `useUIVersion()`, same controlled-button/`aria-pressed`
pattern as the Theme toggle above. Persisted per coach. Switches several screens (Halftime, Sharing,
Game Planner, Setup/Manage, Live Game) between the original "classic" layout and the Phase 1/2 "new"
layout — reordered/collapsed controls, the `HalftimeLineupSummary` anomaly strip (§7.4/§7.5), the
per-link-type Share Links detail-control collapse (§7.9), the Onboarding Nudge banner (§7.12), and
(Phase 2 PR A) the in-game chrome collapse + pinned stat bar (§7.4/§7.5) and CommandBand's rotation
avatar chips (§7.4) all gate on this toggle's value.

##### Account & App Info
- Email address (read-only, gray label + value)
- Sign Out button (secondary style, `--text-secondary` text)
- App version (caption text, bottom of page)

#### Bug Report Access
Bug reporting is accessed via the global Help FAB (§9) visible on all authenticated screens.

#### Empty States
| Condition | Display |
|-----------|---------|
| First time (no profile) | Form fields empty; Save button prompts user to enter at least a first name for team attribution |
| Profile already exists | Form prepopulated with current values |

---

### 7.11 Pre-Game Notes & Attribution

**Component:** `src/components/GameManagement/PreGameNotesPanel.tsx`
**Used in:** Game Management — In Progress state, Notes tab

#### Attribution Display Rules and Rendering Matrix

Each pre-game note shows an author attribution label in the note footer. The label is determined by the note's `authorId` and current team coach profiles:

| Author Scenario | Attribution Label | Font & Styling | Context |
|-----------------|-------------------|-----------------|------------|
| `authorId === null` | `Unknown Author` | 0.9em, `--text-secondary` italic | Legacy notes with missing author |
| `authorId === currentUserId` | `You` | 0.9em, `--primary-green` bold | Current coach's own notes—**render only label text, no Coach N suffix** |
| Author in team coaches but no profile | `Coach` | 0.9em, `--text-secondary` normal | Profile not yet created |
| Author in team coaches with profile (privacy on) | `FirstName LastInitial.` | 0.9em, `--text-primary` normal | Example: Alice M. |
| Author in team coaches with profile (privacy off) | `FirstName` | 0.9em, `--text-primary` normal | Example: Alice |
| Author formerly on team (removed from Team.coaches) | `Former Coach` | 0.9em, `--text-secondary` italic | Historical note, author no longer on team; same styling as Coach fallback |
| Duplicate display names within team | `DisplayName (Coach 1)`, `DisplayName (Coach 2)`, etc. | base label in 0.9em `--text-primary` normal; ordinal suffix `(Coach N)` in `--text-secondary` normal | Deterministic ordinal suffix to disambiguate; ordinal suffix is not applied to You label |

**Placement and formatting:**
- Attribution label sits as a footer caption line below note text and above action buttons
- Format: `Created by: [label]`
- Line spacing: `0.5em` margin-top from note text, `0.5em` margin-bottom from action row
- No raw Cognito IDs exposed in UI

#### Duplicate Disambiguation Algorithm

When multiple coaches have the same normalized first name (and same last initial if privacy allows), the UI appends a team-scoped ordinal:

1. Group coaches by base display name (after privacy filtering)
2. For each collision group, sort by coach ID lexicographically
3. Assign 1-based ordinal within group
4. Render as: `DisplayName (Coach 1)`, `DisplayName (Coach 2)`, etc.

Example: Two coaches both named Alex on same team rendered as Alex (Coach 1) and Alex (Coach 2) (deterministic, stable across sessions).

#### Attribution Data Flow and Refresh Behavior

1. When Notes tab is active, `GameManagement.tsx` fetches team coach profiles via `useTeamCoachProfiles` hook (60-second freshness target)
2. Pass profile map to `PreGameNotesPanel` component
3. Component resolves each note's `authorId` to display-ready label using attribution matrix above
4. **Refresh runs silently every 60 seconds with no staleness badge or indicator displayed to user**
5. No manual refresh button; data auto-updates in background if profile changes are detected
6. Immediate refetch triggers: team change, notes tab focus entry, window focus regain

---

### 7.12 Onboarding

**Components:** `src/components/Onboarding/QuickStartChecklist.tsx`, `src/components/Onboarding/WelcomeModal.tsx`, `src/components/Onboarding/OnboardingNudge.tsx`, `src/utils/onboardingSignals.ts` (shared completion derivation), `src/contexts/OnboardingContext.tsx` (shared `signals` baseline)
**Shown on:** Home tab for first-time coaches (checklist); Manage and Profile tabs (nudge, Interface Mode `'new'` only)

#### Quick Start Checklist

**Purpose:** Guide new coaches through a seven-signal setup model required to run a live game. The 7 raw completion signals are always computed by the shared `computeOnboardingSignals()` function and are the only persisted/canonical shape (see Persistence below) — gated by Interface Mode (`useUIVersion()`), the **display** of those 7 signals differs between `'classic'` and `'new'`:

- **`'classic'`** (unchanged): always shows the full 7-step list, in the table below.
- **`'new'`**: steps 1 ("Create your team") and 4 ("Set your formation") — both of which route to the same `/manage?section=teams` destination — are merged into a single 6-row *display* item ("Create your team & set formation", complete only once both underlying signals are true). The 6-row list defaults to showing only the next incomplete row, with a "See all steps" control to expand the full merged list. This merge and the default-collapsed-to-next-step behavior are display-only — the 7 raw signals, `completedCount`/progress text (still "X of 7"), and the persisted snapshot are unaffected.

**Display:**
- Sticky card-style checklist on Home tab, above game list (if not dismissed)
- Can be collapsed to a small resume banner; expands on tap
- Auto-dismisses when all steps complete (shows completion state for 4 seconds)

**Steps (in order; raw signals, both toggle states):**

| # | Title | Completion Signal | Direction Text | Screen |
|---|-------|-------------------|-----------------|--------|
| 1 | Create your team | Team created | Go to Manage ⚙️ → Teams | /manage (Teams section) |
| 2 | Complete your profile | First name filled (non-null after trim) | Go to Profile 👤 | /profile (Profile form) |
| 3 | Add players to your roster | >= 1 player added to team | Go to Manage ⚙️ → Players | /manage (Players section) |
| 4 | Set your formation | Formation assigned to team | Go to Manage ⚙️ → Teams and assign a formation | /manage (Teams section) |
| 5 | Schedule a game | >= 1 game created | Tap + Schedule New Game above | /home (inline create form) |
| 6 | Plan your rotations | >= 1 game plan created | Tap 📋 Plan Game on your game card | /game/:id/plan |
| 7 | Manage a live game | >= 1 game with status `in-progress` or `completed` | On game day, tap Start Game | /game/:id |

**Screen column, `'new'` addendum:** the "Screen" column above describes `'classic'`'s `Management.tsx` sections. Under `'new'`, step 1 ("Create your team") and step 4 ("Set your formation") land on `/manage` (`TeamList`, the My Team hub's index route — formation assignment then happens by tapping into the team's own `TeamPage`); step 3 ("Add players to your roster") lands on `/manage/players` (`AllPlayersView`), per M3's resolved redirect — not a team-specific roster-focus deep link, since player creation itself (not just roster assignment) is what this step's destination needs to support.

**Layout:**
- Card background: `--card-background` with `1px solid --border-color`
- Title: h2, `--primary-green`
- Progress bar: width = `(completed / 7) * 100%`, `--accent-green` background (unchanged in both toggle states — tracks the 7 raw signals, not the `'new'`-mode 6-row display list)
- Each step: checkbox (checked/unchecked) + step title + direction text
- Font: step number in circle (optional), title bold, direction gray caption
- Actions: Expand/Collapse button (if collapsed) + Dismiss button (X icon); `'new'` mode adds a "See all steps" expand control (see above)

**Persistence and visibility:**
- Checklist dismissal flag uses active key `quickStartChecklistDismissed` with compatibility key `onboarding:dismissed`
- Snapshot key `onboarding:lastCompletedSteps` stores a boolean[7] completion snapshot captured at dismiss time — always 7-wide, in **both** toggle states; the `'new'`-mode 6-row merge is never persisted
- Checklist is **auto-hidden (dismissed) when all 7 steps are complete**; shows completion state for 4 seconds then auto-dismisses
- After auto-dismiss, checklist remains hidden on subsequent visits unless a valid snapshot regression is detected
- **Reopen conditions (snapshot-only):** Reopen only when dismissed is true, profile state is resolved, checklist source data is synced, snapshot is valid, and at least one previously true step regresses to false
- No fallback reopen path exists when the snapshot is missing or invalid
- Missing, malformed, or invalid snapshots (wrong length or non-boolean entries) do not reopen the checklist
- `onboarding:lastCompletedSteps` is removed only when a valid regression reopen occurs
- Checklist state persists across sign-out/sign-in

**States:**
- **Not started** — all steps unchecked; checklist visible
- **In progress** — mix of checked and unchecked; checklist visible
- **Complete** — all 7 steps checked; shows brief "All set!" message, auto-dismisses after 4 seconds, then hides until valid regression reopen conditions are met

#### Onboarding Nudge (Interface Mode `'new'` only)

**Purpose:** Since `Home` (and its checklist) unmounts once the coach navigates away, `OnboardingNudge` surfaces a small "Next: {title} →" banner directly on the Manage and Profile screens, so a step completed there (without a round-trip through Home) is immediately reflected.

**Mechanism:**
- `Home.tsx` computes the 7 raw signals via `computeOnboardingSignals()` and writes them into `OnboardingContext.signals` as the baseline (equality-guarded setter — no render loop).
- `Management.tsx` locally computes signals 1/3/4 (team, roster, formation — the data it already fetches) and `UserProfile.tsx` locally computes signal 2 (profile complete), each merging their subset onto whatever baseline is already in context via `patchSignals()`, leaving every other index untouched.
- `OnboardingNudge` reads `signals` from context and renders "Next: {title} →" for the first incomplete signal, deep-linking to its destination.

**Rendering conditions — all must hold:**
- Interface Mode is `'new'` (classic never shows this banner, matching the unchanged 7-step classic checklist)
- A `signals` baseline already exists in context — a cold load directly on `/manage` or `/profile` with no prior `Home` visit this session renders **nothing** (never guesses at unknown signals)
- Onboarding isn't fully complete
- Not dismissed

**Dismiss state:** `Management.tsx` lets `OnboardingNudge` manage its own local dismiss state (the
component is never remounted by anything else on that screen). `UserProfile.tsx` hoists the dismiss
flag into a `useState` in `UserProfile` itself and passes it down as a controlled `dismissed`/`onDismiss`
pair, so a profile save (which swaps which alert banner renders below) can't remount a fresh,
un-dismissed `OnboardingNudge` instance and silently undo the coach's dismissal.

**Mount points (same component/style on every screen):**
- `Management.tsx` (`'classic'` only): directly below the tab nav, above whichever section panel is active — visible regardless of which of the 5 tabs the coach is on
- `MyTeamHub.tsx` (`'new'` only, the My Team hub's `/manage` layout — see "My Team Hub" below): directly below its header, above the `<Outlet>` rendering `TeamList`/`TeamPage`/`AllPlayersView`/`FormationsLibrary` — visible regardless of which child route is active, mirroring `Management.tsx`'s classic placement. Dismiss state is local to `MyTeamHub` itself (per M4), the same pattern as `Management.tsx`'s own local dismiss state.
- `UserProfile.tsx`: a single mount, directly below the `👤 User Profile` heading and above the
  `.profile-section` wrapper — always in the same structural position regardless of whether a
  `profile-conflict`/`profileMessage` alert banner is also showing (both render inside
  `.profile-section`, below the nudge), so the nudge never visually jumps between states

#### Welcome Modal

**Purpose:** First-time greeting modal on app load; introduces profile concept and privacy assurance.

**Display:**
- Modal overlay on home page load (only shown once per browser profile; dismissed state persisted in localStorage)
- Centered card with white background
- z-index: `1000` (standard modal)

**Content:**

```
[Optional icon: Handshake or Welcome emoji]  27px

Hey there, Coach! 👋

Welcome to TeamTrack. Before you dive in, take a moment to complete 
your profile on the Profile tab (👤). Your first name helps teammates 
identify your notes during games.

[Privacy callout box, light green background:]
  🔒 Your profile is shared only with coaches on your teams.
  You control what others see (first name only, or with last initial).

[Buttons:]
  Maybe later (ghost/link style — dismisses without navigating)
  Show me with a demo team (secondary button — calls createDemoTeam(userId), then
    dismisses the same way Get Started does; disabled while the create is in
    flight, AND disabled whenever userId hasn't resolved yet from the async
    getCurrentUser() call, so it can never fire with an empty userId)
  Get Started (primary button)
  [Optional: Learn more link (secondary)]
```

**Mobile layout (< 768px):**
- Modal takes 90vw width, max 320px
- Single column
- Buttons stacked vertically or side-by-side if space

**Tablet layout (≥ 768px):**
- Modal takes 400px width
- Same layout, buttons may be side-by-side

**Persistence and dismissal:**
- Shown on first app load; dismissed state is persisted in localStorage (active key `welcomeModalDismissed`, compatibility key `onboarding:welcomed`)
- **Welcome dismissal persists across sign-out and sign-in** (based on localStorage, not per-user backend state)
- New app install or cleared localStorage resets dismissal and shows modal again on next login

**Interactions:**
- Get Started button dismisses modal AND navigates to `/profile` tab
- Learn more link (future): opens help for profile completion
- Backdrop tap dismisses modal and returns to Home tab (no navigation)

**Accessibility:**
- Modal has `role="alertdialog"` or `role="dialog"`
- Focus trapped inside modal while open
- Escape key dismisses
- Heading uses `<h2>` or `<h1>` inside modal

---

### 7.13 Invitation Flow

**Route:** `/invite/:invitationId`
**Full-screen, outside AppLayout**

#### States
| State | Display |
|-------|---------|
| Loading | Spinner + "Loading invitation…" |
| Valid (logged out) | "You've been invited to join [Team Name]" + Sign In / Create Account CTA |
| Valid (logged in) | "Accept invitation to join [Team Name]?" + Accept / Decline buttons |
| No longer `PENDING` (accepted, or expired via revocation) | "Invitation not found" + "Go Back" button — **documented limitation, not a bug:** `get-user-invitations/handler.ts` scans only `status = 'PENDING'` rows for every caller, and `InvitationAcceptance.tsx`'s only load path is `getUserInvitations()` + `.find()` against that already-PENDING-filtered array. Once an invitation is `ACCEPTED`, `DECLINED`, or `EXPIRED` (including newly, as of issue #162, `EXPIRED` via `revokeCoachAccess`), `getUserInvitations` stops returning it entirely — the invite link renders this generic "not found" state, not a status-specific message. Fixing this would mean loosening the `get-user-invitations` PENDING-only filter, which is explicitly out of scope for issue #162. |
| Expired / invalid (`expiresAt` in the past, still `PENDING`) | "This invitation is no longer valid." — a genuinely different, still-reachable branch (`isExpired` check against a `PENDING` row that was actually returned) from the row above. |

---

### 7.14 Fan Mode (public, read-only)

**Route:** `/watch/:token`
**File:** `src/components/FanMode/FanGameView.tsx`
**Stylesheet:** `src/components/FanMode/FanMode.css` (not `App.css` — see §6/CLAUDE.md "narrow exception")

The app's first public/unauthenticated screen — no `AppLayout` chrome, no bottom nav, no Help FAB (§9.4), no Cognito session at all. Polls `getFanGameView` every 10–15s, paused via the Page Visibility API while the tab is hidden and immediately re-polled on resume (otherwise the clock would look frozen/broken rather than correctly paused). Runs the shared `src/utils/gameClock.ts` formula locally on a 1-second tick, seeded from each poll's payload, so the displayed clock advances smoothly between polls instead of jumping in 10–15s steps.

#### Layout (live state)
- Header: `<h1>{team} vs {opponent}</h1>` (page-level heading, so a first-time visitor with no onboarding lands on real heading hierarchy, not a bare scoreboard) + score (large, `aria-live="polite" aria-atomic="true"`, same accessibility contract as `CommandBand`'s score block) + running clock + half label. Half label reads "Halftime" (not "1st/2nd Half", and the half-length suffix is suppressed) when the game's `status` is `halftime`.
- On-field lineup grid: first name + last initial + position for each player currently on the field (no jersey numbers, no `playerId` — anonymized by design, see the Data Architecture section's guest-auth note)
- Recent events feed: last ~5 goals/substitutions, newest first
- If a poll after the first successful load fails (a real scenario on the mobile/stadium connections this page targets), the page keeps showing the last-known-good state rather than dropping to "Invalid link" — a small "Having trouble refreshing — showing the last update." note appears on the Live and Finished states in that case.
- `document.title` updates per state — team name alone for the empty/next-game states, `"{score} · {team} - TeamTrack"` while live, `"Final: {score} · {team} - TeamTrack"` when finished — so a bookmarked/shared tab is identifiable in a browser tab list instead of showing the generic app title for the whole game.

#### Named states
Matching the backend's 4-branch game-selection algorithm (`amplify/functions/shared/shareLinkAccess.ts`) plus the rate-limit rejection:

| State | Trigger | Copy |
|-------|---------|------|
| Invalid link | Token missing, garbage, never existed, revoked, or wrong `type` — one generic state, not split into "revoked" vs. "not found" (a fan can't act differently on the distinction) | "This link isn't valid" |
| Rate limited | Either rate-limit dimension rejected the request | "You're checking a bit too often — try again in a moment" |
| Next game | Nearest game is in the future (no live/recent game) | Team name + opponent + scheduled date/time |
| Finished (with date) | Most recent game is within the 12-hour recency window, not live | "Final ({date})" + score — dated so a stale/bye-week view isn't mistaken for today's game |
| No games yet | Team has never had a game | "No games yet — check back once your coach schedules one" |
| No game right now | Games exist, but none live/recent/upcoming (e.g. a bye week) | "No game right now — check back closer to the next one" |
| Live (default/main view) | A game is `in-progress`/`halftime` | Full scoreboard + lineup + events layout described above |

#### Accessibility
- Every state (including Live) renders exactly one page-level `<h1>` before any `<h2>`s — correct 1→2 heading hierarchy on a page with no other navigation landmarks to orient a screen-reader user
- Score block: `aria-live="polite" aria-atomic="true"` (announces score changes without re-reading the whole page)
- On-field lineup grid: `<ul>`/`<li>` list structure with an `aria-label="On-field lineup"` landmark on the containing section
- Recent events feed: `aria-label="Recent events"` landmark; each entry is plain text, not a live region (avoids over-announcing on every poll)

#### Responsive behavior
- Phone (< 768px): full-width single column, matching the app's baseline mobile-first layout
- Tablet+ (≥ 768px): content max-width `640px`, centered

---

### 7.15 Sideline Stat Tracker (public, write)

**Route:** `/track/:token`
**File:** `src/components/FanMode/StatTrackerView.tsx`
**Stylesheet:** `src/components/FanMode/FanMode.css` (extends the same stylesheet §7.14 established — not a new one, not `App.css`, for the same code-splitting reason)

The app's first public/unauthenticated **write** screen — same no-`AppLayout`/no-bottom-nav/no-Help-FAB/no-Cognito-session posture as §7.14, but for a non-coach helper (parent/assistant) tapping Goals/Shots/Saves from the sideline rather than a fan watching passively. Polls `getStatTrackerView` on the same base 10–15s/visibility-paused/resume-repoll cadence as Fan Mode, with two additions: a second, faster (5s) interval runs alongside the base one specifically while `state === 'LIVE'` but the tap UI is locked (halftime), and a `window` `'focus'` listener re-polls immediately alongside the existing `document` `'visibilitychange'` one (some mobile/PWA contexts fire one more reliably than the other on app resume). Mounts the same `useWakeLock` hook `GameManagement` uses (`src/hooks/useWakeLock.ts`), active while `state === 'LIVE'` (in-progress or halftime), to prevent the helper's screen from sleeping mid-game; no-ops silently on browsers without Wake Lock API support. Writes via `submitStatEvent`, which — unlike every other write in this app — goes through a real AppSync mutation from inside the Lambda specifically so the coach's own live `GameManagement.tsx` screen reflects a helper's tap in real time (see CLAUDE.md's guest-auth exception paragraph).

#### Layout (live, in-progress state)
- Header: `<h1>{team} vs {opponent}</h1>` (page-level heading, matching §7.14's fix), a stale-data banner when a poll fails without discarding the last-known-good view, and — reusing the same markup/classes as §7.14's scoreboard row — the current score and a running game clock (`elapsedSeconds`/`lastStartTime`/`halfLengthMinutes`, same `computeCurrentGameSeconds` formula, ticking locally once a second) with the current half label.
- **On the Field** (`<h2>`, only rendered while the tap UI is unlocked, i.e. in-progress): a visual soccer-pitch layout of the active roster's on-field players (`src/components/FanMode/TrackerFieldLineup.tsx`), reusing the coach view's `SoccerPitchSurface` component and lane-based layout function (`buildLineupShapeNodes`/`lineupShapeDeterminism.ts`) for layout *mechanics* only — not its content mapping. Each on-field player renders as a node with the jersey number as the dominant/largest element (a circular "puck", e.g. "#8"; falls back to the position abbreviation, then "?", when no number is known), the player's short name (first name + last initial) secondary, and the position abbreviation as a small tertiary label. A position occupied by two players at once (a brief substitution-race state) renders a compact multi-occupant variant showing every occupant, number-forward — none are dropped. Both jersey number and position are derived from each player's open `PlayTimeRecord` → `FormationPosition` lookup — same `FormationPosition`-not-`FieldPosition` source as `activeGoalkeeperId` below. Empty ("No lineup data yet.") rather than hidden when in-progress but no open records resolve.
- **Bench** (`<h2>`, a sibling section to "On the Field", not nested under it — rendered whenever there are bench players, under the same tap-UI-unlocked gate): a lightweight list of off-field players, each shown as `#{jersey number or "?"} {first name} {last name}`, reusing the same list styling as the pre-existing on-field list markup.
- Tap grid: **two** large targets — "Log Shot – Us" / "Log Shot – {opponent}" — **56×56px minimum with 12px gaps** (reusing `.tracker-tap-target`, already sized this way), deliberately larger than the app's generic 44×44px floor (§4), since this screen's mis-tap cost (no self-serve undo, one-handed, standing) is higher than the app's baseline; precedent: §9.5's bottom-sheet row sizing. `forUs` is chosen by which grid button is tapped, not by a step inside the sheet — unlike the pre-Unified-Shot-Outcome-Tracking layout, there is no separate "Us / Opponent" question once the sheet is open.
- Tapping a target opens a bottom sheet, driven by a shared per-tap flow, structurally identical to the coach-side `ShotOutcomeEntry.tsx` flow described in §13.2 below (same outcome set, same click-minimizing principle: submit the moment nothing further can usefully be entered), reached via a different entry surface:
  1. **"Us" path** → an optional shooter picker ("Who took the shot?", explicit **"Skip / unknown player"** affordance — `playerId` is optional in the mutation) → an outcome step (**Goal / Saved / Blocked / Wide**) → for **Goal**, a second player-picker step for an optional assist, which submits directly on tap ("No assist" submits with none selected) → route per the Q1 split below. Every player picker (shooter, assist, and the keeper picker below alike) lists on-field players first, then bench players, under **"On the field"**/**"Bench"** group labels shown only when both groups are non-empty (an all-bench roster, e.g. the game isn't in-progress, gets no labels). Each player button is labeled `#{jersey number or "?"} {first name} {last name}` — the same number→name matching a helper does on the "On the Field" pitch view carries through to the screen where the tap that matters actually happens.
  2. **"{Opponent}" path** → the outcome step directly (no shooter step — no opposing roster to attribute a shot to) → for **Saved**, a keeper-attribution step that submits directly on tap (see the Save Auto-Goalkeeper Attribution carve-out below) → route per the Q1 split below.
  3. **Q1 split (routing after an outcome is picked):** every outcome submits as soon as there is nothing further to enter — **Blocked**/**Wide** submit immediately on tap (fast, low-stakes, and correctable afterward via the coach's edit UI, §13.7's M1 gate); **"{Opponent}"+Goal** (no scorer/assist attribution exists) and **"Us"+Saved** (no keeper attribution possible on our own side) also submit immediately on tap. **"Us"+Goal** submits from the assist step once an assist is picked or skipped; **"{Opponent}"+Saved** with no auto-resolvable keeper (see item 4) submits from the keeper-picker step once a keeper is picked or skipped. There is no separate confirm screen anywhere in this flow — the last picker tap on each path doubles as the submit.
  4. **Save Auto-Goalkeeper Attribution ("{Opponent}"+Saved only** — a shot against us that our keeper stopped): when `StatTrackerViewResult.activeGoalkeeperId` names a player present in `roster`, tapping **Saved** submits immediately with that keeper id, read at tap time (a later poll cannot change who is credited), and skips the keeper picker entirely. The success banner names the keeper ("Save logged for {name}!") and the coach can correct a wrong attribution from the Saves list's Edit action. When `activeGoalkeeperId` is absent, ambiguous, or names a player not in `roster`, this path goes to the full player picker, which submits on tap as described in item 3. **"Us"+Saved never attributes a keeper** — there is no opposing roster to pick from — and submits straight from the outcome step.
- **Instant-feedback + duplicate-tap guard**: on the step whose tap submits (whichever picker or outcome button that is for the given path), that control disables immediately (borrowing `LineupPanel.tsx`'s `pendingRemovalIds` pattern, PR #172) so a second tap while a submission is in flight is a no-op, not a second write. On success, the sheet closes and a "✅ {Outcome} logged!" banner appears (`role="status" aria-live="polite"`), auto-dismissing after ~2.5s. On a genuine failure (rate-limited, the game ended mid-tap, a mid-session link revocation, a dropped connection), the sheet stays open with a visible inline error (`role="alert"`) and the control re-enables for a retry — mirroring `LineupPanel.tsx`'s actual restore-on-failure behavior, not just its optimistic half. The "logged!" banner is never shown before a confirmed `ok: true` response, so a genuine failure can never present as a false-positive success. A **`PARTIAL_WRITE`** result (the `Shot` succeeded but the linked `Goal`/`Save` did not) gets its own retry-steering copy rather than the generic failure message, and — critically — the sheet stays open at the same step with the **same `clientEventId`**, so tapping the same control again resumes the write server-side instead of starting a fresh, unrelated submission (see CLAUDE.md's dedup state-machine description).
- **Explicit "game not in progress" gate**: the tap grid only renders when the server-supplied `state` is `LIVE` **and** `status === 'in-progress'` — `LIVE` alone also covers halftime (see `selectGameForFan`'s branch definition), during which `submitStatEvent` would reject every write with `GAME_NOT_LIVE`. During halftime, the page shows "Stat entry is paused — it unlocks again when the game resumes." plus a manual **"Refresh now"** button (disabled, reading "Refreshing…", while a fetch is in flight) instead of a tap grid a helper could tap into a guaranteed rejection — the faster 5s poll described above already re-checks on its own, but the button gives a helper an immediate way to force a resync rather than wait it out.
- **Mid-session revocation**: if the coach regenerates/revokes the `STAT_TRACKER` link while a helper's page is open, the next poll surfaces the `INVALID_LINK` state and closes any tap flow the helper had open mid-tap, rather than leaving it stalled against a link that no longer works. A `RATE_LIMITED` poll response is treated differently: it's this page's own polling/refresh cadence tripping a per-minute ceiling, not a real state change, so it does NOT replace an already-good live view — the page keeps showing the last-known-good state plus a small inline banner ("Refreshing is temporarily limited — showing the last update.") until a later poll recovers. `RATE_LIMITED` still renders as its own full-page state on first load, when there's no prior good view to fall back to.
- No delete/undo on this page for the helper — mistakes are corrected by the coach afterward via the `ShotSaveTracker`/`GoalTracker` edit UI (list/edit/delete only on the coach side — see §13.2/§13.7), which marks a helper-submitted row with a "Logged via helper" badge (§13.7). A Blocked/Wide outcome's edit control is only ever the outcome itself (§13.2's M1 gate); a Goal/Saved outcome has no outcome-edit control at all and is corrected by delete-and-relog.

#### Upcoming games

`StatTrackerViewResult.upcomingGames` (the team's next few scheduled games, soonest first, capped at 5) is computed independently of which branch `selectGameForFan` picks, so it can be non-empty on **Live**, **Next game**, *and* **Finished** — Finished is chosen by the recency window before the future-game filter is even consulted, so a Finished game can coexist with a later same-day or later-week game already on the schedule (see `selectUpcomingGames`'s doc comment in `shareLinkAccess.ts`). The **Finished** and **Next game** states render it when non-empty (Finished: under a "Next up:" label, alongside its own "This game has ended" copy; Next game: in place of the old single-opponent line, since `upcomingGames` is always non-empty in that branch). **No games yet** and **No game right now** never render it — both states are only reached when zero future-dated games exist, so there is structurally nothing to show.

#### Named states

| State | Trigger | Copy |
|-------|---------|------|
| Invalid link | Token missing, garbage, never existed, revoked, wrong `type`, or revoked mid-session | "This link isn't valid" |
| Rate limited (first load) | Either write-dimension rate-limit ceiling rejected the request, with no prior good view to fall back to | "You're tapping a bit too fast — try again in a moment" |
| Next game | Nearest game is in the future | Team name + "Stat entry unlocks once the game starts." + the upcoming-games list |
| Finished | Most recent game is within the recency window, not live | "This game has ended — stat entry is closed." + "Next up:" and the upcoming-games list, when non-empty |
| No games yet | Team has never had a game | "No games yet — check back once your coach schedules one." |
| No game right now | Games exist, but none live/recent/upcoming | "No game right now — check back closer to the next one." |
| Live, in-progress (default/main view) | A game is `in-progress` | Full scoreboard/lineup/tap-grid layout described above |
| Live, not in-progress (halftime) | A game is `halftime` (covered by the `LIVE` branch, but not writable) | "Stat entry is paused — it unlocks again when the game resumes." + "Refresh now" — tap grid and on-field lineup hidden |

#### Accessibility
- Every state renders exactly one page-level `<h1>` before any `<h2>`s, matching §7.14 — the live in-progress state's "On the Field" `<h2>` follows the `<h1>` header, same ordering, with "Bench" as a further `<h2>` sibling
- Each on-field pitch node is non-interactive (no tap handler, no quick-replace/clear-slot logic — purely read-only) and exposes its content as one associated unit via `role="group"` with a summarizing `aria-label` (e.g. `"#8 Asher M, Goalkeeper"` for a single occupant, or `"Goalkeeper: #8 Asher M, #14 Jordan T"` for a multi-occupant node) — its individual visual sub-elements (jersey number, name, position) are `aria-hidden="true"`, since the group label already carries the full meaning (same pattern the coach-side `LineupShapeView` uses for its own node labels)
- Tap-flow sheet: `role="dialog" aria-modal="true"`, labeled by its own heading
- Success confirmation: `role="status" aria-live="polite" aria-atomic="true"`
- Submit failure: `role="alert"`, so a screen-reader user is interrupted for a genuine failure the same way a sighted user's visible inline error would be

#### Responsive behavior
Same base layout as §7.14: phone (< 768px) full-width single column; tablet+ (≥ 768px) content max-width `640px`, centered. The tap grid wraps (`flex-wrap: wrap`) rather than overflowing at narrow widths, and the bottom sheet stays full-width up to the same `640px` cap. The scoreboard/clock row, Bench section, and upcoming-games list are plain stacked content within that same single column, with no breakpoint behavior of their own. The "On the Field" pitch view is the one exception: it's sized by its own container width (via `SoccerPitchSurface`'s native aspect-ratio support, not a viewport-height cap — unlike `LineupShapeView`'s bounded-in-tab sizing, this is a plain scrolling page), gets a modest size bump at the existing `≥768px` breakpoint (larger pitch/jersey-puck/name text), and hides each node's position-abbreviation label below `480px` (jersey number + name is the point of the feature; the position label is the least essential of the three lines and is dropped first at the narrowest widths).

---

## 8. Modal & Overlay Patterns

All modals share:
- Backdrop: `rgba(0,0,0,0.5)`, z-index `1000`
- Modal card: white, `border-radius: 12px`, centered (or slide-up on phone)
- Dismiss: tap backdrop or explicit close button
- No scroll lock required (modals are small; page behind doesn't scroll)

This section covers centered-card and bottom-sheet overlays. `ProfileSlideOver` (Interface Mode `'new'` only) is a third overlay shape — an edge-anchored side panel, reached via the route-driven "background location" pattern rather than local state — see §6 "Bottom Navigation > 'new'" for its full description. `TeamOverflowMenu` (the My Team hub's per-team `⋯` menu, `'new'` only — see "My Team Hub" below) reuses `ProfileSlideOver`'s overlay contract (focus-trap, Escape, return-focus-to-trigger) rather than introducing a fourth overlay shape.

### Live Note Modal (Shared Controller)
- One always-mounted shared live-note modal controller is owned by `GameManagement`.
- Entry paths: Notes tab note actions, in-progress CommandBand `Add note`, and halftime action-row `Add note`.
- All entry paths use one canonical editor and one canonical save path through `useOfflineMutations` secure note mutations.

#### Voice Behavior (iPhone Safari/Chrome focus)
- Dictation support target: iPhone Safari and iPhone Chrome.
- Explicit save only: no speech lifecycle event may persist notes.
- Low-confidence advisory appears when average final confidence is below `70%`.
- Silence auto-stop timeout is `10 seconds`.
- End cue includes visual confirmation plus short vibration when `navigator.vibrate` is available.

#### Keyboard + Accessibility Contract
- On open, initial focus lands on the modal title (h2) for screen reader context announcement; subsequent Tab reaches note type and dictation controls. Software keyboard may open on touch devices.
- `Stop` (while listening) and `Save` remain visible and tappable with keyboard open; modal body scrolls while footer actions stay sticky.
- Focus returns to the opening control when modal closes.
- Dictation controls provide stable accessible names: `Start English dictation` and `Stop dictation`.
- Message routing uses polite live updates for status and assertive announcements for blocking/error recovery guidance.

### Add Player to Roster Modal
**File:** `src/components/Management.tsx` — ungated, ships for everyone (pure relocation of the pre-existing inline form, no data/behavior change).
- Standard `.modal-overlay`/`.modal-content` pair, `role="dialog"`/`aria-modal="true"`/`aria-labelledby`.
- Full Tab/Shift+Tab focus trap (matching the halftime injury modal's implementation).
- Escape and backdrop both dismiss via the same handler as Cancel.
- Initial focus lands on the modal heading; focus returns to the "+ Add Player to Roster" trigger on any dismiss path (Escape, backdrop, Cancel, or successful Add).
- Add/Cancel buttons use a sticky footer (matching the Live Note Modal's `.note-modal__footer-actions` pattern) so they stay reachable on tall forms/small viewports (birth-year filter checkboxes, player select, number input, preferred-positions checkboxes).

### Rotation Widget
- Slide-up sheet on phone
- Shows next planned rotation: players in, players out, position changes
- Confirm / Skip buttons

### Substitution Panel
- Slide-up sheet triggered by tapping any field position
- Shows: current player in position + play time, bench players with play time
- Tap bench player → confirm substitution

### Confirm Modal
- Centered overlay card
- Title + message + `Confirm` (primary, sometimes danger red) + `Cancel` (secondary)

### Mark Unavailable Picker (Pre-Game Player Availability)
**File:** `src/components/PlayerAvailabilityGrid.tsx` — replaces the old always-rendered tap-to-cycle card grid with a summary banner ("All N players available" / "N of M available" / "0 of M available", `aria-live="polite"`) plus an exceptions list (name, `#number`, status pill, Undo button) for players already marked unavailable.
- One `.modal-overlay`/`.modal-content` instance (`role="dialog"`, `aria-modal="true"`) with internal step state (`'player' | 'status'`) — not two stacked modals, and not `ConfirmModal`/`useConfirm()` (which can't return a list selection).
- Step 1 ("player"), reached via the "+ Mark a player unavailable" trigger: lists only players currently `available` (existing exceptions already have their own "Undo" in the exceptions list). When no players are available, the trigger carries `aria-disabled={true}` + an explanatory `title` (matching the `TeamPage.tsx` disabled-with-reason convention) rather than native `disabled`, so it stays reachable and announces why.
- Step 2 ("status"): options are built from `STATUS_CYCLE` excluding `available`, with `injured` additionally excluded when the picked player is in the current starting lineup. Tapping an exception row's pill in the main view jumps straight to step 2, preselected to that player, producing a single write/analytics event rather than "Undo then re-mark."
- Escape and focus trap copy the existing pattern from `LineupShapeView.tsx` / the halftime injury modal in `GameManagement.tsx`. Initial focus lands on the step heading; focus returns to the control that opened the picker (the "+ Mark a player unavailable" trigger, or the tapped exception pill) on any close path.
- A per-player in-flight pending guard disables that player's Undo/pill/picker-option controls while their write is in flight, preventing double-tap races now that Undo is single-tap.

### Import Preview Modal (Calendar Feed Import)
- Slide-up sheet on phone (same `.modal-overlay`/`.modal-content` pair as Rotation Widget), centered card on larger screens
- Shown by both `Home.tsx` and `CalendarFeedSettings.tsx` — see §7.2 "Calendar Import Flow" for the interaction contract
- Content: plain-language counts of what a dry-run reconciliation found, plus warnings
- Known gap: like Rotation Widget, this pair has no `role="dialog"`/`aria-modal`, focus trap, or Escape-key dismissal — weaker than Confirm Modal. Matches existing precedent rather than being a regression introduced by this feature, but worth raising the bar on both together rather than perpetuating the gap in future modals built on this pattern.

---

## 9. Help & Bug Report FAB

A single, consistent affordance for bug reporting and (future) context-sensitive help, present on every authenticated screen.

### 9.1 Rationale

Previously, bug reporting was scattered across different screens with different placements (inline button in Game Planner header, card in Manage tab, link on Profile page). This created visual clutter, especially on mobile where the Game Planner header button competed with navigation. A floating action button (FAB) provides a uniform, unobtrusive entry point that:

- Never competes with page-specific navigation or sticky headers
- Is always accessible regardless of scroll position
- Provides a natural home for future help features
- Collects page-specific debug context automatically

### 9.2 Visual Design

| Property | Value |
|----------|-------|
| Shape | Circle, `44 × 44px` (meets minimum tap target) |
| Icon | `?` (question mark), white, `1.25em`, weight 700 |
| Background | `--primary-green` at 90% opacity |
| Border | `2px solid rgba(255,255,255,0.2)` |
| Shadow | `0 2px 8px rgba(0,0,0,0.15)` |
| Border-radius | `50%` |
| z-index | `90` (below bottom nav at 100, so it doesn't overlay navigation) |

### 9.3 Positioning

| Breakpoint | Position |
|------------|----------|
| **Phone** (< 768px) | Fixed, `bottom: 76px` (16px above the 60px bottom nav), `right: 16px` |
| **Tablet** (≥ 768px) | Fixed, `bottom: 76px`, `right: 24px` |
| **Phone, chrome hidden (`'new'`, in-progress/halftime — Phase 2 PR A)** | Fixed, `bottom: calc(var(--chrome-bottom-reserved-height, 0px) + 16px + env(safe-area-inset-bottom, 0px))`, `right: 16px` — `--chrome-bottom-reserved-height` is the combined height of whichever of `.game-stat-bar`/`.field-tab__action-bar`/`.halftime-start-cta` are currently mounted, not `.game-stat-bar` alone (the bottom-nav is gone in this state, so there is nothing to offset 16px above instead). |

The FAB sits above the bottom navigation bar and below any modal overlays. It must not overlap the CommandBand, tab nav, or bottom nav. When chrome is hidden (see row above), it instead tracks whatever is the current bottommost fixed/sticky element (`.game-stat-bar`, `.field-tab__action-bar`, or `.halftime-start-cta`) — same "track the bottommost element" reasoning as the bottom-nav case, applied to its replacement.

### 9.4 Visibility Rules

| Context | FAB visible? |
|---------|--------------|
| All authenticated screens (Home, Game Management, Planner, Reports, Manage, Profile) | ✅ Yes |
| Landing page (unauthenticated) | ❌ No |
| Invitation flow (`/invite/:id`) | ❌ No |
| Dev Dashboard (`/dev`) | ❌ No |
| Fan Mode (`/watch/:token`) | ❌ No — no coach, no `HelpFabContext` debug data to attach to a session that was never authenticated |
| Sideline Stat Tracker (`/track/:token`) | ❌ No — same reasoning as Fan Mode above (predicted explicitly in B1's own review round; this is that predicted recurrence, not a new finding) |
| Any open modal overlay (z-index 1000) | Hidden (FAB is below modal z-index) |
| Game Management, chrome hidden (`'new'`, in-progress/halftime — Phase 2 PR A) | ✅ Yes — stays mounted and visible, repositioned per §9.3's chrome-hidden row above |

### 9.5 Interaction: Bottom Sheet Menu

Tapping the FAB opens a bottom-sheet overlay with the following options:

| Option | Icon | State | Behavior |
|--------|------|-------|----------|
| **Report a Bug** | 🐛 | Active | Opens the `BugReport` modal with page-specific debug context attached (see §9.6) |
| **Get Help** | 📖 | Disabled / Coming Soon | Grayed out with "Coming soon" subtitle. Future: opens context-specific help for the current screen. |

#### Bottom Sheet Design

| Property | Value |
|----------|-------|
| Backdrop | `rgba(0,0,0,0.3)`, tapping dismisses |
| Sheet | White, `border-radius: 12px 12px 0 0`, slides up from bottom |
| Max height | `40vh` |
| z-index | `950` (above FAB, below full modals at 1000) |
| Options | Full-width rows, `56px` tall, left icon + label + optional subtitle |
| Dismiss | Tap backdrop, swipe down, or tap a close affordance |

### 9.6 Page-Specific Debug Context

When "Report a Bug" is selected, the FAB component automatically captures debug context for the current screen and passes it to the `BugReport` modal. This replaces the previous per-screen `gamePlannerContext` pattern with an extensible approach.

| Screen | Debug context attached | Status |
|--------|----------------------|--------|
| Game Planner | Rotation settings, player availability, half length, max-on-field | ✅ Implemented |
| Game Management | Game status, elapsed time, current half, lineup count | 🔮 Future |
| Home | Active game count, scheduled game count | 🔮 Future |
| All other screens | Screen name only | Default |

Debug context is collected via a React context provider (`HelpFabContext`) that each screen can optionally populate. If no context is provided, only the current route/screen name is included.

### 9.7 Animation

- **FAB entrance:** Fades in with slight upward translate (`translateY(8px)` → `translateY(0)`) over `200ms ease-out` on route mount.
- **Bottom sheet:** Slides up from off-screen over `250ms ease-out`. Dismisses by sliding down over `200ms ease-in`.
- **FAB press:** Subtle scale (`0.95`) on `:active` for tactile feedback.

### 9.8 Accessibility

- `aria-label="Help and bug report"`
- Bottom sheet menu items are focusable with `role="menuitem"`
- Sheet container has `role="menu"` and `aria-label="Help menu"`
- Disabled "Get Help" item has `aria-disabled="true"`
- Escape key dismisses the bottom sheet
- Focus is trapped inside the bottom sheet while open

### 9.9 Future: Help Feature Integration

The Help FAB is designed to be the entry point for a future context-sensitive help system. When implemented, the "Get Help" option will:

- Display page-specific guidance (e.g., "How to set up rotations" on the Game Planner)
- Show onboarding tips for new coaches
- Link to external documentation or FAQs
- Provide context-aware suggestions based on current page state

A separate **Help Content Specification** document will define the help content, structure, and delivery mechanism. The FAB UI and bottom-sheet pattern remain unchanged when help is enabled — only the "Get Help" row transitions from disabled to active.

---

## 10. z-index Stack

| Layer | z-index | Element |
|-------|---------|---------|
| Help FAB | 90 | `.help-fab` |
| Bottom navigation | 100 | `.bottom-nav` |
| In-game bottom chrome (shared layer — see note below) | 150 | `.game-stat-bar` / `.field-tab__action-bar` / `.pregame-start-cta` / `.halftime-start-cta` / `.live-game-banner` |
| Game tab navigation | 190 | `.game-tab-nav` |
| Command band | 200 | `.command-band` |
| Help FAB bottom sheet | 950 | `.help-fab-sheet` |
| Modal overlays | 1000 | `.modal-overlay` |
| Toast notifications | 9999+ | `react-hot-toast` |

**Note on the 150 layer:** `.field-tab__action-bar`/`.pregame-start-cta`/`.halftime-start-cta` already occupied z-index 150 (all `bottom: 4rem`-offset, assuming the bottom-nav is visible beneath them) before Phase 2 PR A added `.game-stat-bar` at the same layer. 150 is not a single-occupant layer — when chrome is hidden (`'new'`, in-progress/halftime), `GameManagement.tsx` applies a `.game-management--chrome-hidden` modifier class that repositions those three pre-existing elements (`bottom: var(--game-stat-bar-height, 0)`) so they stack above `.game-stat-bar` instead of colliding with it. `.live-game-banner` (Phase 3 Item 1) is a fourth occupant of this shared layer, but is kept from colliding with the other three by its own route-suppression (never rendered on `/`, any `/game/*` path, or `/profile`) rather than by the chrome-hidden repositioning trick the other three use.

---

## 11. PWA / Platform Behavior

- **Installed as PWA:** no browser chrome; full viewport used
- **Status bar:** `black-translucent` on iOS; theme color `#1a472a`
- **Pinch-to-zoom:** disabled globally (see §11)
- **Offline:** service worker caches app shell; Amplify API calls cached for 24 hours (Workbox runtime caching)
- **Install prompt:** not shown automatically; coach installs via browser share sheet

---

## 12. Issue #7 Fix — Pinch-to-Zoom Disabled

---

## 13. Note, Goal, Shot, and Save Actions (Post-Game)

### 13.1 Additive Swipe Requirement

- Swipe-reveal actions on touch devices are additive only.
- Every note, goal, shot, and save row must keep visible, keyboard-focusable Edit/Delete controls even when swipe is not performed (except where Edit is intentionally suppressed — see 13.2).
- Hidden swipe-only controls must never receive keyboard focus.

### 13.2 Unified Action Contract

- Notes, goals, shots, and saves share one action renderer (`GameActionRow`/`actionContract`) and action ordering.
- Order is always Edit, then Rescind (red-card send-offs only), then Delete.
- Action buttons are trailing-aligned across phone, tablet, and desktop.
- Tap targets are at least 44x44 px.
- **Shot/Save exception**: neither model carries a `notes` field, so an opponent-attributed row with nothing else meaningful to edit suppresses Edit; Delete always remains available regardless of attribution or outcome. The two models now differ in exactly where that line falls:
  - **Save**: unchanged original rule — Edit is suppressed on any opponent-attributed row (no player/assist/keeper to re-attribute); Us-attributed rows keep both actions.
  - **Shot**: Edit is shown when `isUs` is true, OR (regardless of attribution) when the row's `outcome` is `BLOCKED` or `WIDE` — see the M1 gate immediately below for why those two outcomes are editable even when opponent-attributed. Edit is suppressed only for an opponent-attributed Shot whose `outcome` is `GOAL`/`SAVED`/unset, since a shot with no player/assist/notes and a locked-in scored-or-saved outcome has nothing left to edit.
- **Shot outcome edit gate (M1)**: this is what the `BLOCKED`/`WIDE` branch above actually exposes once Edit is visible — a `Shot` row's Edit modal shows an editable outcome control (Blocked/Wide toggle) **only** when the row's current `outcome` is `BLOCKED` or `WIDE` — a read-only outcome label is shown otherwise (`GOAL`/`SAVED`, since either would require also creating/deleting the linked `Goal`/`Save` sibling record the no-FK design (see ARCHITECTURE.md's Shot section) can't safely do from this modal). `outcome` is included in the `updateShot` payload only when the control was shown **and** its value actually changed — never sent unconditionally. Correcting a `GOAL`/`SAVED` outcome (or converting a `BLOCKED`/`WIDE` shot into one) is done by deleting the row and re-logging it through `ShotOutcomeEntry`, not by editing in place.

### 13.3 Delete Confirmation Contract

- Note delete modal:
  - Title: Delete note?
  - Body: This permanently removes this note from the game timeline.
  - Reminder: Only the original author can confirm this delete.
  - Actions: Cancel (initial focus), Delete.
- Goal delete modal:
  - Title: Delete goal?
  - Body: This permanently removes this goal event from the game timeline.
  - Actions: Cancel (initial focus), Delete.
- Shot delete modal:
  - Title: Delete shot?
  - Body: This permanently removes this shot event from the game timeline.
  - Actions: Cancel (initial focus), Delete.
- Save delete modal:
  - Title: Delete save?
  - Body: This permanently removes this save event from the game timeline.
  - Actions: Cancel (initial focus), Delete.
- Escape key cancels.
- Cancel returns focus to the invoking action.

### 13.4 Permission-State UX Matrix (In-Game Notes)

- Any team coach can edit note text.
- Only original author can delete for gold-star and other note types.
- Yellow-card and red-card notes are editable but non-deletable for all users.
- A red-card note against a player can be **rescinded** by any team coach (not author-only), from the same action row. Rescinding never edits or removes the card: the note stays in the timeline with a "Rescinded" badge, muted styling and struck-through text, and its position unlocks. Uses the shared confirm modal (§5.6, danger variant) with a "Keep send-off" cancel label. Rescind is online-only (it is confirmed by the server, never queued).
- Disabled delete controls must surface clear helper copy:
  - Only the author can delete this note.
  - Yellow card notes cannot be deleted.
  - Red card notes cannot be deleted.

### 13.5 Edited Indicator

- Edited state is shown when editedById exists.
- Render pattern: Edited by {displayName} at {time}.
- Attribution fallback order:
  - You when editedById matches current user.
  - Coach display name from profile map.
  - Coach fallback label.
- Time formatting:
  - Same day: local short time.
  - Prior days: abbreviated date plus time.

### 13.6 Accessibility Announcements

- aria-live polite announcements:
  - Note updated.
  - Note deleted.
- aria-live assertive announcements:
  - Mapped canonical backend error on save/delete failure.

### 13.7 "Logged via Helper" Indicator (Milestone B2)

Structurally identical to §13.5's Edited Indicator pattern, but for provenance rather than an edit history:

- Shown on a `Goal`, `Shot`, or `Save` card when `loggedVia === 'HELPER'` — i.e. the row was written by a non-coach helper through the public Sideline Stat Tracker (§7.15), not entered directly by the coach.
- Render pattern: a small `Logged via helper` line, styled the same as §13.5's edited-attribution text (`.note-edited-meta`-equivalent styling — `.stat-logged-via-helper` in `App.css`).
- Appears on **both** `GoalTracker.tsx` and `ShotSaveTracker.tsx` (neither had any `HELPER` handling before this milestone; Milestone A only ever wrote `loggedVia: 'COACH'`).
- No indicator at all when `loggedVia` is absent/undefined (every row written before Milestone A) or explicitly `'COACH'` — the badge is additive, not a default state.
- No separate edit affordance for helper-submitted rows beyond the existing Edit/Delete actions (§13.2/§13.3) already available to the coach — a helper-submitted row is editable/deletable exactly like a coach-submitted one; this badge is informational only, not a permission gate.

**Issue:** Coaches accidentally zoomed in while managing a live game, making the UI unusable.

**Solution:** Set `user-scalable=no` and `maximum-scale=1.0` on the viewport meta tag in `index.html`. This is the standard approach for native-feel PWAs.

**Before:**
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
```

**After:**
```html
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
```

**Scope:** Global — applies to all screens including landing page, game management, reports, and manage.

**Accessibility note:** Disabling zoom is generally discouraged for accessibility (WCAG 1.4.4 Resize Text). For TeamTrack, the trade-off is intentional: the primary user (coach on sideline) is significantly harmed by accidental zoom, and the app uses relative font sizes (`em`/`rem`) that scale with OS-level text size settings. Coaches who need larger text can use iOS/Android system accessibility settings instead.
