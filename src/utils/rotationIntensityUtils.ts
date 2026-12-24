import { getRotationsPerHalf } from "./gamePlannerTimeline";

export type RotationIntensity = "light" | "normal" | "often";

const INTENSITY_ROTATION_COUNTS: Record<RotationIntensity, number> = {
  light: 1,
  normal: 2,
  often: 3,
};

/** Maps a Lightly/Normally/Often preset onto the one real editable rotation
 *  setting (`rotationIntervalMinutes`), given the team's current half length.
 *  Uses floor-division (not round) specifically so the result, when run back
 *  through the shared "rotations per half" formula (`getRotationsPerHalf`,
 *  imported from `gamePlannerTimeline.ts`), reproduces the intended rotation
 *  count exactly for every half length this app actually supports (verified
 *  against all 6 real age-group half lengths: 20, 25, 30, 35, 40, 45 min) —
 *  `round` instead of `floor` was tried first and undershoots/overshoots for
 *  several of them (e.g. round(25/2)=13 gives 0 rotations for "Lightly" on a
 *  25-min half, not 1). See rotationIntensityUtils.test.ts for the full
 *  table-driven proof.
 */
export function mapIntensityToRotationInterval(
  intensity: RotationIntensity,
  halfLengthMinutes: number,
): number {
  const desiredRotations = INTENSITY_ROTATION_COUNTS[intensity];
  const rawInterval = Math.floor(halfLengthMinutes / (desiredRotations + 1));
  return Math.max(1, Math.min(99, rawInterval)); // same clamp as handleRotationIntervalChange
}

/** Reverse lookup for displaying which (if any) preset the dial should show
 *  as currently selected, given the team's existing settings. Returns
 *  undefined ("no preset highlighted / Custom") when the current derived
 *  rotations-per-half doesn't match any of the three presets exactly — e.g.
 *  a coach who hand-edited "Every (min)" in Advanced to something that
 *  derives to 0 or 4+ rotations per half. Never guesses the closest preset.
 */
export function inferIntensityFromRotationSettings(
  rotationIntervalMinutes: number,
  halfLengthMinutes: number,
): RotationIntensity | undefined {
  const derivedRotations = rotationIntervalMinutes > 0
    ? getRotationsPerHalf(halfLengthMinutes, rotationIntervalMinutes)
    : 0;
  const match = (Object.entries(INTENSITY_ROTATION_COUNTS) as [RotationIntensity, number][])
    .find(([, count]) => count === derivedRotations);
  return match?.[0];
}
