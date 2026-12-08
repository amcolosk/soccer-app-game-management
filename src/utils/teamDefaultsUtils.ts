/**
 * Phase 2 Item 4 — Team-creation collapsed-advanced defaults ('new' Interface
 * Mode only). Pure data + two pure lookup functions, no React/Amplify import,
 * trivially unit-testable (see teamDefaultsUtils.test.ts).
 *
 * Andrew's age-group / format table (used verbatim). "Players on field" is
 * the actual on-field count, goalkeeper included where noted, excluded for
 * 7U-and-under where there is no goalkeeper -- maxPlayersOnField stores this
 * raw count either way, since the schema doesn't distinguish keeper from
 * field players. Boundary: "7U and under" tops out at 7U exactly; 8U starts
 * its own 5v5 row (Andrew corrected an earlier overlapping draft).
 */

export interface AgeGroupPreset {
  key: string;
  label: string;
  maxPlayersOnField: number;
  halfLengthMinutes: number;
}

export const AGE_GROUP_PRESETS: AgeGroupPreset[] = [
  { key: '7u-and-under-4v4', label: '7U and under (4v4, no goalkeeper)', maxPlayersOnField: 4, halfLengthMinutes: 20 },
  { key: '8u-5v5', label: '8U (5v5, incl. goalkeeper)', maxPlayersOnField: 5, halfLengthMinutes: 20 },
  { key: '9u-10u-7v7', label: '9U–10U (7v7, incl. goalkeeper)', maxPlayersOnField: 7, halfLengthMinutes: 25 },
  { key: '11u-12u-9v9', label: '11U–12U (9v9, incl. goalkeeper)', maxPlayersOnField: 9, halfLengthMinutes: 30 },
  { key: '13u-14u-11v11', label: '13U–14U (11v11, incl. goalkeeper)', maxPlayersOnField: 11, halfLengthMinutes: 35 },
  { key: '15u-16u-11v11', label: '15U–16U (11v11, incl. goalkeeper)', maxPlayersOnField: 11, halfLengthMinutes: 40 },
  { key: '17u-19u-11v11', label: '17U–19U (11v11, incl. goalkeeper)', maxPlayersOnField: 11, halfLengthMinutes: 45 },
];

/** Simple lookup by key, used both to populate the form on selection and
 * (reverse) by the closest-match/exact-match functions below. */
export function getAgeGroupPreset(key: string): AgeGroupPreset | undefined {
  return AGE_GROUP_PRESETS.find((preset) => preset.key === key);
}

/**
 * Closest-match, one-shot SEEDING function -- called exactly once, at
 * START_CREATE, to fill a new team's initial maxPlayers/halfLength from the
 * preset closest to a returning coach's most-recently-created team. Never
 * used for ongoing display (see findExactAgeGroupKey below for that job).
 *
 * Matches on maxPlayersOnField first; ties (several presets share a player
 * count -- 13U-14U/15U-16U/17U-19U all have 11) are broken by closest
 * halfLengthMinutes. Returns undefined only when no preset's
 * maxPlayersOnField matches at all -- callers must treat that as "don't
 * preselect," never guess.
 */
export function inferAgeGroupKeyFromTeam(
  team: { maxPlayersOnField: number; halfLengthMinutes?: number | null },
): string | undefined {
  const candidates = AGE_GROUP_PRESETS.filter((preset) => preset.maxPlayersOnField === team.maxPlayersOnField);
  if (candidates.length === 0) return undefined;
  if (candidates.length === 1) return candidates[0].key;

  const halfLength = team.halfLengthMinutes ?? 0;
  let best = candidates[0];
  let bestDiff = Math.abs(best.halfLengthMinutes - halfLength);
  for (let i = 1; i < candidates.length; i++) {
    const diff = Math.abs(candidates[i].halfLengthMinutes - halfLength);
    if (diff < bestDiff) {
      best = candidates[i];
      bestDiff = diff;
    }
  }
  return best.key;
}

/**
 * Exact-match, DISPLAY function -- called on every render everywhere the
 * age-group select's current "selected" value needs to be derived (after a
 * hand-edit in Advanced, when editing an existing team). Returns a preset
 * key only when both maxPlayersOnField and halfLengthMinutes exactly equal a
 * preset row; undefined otherwise ("Custom"/blank). Never used for
 * preselection-seeding, which always uses the closest-match function above.
 */
export function findExactAgeGroupKey(
  team: { maxPlayersOnField: number; halfLengthMinutes?: number | null },
): string | undefined {
  const halfLength = team.halfLengthMinutes ?? 0;
  const match = AGE_GROUP_PRESETS.find(
    (preset) => preset.maxPlayersOnField === team.maxPlayersOnField && preset.halfLengthMinutes === halfLength,
  );
  return match?.key;
}
