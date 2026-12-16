import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useGameChrome } from "../contexts/GameChromeContext";

const { mockNavigate, mockUseLocationReturn } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockUseLocationReturn: { pathname: "/", state: null as unknown },
}));

function OutletStub() {
  const { setHideChrome } = useGameChrome();
  return (
    <div data-testid="outlet">
      <button type="button" onClick={() => setHideChrome(true)}>
        hide chrome
      </button>
    </div>
  );
}

vi.mock("react-router-dom", () => ({
  Outlet: () => <OutletStub />,
  NavLink: ({
    to,
    children,
    "aria-label": ariaLabel,
    className,
  }: {
    to: string;
    children: React.ReactNode;
    "aria-label"?: string;
    className?: (props: { isActive: boolean }) => string;
  }) => (
    <a href={to} aria-label={ariaLabel} className={className ? className({ isActive: false }) : undefined}>
      {children}
    </a>
  ),
  useLocation: () => mockUseLocationReturn,
  useNavigate: () => mockNavigate,
}));

let mockVersion: "classic" | "new" = "new";
vi.mock("../contexts/UIVersionContext", () => ({
  useUIVersion: () => ({ version: mockVersion }),
}));

vi.mock("@aws-amplify/ui-react", () => ({
  useAuthenticator: () => ({ signOut: vi.fn() }),
}));

vi.mock("../hooks/useOfflineMutations", () => ({
  useOfflineMutations: () => {},
}));

vi.mock("../hooks/useOfflineQueueDrain", () => ({
  useOfflineQueueDrain: () => {},
}));

vi.mock("../utils/analytics", () => ({
  trackPageView: vi.fn(),
}));

const { mockLiveGameBannerRender } = vi.hoisted(() => ({
  mockLiveGameBannerRender: vi.fn(() => null),
}));
vi.mock("./LiveGameBanner", () => ({
  LiveGameBanner: () => {
    mockLiveGameBannerRender();
    return <div data-testid="live-game-banner" />;
  },
}));

const { mockProfileSlideOverProps } = vi.hoisted(() => ({
  mockProfileSlideOverProps: vi.fn(),
}));
vi.mock("./ProfileSlideOver", () => ({
  ProfileSlideOver: (props: { isOpen: boolean }) => {
    mockProfileSlideOverProps(props);
    return <div data-testid="profile-slideover" data-open={String(props.isOpen)} />;
  },
}));

import { AppLayout } from "./AppLayout";

describe("AppLayout", () => {
  beforeEach(() => {
    mockVersion = "new";
    mockUseLocationReturn.pathname = "/";
    mockUseLocationReturn.state = null;
    mockNavigate.mockClear();
    mockLiveGameBannerRender.mockClear();
    mockProfileSlideOverProps.mockClear();
  });

  it("'classic' renders the original 4 NavLinks and no avatar/banner", () => {
    mockVersion = "classic";
    render(<AppLayout />);
    expect(screen.getByRole("link", { name: "Games" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reports" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manage" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Profile" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Profile" })).toBeNull();
    expect(screen.queryByTestId("live-game-banner")).toBeNull();
  });

  it("'new' renders 3 NavLinks plus an avatar button, no classic labels", () => {
    mockVersion = "new";
    render(<AppLayout />);
    expect(screen.getByRole("link", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "My Team" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Stats" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Games" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Manage" })).toBeNull();
    expect(screen.getByRole("button", { name: "Profile" })).toBeInTheDocument();
    expect(screen.getByTestId("live-game-banner")).toBeInTheDocument();
  });

  it("avatar click navigates with backgroundLocation state set to the current location", () => {
    mockVersion = "new";
    mockUseLocationReturn.pathname = "/reports";
    render(<AppLayout />);
    fireEvent.click(screen.getByRole("button", { name: "Profile" }));
    expect(mockNavigate).toHaveBeenCalledWith("/profile", {
      state: { backgroundLocation: mockUseLocationReturn },
    });
  });

  it("forwards profileOverlayOpen unchanged to ProfileSlideOver's isOpen prop, without re-deriving it via useLocation()", () => {
    mockVersion = "new";
    render(<AppLayout profileOverlayOpen={true} />);
    expect(mockProfileSlideOverProps).toHaveBeenCalledWith({ isOpen: true });

    mockProfileSlideOverProps.mockClear();
    render(<AppLayout profileOverlayOpen={false} />);
    expect(mockProfileSlideOverProps).toHaveBeenCalledWith({ isOpen: false });
  });

  it("mounts ProfileSlideOver (with isOpen={false}) even under 'classic', as a reliable no-op shell", () => {
    mockVersion = "classic";
    render(<AppLayout profileOverlayOpen={false} />);
    expect(screen.getByTestId("profile-slideover")).toBeInTheDocument();
    expect(screen.getByTestId("profile-slideover").dataset.open).toBe("false");
  });

  it("avatar is hidden when hideChrome is true under 'new'", () => {
    mockVersion = "new";
    render(<AppLayout />);
    expect(screen.getByRole("button", { name: "Profile" })).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "hide chrome" }));
    });

    expect(screen.queryByRole("button", { name: "Profile" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Today" })).toBeNull();
  });
});
