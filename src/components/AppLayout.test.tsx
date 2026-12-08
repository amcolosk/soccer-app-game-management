/**
 * Tests for AppLayout.tsx.
 *
 * [architect, Critical (C1)] These tests use the REAL, unmocked
 * GameChromeProvider/useGameChrome — not a mocked useGameChrome. A mock
 * would not have caught the original self-read bug (a mock returns
 * whatever the test wants regardless of whether the real provider/consumer
 * wiring actually works), which is exactly why that bug shipped undetected
 * in the first design. This proves AppLayout (the provider) and a
 * descendant (the consumer) are correctly wired end-to-end.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { AppLayout } from "./AppLayout";
import { useGameChrome } from "../contexts/GameChromeContext";

vi.mock("@aws-amplify/ui-react", () => ({
  useAuthenticator: () => ({ signOut: vi.fn() }),
}));

vi.mock("../utils/analytics", () => ({
  trackEvent: vi.fn(),
  trackPageView: vi.fn(),
}));

vi.mock("../hooks/useOfflineMutations", () => ({
  useOfflineMutations: vi.fn(),
}));

vi.mock("../hooks/useOfflineQueueDrain", () => ({
  useOfflineQueueDrain: vi.fn(),
}));

vi.mock("./HelpFab", () => ({
  HelpFab: () => <div data-testid="help-fab" />,
}));

// A descendant that toggles hideChrome via the REAL useGameChrome(), the
// same way GameManagement.tsx does — not through a mock.
function ChromeToggler() {
  const { setHideChrome } = useGameChrome();
  return (
    <div>
      <button onClick={() => setHideChrome(true)}>hideChrome</button>
      <button onClick={() => setHideChrome(false)}>showChrome</button>
    </div>
  );
}

function renderAppLayout() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<ChromeToggler />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("AppLayout — GameChromeContext end-to-end wiring", () => {
  it("renders app-header and bottom-nav by default (hideChrome starts false)", () => {
    renderAppLayout();
    expect(document.querySelector(".app-header")).toBeInTheDocument();
    expect(document.querySelector(".bottom-nav")).toBeInTheDocument();
  });

  it("a descendant's setHideChrome(true) call (via the real context) hides app-header/.bottom-nav", async () => {
    const user = userEvent.setup();
    renderAppLayout();
    await user.click(screen.getByText("hideChrome"));
    expect(document.querySelector(".app-header")).not.toBeInTheDocument();
    expect(document.querySelector(".bottom-nav")).not.toBeInTheDocument();
  });

  it("<Outlet>/<Toaster>/<HelpFab> still render when hideChrome is true", async () => {
    const user = userEvent.setup();
    renderAppLayout();
    await user.click(screen.getByText("hideChrome"));
    // Outlet content (ChromeToggler's own buttons) still renders.
    expect(screen.getByText("hideChrome")).toBeInTheDocument();
    expect(screen.getByText("showChrome")).toBeInTheDocument();
    // HelpFab (mocked) still renders.
    expect(screen.getByTestId("help-fab")).toBeInTheDocument();
  });

  it("setHideChrome(false) after hiding restores app-header/.bottom-nav", async () => {
    const user = userEvent.setup();
    renderAppLayout();
    await user.click(screen.getByText("hideChrome"));
    expect(document.querySelector(".app-header")).not.toBeInTheDocument();
    await user.click(screen.getByText("showChrome"));
    expect(document.querySelector(".app-header")).toBeInTheDocument();
    expect(document.querySelector(".bottom-nav")).toBeInTheDocument();
  });

  it("applies app-container--chrome-hidden to the main wrapper when chrome is hidden", async () => {
    const user = userEvent.setup();
    renderAppLayout();
    expect(document.querySelector(".app-container")).not.toHaveClass("app-container--chrome-hidden");
    await user.click(screen.getByText("hideChrome"));
    expect(document.querySelector(".app-container")).toHaveClass("app-container--chrome-hidden");
  });
});

describe("AppLayout — no self-read regression guard", () => {
  // Regression guard for the Critical (C1) bug: AppLayout must not attempt
  // to read its own GameChromeProvider via useGameChrome() -- if it did,
  // mounting AppLayout stand-alone (nothing above it providing the
  // context) would still need to work, since AppLayout IS the provider.
  it("AppLayout mounts without throwing when nothing above it provides GameChromeContext", () => {
    expect(() => renderAppLayout()).not.toThrow();
  });
});
