import type { RosterAddMode } from "./managementReducers";

interface RosterAddModeToggleProps {
  mode: RosterAddMode;
  onChange: (mode: RosterAddMode) => void;
}

/** Segmented "Existing player" / "New guest player" switch for the roster-add form. */
export function RosterAddModeToggle({ mode, onChange }: RosterAddModeToggleProps) {
  return (
    <div className="roster-add-mode" role="radiogroup" aria-label="Add player type">
      <button
        type="button"
        role="radio"
        aria-checked={mode === "existing"}
        className={mode === "existing" ? "active" : ""}
        onClick={() => onChange("existing")}
      >
        Existing player
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={mode === "guest"}
        className={mode === "guest" ? "active" : ""}
        onClick={() => onChange("guest")}
      >
        New guest player
      </button>
    </div>
  );
}
