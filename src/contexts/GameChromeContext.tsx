import { createContext, useContext, type ReactNode } from 'react';

/**
 * Bridges `AppLayout.tsx` (which owns `app-header`/`.bottom-nav` but has no
 * game-state awareness) and `GameManagement.tsx` (which has the game state
 * but doesn't own the chrome it needs to hide).
 *
 * Deliberately NOT a self-subscribing hook (same rule `OnboardingContext`
 * follows): the data this bridges already lives in `GameManagement`, so a
 * hook that re-derived it independently on every screen would add a
 * redundant subscription.
 *
 * IMPORTANT: this file only defines the `createContext`/`useContext`
 * plumbing and the no-provider fallback — it does NOT hold state itself.
 * `AppLayout` owns `hideChrome` as local `useState` and passes
 * `{ hideChrome, setHideChrome }` as the provider's `value` directly; it
 * never reads back through `useGameChrome()` on itself (a component can't
 * read a context it provides — the provider wraps its own return value, it
 * isn't an ancestor of the component itself).
 */
export interface GameChromeContextValue {
  hideChrome: boolean;
  setHideChrome: (value: boolean) => void;
}

const GameChromeContext = createContext<GameChromeContextValue | null>(null);

interface GameChromeProviderProps {
  value: GameChromeContextValue;
  children: ReactNode;
}

export function GameChromeProvider({ value, children }: GameChromeProviderProps) {
  return <GameChromeContext.Provider value={value}>{children}</GameChromeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useGameChrome(): GameChromeContextValue {
  const context = useContext(GameChromeContext);
  if (!context) {
    // Chrome never hides if misused/tested in isolation (no provider).
    return { hideChrome: false, setHideChrome: () => {} };
  }
  return context;
}
