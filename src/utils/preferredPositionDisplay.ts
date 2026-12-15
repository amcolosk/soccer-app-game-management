/**
 * Shared icon/label convention for "hand-set vs. learned" preferred-position
 * hints, used by the four plain-JSX consumers (PlannerLineupView.tsx,
 * LineupShapeView.tsx, SubstitutionPanel.tsx, BenchTab.tsx) via
 * PreferredPositionBadge, and directly by the one <option>-based consumer
 * (LineupBuilder.tsx) that can't host a React component's markup/classes/
 * ARIA attributes. Pure module, no JSX.
 */

export const PREFERRED_POSITION_MARK = {
  'hand-set': '★',
  'learned': '☆',
} as const;

/**
 * '(ABBR)' for hand-set, '(usual ABBR)' for learned -- the word "usual" is
 * part of the required non-color distinction (WCAG 1.4.1, UI-review Finding
 * E), not cosmetic.
 */
export function formatPreferredPositionLabel(
  abbr: string,
  source: 'hand-set' | 'learned',
): string {
  return source === 'learned' ? `(usual ${abbr})` : `(${abbr})`;
}
