import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PlayerAvailabilityGrid } from "./PlayerAvailabilityGrid";

vi.mock("../services/rotationPlannerService", () => ({
  updatePlayerAvailability: vi.fn(),
}));

vi.mock("../contexts/AvailabilityContext", () => ({
  useAvailability: vi.fn(),
}));

vi.mock("../utils/toast", () => ({
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showWarning: vi.fn(),
  showInfo: vi.fn(),
}));

vi.mock("../utils/errorHandler", () => ({
  handleApiError: vi.fn(),
}));

vi.mock("../utils/analytics", () => ({
  trackEvent: vi.fn(),
  AnalyticsEvents: {
    AVAILABILITY_MARKED: { category: "availability", action: "marked" },
  },
}));

import { updatePlayerAvailability } from "../services/rotationPlannerService";
import { useAvailability } from "../contexts/AvailabilityContext";
import { handleApiError } from "../utils/errorHandler";
import { trackEvent } from "../utils/analytics";

const mockUpdate = vi.mocked(updatePlayerAvailability);
const mockUseAvailability = vi.mocked(useAvailability);
const mockHandleApiError = vi.mocked(handleApiError);
const mockTrackEvent = vi.mocked(trackEvent);

const players = [
  { id: "p1", playerNumber: 5, firstName: "Alice", lastName: "Smith" },
  { id: "p2", playerNumber: 9, firstName: "Bob", lastName: "Jones" },
];

const defaultProps = {
  players,
  gameId: "game-1",
  coaches: ["coach-1"],
};

/** Helper: sets getPlayerAvailability to return a status per-player (default "available"). */
function mockAvailabilityByPlayer(statusByPlayerId: Record<string, string>) {
  mockUseAvailability.mockReturnValue({
    availabilities: [],
    getPlayerAvailability: (id: string) => statusByPlayerId[id] ?? "available",
  });
}

beforeEach(() => {
  mockUpdate.mockReset();
  mockHandleApiError.mockReset();
  mockAvailabilityByPlayer({});
});

describe("PlayerAvailabilityGrid — banner", () => {
  it('shows "All N players available" when nobody has an exception', () => {
    render(<PlayerAvailabilityGrid {...defaultProps} />);
    expect(screen.getByText("Player Availability")).toBeInTheDocument();
    expect(screen.getByText("All 2 players available")).toBeInTheDocument();
  });

  it('shows "N of M available" when some players have exceptions', () => {
    mockAvailabilityByPlayer({ p1: "absent" });
    render(<PlayerAvailabilityGrid {...defaultProps} />);
    expect(screen.getByText("1 of 2 available")).toBeInTheDocument();
  });

  it('shows "0 of M available" (not "All 0 players available") when nobody is available', () => {
    mockAvailabilityByPlayer({ p1: "absent", p2: "injured" });
    render(<PlayerAvailabilityGrid {...defaultProps} />);
    expect(screen.getByText("0 of 2 available")).toBeInTheDocument();
    expect(screen.queryByText(/All 0/)).not.toBeInTheDocument();
  });

  it("banner region is aria-live polite", () => {
    render(<PlayerAvailabilityGrid {...defaultProps} />);
    const banner = screen.getByText("All 2 players available").closest(".availability-banner");
    expect(banner).toHaveAttribute("aria-live", "polite");
  });
});

describe("PlayerAvailabilityGrid — exceptions list", () => {
  it("renders no exceptions list when everyone is available", () => {
    render(<PlayerAvailabilityGrid {...defaultProps} />);
    expect(document.querySelector(".availability-exceptions-list")).not.toBeInTheDocument();
  });

  it("renders one row per non-available player with name, number, and status pill", () => {
    mockAvailabilityByPlayer({ p1: "absent" });
    render(<PlayerAvailabilityGrid {...defaultProps} />);
    const rows = document.querySelectorAll(".availability-exception-row");
    expect(rows).toHaveLength(1);
    expect(within(rows[0] as HTMLElement).getByText("#5")).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText("Alice Smith")).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText("Absent")).toBeInTheDocument();
  });

  it('"Mark Available" calls updatePlayerAvailability with "available" and clears both window minutes, and fires AVAILABILITY_MARKED', async () => {
    const user = userEvent.setup();
    mockUpdate.mockResolvedValue(undefined);
    mockAvailabilityByPlayer({ p1: "absent" });

    render(<PlayerAvailabilityGrid {...defaultProps} />);
    await user.click(screen.getByRole("button", { name: "Mark Available" }));

    expect(mockUpdate).toHaveBeenCalledWith(
      "game-1", "p1", "available", undefined, ["coach-1"], null, null
    );
    expect(mockTrackEvent).toHaveBeenCalledWith("availability", "marked", "available");
  });

  it("tapping an exception row's pill reopens the status picker preselected to that player (single write path)", async () => {
    const user = userEvent.setup();
    mockUpdate.mockResolvedValue(undefined);
    mockAvailabilityByPlayer({ p1: "absent" });

    render(<PlayerAvailabilityGrid {...defaultProps} />);
    await user.click(screen.getByRole("button", { name: /Alice Smith: Absent/ }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Set status for Alice Smith")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Late Arrival/ }));

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith(
      "game-1", "p1", "late-arrival", undefined, ["coach-1"], undefined, undefined
    );
  });
});

describe("PlayerAvailabilityGrid — mark unavailable trigger + player picker", () => {
  it('opens the player picker listing only "available" players (exceptions already excluded)', async () => {
    const user = userEvent.setup();
    mockAvailabilityByPlayer({ p1: "absent" });

    render(<PlayerAvailabilityGrid {...defaultProps} />);
    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    const picker = document.querySelector(".availability-player-picker") as HTMLElement;
    expect(within(picker).getByText(/Bob Jones/)).toBeInTheDocument();
    expect(within(picker).queryByText(/Alice Smith/)).not.toBeInTheDocument();
  });

  it("trigger carries aria-disabled + title (not native disabled) when no players are available", () => {
    mockAvailabilityByPlayer({ p1: "absent", p2: "injured" });
    render(<PlayerAvailabilityGrid {...defaultProps} />);

    const trigger = screen.getByRole("button", { name: /Mark a player unavailable/ });
    expect(trigger).toHaveAttribute("aria-disabled", "true");
    expect(trigger).toHaveAttribute("title");
    expect(trigger).not.toBeDisabled();
  });

  it("clicking the trigger while aria-disabled does not open the picker", async () => {
    const user = userEvent.setup();
    mockAvailabilityByPlayer({ p1: "absent", p2: "injured" });
    render(<PlayerAvailabilityGrid {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("PlayerAvailabilityGrid — status picker", () => {
  it("builds options from STATUS_CYCLE excluding 'available'", async () => {
    const user = userEvent.setup();
    render(<PlayerAvailabilityGrid {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Alice Smith/ }));

    const picker = document.querySelector(".availability-status-picker") as HTMLElement;
    expect(within(picker).getByText(/Absent/)).toBeInTheDocument();
    expect(within(picker).getByText(/Late Arrival/)).toBeInTheDocument();
    expect(within(picker).getByText(/Injured/)).toBeInTheDocument();
    expect(within(picker).queryByText(/^Available$/)).not.toBeInTheDocument();
  });

  it("excludes 'Injured' when the picked player is in lineupPlayerIds", async () => {
    const user = userEvent.setup();
    render(<PlayerAvailabilityGrid {...defaultProps} lineupPlayerIds={["p1"]} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Alice Smith/ }));

    const picker = document.querySelector(".availability-status-picker") as HTMLElement;
    expect(within(picker).queryByText(/Injured/)).not.toBeInTheDocument();
    expect(within(picker).getByText(/Absent/)).toBeInTheDocument();
  });

  it("calls updatePlayerAvailability with halfLengthMinutes as availableFromMinute for late-arrival and fires AVAILABILITY_MARKED", async () => {
    const user = userEvent.setup();
    mockUpdate.mockResolvedValue(undefined);
    render(<PlayerAvailabilityGrid {...defaultProps} halfLengthMinutes={30} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Alice Smith/ }));
    await user.click(screen.getByRole("button", { name: /Late Arrival/ }));

    expect(mockUpdate).toHaveBeenCalledWith(
      "game-1", "p1", "late-arrival", undefined, ["coach-1"],
      30,        // availableFromMinute = halfLengthMinutes
      undefined  // availableUntilMinute
    );
    expect(mockTrackEvent).toHaveBeenCalledWith("availability", "marked", "late-arrival");
  });

  it("calls updatePlayerAvailability with elapsedGameMinutes as availableUntilMinute for injured", async () => {
    const user = userEvent.setup();
    mockUpdate.mockResolvedValue(undefined);
    render(<PlayerAvailabilityGrid {...defaultProps} elapsedGameMinutes={15} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Bob Jones/ }));
    await user.click(screen.getByRole("button", { name: /Injured/ }));

    expect(mockUpdate).toHaveBeenCalledWith(
      "game-1", "p2", "injured", undefined, ["coach-1"],
      null, // availableFromMinute — cleared
      15    // availableUntilMinute
    );
  });

  it("calls updatePlayerAvailability with null window minutes for absent", async () => {
    const user = userEvent.setup();
    mockUpdate.mockResolvedValue(undefined);
    render(<PlayerAvailabilityGrid {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Alice Smith/ }));
    await user.click(screen.getByRole("button", { name: /Absent/ }));

    expect(mockUpdate).toHaveBeenCalledWith(
      "game-1", "p1", "absent", undefined, ["coach-1"], null, null
    );
  });
});

describe("PlayerAvailabilityGrid — per-player pending guard", () => {
  it("disables that player's Undo control while their write is in flight, preventing a second mutation", async () => {
    const user = userEvent.setup();
    let resolveUpdate: (() => void) | undefined;
    mockUpdate.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveUpdate = resolve;
        })
    );
    mockAvailabilityByPlayer({ p1: "absent" });

    render(<PlayerAvailabilityGrid {...defaultProps} />);
    const undoButton = screen.getByRole("button", { name: "Mark Available" });

    await user.click(undoButton);
    expect(undoButton).toBeDisabled();

    // A second tap while pending must not fire a second mutation.
    await user.click(undoButton);
    expect(mockUpdate).toHaveBeenCalledTimes(1);

    resolveUpdate?.();
  });
});

describe("PlayerAvailabilityGrid — failure handling", () => {
  it("preserves handleApiError toast-and-leave-state-as-is behavior on rejection", async () => {
    const user = userEvent.setup();
    mockUpdate.mockRejectedValue(new Error("network"));

    render(<PlayerAvailabilityGrid {...defaultProps} />);
    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Alice Smith/ }));
    await user.click(screen.getByRole("button", { name: /Absent/ }));

    expect(mockHandleApiError).toHaveBeenCalledWith(
      expect.any(Error),
      "Failed to update player availability"
    );
  });

  it("does not call handleApiError on success", async () => {
    const user = userEvent.setup();
    mockUpdate.mockResolvedValue(undefined);

    render(<PlayerAvailabilityGrid {...defaultProps} />);
    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: /Alice Smith/ }));
    await user.click(screen.getByRole("button", { name: /Absent/ }));

    expect(mockHandleApiError).not.toHaveBeenCalled();
  });
});

describe("PlayerAvailabilityGrid — Escape/cancel paths", () => {
  it("Escape closes the picker without calling updatePlayerAvailability", async () => {
    const user = userEvent.setup();
    render(<PlayerAvailabilityGrid {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("Cancel closes the picker without calling updatePlayerAvailability", async () => {
    const user = userEvent.setup();
    render(<PlayerAvailabilityGrid {...defaultProps} />);

    await user.click(screen.getByRole("button", { name: /Mark a player unavailable/ }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
