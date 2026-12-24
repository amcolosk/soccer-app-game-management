/**
 * Integration-level test rendering the real `App` route tree (per
 * Revision 3) — this is the test that specifically catches the bug the
 * first Major architecture-review finding described: a `ProfileSlideOver`
 * -in-isolation unit test with a hand-set `isOpen` prop would pass even
 * with the original bug, since it bypasses the real
 * `<Routes location={...}>` override entirely.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { UIVersionProvider } from "./contexts/UIVersionContext";

vi.mock("./components/Home", () => ({
  Home: () => <div data-testid="home-content">Today Content</div>,
}));

vi.mock("./components/Management", () => ({
  Management: () => <div data-testid="management-content">My Team Content</div>,
}));

vi.mock("./components/routes/SeasonReportRoute", () => ({
  SeasonReportRoute: () => <div data-testid="reports-content">Stats Content</div>,
}));

vi.mock("./components/routes/GameManagementRoute", () => ({
  GameManagementRoute: () => <div data-testid="game-management-content">Game</div>,
}));

vi.mock("./components/routes/GamePlanRedirect", () => ({
  GamePlanRedirect: () => <div data-testid="game-plan-content">Plan</div>,
}));

vi.mock("./components/routes/InvitationRoute", () => ({
  InvitationRoute: () => <div data-testid="invitation-content">Invite</div>,
}));

vi.mock("./components/LiveGameBanner", () => ({
  LiveGameBanner: () => null,
}));

vi.mock("./components/HelpFab", () => ({
  HelpFab: () => null,
}));

vi.mock("./hooks/useOfflineMutations", () => ({
  useOfflineMutations: () => {},
}));

vi.mock("./hooks/useOfflineQueueDrain", () => ({
  useOfflineQueueDrain: () => {},
}));

vi.mock("./utils/analytics", () => ({
  trackPageView: vi.fn(),
  trackEvent: vi.fn(),
  AnalyticsEvents: {},
}));

// `./components/lazyUserProfile`'s `LazyUserProfile` is normally lazy-loaded
// `UserProfile`. Stubbed here as a plain (non-lazy) component that also
// exposes a control for the Interface-Mode-toggle-while-open test below,
// using the *real* `useUIVersion()` hook (UIVersionContext is not mocked in
// this file — it's the thing under test alongside the routing mechanism).
vi.mock("./components/lazyUserProfile", async () => {
  const { useUIVersion } = await import("./contexts/UIVersionContext");
  function StubUserProfile() {
    const { setVersion } = useUIVersion();
    return (
      <div className="user-profile" data-testid="user-profile-content">
        <button type="button" onClick={() => setVersion("classic")}>
          Switch to Classic
        </button>
      </div>
    );
  }
  return { LazyUserProfile: StubUserProfile };
});

import App from "./App";

function renderApp(initialEntry: string = "/") {
  return render(
    <UIVersionProvider>
      <MemoryRouter initialEntries={[initialEntry]}>
        <App />
      </MemoryRouter>
    </UIVersionProvider>,
  );
}

describe("App — Profile slide-over background-location routing (integration)", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("opening the slide-over via the avatar keeps the background route mounted and shows the panel, not the full-page route", async () => {
    localStorage.setItem("teamtrack-ui-version", "new");
    renderApp("/");

    expect(screen.getByTestId("home-content")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Profile" })).toBeInTheDocument();
    });

    // Background route (Today) stays mounted underneath.
    expect(screen.getByTestId("home-content")).toBeInTheDocument();
    // Exactly one profile content node — not a double-render of the
    // full-page route alongside the slide-over.
    expect(screen.getAllByTestId("user-profile-content")).toHaveLength(1);
  });

  it("unmounts the slide-over and falls through to the full-page /profile route when Interface Mode is toggled to classic from inside it", async () => {
    localStorage.setItem("teamtrack-ui-version", "new");
    renderApp("/");

    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Profile" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Switch to Classic" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Profile" })).toBeNull();
    });

    // Falls through to the ordinary full-page /profile route — not a stale
    // background route (Today) rendered underneath a /profile URL.
    expect(screen.getByTestId("user-profile-content")).toBeInTheDocument();
    expect(screen.queryByTestId("home-content")).toBeNull();
  });

  it("a direct deep link to /profile under 'classic' renders the full-page route, not the slide-over", async () => {
    localStorage.setItem("teamtrack-ui-version", "classic");
    renderApp("/profile");

    expect(screen.queryByRole("dialog", { name: "Profile" })).toBeNull();
    expect(screen.getByTestId("user-profile-content")).toBeInTheDocument();
  });

  it("a direct deep link to /profile under 'new' (no backgroundLocation state) renders the full-page route", async () => {
    localStorage.setItem("teamtrack-ui-version", "new");
    renderApp("/profile");

    expect(screen.queryByRole("dialog", { name: "Profile" })).toBeNull();
    expect(screen.getByTestId("user-profile-content")).toBeInTheDocument();
  });
});
