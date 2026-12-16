import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { LiveGameBanner } from './LiveGameBanner';
import type { Game } from '../types/schema';

const { mockUseLiveGameBanner } = vi.hoisted(() => ({
  mockUseLiveGameBanner: vi.fn(),
}));

vi.mock('../hooks/useLiveGameBanner', () => ({
  useLiveGameBanner: mockUseLiveGameBanner,
}));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

function makeGame(overrides: Partial<Game>): Game {
  return {
    id: 'game-1',
    teamId: 'team-1',
    opponent: 'Rivals',
    isHome: true,
    gameDate: null,
    status: 'in-progress',
    elapsedSeconds: 600,
    lastStartTime: null,
    coaches: ['coach-1'],
    ...overrides,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any as Game;
}

function setOffsetHeight(value: number) {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    value,
  });
}

describe('LiveGameBanner', () => {
  beforeEach(() => {
    mockUseLiveGameBanner.mockReset();
    mockNavigate.mockReset();
    document.documentElement.style.removeProperty('--live-game-banner-height');
  });

  afterEach(() => {
    cleanup();
  });

  it('renders nothing when there is no banner game', () => {
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: null,
      isLive: false,
      currentGameMinute: 0,
      teamName: null,
    });
    const { container } = render(<LiveGameBanner />);
    expect(container.firstChild).toBeNull();
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('');
  });

  it('renders the live variant with no score shown', () => {
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'in-progress' }),
      isLive: true,
      currentGameMinute: 23,
      teamName: 'Thunder',
    });
    render(<LiveGameBanner />);
    expect(screen.getAllByText(/thunder vs rivals/i).length).toBeGreaterThan(0);
    expect(screen.getByTestId('live-game-banner-elapsed').textContent).toBe("23'");
    expect(screen.getByText(/view live game/i)).toBeInTheDocument();
    // Never renders a score string (Goal.ourScore/opponentScore style "N-N" or "N–N").
    const text = document.body.textContent ?? '';
    expect(text).not.toMatch(/\d+\s*[-–]\s*\d+/);
  });

  it('renders the imminent variant', () => {
    const soon = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'scheduled', gameDate: soon }),
      isLive: false,
      currentGameMinute: 0,
      teamName: 'Thunder',
    });
    render(<LiveGameBanner />);
    expect(screen.getAllByText(/starting soon/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/plan \/ start game/i)).toBeInTheDocument();
  });

  it('navigates to the right game on CTA click', () => {
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ id: 'abc-123', status: 'in-progress' }),
      isLive: true,
      currentGameMinute: 10,
      teamName: 'Thunder',
    });
    render(<LiveGameBanner />);
    fireEvent.click(screen.getByText(/view live game/i));
    expect(mockNavigate).toHaveBeenCalledWith('/game/abc-123');
  });

  it('sets --live-game-banner-height when rendering, with different values for live vs imminent variants', () => {
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'in-progress' }),
      isLive: true,
      currentGameMinute: 10,
      teamName: 'Thunder',
    });
    setOffsetHeight(48);
    const { unmount } = render(<LiveGameBanner />);
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('48px');
    unmount();
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('');

    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'scheduled', gameDate: new Date(Date.now() + 5 * 60 * 1000).toISOString() }),
      isLive: false,
      currentGameMinute: 0,
      teamName: 'Thunder',
    });
    setOffsetHeight(72);
    const { unmount: unmount2 } = render(<LiveGameBanner />);
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('72px');
    unmount2();
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('');
  });

  it('removes --live-game-banner-height when it renders null (route-suppressed/no banner)', () => {
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'in-progress' }),
      isLive: true,
      currentGameMinute: 10,
      teamName: 'Thunder',
    });
    setOffsetHeight(48);
    const { rerender } = render(<LiveGameBanner />);
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('48px');

    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: null,
      isLive: false,
      currentGameMinute: 0,
      teamName: null,
    });
    rerender(<LiveGameBanner />);
    expect(document.documentElement.style.getPropertyValue('--live-game-banner-height')).toBe('');
  });

  it('uses aria-live="off" on the ticking root/elapsed text, with a separate sr-only transition region', () => {
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'in-progress' }),
      isLive: true,
      currentGameMinute: 10,
      teamName: 'Thunder',
    });
    const { container, rerender } = render(<LiveGameBanner />);
    const root = container.querySelector('.live-game-banner');
    expect(root?.getAttribute('aria-live')).toBe('off');
    const elapsed = screen.getByTestId('live-game-banner-elapsed');
    expect(elapsed.textContent).toBe("10'");
    expect(elapsed.getAttribute('aria-live')).toBe('off');

    const srRegion = container.querySelector('.sr-only');
    expect(srRegion).not.toBeNull();
    expect(srRegion?.getAttribute('aria-live')).toBe('polite');
    const initialSrText = srRegion?.textContent;

    // A tick (minute changes) should NOT change the sr-only transition text.
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ status: 'in-progress' }),
      isLive: true,
      currentGameMinute: 11,
      teamName: 'Thunder',
    });
    rerender(<LiveGameBanner />);
    const srRegionAfterTick = container.querySelector('.sr-only');
    expect(srRegionAfterTick?.textContent).toBe(initialSrText);

    // A true transition (different game / live-state change) should update it.
    mockUseLiveGameBanner.mockReturnValue({
      bannerGame: makeGame({ id: 'different-game', status: 'scheduled', gameDate: new Date(Date.now() + 5 * 60 * 1000).toISOString() }),
      isLive: false,
      currentGameMinute: 0,
      teamName: 'Thunder',
    });
    rerender(<LiveGameBanner />);
    const srRegionAfterTransition = container.querySelector('.sr-only');
    expect(srRegionAfterTransition?.textContent).not.toBe(initialSrText);
  });
});
