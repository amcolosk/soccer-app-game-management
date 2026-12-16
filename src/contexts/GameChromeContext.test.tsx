/**
 * Tests for GameChromeContext.
 *
 * Behaviours covered:
 *  - useGameChrome() fallback (no provider): hideChrome=false, setHideChrome is a no-op
 *  - GameChromeProvider round-trip: a descendant's setHideChrome call is visible to another
 *    descendant reading hideChrome
 *  - Memoized setter/value identity stability across unrelated parent re-renders
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, useCallback, useMemo, useRef } from "react";
import { GameChromeProvider, useGameChrome } from "./GameChromeContext";

function NoProviderHarness() {
  const { hideChrome, setHideChrome } = useGameChrome();
  return (
    <div>
      <span data-testid="hide-chrome">{String(hideChrome)}</span>
      <button onClick={() => setHideChrome(true)}>setHideChromeTrue</button>
    </div>
  );
}

describe("useGameChrome() — no-provider fallback", () => {
  it("defaults to hideChrome=false", () => {
    render(<NoProviderHarness />);
    expect(screen.getByTestId("hide-chrome")).toHaveTextContent("false");
  });

  it("setHideChrome is a no-op (doesn't throw, doesn't change anything observable)", async () => {
    const user = userEvent.setup();
    render(<NoProviderHarness />);
    await user.click(screen.getByText("setHideChromeTrue"));
    expect(screen.getByTestId("hide-chrome")).toHaveTextContent("false");
  });
});

// Mirrors how AppLayout.tsx actually wires this up: it owns hideChrome as
// local useState (NOT read back via useGameChrome() on itself — see
// GameChromeContext.tsx's own comment), and feeds that state into the
// provider's value for descendants.
function Owner({ children }: { children: React.ReactNode }) {
  const [hideChrome, setHideChromeState] = useState(false);
  const setHideChrome = useCallback((v: boolean) => setHideChromeState(v), []);
  const value = useMemo(() => ({ hideChrome, setHideChrome }), [hideChrome, setHideChrome]);
  return <GameChromeProvider value={value}>{children}</GameChromeProvider>;
}

function Reader() {
  const { hideChrome } = useGameChrome();
  return <span data-testid="reader-hide-chrome">{String(hideChrome)}</span>;
}

function Writer() {
  const { setHideChrome } = useGameChrome();
  return <button onClick={() => setHideChrome(true)}>setHideChromeTrue</button>;
}

describe("GameChromeProvider — real provider round-trip", () => {
  it("a descendant's setHideChrome(true) call is visible to another descendant reading hideChrome", async () => {
    const user = userEvent.setup();
    render(
      <Owner>
        <Reader />
        <Writer />
      </Owner>
    );
    expect(screen.getByTestId("reader-hide-chrome")).toHaveTextContent("false");
    await user.click(screen.getByText("setHideChromeTrue"));
    expect(screen.getByTestId("reader-hide-chrome")).toHaveTextContent("true");
  });
});

// Identity-stability harness: a parent re-renders for an unrelated reason
// (a counter bump); a descendant tracks how many times it sees a *new*
// setHideChrome function reference or a new value-object reference.
function IdentityTrackingReader() {
  const { setHideChrome } = useGameChrome();
  const setHideChromeRefs = useRef<Set<(v: boolean) => void>>(new Set());
  setHideChromeRefs.current.add(setHideChrome);
  return (
    <span data-testid="distinct-setter-count">{setHideChromeRefs.current.size}</span>
  );
}

function IdentityHarness() {
  const [tick, setTick] = useState(0);
  return (
    <Owner>
      <IdentityTrackingReader />
      <button onClick={() => setTick((t) => t + 1)}>bump-{tick}</button>
    </Owner>
  );
}

describe("GameChromeProvider — memoized setter/value identity stability", () => {
  it("setHideChrome keeps a stable identity across unrelated parent re-renders", async () => {
    const user = userEvent.setup();
    render(<IdentityHarness />);
    expect(screen.getByTestId("distinct-setter-count")).toHaveTextContent("1");
    await user.click(screen.getByText(/^bump-/));
    await user.click(screen.getByText(/^bump-/));
    expect(screen.getByTestId("distinct-setter-count")).toHaveTextContent("1");
  });
});
