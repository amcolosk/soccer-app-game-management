import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";

const { mockUpsertMyCoachProfile, mockCoachProfileGet, mockSignOut } = vi.hoisted(() => ({
  mockUpsertMyCoachProfile: vi.fn().mockResolvedValue({ data: null, errors: [] }),
  mockCoachProfileGet: vi.fn().mockResolvedValue({ data: null }),
  mockSignOut: vi.fn(),
}));

// ---------------------------------------------------------------------------
// Module-level mocks — same set `UserProfile.test.tsx` already uses, since
// `ProfileSlideOver` renders the real (lazy-loaded) `UserProfile` inside it.
// ---------------------------------------------------------------------------

vi.mock("@aws-amplify/ui-react", () => ({
  useAuthenticator: () => ({
    user: {
      username: "testuser",
      signInDetails: { loginId: "testuser@example.com" },
    },
    signOut: mockSignOut,
  }),
}));

const mockNavigate = vi.fn();
vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

vi.mock("aws-amplify/auth", () => ({
  updatePassword: vi.fn().mockResolvedValue(undefined),
  deleteUser: vi.fn().mockResolvedValue(undefined),
  fetchUserAttributes: vi.fn().mockResolvedValue({ email: "testuser@example.com" }),
  getCurrentUser: vi.fn().mockResolvedValue({ userId: "coach-1" }),
}));

vi.mock("aws-amplify/data", () => ({
  generateClient: () => ({
    models: {
      Team: { get: vi.fn().mockResolvedValue({ data: null }) },
      CoachProfile: { get: (...args: unknown[]) => mockCoachProfileGet(...args) },
    },
    mutations: {
      upsertMyCoachProfile: (...args: unknown[]) => mockUpsertMyCoachProfile(...args),
    },
  }),
}));

vi.mock("../services/invitationService", () => ({
  getUserPendingInvitations: vi.fn().mockResolvedValue({ teamInvitations: [] }),
  acceptTeamInvitation: vi.fn().mockResolvedValue(undefined),
  declineTeamInvitation: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./ConfirmModal", () => ({
  useConfirm: () => vi.fn().mockResolvedValue(false),
}));

vi.mock("../contexts/HelpFabContext", () => ({
  useHelpFab: () => ({
    setHelpContext: vi.fn(),
    helpContext: null,
    debugContext: null,
    setDebugContext: vi.fn(),
  }),
}));

import { ProfileSlideOver } from "./ProfileSlideOver";

describe("ProfileSlideOver", () => {
  afterEach(() => {
    mockNavigate.mockClear();
    mockSignOut.mockClear();
  });

  it("renders nothing when isOpen is false", () => {
    const { container } = render(<ProfileSlideOver isOpen={false} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders the panel (with UserProfile inside) when isOpen is true", async () => {
    await act(async () => {
      render(<ProfileSlideOver isOpen={true} />);
    });
    expect(screen.getByRole("dialog", { name: "Profile" })).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector(".user-profile")).not.toBeNull();
    });
  });

  it("calls navigate(-1) on backdrop click", async () => {
    const { container } = await act(async () => render(<ProfileSlideOver isOpen={true} />));
    const backdrop = container.querySelector(".profile-slideover-backdrop")!;
    fireEvent.click(backdrop);
    expect(mockNavigate).toHaveBeenCalledWith(-1);
  });

  it("calls navigate(-1) on the close (X) button", async () => {
    await act(async () => {
      render(<ProfileSlideOver isOpen={true} />);
    });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(mockNavigate).toHaveBeenCalledWith(-1);
  });

  it("calls navigate(-1) on Escape", async () => {
    await act(async () => {
      render(<ProfileSlideOver isOpen={true} />);
    });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(mockNavigate).toHaveBeenCalledWith(-1);
  });

  it("moves initial focus to the panel container on open", async () => {
    await act(async () => {
      render(<ProfileSlideOver isOpen={true} />);
    });
    const panel = screen.getByRole("dialog");
    expect(document.activeElement).toBe(panel);
  });

  it("returns focus to the trigger element on close", async () => {
    const trigger = document.createElement("button");
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const { rerender } = render(<ProfileSlideOver isOpen={false} />);
    await act(async () => {
      rerender(<ProfileSlideOver isOpen={true} />);
    });
    expect(document.activeElement).not.toBe(trigger);

    await act(async () => {
      rerender(<ProfileSlideOver isOpen={false} />);
    });
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it("cycles Tab focus within the panel (focus trap)", async () => {
    await act(async () => {
      render(<ProfileSlideOver isOpen={true} />);
    });
    await waitFor(() => {
      expect(document.querySelector(".user-profile")).not.toBeNull();
    });
    const panel = screen.getByRole("dialog");
    const focusable = panel.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    expect(focusable.length).toBeGreaterThan(1);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];

    last.focus();
    fireEvent.keyDown(panel, { key: "Tab" });
    expect(document.activeElement).toBe(first);

    first.focus();
    fireEvent.keyDown(panel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("fires signOut via useAuthenticator() when UserProfile's sign-out button is clicked inside the slide-over", async () => {
    await act(async () => {
      render(<ProfileSlideOver isOpen={true} />);
    });
    await waitFor(() => {
      expect(document.querySelector(".user-profile")).not.toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
    expect(mockSignOut).toHaveBeenCalled();
  });
});
