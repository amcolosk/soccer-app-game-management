import { useCallback, useRef } from "react";

export interface SegmentedTabItem<T extends string> {
  key: T;
  label: string;
}

interface SegmentedTabsProps<T extends string> {
  items: Array<SegmentedTabItem<T>>;
  activeKey: T;
  onChange: (key: T) => void;
  /** Unique id prefix so aria-controls/id pairs don't collide when this
   *  control is (conditionally) mounted at more than one layout site. */
  idPrefix: string;
  ariaLabel: string;
}

/**
 * Generic segmented control (tablist/pill interaction, arrow-key semantics)
 * shared by StatsSubViewTabs (Goals/Shots/Saves) and any other same-screen
 * sub-view switcher, so the keyboard/aria behavior stays in one place.
 */
export function SegmentedTabs<T extends string>({
  items,
  activeKey,
  onChange,
  idPrefix,
  ariaLabel,
}: SegmentedTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const keys = items.map((item) => item.key);
    const currentIndex = keys.indexOf(activeKey);
    let nextIndex = currentIndex;

    if (e.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % keys.length;
      e.preventDefault();
    } else if (e.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + keys.length) % keys.length;
      e.preventDefault();
    } else if (e.key === "Home") {
      nextIndex = 0;
      e.preventDefault();
    } else if (e.key === "End") {
      nextIndex = keys.length - 1;
      e.preventDefault();
    } else {
      return;
    }

    if (nextIndex !== currentIndex) {
      const nextKey = keys[nextIndex];
      onChange(nextKey);
      setTimeout(() => {
        const btn = containerRef.current?.querySelector(
          `[data-subview-key="${nextKey}"]`
        ) as HTMLButtonElement | null;
        btn?.focus({ preventScroll: true });
      }, 0);
    }
  }, [items, activeKey, onChange]);

  return (
    <div
      ref={containerRef}
      className="stats-subview-tabs"
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={handleKeyDown}
    >
      {items.map((item) => {
        const isActive = activeKey === item.key;
        return (
          <button
            key={item.key}
            type="button"
            data-subview-key={item.key}
            role="tab"
            id={`${idPrefix}-subview-tab-${item.key}`}
            aria-selected={isActive}
            aria-controls={`${idPrefix}-subview-panel-${item.key}`}
            tabIndex={isActive ? 0 : -1}
            className={`stats-subview-tab${isActive ? " stats-subview-tab--active" : ""}`}
            onClick={() => onChange(item.key)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
