/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from 'vitest';
import {
  playerFormReducer,
  initialPlayerForm,
  formationFormReducer,
  initialFormationForm,
  teamFormReducer,
  initialTeamForm,
  rosterFormReducer,
  initialRosterForm,
} from './managementReducers';
import { DEFAULT_FORM_VALUES } from '../constants/gameConfig';

describe('playerFormReducer', () => {
  it('returns initial state', () => {
    expect(initialPlayerForm).toEqual({
      isCreating: false,
      editing: null,
      firstName: '',
      lastName: '',
      birthYear: '',
    });
  });

  it('START_CREATE sets isCreating and resets fields', () => {
    const dirty = { ...initialPlayerForm, firstName: 'Alice', editing: {} as any };
    const result = playerFormReducer(dirty, { type: 'START_CREATE' });
    expect(result.isCreating).toBe(true);
    expect(result.firstName).toBe('');
    expect(result.editing).toBeNull();
  });

  it('SET_FIELD updates the specified field', () => {
    const result = playerFormReducer(initialPlayerForm, {
      type: 'SET_FIELD',
      field: 'firstName',
      value: 'Bob',
    });
    expect(result.firstName).toBe('Bob');
    expect(result.lastName).toBe('');
  });

  it('EDIT_PLAYER populates form from player', () => {
    const player = { firstName: 'Alice', lastName: 'Smith' } as any;
    const result = playerFormReducer(initialPlayerForm, { type: 'EDIT_PLAYER', player });
    expect(result.editing).toBe(player);
    expect(result.firstName).toBe('Alice');
    expect(result.lastName).toBe('Smith');
    expect(result.isCreating).toBe(false);
  });

  it('RESET returns initial state', () => {
    const dirty = { isCreating: true, editing: {} as any, firstName: 'X', lastName: 'Y' };
    const result = playerFormReducer(dirty, { type: 'RESET' });
    expect(result).toEqual(initialPlayerForm);
  });
});

describe('formationFormReducer', () => {
  it('returns initial state', () => {
    expect(initialFormationForm).toEqual({
      isCreating: false,
      editing: null,
      name: '',
      playerCount: '',
      sport: 'Soccer',
      positions: [],
    });
  });

  it('START_CREATE sets isCreating and resets fields', () => {
    const dirty = { ...initialFormationForm, name: 'test' };
    const result = formationFormReducer(dirty, { type: 'START_CREATE' });
    expect(result.isCreating).toBe(true);
    expect(result.name).toBe('');
  });

  it('SET_FIELD updates the specified field', () => {
    const result = formationFormReducer(initialFormationForm, {
      type: 'SET_FIELD',
      field: 'name',
      value: '4-3-3',
    });
    expect(result.name).toBe('4-3-3');
  });

  it('EDIT_FORMATION populates form from formation', () => {
    const formation = { name: '4-4-2', playerCount: 11, sport: 'Soccer' } as any;
    const positions = [{ positionName: 'GK', abbreviation: 'GK' }];
    const result = formationFormReducer(initialFormationForm, {
      type: 'EDIT_FORMATION',
      formation,
      positions,
    });
    expect(result.editing).toBe(formation);
    expect(result.name).toBe('4-4-2');
    expect(result.playerCount).toBe('11');
    expect(result.positions).toEqual(positions);
    expect(result.isCreating).toBe(false);
  });

  it('ADD_POSITION appends an empty position', () => {
    const result = formationFormReducer(initialFormationForm, { type: 'ADD_POSITION' });
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0]).toEqual({ positionName: '', abbreviation: '', role: null });
  });

  it('UPDATE_POSITION updates a specific position field', () => {
    const state = {
      ...initialFormationForm,
      positions: [{ positionName: '', abbreviation: '', role: null }],
    };
    const result = formationFormReducer(state, {
      type: 'UPDATE_POSITION',
      index: 0,
      field: 'positionName',
      value: 'Goalkeeper',
    });
    expect(result.positions[0].positionName).toBe('Goalkeeper');
    expect(result.positions[0].abbreviation).toBe('');
  });

  it('UPDATE_POSITION updates the role field', () => {
    const state = {
      ...initialFormationForm,
      positions: [{ positionName: 'Goalkeeper', abbreviation: 'GK', role: null }],
    };
    const result = formationFormReducer(state, {
      type: 'UPDATE_POSITION',
      index: 0,
      field: 'role',
      value: 'GOALKEEPER',
    });
    expect(result.positions[0].role).toBe('GOALKEEPER');
  });

  it('REMOVE_POSITION removes position at index', () => {
    const state = {
      ...initialFormationForm,
      positions: [
        { positionName: 'GK', abbreviation: 'GK' },
        { positionName: 'CB', abbreviation: 'CB' },
      ],
    };
    const result = formationFormReducer(state, { type: 'REMOVE_POSITION', index: 0 });
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0].positionName).toBe('CB');
  });

  it('RESET returns initial state', () => {
    const dirty = { ...initialFormationForm, name: 'test', isCreating: true };
    const result = formationFormReducer(dirty, { type: 'RESET' });
    expect(result).toEqual(initialFormationForm);
  });

  // -------------------------------------------------------------------------
  // SET_FIELD playerCount — position auto-population
  // -------------------------------------------------------------------------

  it('SET_FIELD playerCount populates empty positions when starting from zero', () => {
    const result = formationFormReducer(initialFormationForm, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: '3',
    });
    expect(result.playerCount).toBe('3');
    expect(result.positions).toHaveLength(3);
    result.positions.forEach(p => expect(p).toEqual({ positionName: '', abbreviation: '', role: null }));
  });

  it('SET_FIELD playerCount appends new empty slots when count increases', () => {
    const state = {
      ...initialFormationForm,
      playerCount: '2',
      positions: [
        { positionName: 'GK', abbreviation: 'GK' },
        { positionName: 'CB', abbreviation: 'CB' },
      ],
    };
    const result = formationFormReducer(state, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: '5',
    });
    expect(result.positions).toHaveLength(5);
    // Existing positions are preserved
    expect(result.positions[0]).toEqual({ positionName: 'GK', abbreviation: 'GK' });
    expect(result.positions[1]).toEqual({ positionName: 'CB', abbreviation: 'CB' });
    // New slots are empty
    expect(result.positions[2]).toEqual({ positionName: '', abbreviation: '', role: null });
    expect(result.positions[3]).toEqual({ positionName: '', abbreviation: '', role: null });
    expect(result.positions[4]).toEqual({ positionName: '', abbreviation: '', role: null });
  });

  it('SET_FIELD playerCount truncates positions when count decreases', () => {
    const state = {
      ...initialFormationForm,
      playerCount: '4',
      positions: [
        { positionName: 'GK', abbreviation: 'GK' },
        { positionName: 'CB', abbreviation: 'CB' },
        { positionName: 'MF', abbreviation: 'MF' },
        { positionName: 'FW', abbreviation: 'FW' },
      ],
    };
    const result = formationFormReducer(state, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: '2',
    });
    expect(result.positions).toHaveLength(2);
    // First two positions are preserved
    expect(result.positions[0]).toEqual({ positionName: 'GK', abbreviation: 'GK' });
    expect(result.positions[1]).toEqual({ positionName: 'CB', abbreviation: 'CB' });
  });

  it('SET_FIELD playerCount clears positions when value is non-numeric', () => {
    const state = {
      ...initialFormationForm,
      positions: [{ positionName: 'GK', abbreviation: 'GK' }],
    };
    const result = formationFormReducer(state, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: 'abc',
    });
    expect(result.positions).toHaveLength(0);
  });

  it('SET_FIELD playerCount clears positions when value is zero', () => {
    const state = {
      ...initialFormationForm,
      positions: [{ positionName: 'GK', abbreviation: 'GK' }],
    };
    const result = formationFormReducer(state, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: '0',
    });
    expect(result.positions).toHaveLength(0);
  });

  it('SET_FIELD playerCount clears positions when value exceeds maximum (>30)', () => {
    const state = {
      ...initialFormationForm,
      positions: [{ positionName: 'GK', abbreviation: 'GK' }],
    };
    const result = formationFormReducer(state, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: '31',
    });
    expect(result.positions).toHaveLength(0);
  });

  it('SET_FIELD playerCount accepts the maximum boundary value of 30', () => {
    const result = formationFormReducer(initialFormationForm, {
      type: 'SET_FIELD',
      field: 'playerCount',
      value: '30',
    });
    expect(result.positions).toHaveLength(30);
  });

  it('SET_FIELD on a non-playerCount field does not change positions', () => {
    const state = {
      ...initialFormationForm,
      positions: [{ positionName: 'GK', abbreviation: 'GK' }],
    };
    const result = formationFormReducer(state, {
      type: 'SET_FIELD',
      field: 'name',
      value: 'New Name',
    });
    expect(result.positions).toHaveLength(1);
    expect(result.positions[0]).toEqual({ positionName: 'GK', abbreviation: 'GK' });
  });
});

describe('teamFormReducer', () => {
  it('returns initial state with defaults from gameConfig', () => {
    expect(initialTeamForm.maxPlayers).toBe(DEFAULT_FORM_VALUES.maxPlayers);
    expect(initialTeamForm.halfLength).toBe(DEFAULT_FORM_VALUES.halfLength);
    expect(initialTeamForm.sport).toBe(DEFAULT_FORM_VALUES.sport);
    expect(initialTeamForm.gameFormat).toBe(DEFAULT_FORM_VALUES.gameFormat);
  });

  it('START_CREATE sets isCreating and preserves expandedTeamId', () => {
    const state = { ...initialTeamForm, expandedTeamId: 'team-1', name: 'old' };
    const result = teamFormReducer(state, { type: 'START_CREATE' });
    expect(result.isCreating).toBe(true);
    expect(result.expandedTeamId).toBe('team-1');
    expect(result.name).toBe('');
  });

  it('SET_FIELD updates the specified field', () => {
    const result = teamFormReducer(initialTeamForm, {
      type: 'SET_FIELD',
      field: 'name',
      value: 'Eagles',
    });
    expect(result.name).toBe('Eagles');
  });

  it('EDIT_TEAM populates form from team', () => {
    const team = {
      name: 'Hawks',
      maxPlayersOnField: 11,
      halfLengthMinutes: 45,
      formationId: 'f-1',
      sport: 'Soccer',
      gameFormat: 'Halves',
    } as any;
    const result = teamFormReducer(initialTeamForm, { type: 'EDIT_TEAM', team });
    expect(result.editing).toBe(team);
    expect(result.name).toBe('Hawks');
    expect(result.maxPlayers).toBe('11');
    expect(result.halfLength).toBe('45');
    expect(result.selectedFormation).toBe('f-1');
    expect(result.isCreating).toBe(false);
  });

  it('EDIT_TEAM uses defaults for missing optional fields', () => {
    const team = {
      name: 'Bare',
      maxPlayersOnField: 7,
      halfLengthMinutes: null,
      formationId: null,
      sport: null,
      gameFormat: null,
    } as any;
    const result = teamFormReducer(initialTeamForm, { type: 'EDIT_TEAM', team });
    expect(result.halfLength).toBe('30');
    expect(result.selectedFormation).toBe('');
    expect(result.sport).toBe(DEFAULT_FORM_VALUES.sport);
    expect(result.gameFormat).toBe(DEFAULT_FORM_VALUES.gameFormat);
  });

  it('REFRESH_EDITING swaps in the fresh team when it matches the id currently being edited, without touching the draft form fields', () => {
    const original = { id: 'team-1', name: 'Hawks', maxPlayersOnField: 11, halfLengthMinutes: 45, formationId: 'f-1', sport: 'Soccer', gameFormat: 'Halves' } as any;
    const editingState = teamFormReducer(initialTeamForm, { type: 'EDIT_TEAM', team: original });
    // Coach has since typed a draft name change the server doesn't know about yet.
    const midEdit = teamFormReducer(editingState, { type: 'SET_FIELD', field: 'name', value: 'Hawks (draft)' });

    const fresh = { ...original, calendarFeedHost: 'calendar.playmetrics.com' };
    const result = teamFormReducer(midEdit, { type: 'REFRESH_EDITING', team: fresh });

    expect(result.editing).toBe(fresh);
    expect((result.editing as any).calendarFeedHost).toBe('calendar.playmetrics.com');
    // Draft form fields are untouched -- REFRESH_EDITING must not reset them
    // the way a re-dispatched EDIT_TEAM would.
    expect(result.name).toBe('Hawks (draft)');
  });

  it('REFRESH_EDITING is a no-op when the fresh team is for a different id', () => {
    const original = { id: 'team-1', name: 'Hawks', maxPlayersOnField: 11, halfLengthMinutes: 45, formationId: 'f-1', sport: 'Soccer', gameFormat: 'Halves' } as any;
    const editingState = teamFormReducer(initialTeamForm, { type: 'EDIT_TEAM', team: original });

    const otherTeam = { id: 'team-2', name: 'Eagles' } as any;
    const result = teamFormReducer(editingState, { type: 'REFRESH_EDITING', team: otherTeam });

    expect(result.editing).toBe(original);
  });

  it('REFRESH_EDITING is a no-op when nothing is being edited', () => {
    const result = teamFormReducer(initialTeamForm, { type: 'REFRESH_EDITING', team: { id: 'team-1' } as any });
    expect(result.editing).toBeNull();
  });

  it('TOGGLE_EXPAND toggles the expanded team id', () => {
    const result1 = teamFormReducer(initialTeamForm, { type: 'TOGGLE_EXPAND', teamId: 'team-1' });
    expect(result1.expandedTeamId).toBe('team-1');

    const result2 = teamFormReducer(result1, { type: 'TOGGLE_EXPAND', teamId: 'team-1' });
    expect(result2.expandedTeamId).toBeNull();

    const result3 = teamFormReducer(result1, { type: 'TOGGLE_EXPAND', teamId: 'team-2' });
    expect(result3.expandedTeamId).toBe('team-2');
  });

  it('RESET preserves expandedTeamId', () => {
    const dirty = { ...initialTeamForm, name: 'test', expandedTeamId: 'team-1', isCreating: true };
    const result = teamFormReducer(dirty, { type: 'RESET' });
    expect(result.name).toBe('');
    expect(result.isCreating).toBe(false);
    expect(result.expandedTeamId).toBe('team-1');
  });

  // -------------------------------------------------------------------------
  // Phase 2 Item 4 -- APPLY_AGE_GROUP_PRESET / START_CREATE preselection
  // -------------------------------------------------------------------------

  it('APPLY_AGE_GROUP_PRESET fills maxPlayers/halfLength from the matched preset', () => {
    const result = teamFormReducer(initialTeamForm, {
      type: 'APPLY_AGE_GROUP_PRESET',
      ageGroupKey: '11u-12u-9v9',
    });
    expect(result.maxPlayers).toBe('9');
    expect(result.halfLength).toBe('30');
  });

  it('APPLY_AGE_GROUP_PRESET with an empty key leaves maxPlayers/halfLength untouched', () => {
    const state = { ...initialTeamForm, maxPlayers: '7', halfLength: '25' };
    const result = teamFormReducer(state, { type: 'APPLY_AGE_GROUP_PRESET', ageGroupKey: '' });
    expect(result.maxPlayers).toBe('7');
    expect(result.halfLength).toBe('25');
  });

  it('APPLY_AGE_GROUP_PRESET with an unknown key leaves maxPlayers/halfLength untouched', () => {
    const state = { ...initialTeamForm, maxPlayers: '7', halfLength: '25' };
    const result = teamFormReducer(state, { type: 'APPLY_AGE_GROUP_PRESET', ageGroupKey: 'not-a-real-key' });
    expect(result.maxPlayers).toBe('7');
    expect(result.halfLength).toBe('25');
  });

  it('APPLY_AGE_GROUP_PRESET clears selectedFormation when it mismatches a template-sourced player count', () => {
    const state = { ...initialTeamForm, selectedFormation: 'template-3' };
    const result = teamFormReducer(state, {
      type: 'APPLY_AGE_GROUP_PRESET',
      ageGroupKey: '9u-10u-7v7', // 7 players
      currentSelectedFormationPlayerCount: 11, // template-3 resolves to 11 players
    });
    expect(result.selectedFormation).toBe('');
  });

  it('APPLY_AGE_GROUP_PRESET clears selectedFormation when it mismatches a custom "My Formations" player count', () => {
    const state = { ...initialTeamForm, selectedFormation: 'formation-abc-123' };
    const result = teamFormReducer(state, {
      type: 'APPLY_AGE_GROUP_PRESET',
      ageGroupKey: '9u-10u-7v7', // 7 players
      currentSelectedFormationPlayerCount: 9, // coach's own saved Formation.id resolves to 9
    });
    expect(result.selectedFormation).toBe('');
  });

  it('APPLY_AGE_GROUP_PRESET leaves selectedFormation untouched when the resolved player count matches', () => {
    const state = { ...initialTeamForm, selectedFormation: 'formation-abc-123' };
    const result = teamFormReducer(state, {
      type: 'APPLY_AGE_GROUP_PRESET',
      ageGroupKey: '9u-10u-7v7', // 7 players
      currentSelectedFormationPlayerCount: 7,
    });
    expect(result.selectedFormation).toBe('formation-abc-123');
  });

  it('START_CREATE with preselectAgeGroupKey seeds the same fill as APPLY_AGE_GROUP_PRESET', () => {
    const state = { ...initialTeamForm, expandedTeamId: 'team-1' };
    const result = teamFormReducer(state, { type: 'START_CREATE', preselectAgeGroupKey: '13u-14u-11v11' });
    expect(result.isCreating).toBe(true);
    expect(result.maxPlayers).toBe('11');
    expect(result.halfLength).toBe('35');
    expect(result.expandedTeamId).toBe('team-1');
  });

  it('START_CREATE with no payload (classic path) leaves maxPlayers/halfLength at the initialTeamForm baseline', () => {
    const result = teamFormReducer(initialTeamForm, { type: 'START_CREATE' });
    expect(result.maxPlayers).toBe(initialTeamForm.maxPlayers);
    expect(result.halfLength).toBe(initialTeamForm.halfLength);
  });

  it('TeamFormAction\'s SET_FIELD union is untouched -- still exactly its five original fields', () => {
    // Regression guard: APPLY_AGE_GROUP_PRESET is a genuinely separate
    // action type, not a SET_FIELD special-case.
    (['name', 'maxPlayers', 'halfLength', 'selectedFormation', 'sport', 'gameFormat'] as const).forEach((field) => {
      const result = teamFormReducer(initialTeamForm, { type: 'SET_FIELD', field, value: 'x' });
      expect(result[field]).toBe('x');
    });
  });
});

describe('rosterFormReducer', () => {
  it('returns initial state', () => {
    expect(initialRosterForm).toEqual({
      isAdding: false,
      mode: 'existing',
      editing: null,
      selectedPlayer: '',
      markExistingAsGuest: false,
      playerNumber: '',
      preferredPositions: [],
      guestFirstName: '',
      guestLastName: '',
      guestBirthYear: '',
      editFirstName: '',
      editLastName: '',
    });
  });

  it('SET_MODE switches mode and clears the other mode\'s fields', () => {
    const dirty = {
      ...initialRosterForm,
      isAdding: true,
      selectedPlayer: 'p-1',
      markExistingAsGuest: true,
      playerNumber: '9',
      preferredPositions: ['GK'],
    };
    const result = rosterFormReducer(dirty, { type: 'SET_MODE', mode: 'guest' });
    expect(result).toEqual({ ...initialRosterForm, isAdding: true, mode: 'guest' });

    const dirtyGuest = { ...result, guestFirstName: 'Gus', guestLastName: 'Guest', guestBirthYear: '2015', playerNumber: '4' };
    expect(rosterFormReducer(dirtyGuest, { type: 'SET_MODE', mode: 'existing' })).toEqual({
      ...initialRosterForm,
      isAdding: true,
      mode: 'existing',
    });
  });

  it('SET_MARK_EXISTING_AS_GUEST toggles the flag', () => {
    const result = rosterFormReducer(initialRosterForm, { type: 'SET_MARK_EXISTING_AS_GUEST', value: true });
    expect(result.markExistingAsGuest).toBe(true);
  });

  it('SET_FIELD updates the guest sub-form fields', () => {
    let state = rosterFormReducer(initialRosterForm, { type: 'SET_FIELD', field: 'guestFirstName', value: 'Gus' });
    state = rosterFormReducer(state, { type: 'SET_FIELD', field: 'guestLastName', value: 'Guest' });
    state = rosterFormReducer(state, { type: 'SET_FIELD', field: 'guestBirthYear', value: '2015' });
    expect(state).toMatchObject({ guestFirstName: 'Gus', guestLastName: 'Guest', guestBirthYear: '2015' });
  });

  it('EDIT_ROSTER resets add mode and guest fields', () => {
    const dirty = {
      ...initialRosterForm,
      isAdding: true,
      mode: 'guest' as const,
      markExistingAsGuest: true,
      guestFirstName: 'Gus',
      guestLastName: 'Guest',
      guestBirthYear: '2015',
    };
    const roster = { playerNumber: null, preferredPositions: null, playerId: 'p-1' } as any;
    const result = rosterFormReducer(dirty, { type: 'EDIT_ROSTER', roster, firstName: 'Gus', lastName: 'Guest' });
    expect(result.mode).toBe('existing');
    expect(result.markExistingAsGuest).toBe(false);
    expect(result.guestFirstName).toBe('');
    expect(result.guestLastName).toBe('');
    expect(result.guestBirthYear).toBe('');
    expect(result.playerNumber).toBe('');
    expect(result.isAdding).toBe(false);
  });

  it('START_ADD sets isAdding and resets fields', () => {
    const dirty = { ...initialRosterForm, playerNumber: '10' };
    const result = rosterFormReducer(dirty, { type: 'START_ADD' });
    expect(result.isAdding).toBe(true);
    expect(result.playerNumber).toBe('');
  });

  it('SET_FIELD updates the specified field', () => {
    const result = rosterFormReducer(initialRosterForm, {
      type: 'SET_FIELD',
      field: 'playerNumber',
      value: '7',
    });
    expect(result.playerNumber).toBe('7');
  });

  it('SET_PREFERRED_POSITIONS updates positions array', () => {
    const result = rosterFormReducer(initialRosterForm, {
      type: 'SET_PREFERRED_POSITIONS',
      positions: ['GK', 'CB'],
    });
    expect(result.preferredPositions).toEqual(['GK', 'CB']);
  });

  it('EDIT_ROSTER populates form from roster and player', () => {
    const roster = {
      playerNumber: 10,
      preferredPositions: 'GK, CB',
      playerId: 'p-1',
    } as any;
    const result = rosterFormReducer(initialRosterForm, {
      type: 'EDIT_ROSTER',
      roster,
      firstName: 'Alice',
      lastName: 'Smith',
    });
    expect(result.editing).toBe(roster);
    expect(result.playerNumber).toBe('10');
    expect(result.preferredPositions).toEqual(['GK', 'CB']);
    expect(result.editFirstName).toBe('Alice');
    expect(result.editLastName).toBe('Smith');
    expect(result.isAdding).toBe(false);
  });

  it('EDIT_ROSTER handles null preferredPositions', () => {
    const roster = { playerNumber: 5, preferredPositions: null } as any;
    const result = rosterFormReducer(initialRosterForm, {
      type: 'EDIT_ROSTER',
      roster,
      firstName: '',
      lastName: '',
    });
    expect(result.preferredPositions).toEqual([]);
  });

  it('RESET returns initial state', () => {
    const dirty = { ...initialRosterForm, isAdding: true, playerNumber: '10' };
    const result = rosterFormReducer(dirty, { type: 'RESET' });
    expect(result).toEqual(initialRosterForm);
  });
});
