import { describe, it, expect } from 'vitest';
import { isGameStartingSoon, selectBannerGame } from './gameBannerSelection';
import type { Game } from '../types/schema';

function makeGame(overrides: Partial<Game>): Game {
  return {
    id: 'game-1',
    teamId: 'team-1',
    opponent: 'Rivals',
    isHome: true,
    gameDate: null,
    status: 'scheduled',
    currentHalf: 1,
    elapsedSeconds: 0,
    lastStartTime: null,
    halfLengthMinutes: null,
    ourScore: 0,
    opponentScore: 0,
    coaches: ['coach-1'],
    ...overrides,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any as Game;
}

describe('isGameStartingSoon', () => {
  const now = new Date('2026-01-01T12:00:00.000Z').getTime();

  it('returns false for null/malformed gameDateIso', () => {
    expect(isGameStartingSoon(null, now)).toBe(false);
    expect(isGameStartingSoon(undefined, now)).toBe(false);
    expect(isGameStartingSoon('not-a-date', now)).toBe(false);
  });

  it('returns false for an already-started (negative delta) game', () => {
    const past = new Date(now - 60_000).toISOString();
    expect(isGameStartingSoon(past, now)).toBe(false);
  });

  it('returns true exactly at the 15-minute boundary', () => {
    const boundary = new Date(now + 15 * 60 * 1000).toISOString();
    expect(isGameStartingSoon(boundary, now, 15)).toBe(true);
  });

  it('returns true just inside the window', () => {
    const justInside = new Date(now + 15 * 60 * 1000 - 1000).toISOString();
    expect(isGameStartingSoon(justInside, now, 15)).toBe(true);
  });

  it('returns false just outside the window', () => {
    const justOutside = new Date(now + 15 * 60 * 1000 + 1000).toISOString();
    expect(isGameStartingSoon(justOutside, now, 15)).toBe(false);
  });

  it('returns false for a far-future game', () => {
    const farFuture = new Date(now + 24 * 60 * 60 * 1000).toISOString();
    expect(isGameStartingSoon(farFuture, now)).toBe(false);
  });
});

describe('selectBannerGame', () => {
  const now = new Date('2026-01-01T12:00:00.000Z').getTime();

  it('returns null with no games', () => {
    expect(selectBannerGame([], now)).toEqual({ bannerGame: null, isLive: false });
  });

  it('prefers a live game over an imminent one', () => {
    const liveGame = makeGame({ id: 'live-1', status: 'in-progress', elapsedSeconds: 600, lastStartTime: null });
    const imminentGame = makeGame({
      id: 'imminent-1',
      status: 'scheduled',
      gameDate: new Date(now + 5 * 60 * 1000).toISOString(),
    });
    const result = selectBannerGame([imminentGame, liveGame], now);
    expect(result.isLive).toBe(true);
    expect(result.bannerGame?.id).toBe('live-1');
  });

  it('returns the imminent game when within the 15-minute window and no live game exists', () => {
    const imminentGame = makeGame({
      id: 'imminent-1',
      status: 'scheduled',
      gameDate: new Date(now + 10 * 60 * 1000).toISOString(),
    });
    const tooFar = makeGame({
      id: 'too-far',
      status: 'scheduled',
      gameDate: new Date(now + 60 * 60 * 1000).toISOString(),
    });
    const result = selectBannerGame([tooFar, imminentGame], now);
    expect(result.isLive).toBe(false);
    expect(result.bannerGame?.id).toBe('imminent-1');
  });

  it('excludes an overdue scheduled game', () => {
    const overdue = makeGame({
      id: 'overdue',
      status: 'scheduled',
      gameDate: new Date(now - 60 * 1000).toISOString(),
    });
    const result = selectBannerGame([overdue], now);
    expect(result.bannerGame).toBeNull();
  });

  it('breaks ties among multiple live games by elapsed time, most-elapsed-first (not alphabetical)', () => {
    // "zebra-team" game has been running the longest; alphabetically it
    // would lose to "alpha-team" if the tie-break were name-based.
    const alphaTeamGame = makeGame({
      id: 'alpha-game',
      teamId: 'alpha-team',
      status: 'in-progress',
      elapsedSeconds: 60,
      lastStartTime: null,
    });
    const zebraTeamGame = makeGame({
      id: 'zebra-game',
      teamId: 'zebra-team',
      status: 'in-progress',
      elapsedSeconds: 3000,
      lastStartTime: null,
    });
    const result = selectBannerGame([alphaTeamGame, zebraTeamGame], now);
    expect(result.isLive).toBe(true);
    expect(result.bannerGame?.id).toBe('zebra-game');
  });
});
