import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAmplifyQuery } from './useAmplifyQuery';
import { selectBannerGame } from '../utils/gameBannerSelection';
import { computeCurrentGameSeconds } from '../utils/gameClock';
import { useUIVersion } from '../contexts/UIVersionContext';
import type { Game } from '../types/schema';

interface LiveGameBannerState {
  bannerGame: Game | null;
  isLive: boolean;
  /** Elapsed game time at minute granularity (e.g. 23 for "23'"). Only meaningful when `isLive`. */
  currentGameMinute: number;
  /** Resolved team name for `bannerGame`, if found. */
  teamName: string | null;
}

const NO_BANNER: LiveGameBannerState = {
  bannerGame: null,
  isLive: false,
  currentGameMinute: 0,
  teamName: null,
};

function isSuppressedRoute(pathname: string, version: string): boolean {
  if (version === 'new' && pathname === '/') {
    // Home.tsx already renders its own Game Day banner for this route (M4).
    return true;
  }
  if (pathname.startsWith('/game/')) {
    // Avoids stacking with .pregame-start-cta/.halftime-start-cta, both
    // z-index: 150, which render even while chrome is visible (M3).
    return true;
  }
  if (pathname === '/profile') {
    // Avoids the banner overlapping UserProfile.tsx's own sign-out/delete
    // controls with no padding compensation there (Revision 5).
    return true;
  }
  return false;
}

/**
 * Drives the global live/imminent-game override banner. Called only from
 * inside `LiveGameBanner.tsx`'s own component body — never from
 * `AppLayout` directly — so that `'classic'` (which never mounts
 * `LiveGameBanner`) pays zero cost for this subscription.
 *
 * Per M2, this subscribes to `Game` with no server-side `status` filter —
 * AppSync forwards query filters to the `onUpdate` subscription, so a
 * `completed` transition would otherwise stop matching the filter and the
 * delivery would be silently dropped, leaving a stale "LIVE" banner. All
 * status/imminent filtering happens client-side via `selectBannerGame`.
 */
export function useLiveGameBanner(): LiveGameBannerState {
  const location = useLocation();
  const { version } = useUIVersion();

  const { data: games } = useAmplifyQuery('Game', {});
  const { data: teams } = useAmplifyQuery('Team', {});

  const [now, setNow] = useState(() => Date.now());

  const selection = useMemo(() => selectBannerGame(games, now), [games, now]);

  // Tick cadence: every 1s while a live game is shown (so the displayed
  // minute rolls over promptly), every 30s otherwise (sufficient for the
  // 15-minute imminent window).
  useEffect(() => {
    const intervalMs = selection.isLive ? 1000 : 30_000;
    const interval = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(interval);
  }, [selection.isLive]);

  const suppressed = isSuppressedRoute(location.pathname, version);

  const teamName = useMemo(() => {
    if (!selection.bannerGame) return null;
    const team = teams.find((t) => t.id === selection.bannerGame?.teamId);
    return team?.name ?? null;
  }, [teams, selection.bannerGame]);

  if (suppressed || !selection.bannerGame) {
    return NO_BANNER;
  }

  const currentGameMinute = selection.isLive
    ? Math.floor(computeCurrentGameSeconds(selection.bannerGame, now) / 60)
    : 0;

  return {
    bannerGame: selection.bannerGame,
    isLive: selection.isLive,
    currentGameMinute,
    teamName,
  };
}
