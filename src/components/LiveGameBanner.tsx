import { useLayoutEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveGameBanner } from '../hooks/useLiveGameBanner';
import { isGameStartingSoon } from '../utils/gameBannerSelection';

/**
 * Global live/imminent-game override banner, mounted inside `AppLayout`
 * under `version === 'new'` only. Calls `useLiveGameBanner()` — the hook's
 * only call site — so `'classic'` (which never mounts this component)
 * pays zero cost for the underlying subscription.
 */
export function LiveGameBanner() {
  const navigate = useNavigate();
  const { bannerGame, isLive, currentGameMinute, teamName } = useLiveGameBanner();
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Per Revision 4's M1 — measures the banner's own rendered height and
  // writes it onto document.documentElement as --live-game-banner-height,
  // mirroring GameManagement.tsx's --game-stat-bar-height/
  // --chrome-bottom-reserved-height measurement technique. No boolean
  // class: the live and imminent variants render different content (and
  // therefore different heights), so a static class can't carry two
  // different numbers — this measures whichever variant is actually
  // rendered, live, including through viewport-driven text wraps.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const el = rootRef.current;

    if (!el) {
      root.style.removeProperty('--live-game-banner-height');
      return;
    }

    const measure = () => {
      root.style.setProperty('--live-game-banner-height', `${el.offsetHeight}px`);
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      return () => {
        root.style.removeProperty('--live-game-banner-height');
      };
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);

    return () => {
      observer.disconnect();
      root.style.removeProperty('--live-game-banner-height');
    };
  }, [bannerGame?.id, isLive, currentGameMinute]);

  if (!bannerGame) {
    return null;
  }

  const title = teamName ? `${teamName} vs ${bannerGame.opponent}` : bannerGame.opponent;

  const handleClick = () => {
    void navigate(`/game/${bannerGame.id}`);
  };

  const transitionAnnouncement = isLive
    ? `${title} is live now.`
    : `${title} is starting soon.`;

  return (
    <div
      ref={rootRef}
      className={`live-game-banner ${isLive ? 'live-game-banner--live' : 'live-game-banner--imminent'}`}
      aria-live="off"
    >
      {/* Visually hidden region, decoupled from the per-tick re-render of
          the minute display below — fires only on true state transitions
          (a game becoming live, the banner appearing, or the banner
          switching which game it shows), not on every tick. */}
      <span className="sr-only" aria-live="polite">
        {transitionAnnouncement}
      </span>

      {isLive ? (
        <>
          <span className="live-game-banner__pill" aria-hidden="true">
            🔴 LIVE
          </span>
          <span className="live-game-banner__title">{title}</span>
          <span className="live-game-banner__elapsed" aria-live="off" data-testid="live-game-banner-elapsed">
            {currentGameMinute}&apos;
          </span>
          <button
            type="button"
            className="live-game-banner__cta btn-primary"
            onClick={handleClick}
          >
            View Live Game
          </button>
        </>
      ) : (
        <>
          <span className="live-game-banner__title">Game starting soon — {title}</span>
          <span className="live-game-banner__kickoff" aria-live="off">
            {formatTimeUntilKickoff(bannerGame.gameDate)}
          </span>
          <button
            type="button"
            className="live-game-banner__cta btn-primary"
            onClick={handleClick}
          >
            Plan / Start Game
          </button>
        </>
      )}
    </div>
  );
}

function formatTimeUntilKickoff(gameDateIso: string | null | undefined): string {
  if (!gameDateIso || !isGameStartingSoon(gameDateIso)) {
    return '';
  }
  const deltaMs = new Date(gameDateIso).getTime() - Date.now();
  const minutes = Math.max(0, Math.round(deltaMs / 60000));
  return minutes <= 1 ? 'Starting now' : `in ${minutes} min`;
}
