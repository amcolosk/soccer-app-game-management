import { describe, it, expect, beforeEach } from 'vitest';
import '../../test/mockAmplifyClient';
import { managementModelMocks, resetManagementHarness } from '../../test/mockAmplifyClient';
import { createTeam, updateTeam, updateTeamFormation, TeamValidationError } from './teamActions';
import { FormationMismatchError } from './formationMismatch';
import { teamFixture, formationFixture } from '../../test/fixtures/managementFixtures';

const baseForm = {
  name: 'Thunder FC',
  maxPlayers: '7',
  halfLength: '25',
  sport: 'Soccer',
  gameFormat: 'Halves',
  selectedFormation: '',
};

describe('createTeam', () => {
  beforeEach(() => resetManagementHarness());

  it('creates a team with coaches/ownerId set to the current user', async () => {
    await createTeam(baseForm, 'user-1', []);
    expect(managementModelMocks.Team.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Thunder FC', coaches: ['user-1'], ownerId: 'user-1', maxPlayersOnField: 7, halfLengthMinutes: 25 }),
    );
  });

  it('throws TeamValidationError without calling Team.create on invalid form data', async () => {
    await expect(createTeam({ ...baseForm, name: '' }, 'user-1', [])).rejects.toBeInstanceOf(TeamValidationError);
    expect(managementModelMocks.Team.create).not.toHaveBeenCalled();
  });

  it('throws FormationMismatchError without calling Team.create when the formation/max-players mismatch', async () => {
    const formations = [formationFixture({ id: 'formation-11', playerCount: 11 })];
    await expect(
      createTeam({ ...baseForm, selectedFormation: 'formation-11' }, 'user-1', formations),
    ).rejects.toBeInstanceOf(FormationMismatchError);
    expect(managementModelMocks.Team.create).not.toHaveBeenCalled();
  });
});

describe('updateTeam', () => {
  beforeEach(() => resetManagementHarness());

  it('updates a team, preserving its existing coaches for formation resolution', async () => {
    const team = teamFixture({ id: 'team-1', coaches: ['user-1', 'user-2'] });
    await updateTeam(team, baseForm, 'user-1', []);
    expect(managementModelMocks.Team.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'team-1', name: 'Thunder FC' }),
    );
  });

  it('throws FormationMismatchError without calling Team.update on mismatch', async () => {
    const team = teamFixture({ id: 'team-1' });
    const formations = [formationFixture({ id: 'formation-11', playerCount: 11 })];
    await expect(
      updateTeam(team, { ...baseForm, selectedFormation: 'formation-11' }, 'user-1', formations),
    ).rejects.toBeInstanceOf(FormationMismatchError);
    expect(managementModelMocks.Team.update).not.toHaveBeenCalled();
  });
});

describe('updateTeamFormation', () => {
  beforeEach(() => resetManagementHarness());

  it('persists a matching formation selection', async () => {
    const team = teamFixture({ id: 'team-1', maxPlayersOnField: 11 });
    const formations = [formationFixture({ id: 'formation-11', playerCount: 11 })];
    await updateTeamFormation(team, 'formation-11', 'user-1', formations);
    expect(managementModelMocks.Team.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'team-1', formationId: 'formation-11' }),
    );
  });

  it('throws FormationMismatchError without calling Team.update on mismatch', async () => {
    const team = teamFixture({ id: 'team-1', maxPlayersOnField: 7 });
    const formations = [formationFixture({ id: 'formation-11', playerCount: 11 })];
    await expect(updateTeamFormation(team, 'formation-11', 'user-1', formations)).rejects.toBeInstanceOf(FormationMismatchError);
    expect(managementModelMocks.Team.update).not.toHaveBeenCalled();
  });
});
