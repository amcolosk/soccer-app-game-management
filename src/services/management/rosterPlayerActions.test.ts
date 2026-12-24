import { describe, it, expect, beforeEach } from 'vitest';
import '../../test/mockAmplifyClient';
import { managementModelMocks, resetManagementHarness } from '../../test/mockAmplifyClient';
import {
  addPlayerToRoster, removePlayerFromRoster, updateRosterEntry,
  togglePlayerPreferredPosition, createPlayer, updatePlayer,
  RosterPlayerValidationError,
} from './rosterPlayerActions';
import { teamFixture, playerFixture } from '../../test/fixtures/managementFixtures';
import type { TeamRoster } from '../../types/schema';

describe('addPlayerToRoster', () => {
  beforeEach(() => resetManagementHarness());

  it('creates a roster entry copying coaches from the team', async () => {
    const team = teamFixture({ id: 'team-1', coaches: ['user-1', 'user-2'] });
    const player = playerFixture({ id: 'player-1', coaches: ['user-1'] });
    await addPlayerToRoster(
      'team-1',
      { selectedPlayer: 'player-1', playerNumber: '9', preferredPositions: [] },
      { players: [player], teamRosters: [], teams: [team] },
    );
    expect(managementModelMocks.TeamRoster.create).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 'team-1', playerId: 'player-1', playerNumber: 9, coaches: ['user-1', 'user-2'] }),
    );
    // Player gains the team's co-coach.
    expect(managementModelMocks.Player.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'player-1', coaches: expect.arrayContaining(['user-1', 'user-2']) }),
    );
  });

  it('throws RosterPlayerValidationError without creating when the player number is already in use', async () => {
    const team = teamFixture({ id: 'team-1' });
    const existingRoster = { id: 'roster-1', teamId: 'team-1', playerNumber: 9 } as TeamRoster;
    await expect(
      addPlayerToRoster(
        'team-1',
        { selectedPlayer: 'player-2', playerNumber: '9', preferredPositions: [] },
        { players: [], teamRosters: [existingRoster], teams: [team] },
      ),
    ).rejects.toBeInstanceOf(RosterPlayerValidationError);
    expect(managementModelMocks.TeamRoster.create).not.toHaveBeenCalled();
  });

  it('throws plain Error("Team not found") when the team is missing', async () => {
    await expect(
      addPlayerToRoster(
        'missing-team',
        { selectedPlayer: 'player-1', playerNumber: '9', preferredPositions: [] },
        { players: [], teamRosters: [], teams: [] },
      ),
    ).rejects.toThrow('Team not found');
  });

  it('rolls back the created roster entry when the Player.update merge fails', async () => {
    const team = teamFixture({ id: 'team-1', coaches: ['user-1', 'user-2'] });
    const player = playerFixture({ id: 'player-1', coaches: ['user-1'] });
    managementModelMocks.TeamRoster.create.mockResolvedValueOnce({ data: { id: 'roster-created-1' } });
    managementModelMocks.Player.update.mockRejectedValueOnce(new Error('update failed'));

    await expect(
      addPlayerToRoster(
        'team-1',
        { selectedPlayer: 'player-1', playerNumber: '9', preferredPositions: [] },
        { players: [player], teamRosters: [], teams: [team] },
      ),
    ).rejects.toThrow('update failed');

    expect(managementModelMocks.TeamRoster.delete).toHaveBeenCalledWith({ id: 'roster-created-1' });
  });
});

describe('removePlayerFromRoster', () => {
  beforeEach(() => resetManagementHarness());
  it('deletes the roster entry', async () => {
    await removePlayerFromRoster('roster-1');
    expect(managementModelMocks.TeamRoster.delete).toHaveBeenCalledWith({ id: 'roster-1' });
  });
});

describe('addPlayerToRoster as guest', () => {
  beforeEach(() => resetManagementHarness());

  it('allows a blank number and omits playerNumber, setting isGuest', async () => {
    const team = teamFixture({ id: 'team-1', coaches: ['user-1'] });
    const player = playerFixture({ id: 'player-1', coaches: ['user-1'] });
    await addPlayerToRoster(
      'team-1',
      { selectedPlayer: 'player-1', playerNumber: '', preferredPositions: [], markExistingAsGuest: true },
      { players: [player], teamRosters: [], teams: [team] },
    );
    const args = managementModelMocks.TeamRoster.create.mock.calls[0][0];
    expect(args).toEqual(expect.objectContaining({ isGuest: true }));
    expect(args).not.toHaveProperty('playerNumber');
  });

  it('still requires a number for non-guests', async () => {
    await expect(
      addPlayerToRoster(
        'team-1',
        { selectedPlayer: 'player-1', playerNumber: '', preferredPositions: [] },
        { players: [], teamRosters: [], teams: [teamFixture({ id: 'team-1' })] },
      ),
    ).rejects.toBeInstanceOf(RosterPlayerValidationError);
  });

  it('rejects an invalid guest number', async () => {
    await expect(
      addPlayerToRoster(
        'team-1',
        { selectedPlayer: 'player-1', playerNumber: '120', preferredPositions: [], markExistingAsGuest: true },
        { players: [], teamRosters: [], teams: [teamFixture({ id: 'team-1' })] },
      ),
    ).rejects.toBeInstanceOf(RosterPlayerValidationError);
  });
});

describe('updateRosterEntry for guests', () => {
  beforeEach(() => resetManagementHarness());

  it('lets a guest clear their number (writes null)', async () => {
    const roster = { id: 'roster-1', teamId: 'team-1', playerId: 'player-1', playerNumber: 7, isGuest: true } as TeamRoster;
    await updateRosterEntry(roster, { playerNumber: '', preferredPositions: [], editFirstName: 'Gus', editLastName: 'Guest' }, [roster]);
    expect(managementModelMocks.TeamRoster.update).toHaveBeenCalledWith(expect.objectContaining({ id: 'roster-1', playerNumber: null }));
  });

  it('still requires a number for non-guests', async () => {
    const roster = { id: 'roster-1', teamId: 'team-1', playerId: 'player-1', playerNumber: 7 } as TeamRoster;
    await expect(
      updateRosterEntry(roster, { playerNumber: '', preferredPositions: [], editFirstName: 'A', editLastName: 'B' }, [roster]),
    ).rejects.toBeInstanceOf(RosterPlayerValidationError);
  });
});

describe('updateRosterEntry', () => {
  beforeEach(() => resetManagementHarness());

  it('updates the player name and roster entry', async () => {
    const roster = { id: 'roster-1', teamId: 'team-1', playerId: 'player-1', playerNumber: 9 } as TeamRoster;
    await updateRosterEntry(
      roster,
      { playerNumber: '10', preferredPositions: [], editFirstName: 'Alex', editLastName: 'Riley' },
      [roster],
    );
    expect(managementModelMocks.Player.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'player-1', firstName: 'Alex', lastName: 'Riley' }),
    );
    expect(managementModelMocks.TeamRoster.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'roster-1', playerNumber: 10 }),
    );
  });

  it('throws without updating when the new number collides with another roster entry', async () => {
    const roster = { id: 'roster-1', teamId: 'team-1', playerId: 'player-1', playerNumber: 9 } as TeamRoster;
    const other = { id: 'roster-2', teamId: 'team-1', playerId: 'player-2', playerNumber: 10 } as TeamRoster;
    await expect(
      updateRosterEntry(roster, { playerNumber: '10', preferredPositions: [], editFirstName: 'Alex', editLastName: 'Riley' }, [roster, other]),
    ).rejects.toBeInstanceOf(RosterPlayerValidationError);
    expect(managementModelMocks.TeamRoster.update).not.toHaveBeenCalled();
  });
});

describe('togglePlayerPreferredPosition', () => {
  beforeEach(() => resetManagementHarness());
  it('updates preferredPositions on the roster entry', async () => {
    const roster = { id: 'roster-1', teamId: 'team-1', playerId: 'player-1', preferredPositions: null } as TeamRoster;
    await togglePlayerPreferredPosition(roster, 'pos-1', true);
    expect(managementModelMocks.TeamRoster.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'roster-1' }),
    );
  });
});

describe('createPlayer / updatePlayer', () => {
  beforeEach(() => resetManagementHarness());

  it('creates a player under the current user', async () => {
    await createPlayer({ firstName: 'Alex', lastName: 'Riley', birthYear: '2013' }, 'user-1');
    expect(managementModelMocks.Player.create).toHaveBeenCalledWith(
      expect.objectContaining({ firstName: 'Alex', lastName: 'Riley', birthYear: 2013, coaches: ['user-1'] }),
    );
  });

  it('throws RosterPlayerValidationError without creating on missing name', async () => {
    await expect(createPlayer({ firstName: '', lastName: 'Riley', birthYear: '' }, 'user-1')).rejects.toBeInstanceOf(RosterPlayerValidationError);
    expect(managementModelMocks.Player.create).not.toHaveBeenCalled();
  });

  it('updates an existing player', async () => {
    const player = playerFixture({ id: 'player-1' });
    await updatePlayer(player, { firstName: 'Alexa', lastName: 'Riley', birthYear: '2013' });
    expect(managementModelMocks.Player.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'player-1', firstName: 'Alexa' }),
    );
  });
});
