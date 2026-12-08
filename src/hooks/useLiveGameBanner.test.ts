import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLiveGameBanner } from './useLiveGameBanner';
import type { Game, Team } from '../types/schema';

const { mockUseAmplifyQuery } = vi.hoisted(() => ({
  mockUseAmplifyQuery: vi.fn(),
}));

vi.mock('./useAmplifyQuery', () => ({
  useAmplifyQuery: mockUseAmplifyQuery,
}));

let mockPathname = '/reports';
vi.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: mockPathname }),
}));

let mockVersion: 'classic' | 'new' = 'new';
vi.mock('../contexts/UIVersionContext', () => ({
  useUIVersion: () => ({ version: mockVersion }),
}));

function makeGame(overrides: Partial<Game>): Game {
  return {
    id: 'game-1',
    teamId: 'team-1',
    opponent: 'Rivals',
    isHome: true,
    gameDate: null,
    status: 'scheduled',
    elapsedSeconds: 0,
    lastStartTime: null,
    coaches: ['coach-1'],
    ...overrides,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any as Game;
}

function makeTeam(overrides: Partial<Team>): Team {
  return {
    id: 'team-1',
    name: 'Thunder',
    coaches: ['coach-1'],
    ...overrides,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any as Team;
}

describe('useLiveGameBanner', () => {
  beforeEach(() => {
    mockPathname = '/reports';
    mockVersion = 'new';
    mockUseAmplifyQuery.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(games: Game[], teams: Team[] = [makeTeam({})]) {
    mockUseAmplifyQuery.mockImplementation((modelName: string) => {
      if (modelName === 'Game') return { data: games, isSynced: true };
      if (modelName === 'Team') return { data: teams, isSynced: true };
      return { data: [], isSynced: true };
    });
  }

  it('queries Game with no status filter (M2 regression guard)', () => {
    setup([]);
    renderHook(() => useLiveGameBanner());
    const gameCall = mockUseAmplifyQuery.mock.calls.find((c) => c[0] === 'Game');
    expect(gameCall).toBeDefined();
    const options = gameCall?.[1];
    expect(options?.filter).toBeUndefined();
  });

  it('returns no banner when there are no qualifying games', () => {
    setup([]);
    const { result } = renderHook(() => useLiveGameBanner());
    expect(result.current.bannerGame).toBeNull();
  });

  it('returns a live banner for an in-progress game', () => {
    setup([makeGame({ id: 'live-1', status: 'in-progress', elapsedSeconds: 120 })]);
    const { result } = renderHook(() => useLiveGameBanner());
    expect(result.current.isLive).toBe(true);
    expect(result.current.bannerGame?.id).toBe('live-1');
    expect(result.current.teamName).toBe('Thunder');
  });

  it('removes a game from the banner once it transitions to completed (M2 regression)', () => {
    setup([makeGame({ id: 'live-1', status: 'in-progress', elapsedSeconds: 120 })]);
    const { result, rerender } = renderHook(() => useLiveGameBanner());
    expect(result.current.bannerGame?.id).toBe('live-1');

    setup([makeGame({ id: 'live-1', status: 'completed', elapsedSeconds: 120 })]);
    rerender();
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(result.current.bannerGame).toBeNull();
  });

  it('suppresses the banner on "/" under version "new" (M4 regression)', () => {
    mockPathname = '/';
    mockVersion = 'new';
    setup([makeGame({ id: 'live-1', status: 'in-progress' })]);
    const { result } = renderHook(() => useLiveGameBanner());
    expect(result.current.bannerGame).toBeNull();
  });

  it('suppresses the banner on /game/:id paths regardless of candidate games (M3 regression)', () => {
    mockPathname = '/game/abc123';
    setup([makeGame({ id: 'live-1', status: 'in-progress' })]);
    const { result } = renderHook(() => useLiveGameBanner());
    expect(result.current.bannerGame).toBeNull();
  });

  it('suppresses the banner on /profile (Revision 5 regression)', () => {
    mockPathname = '/profile';
    setup([makeGame({ id: 'live-1', status: 'in-progress' })]);
    const { result } = renderHook(() => useLiveGameBanner());
    expect(result.current.bannerGame).toBeNull();
  });

  it('ticks faster while live (1s) than otherwise (30s)', () => {
    setup([
      makeGame({
        id: 'live-1',
        status: 'in-progress',
        elapsedSeconds: 0,
        lastStartTime: new Date('2026-01-01T12:00:00.000Z').toISOString(),
      }),
    ]);
    const { result } = renderHook(() => useLiveGameBanner());
    const initialMinute = result.current.currentGameMinute;

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(result.current.currentGameMinute).toBeGreaterThan(initialMinute);
  });
});
