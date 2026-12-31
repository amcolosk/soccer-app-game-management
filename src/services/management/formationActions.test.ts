import { describe, it, expect, beforeEach } from 'vitest';
import '../../test/mockAmplifyClient';
import { managementModelMocks, resetManagementHarness } from '../../test/mockAmplifyClient';
import {
  resolveFormationIdForTeam, createFormationPositionsForFormation,
  createFormation, updateFormationWithPositions, shareFormationWithCoaches, FormationValidationError,
} from './formationActions';
import { formationFixture, formationPositionFixture } from '../../test/fixtures/managementFixtures';
import type { Formation, FormationPosition } from '../../types/schema';

describe('resolveFormationIdForTeam', () => {
  beforeEach(() => resetManagementHarness());

  it('passes through a real Formation.id unchanged', async () => {
    const result = await resolveFormationIdForTeam('formation-existing', 'user-1', ['user-1']);
    expect(result).toBe('formation-existing');
    expect(managementModelMocks.Formation.create).not.toHaveBeenCalled();
  });

  it('returns undefined for an empty selection', async () => {
    const result = await resolveFormationIdForTeam('', 'user-1', ['user-1']);
    expect(result).toBeUndefined();
  });

  it('shares an existing formation with the team coaches passed in (#271)', async () => {
    managementModelMocks.Formation.get.mockResolvedValueOnce({
      data: formationFixture({ id: 'formation-existing', coaches: ['user-1'] }),
    });
    managementModelMocks.FormationPosition.list.mockResolvedValueOnce({
      data: [formationPositionFixture({ id: 'position-1', formationId: 'formation-existing', coaches: ['user-1'] })],
    });

    await resolveFormationIdForTeam('formation-existing', 'user-1', ['user-1', 'user-2']);

    expect(managementModelMocks.Formation.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'formation-existing', coaches: ['user-1', 'user-2'] }),
    );
    expect(managementModelMocks.FormationPosition.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'position-1', coaches: ['user-1', 'user-2'] }),
    );
  });

  it('creates a new Formation + positions for a template-N selection', async () => {
    managementModelMocks.Formation.create.mockResolvedValueOnce({ data: { id: 'new-formation' } });
    const result = await resolveFormationIdForTeam('template-0', 'user-1', ['user-1']);
    expect(result).toBe('new-formation');
    expect(managementModelMocks.Formation.create).toHaveBeenCalledWith(
      expect.objectContaining({ coaches: ['user-1'] }),
    );
    expect(managementModelMocks.FormationPosition.create).toHaveBeenCalled();
  });
});

describe('createFormationPositionsForFormation', () => {
  beforeEach(() => resetManagementHarness());
  it('creates positions in order with sortOrder starting at 1', async () => {
    await createFormationPositionsForFormation('formation-1', [
      { positionName: 'GK', abbreviation: 'GK', role: 'GOALKEEPER' },
      { positionName: 'CB', abbreviation: 'CB', role: 'DEFENDER' },
    ], ['user-1']);
    expect(managementModelMocks.FormationPosition.create).toHaveBeenNthCalledWith(1,
      expect.objectContaining({ formationId: 'formation-1', positionName: 'GK', sortOrder: 1 }));
    expect(managementModelMocks.FormationPosition.create).toHaveBeenNthCalledWith(2,
      expect.objectContaining({ formationId: 'formation-1', positionName: 'CB', sortOrder: 2 }));
  });
});

describe('shareFormationWithCoaches', () => {
  beforeEach(() => resetManagementHarness());

  it('merges new coaches into the formation and its positions', async () => {
    managementModelMocks.Formation.get.mockResolvedValueOnce({
      data: formationFixture({ id: 'formation-1', coaches: ['user-1'] }),
    });
    managementModelMocks.FormationPosition.list.mockResolvedValueOnce({
      data: [
        formationPositionFixture({ id: 'position-1', coaches: ['user-1'] }),
        formationPositionFixture({ id: 'position-2', coaches: ['user-1', 'user-2'] }),
      ],
    });

    await shareFormationWithCoaches('formation-1', ['user-1', 'user-2']);

    expect(managementModelMocks.Formation.update).toHaveBeenCalledWith({ id: 'formation-1', coaches: ['user-1', 'user-2'] });
    expect(managementModelMocks.FormationPosition.update).toHaveBeenCalledWith({ id: 'position-1', coaches: ['user-1', 'user-2'] });
    expect(managementModelMocks.FormationPosition.update).not.toHaveBeenCalledWith(expect.objectContaining({ id: 'position-2' }));
  });

  it('is a no-op when the formation already has all the coaches', async () => {
    managementModelMocks.Formation.get.mockResolvedValueOnce({
      data: formationFixture({ id: 'formation-1', coaches: ['user-1', 'user-2'] }),
    });
    managementModelMocks.FormationPosition.list.mockResolvedValueOnce({
      data: [formationPositionFixture({ id: 'position-1', coaches: ['user-1', 'user-2'] })],
    });

    await shareFormationWithCoaches('formation-1', ['user-1', 'user-2']);

    expect(managementModelMocks.Formation.update).not.toHaveBeenCalled();
    expect(managementModelMocks.FormationPosition.update).not.toHaveBeenCalled();
  });

  it('does nothing when the formation cannot be found', async () => {
    managementModelMocks.Formation.get.mockResolvedValueOnce({ data: null });

    await shareFormationWithCoaches('missing-formation', ['user-1', 'user-2']);

    expect(managementModelMocks.Formation.update).not.toHaveBeenCalled();
    expect(managementModelMocks.FormationPosition.list).not.toHaveBeenCalled();
  });
});

describe('createFormation', () => {
  beforeEach(() => resetManagementHarness());

  it('creates a Formation and its positions', async () => {
    managementModelMocks.Formation.create.mockResolvedValueOnce({ data: { id: 'formation-new' } });
    await createFormation({
      name: '4-3-3', playerCount: '2', sport: 'Soccer',
      positions: [
        { positionName: 'GK', abbreviation: 'GK', role: 'GOALKEEPER' },
        { positionName: 'CB', abbreviation: 'CB', role: 'DEFENDER' },
      ],
    }, 'user-1');
    expect(managementModelMocks.Formation.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: '4-3-3', playerCount: 2, coaches: ['user-1'] }),
    );
    expect(managementModelMocks.FormationPosition.create).toHaveBeenCalledTimes(2);
  });

  it('throws FormationValidationError without creating on invalid form data', async () => {
    await expect(createFormation({ name: '', playerCount: '', sport: 'Soccer', positions: [] }, 'user-1'))
      .rejects.toBeInstanceOf(FormationValidationError);
    expect(managementModelMocks.Formation.create).not.toHaveBeenCalled();
  });
});

describe('updateFormationWithPositions', () => {
  beforeEach(() => resetManagementHarness());

  it('updates the formation and existing positions in-place', async () => {
    const formation = formationFixture({ id: 'formation-1', playerCount: 1 }) as Formation;
    const existingPositions = [
      { id: 'pos-1', formationId: 'formation-1', positionName: 'GK', abbreviation: 'GK', role: 'GOALKEEPER', sortOrder: 1 } as FormationPosition,
    ];
    await updateFormationWithPositions(
      formation,
      { name: '4-3-3', playerCount: '1', sport: 'Soccer', positions: [{ positionName: 'GK2', abbreviation: 'GK', role: 'GOALKEEPER' }] },
      existingPositions,
      new Set<string>(),
    );
    expect(managementModelMocks.Formation.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'formation-1', name: '4-3-3' }),
    );
    expect(managementModelMocks.FormationPosition.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pos-1', positionName: 'GK2' }),
    );
  });

  it('throws FormationValidationError without updating on invalid form data', async () => {
    const formation = formationFixture({ id: 'formation-1' }) as Formation;
    await expect(
      updateFormationWithPositions(formation, { name: '', playerCount: '', sport: 'Soccer', positions: [] }, [], new Set()),
    ).rejects.toBeInstanceOf(FormationValidationError);
    expect(managementModelMocks.Formation.update).not.toHaveBeenCalled();
  });

  it('deletes excess positions and scrubs TeamRoster.preferredPositions referencing them', async () => {
    const formation = formationFixture({ id: 'formation-1', playerCount: 2 }) as Formation;
    const existingPositions = [
      { id: 'pos-1', formationId: 'formation-1', positionName: 'GK', abbreviation: 'GK', role: 'GOALKEEPER', sortOrder: 1 } as FormationPosition,
      { id: 'pos-2', formationId: 'formation-1', positionName: 'CB', abbreviation: 'CB', role: 'DEFENDER', sortOrder: 2 } as FormationPosition,
    ];
    managementModelMocks.TeamRoster.list.mockResolvedValueOnce({
      data: [{ id: 'roster-1', teamId: 'team-1', preferredPositions: 'pos-2' }],
    });
    await updateFormationWithPositions(
      formation,
      { name: '4-3-3', playerCount: '1', sport: 'Soccer', positions: [{ positionName: 'GK', abbreviation: 'GK', role: 'GOALKEEPER' }] },
      existingPositions,
      new Set(['team-1']),
    );
    expect(managementModelMocks.TeamRoster.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'roster-1', preferredPositions: undefined }),
    );
    expect(managementModelMocks.FormationPosition.delete).toHaveBeenCalledWith({ id: 'pos-2' });
  });
});
