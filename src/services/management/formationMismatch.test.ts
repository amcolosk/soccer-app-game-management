import { describe, it, expect } from 'vitest';
import { assertFormationMatchesMaxPlayers, resolveSelectedFormationPlayerCount, FormationMismatchError } from './formationMismatch';
import { formationFixture } from '../../test/fixtures/managementFixtures';

describe('resolveSelectedFormationPlayerCount', () => {
  it('returns undefined for an empty selection', () => {
    expect(resolveSelectedFormationPlayerCount('', [])).toBeUndefined();
  });

  it('resolves a template-N key against FORMATION_TEMPLATES', () => {
    expect(resolveSelectedFormationPlayerCount('template-0', [])).toBeGreaterThan(0);
  });

  it('resolves a real Formation.id against accessibleFormations', () => {
    const formations = [formationFixture({ id: 'formation-11', playerCount: 11 })];
    expect(resolveSelectedFormationPlayerCount('formation-11', formations)).toBe(11);
  });

  it('returns undefined for an unresolvable Formation.id', () => {
    expect(resolveSelectedFormationPlayerCount('missing-id', [])).toBeUndefined();
  });
});

describe('assertFormationMatchesMaxPlayers', () => {
  it('no-ops when there is no selected formation', () => {
    expect(() => assertFormationMatchesMaxPlayers('', 7, [])).not.toThrow();
  });

  it('no-ops when the resolved count is unresolvable', () => {
    expect(() => assertFormationMatchesMaxPlayers('missing-id', 7, [])).not.toThrow();
  });

  it('no-ops when the resolved count matches maxPlayers', () => {
    const formations = [formationFixture({ id: 'formation-7', playerCount: 7 })];
    expect(() => assertFormationMatchesMaxPlayers('formation-7', 7, formations)).not.toThrow();
  });

  it('throws FormationMismatchError with the mismatch detail when counts differ', () => {
    const formations = [formationFixture({ id: 'formation-11', playerCount: 11 })];
    try {
      assertFormationMatchesMaxPlayers('formation-11', 7, formations);
      expect.unreachable('expected FormationMismatchError');
    } catch (error) {
      expect(error).toBeInstanceOf(FormationMismatchError);
      expect((error as FormationMismatchError).resolvedCount).toBe(11);
      expect((error as FormationMismatchError).maxPlayers).toBe(7);
      expect((error as Error).message).toContain('11 players');
      expect((error as Error).message).toContain('7');
    }
  });
});
