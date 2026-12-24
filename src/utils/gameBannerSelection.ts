/**
 * Pure wall-clock "is this game imminent" math, plus the global live-game
 * banner's selection + tie-break logic. Deliberately NOT part of
 * `gameClock.ts` — that file's exports are conventionally tied to the
 * Lambda-parity-mirror pattern for in-game elapsed-clock arithmetic (see
 * CLAUDE.md's "Game timer is client-side, synced periodically" section);
 * wall-clock "time until kickoff" math isn't that, and neither export here
 * is ever consumed by a guest-auth Lambda (`submitStatEvent`,
 * `get-fan-game-view`, `get-stat-tracker-view`), so neither needs an
 * `amplify/functions/shared/` twin.
 */

import { computeCurrentGameSeconds } from './gameClock';
import type { Game } from '../types/schema';

const DEFAULT_IMMINENT_WINDOW_MINUTES = 15;

/**
 * Returns true when `gameDateIso` is in the future but within
 * `windowMinutes` minutes of `now` — i.e. "imminent," not "already live"
 * (a different status bucket this function deliberately doesn't claim to
 * detect) and not "overdue" (a `scheduled` game whose kickoff already
 * passed, e.g. the coach forgot to start it, is intentionally excluded
 * here rather than treated as imminent forever).
 *
 * Returns `false` for a missing/unparseable `gameDateIso`, matching
 * `gameClock.ts`'s own malformed-input-degrades-safely convention.
 */
export function isGameStartingSoon(
  gameDateIso: string | null | undefined,
  now: number = Date.now(),
  windowMinutes: number = DEFAULT_IMMINENT_WINDOW_MINUTES,
): boolean {
  if (!gameDateIso) {
    return false;
  }

  const gameDate = new Date(gameDateIso).getTime();
  if (Number.isNaN(gameDate)) {
    return false;
  }

  const deltaMs = gameDate - now;
  return deltaMs >= 0 && deltaMs <= windowMinutes * 60 * 1000;
}

interface SelectBannerGameResult {
  bannerGame: Game | null;
  isLive: boolean;
}

/**
 * Given the candidate `games` array (already fetched, unfiltered, by
 * `useLiveGameBanner`), picks the single game the global live-game banner
 * should show, if any.
 *
 * - Live beats imminent (mirrors `Home.tsx`'s own existing Game Day banner
 *   priority rule: "Live games win regardless of date").
 * - Among multiple simultaneously-live games (possible across multiple
 *   teams), the tie-break is elapsed game time, most-elapsed-first (the
 *   game that has been running longest, or is furthest into its window,
 *   wins) — ties the choice to real urgency rather than being cosmetic.
 */
export function selectBannerGame(games: Game[], now: number = Date.now()): SelectBannerGameResult {
  const liveGames = games.filter((g) => g.status === 'in-progress' || g.status === 'halftime');

  if (liveGames.length > 0) {
    const sorted = [...liveGames].sort((a, b) => {
      const secondsA = computeCurrentGameSeconds(a, now);
      const secondsB = computeCurrentGameSeconds(b, now);
      return secondsB - secondsA; // most-elapsed-first
    });
    return { bannerGame: sorted[0], isLive: true };
  }

  const imminentGames = games.filter(
    (g) => g.status === 'scheduled' && isGameStartingSoon(g.gameDate, now, DEFAULT_IMMINENT_WINDOW_MINUTES),
  );

  if (imminentGames.length > 0) {
    const sorted = [...imminentGames].sort((a, b) => {
      const dateA = a.gameDate ? new Date(a.gameDate).getTime() : Infinity;
      const dateB = b.gameDate ? new Date(b.gameDate).getTime() : Infinity;
      return dateA - dateB; // soonest kickoff first
    });
    return { bannerGame: sorted[0], isLive: false };
  }

  return { bannerGame: null, isLive: false };
}
