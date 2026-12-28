import { SegmentedTabs } from "./SegmentedTabs";

export type StatSubView = "goals" | "shots" | "saves";

const SUB_VIEWS: Array<{ key: StatSubView; label: string }> = [
  { key: "goals", label: "Goals" },
  { key: "shots", label: "Shots" },
  { key: "saves", label: "Saves" },
];

interface StatsSubViewTabsProps {
  activeSubView: StatSubView;
  onChange: (view: StatSubView) => void;
  /** Unique id prefix so aria-controls/id pairs don't collide when this
   *  control is (conditionally) mounted at more than one layout site. */
  idPrefix: string;
}

/**
 * Segmented control for switching between the Goals/Shots/Saves sub-views
 * inside the Notes tab's Game Log section (and, in the completed layout, as
 * a standalone section header). Reuses the tablist/pill interaction and
 * aria-selected/arrow-key semantics UI-SPEC §7.7 already specifies for the
 * Game Planner timeline (`PlanTab.tsx`'s `planner-timeline-pill` tablist)
 * rather than inventing a new pattern — via the shared `SegmentedTabs`.
 */
export function StatsSubViewTabs({ activeSubView, onChange, idPrefix }: StatsSubViewTabsProps) {
  return (
    <SegmentedTabs
      items={SUB_VIEWS}
      activeKey={activeSubView}
      onChange={onChange}
      idPrefix={idPrefix}
      ariaLabel="Goals sub-view"
    />
  );
}
