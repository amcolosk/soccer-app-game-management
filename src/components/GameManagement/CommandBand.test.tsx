/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CommandBand } from "./CommandBand";

// Matches useUIVersion()'s own real no-provider fallback ('classic'), so
// every pre-existing test in this file (none of which opts into 'new')
// keeps exercising classic behavior unchanged.
const { mockUseUIVersion } = vi.hoisted(() => ({
  mockUseUIVersion: vi.fn().mockReturnValue({ version: "classic", setVersion: vi.fn() }),
}));
vi.mock("../../contexts/UIVersionContext", () => ({
  useUIVersion: mockUseUIVersion,
}));

const makeGameState = (overrides = {}) => ({
  id: "game-1",
  status: "in-progress",
  currentHalf: 1,
  opponent: "Eagles",
  ourScore: 2,
  opponentScore: 1,
  isHome: true,
  ...overrides,
});

const baseProps = {
  gameState: makeGameState() as any,
  onBack: vi.fn(),
  currentTime: 1080, // 18 minutes
  isRunning: true,
  halfLengthSeconds: 1800,
  gamePlan: null,
  plannedRotations: [] as any[],
  onPauseTimer: vi.fn(),
  onResumeTimer: vi.fn(),
  onShowRotationModal: vi.fn(),
  onAddNote: vi.fn(),
};

const makeRotation = (gameMinute: number) => ({
  id: "rot-1",
  half: 1,
  gameMinute,
  rotationNumber: 1,
  plannedSubstitutions: "[]",
});

describe("CommandBand", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── Back button ──────────────────────────────────────────────────────────
  it("calls onBack when the back button is clicked", async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(<CommandBand {...baseProps} onBack={onBack} />);
    await user.click(screen.getByRole("button", { name: /←/ }));
    expect(onBack).toHaveBeenCalled();
  });

  // ── Score display ────────────────────────────────────────────────────────
  it("renders 0 – 0 when ourScore and opponentScore are null", () => {
    const { container } = render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ ourScore: null, opponentScore: null }) as any}
      />
    );
    const scoreEl = container.querySelector(".command-band__score");
    expect(scoreEl?.textContent).toMatch(/0/);
  });

  it("renders the correct score values", () => {
    const { container } = render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ ourScore: 3, opponentScore: 1 }) as any}
      />
    );
    const scoreEl = container.querySelector(".command-band__score");
    expect(scoreEl?.textContent).toContain("3");
    expect(scoreEl?.textContent).toContain("1");
  });

  // ── Half label ───────────────────────────────────────────────────────────
  it("displays '1st Half' when currentHalf is 1", () => {
    render(<CommandBand {...baseProps} />);
    expect(screen.getByText("1st Half")).toBeInTheDocument();
  });

  it("displays '2nd Half' when currentHalf is 2", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ currentHalf: 2 }) as any}
      />
    );
    expect(screen.getByText("2nd Half")).toBeInTheDocument();
  });

  // ── Pause / Resume ───────────────────────────────────────────────────────
  it("shows Pause button when in-progress and isRunning is true", () => {
    render(<CommandBand {...baseProps} isRunning={true} />);
    expect(screen.getByRole("button", { name: /⏸/ })).toBeInTheDocument();
  });

  it("shows Resume button when in-progress and isRunning is false", () => {
    render(<CommandBand {...baseProps} isRunning={false} />);
    expect(screen.getByRole("button", { name: /▶/ })).toBeInTheDocument();
  });

  it("calls onPauseTimer when Pause button is clicked", async () => {
    const user = userEvent.setup();
    const onPauseTimer = vi.fn();
    render(<CommandBand {...baseProps} isRunning={true} onPauseTimer={onPauseTimer} />);
    await user.click(screen.getByRole("button", { name: /⏸/ }));
    expect(onPauseTimer).toHaveBeenCalled();
  });

  it("calls onResumeTimer when Resume button is clicked", async () => {
    const user = userEvent.setup();
    const onResumeTimer = vi.fn();
    render(<CommandBand {...baseProps} isRunning={false} onResumeTimer={onResumeTimer} />);
    await user.click(screen.getByRole("button", { name: /▶/ }));
    expect(onResumeTimer).toHaveBeenCalled();
  });

  it("does not show Pause/Resume when status is halftime", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ status: "halftime" }) as any}
      />
    );
    expect(screen.queryByRole("button", { name: /⏸/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /▶/ })).not.toBeInTheDocument();
  });

  it("does not show Pause/Resume when status is scheduled", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ status: "scheduled" }) as any}
      />
    );
    expect(screen.queryByTitle(/pause timer/i)).not.toBeInTheDocument();
    expect(screen.queryByTitle(/resume timer/i)).not.toBeInTheDocument();
  });

  // ── Status badges ────────────────────────────────────────────────────────
  it("shows Live badge when in-progress with no game plan", () => {
    render(<CommandBand {...baseProps} gamePlan={null} />);
    expect(screen.getByText(/● Live/)).toBeInTheDocument();
  });

  it("shows Add note trigger in-progress", () => {
    render(<CommandBand {...baseProps} gamePlan={null} />);
    expect(screen.getByRole("button", { name: /add note/i })).toBeInTheDocument();
  });

  it("calls onAddNote when Add note trigger is clicked", async () => {
    const user = userEvent.setup();
    const onAddNote = vi.fn();
    render(<CommandBand {...baseProps} onAddNote={onAddNote} gamePlan={null} />);

    await user.click(screen.getByRole("button", { name: /add note/i }));
    expect(onAddNote).toHaveBeenCalled();
  });

  it("shows Scheduled badge when status is scheduled", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ status: "scheduled" }) as any}
      />
    );
    expect(screen.getByText(/Scheduled/)).toBeInTheDocument();
  });

  it("disables Start button while scheduled start transition is pending", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ status: "scheduled" }) as any}
        isStartPending={true}
      />
    );

    const startButtons = screen.getAllByRole("button", { name: /Start game/i });
    expect(startButtons[0]).toBeDisabled();
    expect(startButtons[0]).toHaveTextContent(/Starting/i);
  });

  it("shows Halftime badge when status is halftime", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ status: "halftime" }) as any}
      />
    );
    expect(screen.getByText(/Halftime/)).toBeInTheDocument();
  });

  it("shows Final badge when status is completed", () => {
    render(
      <CommandBand
        {...baseProps}
        gameState={makeGameState({ status: "completed" }) as any}
      />
    );
    expect(screen.getByText(/Final/)).toBeInTheDocument();
  });

  // ── Rotation badge ───────────────────────────────────────────────────────
  it("shows rotation badge instead of Live when in-progress with a game plan and pending rotation", () => {
    render(
      <CommandBand
        {...baseProps}
        gamePlan={{ id: "gp-1" } as any}
        plannedRotations={[makeRotation(25)] as any}
        currentTime={1200} // 20 minutes in, rotation at 25'
      />
    );
    expect(screen.queryByText(/● Live/)).not.toBeInTheDocument();
    expect(screen.getByText(/Rot @ 25'/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add note/i })).toBeInTheDocument();
  });

  it("calls onShowRotationModal when the rotation badge is tapped", async () => {
    const user = userEvent.setup();
    const onShowRotationModal = vi.fn();
    render(
      <CommandBand
        {...baseProps}
        gamePlan={{ id: "gp-1" } as any}
        plannedRotations={[makeRotation(25)] as any}
        currentTime={1200}
        onShowRotationModal={onShowRotationModal}
      />
    );
    // The rotation badge is a button containing the rotation info
    await user.click(screen.getByText(/Rot @ 25'/));
    expect(onShowRotationModal).toHaveBeenCalled();
  });

  it("shows 'Sub now!' when currentTime has passed the rotation gameMinute", () => {
    render(
      <CommandBand
        {...baseProps}
        gamePlan={{ id: "gp-1" } as any}
        plannedRotations={[makeRotation(20)] as any}
        currentTime={1320} // 22 minutes — past the rotation at 20'
      />
    );
    expect(screen.getByText(/Sub now!/)).toBeInTheDocument();
  });

  it("shows minutes remaining when rotation is in the future", () => {
    render(
      <CommandBand
        {...baseProps}
        gamePlan={{ id: "gp-1" } as any}
        plannedRotations={[makeRotation(30)] as any}
        currentTime={1200} // 20 minutes in, rotation at 30' → 10 min remaining
      />
    );
    expect(screen.getByText(/10' to sub/)).toBeInTheDocument();
  });

  // ── Red card: players down ───────────────────────────────────────────────
  it("shows a players-down badge while a position is locked", () => {
    render(<CommandBand {...baseProps} playersDown={1} />);
    expect(screen.getByText(/1 down/)).toBeInTheDocument();
  });

  it("shows no players-down badge by default", () => {
    render(<CommandBand {...baseProps} />);
    expect(screen.queryByText(/down/)).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// Phase 2 PR A, Item 2: rotation avatar chips (gated: version === 'new' only)
// ---------------------------------------------------------------------------
const makePlayer = (id: string, playerNumber: number) => ({
  id,
  playerNumber,
  firstName: "P",
  lastName: id,
}) as any;

const makeRotationWithSubs = (gameMinute: number, subs: { playerOutId: string; playerInId: string; positionId: string }[]) => ({
  id: "rot-1",
  half: 1,
  gameMinute,
  rotationNumber: 1,
  plannedSubstitutions: JSON.stringify(subs),
});

describe.each(["classic", "new"] as const)("CommandBand rotation chips — %s", (version) => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseUIVersion.mockReturnValue({ version, setVersion: vi.fn() });
  });

  const players = [makePlayer("p1", 10), makePlayer("p2", 7), makePlayer("p3", 22)];

  it(`${version === "new" ? "renders" : "does not render"} chips for 1 incoming player`, () => {
    render(
      <CommandBand
        {...baseProps}
        gamePlan={{ id: "gp-1" } as any}
        plannedRotations={[makeRotationWithSubs(25, [
          { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
        ])] as any}
        currentTime={1200}
        players={players}
      />
    );
    if (version === "new") {
      expect(screen.getByText("#10")).toBeInTheDocument();
    } else {
      expect(screen.queryByText("#10")).not.toBeInTheDocument();
    }
  });

  if (version === "classic") {
    it("never renders chips under 'classic', even with multiple incoming players", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
            { playerOutId: "p8", playerInId: "p2", positionId: "pos2" },
          ])] as any}
          currentTime={1200}
          players={players}
        />
      );
      expect(document.querySelector(".command-band__rotation-chips")).toBeNull();
    });
  }

  if (version === "new") {
    it("shows up to 2 chips with no overflow for exactly 2 incoming players", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
            { playerOutId: "p8", playerInId: "p2", positionId: "pos2" },
          ])] as any}
          currentTime={1200}
          players={players}
        />
      );
      expect(screen.getByText("#10")).toBeInTheDocument();
      expect(screen.getByText("#7")).toBeInTheDocument();
      expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
    });

    it("shows a +N overflow chip beyond 2 incoming players", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
            { playerOutId: "p8", playerInId: "p2", positionId: "pos2" },
            { playerOutId: "p7", playerInId: "p3", positionId: "pos3" },
          ])] as any}
          currentTime={1200}
          players={players}
        />
      );
      expect(screen.getByText("#10")).toBeInTheDocument();
      expect(screen.getByText("#7")).toBeInTheDocument();
      expect(screen.getByText("+1")).toBeInTheDocument();
    });

    it("de-duplicates repeated playerInIds across multiple substitutions in the same rotation", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
            { playerOutId: "p8", playerInId: "p1", positionId: "pos2" },
          ])] as any}
          currentTime={1200}
          players={players}
        />
      );
      expect(screen.getAllByText("#10")).toHaveLength(1);
    });

    it("skips a chip for a playerInId not found in players (stale/removed player)", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "ghost-player", positionId: "pos1" },
          ])] as any}
          currentTime={1200}
          players={players}
        />
      );
      expect(document.querySelector(".command-band__rotation-chip")).toBeNull();
    });

    it("shows no chips when nextRotation is null (no upcoming rotation)", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[] as any}
          currentTime={1200}
          players={players}
        />
      );
      expect(document.querySelector(".command-band__rotation-chips")).toBeNull();
    });

    it("tapping a chip opens the rotation modal (same handler as the badge)", async () => {
      const user = userEvent.setup();
      const onShowRotationModal = vi.fn();
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
          ])] as any}
          currentTime={1200}
          players={players}
          onShowRotationModal={onShowRotationModal}
        />
      );
      await user.click(screen.getByText("#10"));
      expect(onShowRotationModal).toHaveBeenCalled();
    });

    it("defaults players to [] when the prop is omitted, without breaking existing baseProps-only tests", () => {
      render(
        <CommandBand
          {...baseProps}
          gamePlan={{ id: "gp-1" } as any}
          plannedRotations={[makeRotationWithSubs(25, [
            { playerOutId: "p9", playerInId: "p1", positionId: "pos1" },
          ])] as any}
          currentTime={1200}
        />
      );
      expect(document.querySelector(".command-band__rotation-chips")).toBeNull();
    });
  }
});
