import { DEFAULT_FORM_VALUES } from '../constants/gameConfig';
import type { Team, Player, TeamRoster, Formation, FormationPositionRole } from '../types/schema';
import { getAgeGroupPreset } from '../utils/teamDefaultsUtils';

// ============================================================
// Player Form Reducer
// ============================================================

export interface PlayerFormState {
  isCreating: boolean;
  editing: Player | null;
  firstName: string;
  lastName: string;
  birthYear: string; // '' means not set
}

export type PlayerFormAction =
  | { type: 'START_CREATE' }
  | { type: 'SET_FIELD'; field: 'firstName' | 'lastName' | 'birthYear'; value: string }
  | { type: 'EDIT_PLAYER'; player: Player }
  | { type: 'RESET' };

export const initialPlayerForm: PlayerFormState = {
  isCreating: false,
  editing: null,
  firstName: '',
  lastName: '',
  birthYear: '',
};

export function playerFormReducer(state: PlayerFormState, action: PlayerFormAction): PlayerFormState {
  switch (action.type) {
    case 'START_CREATE':
      return { ...initialPlayerForm, isCreating: true };
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'EDIT_PLAYER':
      return {
        isCreating: false,
        editing: action.player,
        firstName: action.player.firstName,
        lastName: action.player.lastName,
        birthYear: action.player.birthYear != null ? String(action.player.birthYear) : '',
      };
    case 'RESET':
      return initialPlayerForm;
    default:
      return state;
  }
}

// ============================================================
// Formation Form Reducer
// ============================================================

interface FormationPosition {
  positionName: string;
  abbreviation: string;
  role?: FormationPositionRole | null;
    xPct?: number | null;
    yPct?: number | null;
}

export interface FormationFormState {
  isCreating: boolean;
  editing: Formation | null;
  name: string;
  playerCount: string;
  sport: string;
  positions: FormationPosition[];
}

export type FormationFormAction =
  | { type: 'START_CREATE' }
  | { type: 'SET_FIELD'; field: 'name' | 'playerCount' | 'sport'; value: string }
  | { type: 'EDIT_FORMATION'; formation: Formation; positions: FormationPosition[] }
  | { type: 'ADD_POSITION' }
  | { type: 'UPDATE_POSITION'; index: number; field: 'positionName' | 'abbreviation' | 'role'; value: string }
  | { type: 'REMOVE_POSITION'; index: number }
  | { type: 'RESET' };

export const initialFormationForm: FormationFormState = {
  isCreating: false,
  editing: null,
  name: '',
  playerCount: '',
  sport: 'Soccer',
  positions: [],
};

export function formationFormReducer(state: FormationFormState, action: FormationFormAction): FormationFormState {
  switch (action.type) {
    case 'START_CREATE':
      return { ...initialFormationForm, isCreating: true };
    case 'SET_FIELD': {
      const newState = { ...state, [action.field]: action.value };
      // Auto-sync positions array when playerCount changes
      if (action.field === 'playerCount') {
        const count = parseInt(action.value);
        if (!isNaN(count) && count > 0 && count <= 30) {
          const current = state.positions;
          if (count > current.length) {
            const extras = Array.from({ length: count - current.length }, () => ({ positionName: '', abbreviation: '', role: null }));
            newState.positions = [...current, ...extras];
          } else if (count < current.length) {
            newState.positions = current.slice(0, count);
          }
        } else {
          newState.positions = [];
        }
      }
      return newState;
    }
    case 'EDIT_FORMATION':
      return {
        isCreating: false,
        editing: action.formation,
        name: action.formation.name,
        playerCount: action.formation.playerCount.toString(),
        sport: action.formation.sport || 'Soccer',
        positions: action.positions,
      };
    case 'ADD_POSITION':
      return { ...state, positions: [...state.positions, { positionName: '', abbreviation: '', role: null }] };
    case 'UPDATE_POSITION': {
      const updated = [...state.positions];
      updated[action.index] = { ...updated[action.index], [action.field]: action.value };
      return { ...state, positions: updated };
    }
    case 'REMOVE_POSITION':
      return { ...state, positions: state.positions.filter((_, i) => i !== action.index) };
    case 'RESET':
      return initialFormationForm;
    default:
      return state;
  }
}

// ============================================================
// Team Form Reducer
// ============================================================

export interface TeamFormState {
  isCreating: boolean;
  editing: Team | null;
  name: string;
  maxPlayers: string;
  halfLength: string;
  selectedFormation: string;
  sport: string;
  gameFormat: string;
  expandedTeamId: string | null;
}

export type TeamFormAction =
  | { type: 'START_CREATE'; preselectAgeGroupKey?: string }
  | { type: 'SET_FIELD'; field: 'name' | 'maxPlayers' | 'halfLength' | 'selectedFormation' | 'sport' | 'gameFormat'; value: string }
  | { type: 'EDIT_TEAM'; team: Team }
  | { type: 'REFRESH_EDITING'; team: Team }
  | { type: 'TOGGLE_EXPAND'; teamId: string }
  | { type: 'RESET' }
  | { type: 'RESET_IF_EDITING'; teamId: string }
  // Phase 2 Item 4 ('new' Interface Mode only). Dedicated action, NOT a
  // SET_FIELD/'ageGroupKey' branch -- no ageGroupKey field exists on
  // TeamFormState at all; the age-group select's displayed value is always
  // re-derived from current maxPlayers/halfLength (see findExactAgeGroupKey
  // in Management.tsx), never read back from a separately-stored key.
  // currentSelectedFormationPlayerCount is resolved by the caller
  // (Management.tsx's resolveSelectedFormationPlayerCount, covering both
  // accessibleFormations and FORMATION_TEMPLATES) -- this reducer does no
  // formation lookup itself.
  | { type: 'APPLY_AGE_GROUP_PRESET'; ageGroupKey: string; currentSelectedFormationPlayerCount?: number };

/** Shared by APPLY_AGE_GROUP_PRESET and START_CREATE's optional
 * preselectAgeGroupKey -- looks up the preset and fills maxPlayers/
 * halfLength (as strings, matching the existing string-typed draft fields).
 * Unknown/empty key leaves the fields untouched. */
function applyAgeGroupPreset(
  state: TeamFormState,
  ageGroupKey: string,
  currentSelectedFormationPlayerCount?: number,
): TeamFormState {
  const preset = getAgeGroupPreset(ageGroupKey);
  if (!preset) return state;

  const next: TeamFormState = {
    ...state,
    maxPlayers: String(preset.maxPlayersOnField),
    halfLength: String(preset.halfLengthMinutes),
  };

  // [architect-confirm, Major -- fixed] Clear a mismatched selectedFormation
  // -- covers both built-in templates and a coach's own custom "My
  // Formations" (both arrive here via the same resolved player-count
  // payload from Management.tsx).
  if (
    currentSelectedFormationPlayerCount !== undefined
    && currentSelectedFormationPlayerCount !== preset.maxPlayersOnField
  ) {
    next.selectedFormation = '';
  }

  return next;
}

export const initialTeamForm: TeamFormState = {
  isCreating: false,
  editing: null,
  name: '',
  maxPlayers: DEFAULT_FORM_VALUES.maxPlayers,
  halfLength: DEFAULT_FORM_VALUES.halfLength,
  selectedFormation: '',
  sport: DEFAULT_FORM_VALUES.sport,
  gameFormat: DEFAULT_FORM_VALUES.gameFormat,
  expandedTeamId: null,
};

export function teamFormReducer(state: TeamFormState, action: TeamFormAction): TeamFormState {
  switch (action.type) {
    case 'START_CREATE': {
      const fresh: TeamFormState = { ...initialTeamForm, isCreating: true, expandedTeamId: state.expandedTeamId };
      if (!action.preselectAgeGroupKey) return fresh;
      // No currentSelectedFormationPlayerCount payload needed here --
      // selectedFormation is always '' immediately after START_CREATE, so
      // there's nothing yet to mismatch.
      return applyAgeGroupPreset(fresh, action.preselectAgeGroupKey);
    }
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'APPLY_AGE_GROUP_PRESET':
      return applyAgeGroupPreset(state, action.ageGroupKey, action.currentSelectedFormationPlayerCount);
    case 'EDIT_TEAM':
      return {
        ...state,
        isCreating: false,
        editing: action.team,
        name: action.team.name,
        maxPlayers: action.team.maxPlayersOnField.toString(),
        halfLength: (action.team.halfLengthMinutes || 30).toString(),
        selectedFormation: action.team.formationId || '',
        sport: action.team.sport || DEFAULT_FORM_VALUES.sport,
        gameFormat: action.team.gameFormat || DEFAULT_FORM_VALUES.gameFormat,
      };
    case 'REFRESH_EDITING':
      // Deliberately narrower than EDIT_TEAM: swaps in the freshest server
      // copy of the team being edited (so read-only display fields like
      // Team.calendarFeedHost pick up a Lambda-only SDK write once the
      // caller's own refreshKey forces a re-fetch) without touching name/
      // maxPlayers/halfLength/selectedFormation/sport/gameFormat -- those
      // mirror the Update Team form's editable inputs and would otherwise
      // get silently reset out from under whatever the coach is mid-typing.
      return state.editing?.id === action.team.id
        ? { ...state, editing: action.team }
        : state;
    case 'TOGGLE_EXPAND':
      return { ...state, expandedTeamId: state.expandedTeamId === action.teamId ? null : action.teamId };
    case 'RESET':
      return { ...initialTeamForm, expandedTeamId: state.expandedTeamId };
    case 'RESET_IF_EDITING':
      // Like RESET, but only closes the form if it's still open for the
      // team the caller means to close it for. Evaluated against current
      // state (not a value closed over before an earlier await), so a
      // caller with a stale reference to "which team was being edited when
      // this async action started" can't close a form the coach has since
      // switched to editing a different team in. Same staleness guard as
      // REFRESH_EDITING above, applied to closing the form instead of
      // refreshing it.
      return state.editing?.id === action.teamId
        ? { ...initialTeamForm, expandedTeamId: state.expandedTeamId }
        : state;
    default:
      return state;
  }
}

// ============================================================
// Roster Form Reducer
// ============================================================

export type RosterAddMode = 'existing' | 'guest';

export interface RosterFormState {
  isAdding: boolean;
  /** 'existing' picks a player already in the pool; 'guest' creates a new guest player. */
  mode: RosterAddMode;
  editing: TeamRoster | null;
  selectedPlayer: string;
  /** Existing-player mode only: flag the roster entry as a guest (jersey number becomes optional). */
  markExistingAsGuest: boolean;
  /** Shared by both add modes and the edit form (raw string; '' = no number). */
  playerNumber: string;
  preferredPositions: string[];
  guestFirstName: string;
  guestLastName: string;
  guestBirthYear: string;
  editFirstName: string;
  editLastName: string;
}

export type RosterFormAction =
  | { type: 'START_ADD' }
  | { type: 'SET_MODE'; mode: RosterAddMode }
  | { type: 'SET_MARK_EXISTING_AS_GUEST'; value: boolean }
  | { type: 'SET_FIELD'; field: 'selectedPlayer' | 'playerNumber' | 'editFirstName' | 'editLastName' | 'guestFirstName' | 'guestLastName' | 'guestBirthYear'; value: string }
  | { type: 'SET_PREFERRED_POSITIONS'; positions: string[] }
  | { type: 'EDIT_ROSTER'; roster: TeamRoster; firstName: string; lastName: string }
  | { type: 'RESET' };

export const initialRosterForm: RosterFormState = {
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
};

export function rosterFormReducer(state: RosterFormState, action: RosterFormAction): RosterFormState {
  switch (action.type) {
    case 'START_ADD':
      return { ...initialRosterForm, isAdding: true };
    case 'SET_MODE':
      // Switching modes drops the other mode's fields so no stale hidden state gets submitted.
      return { ...initialRosterForm, isAdding: true, mode: action.mode };
    case 'SET_MARK_EXISTING_AS_GUEST':
      return { ...state, markExistingAsGuest: action.value };
    case 'SET_FIELD':
      return { ...state, [action.field]: action.value };
    case 'SET_PREFERRED_POSITIONS':
      return { ...state, preferredPositions: action.positions };
    case 'EDIT_ROSTER':
      return {
        ...initialRosterForm,
        editing: action.roster,
        playerNumber: action.roster.playerNumber?.toString() || '',
        preferredPositions: action.roster.preferredPositions ? action.roster.preferredPositions.split(', ') : [],
        editFirstName: action.firstName,
        editLastName: action.lastName,
      };
    case 'RESET':
      return initialRosterForm;
    default:
      return state;
  }
}
