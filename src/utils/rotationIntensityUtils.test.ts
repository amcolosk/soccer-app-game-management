import { describe, expect, it } from "vitest";
import { getRotationsPerHalf } from "./gamePlannerTimeline";
import {
  inferIntensityFromRotationSettings,
  mapIntensityToRotationInterval,
  type RotationIntensity,
} from "./rotationIntensityUtils";

// All 6 real age-group half lengths from Andrea's table (7U-and-under/8U through 17U-19U).
const REAL_HALF_LENGTHS = [20, 25, 30, 35, 40, 45];

const INTENSITIES: { intensity: RotationIntensity; expectedRotations: number }[] = [
  { intensity: "light", expectedRotations: 1 },
  { intensity: "normal", expectedRotations: 2 },
  { intensity: "often", expectedRotations: 3 },
];

describe("mapIntensityToRotationInterval", () => {
  it.each(
    REAL_HALF_LENGTHS.flatMap((halfLengthMinutes) =>
      INTENSITIES.map(({ intensity, expectedRotations }) => ({
        halfLengthMinutes,
        intensity,
        expectedRotations,
      })),
    ),
  )(
    "intensity=$intensity, halfLength=$halfLengthMinutes -> reproduces $expectedRotations rotation(s)/half via getRotationsPerHalf",
    ({ halfLengthMinutes, intensity, expectedRotations }) => {
      const interval = mapIntensityToRotationInterval(intensity, halfLengthMinutes);
      expect(getRotationsPerHalf(halfLengthMinutes, interval)).toBe(expectedRotations);
    },
  );

  it("clamps the derived interval within [1, 99]", () => {
    // Pathologically short half length — not a real age-group value, just an edge-case guard.
    expect(mapIntensityToRotationInterval("often", 1)).toBeGreaterThanOrEqual(1);
  });
});

describe("inferIntensityFromRotationSettings", () => {
  it.each(
    REAL_HALF_LENGTHS.flatMap((halfLengthMinutes) =>
      INTENSITIES.map(({ intensity }) => ({ halfLengthMinutes, intensity })),
    ),
  )(
    "round-trips intensity=$intensity at halfLength=$halfLengthMinutes",
    ({ halfLengthMinutes, intensity }) => {
      const interval = mapIntensityToRotationInterval(intensity, halfLengthMinutes);
      expect(inferIntensityFromRotationSettings(interval, halfLengthMinutes)).toBe(intensity);
    },
  );

  it("returns undefined when the derived rotation count is 0 (no match)", () => {
    // interval larger than half length -> 0 rotations/half, no preset matches.
    expect(inferIntensityFromRotationSettings(99, 30)).toBeUndefined();
  });

  it("returns undefined when the derived rotation count is 4+ (no match)", () => {
    // 30 / 5 - 1 = 5 rotations/half, outside the 1/2/3 preset range.
    expect(inferIntensityFromRotationSettings(5, 30)).toBeUndefined();
  });

  it("returns undefined when rotationIntervalMinutes is 0 or negative", () => {
    expect(inferIntensityFromRotationSettings(0, 30)).toBeUndefined();
    expect(inferIntensityFromRotationSettings(-5, 30)).toBeUndefined();
  });
});
