import { describe, it, expect } from 'vitest';
import {
  AGE_GROUP_PRESETS,
  getAgeGroupPreset,
  inferAgeGroupKeyFromTeam,
  findExactAgeGroupKey,
} from './teamDefaultsUtils';

describe('teamDefaultsUtils', () => {
  describe('getAgeGroupPreset', () => {
    it.each(AGE_GROUP_PRESETS)('round-trips $key', (preset) => {
      expect(getAgeGroupPreset(preset.key)).toEqual(preset);
    });

    it('returns undefined for an unknown key', () => {
      expect(getAgeGroupPreset('not-a-real-key')).toBeUndefined();
    });
  });

  describe('inferAgeGroupKeyFromTeam (closest-match, seeding)', () => {
    it.each(AGE_GROUP_PRESETS)('matches its own exact (maxPlayersOnField, halfLengthMinutes) pair for $key', (preset) => {
      expect(
        inferAgeGroupKeyFromTeam({
          maxPlayersOnField: preset.maxPlayersOnField,
          halfLengthMinutes: preset.halfLengthMinutes,
        }),
      ).toBe(preset.key);
    });

    it('returns undefined when no preset matches on player count at all', () => {
      expect(inferAgeGroupKeyFromTeam({ maxPlayersOnField: 6, halfLengthMinutes: 18 })).toBeUndefined();
    });

    it('tie-breaks the real 3-way 11-player tie by closest half length (38 min -> 15U-16U)', () => {
      // 13U-14U=35, 15U-16U=40, 17U-19U=45 all share maxPlayersOnField=11.
      // |38-40|=2 beats |38-35|=3 and |38-45|=7.
      expect(inferAgeGroupKeyFromTeam({ maxPlayersOnField: 11, halfLengthMinutes: 38 })).toBe('15u-16u-11v11');
    });

    it('tie-breaks toward the lower neighbor when closer (33 min -> 13U-14U)', () => {
      expect(inferAgeGroupKeyFromTeam({ maxPlayersOnField: 11, halfLengthMinutes: 33 })).toBe('13u-14u-11v11');
    });

    it('treats a missing halfLengthMinutes as 0 for tie-breaking purposes', () => {
      expect(inferAgeGroupKeyFromTeam({ maxPlayersOnField: 11, halfLengthMinutes: null })).toBe('13u-14u-11v11');
    });
  });

  describe('findExactAgeGroupKey (exact-match, display)', () => {
    it.each(AGE_GROUP_PRESETS)('round-trips its own exact values for $key', (preset) => {
      expect(
        findExactAgeGroupKey({
          maxPlayersOnField: preset.maxPlayersOnField,
          halfLengthMinutes: preset.halfLengthMinutes,
        }),
      ).toBe(preset.key);
    });

    it('returns undefined for a non-exact pair, including one that is merely closest to a preset', () => {
      // Same input as the closest-match 15U-16U test above -- proves the two
      // functions are genuinely different, not renamed copies of each other.
      expect(findExactAgeGroupKey({ maxPlayersOnField: 11, halfLengthMinutes: 38 })).toBeUndefined();
    });

    it('returns undefined for an unmatched player count', () => {
      expect(findExactAgeGroupKey({ maxPlayersOnField: 6, halfLengthMinutes: 18 })).toBeUndefined();
    });
  });
});
