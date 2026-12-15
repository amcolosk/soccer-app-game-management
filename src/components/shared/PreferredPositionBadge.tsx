import { PREFERRED_POSITION_MARK, formatPreferredPositionLabel } from "../../utils/preferredPositionDisplay";

export interface PreferredPositionBadgeProps {
  abbr: string;
  source: 'hand-set' | 'learned';
  /** Compact mode (BenchTab.tsx): renders only the icon + aria-label, no
   * "(ABBR)"/"(usual ABBR)" text -- used where row width is tight. */
  compact?: boolean;
}

/**
 * Shared presentational badge for the hand-set (★) vs. learned (☆)
 * preferred-position hint. See docs/specs/UI-SPEC.md §5.8 for the full
 * contract this implements.
 *
 * Accessibility (WCAG 1.4.1 -- never color alone): the star glyph is
 * wrapped in aria-hidden, and the container carries a descriptive
 * aria-label only for the learned case -- a hand-set badge's own visible
 * text ("★ (ABBR)") is unambiguous on its own, matching today's existing
 * behavior, so no extra aria-label is added there.
 */
export function PreferredPositionBadge({ abbr, source, compact = false }: PreferredPositionBadgeProps) {
  const mark = PREFERRED_POSITION_MARK[source];
  const label = formatPreferredPositionLabel(abbr, source);
  const ariaLabel = source === 'learned' ? 'Usual position, based on recent games' : undefined;

  return (
    <span
      className={`preferred-position-badge preferred-position-badge--${source}`}
      {...(ariaLabel ? { 'aria-label': ariaLabel } : {})}
    >
      <span aria-hidden="true">{mark}</span>
      {!compact && <span> {label}</span>}
    </span>
  );
}
