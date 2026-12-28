/**
 * Tests for SubstitutionPanel.
 *
 * Behaviours covered:
 *   - Substitution queue section:
 *     - Hidden when queue is empty
 *     - Hidden when game status is not 'in-progress'
 *     - Visible with correct count when queue has items in-progress
 *     - Remove-from-queue (✕) calls onQueueChange without the removed item
 *     - "Sub All Now" → confirm → executeSubstitution called for each queued item
 *     - "Sub All Now" cancel → executeSubstitution NOT called
 *   - Modal opening:
 *     - Modal hidden on initial render (no substitutionRequest)
 *     - Modal opens when substitutionRequest prop is set (useEffect)
 *     - onSubstitutionRequestHandled called when modal opens
 *   - Modal content:
 *     - Empty position shows "Assign Player to Position" title
 *     - Occupied position shows "Substitution" title
 *   - Player actions inside modal:
 *     - "Queue" button adds item to queue via onQueueChange
 *     - "Sub Now" button calls executeSubstitution directly
 *     - "Assign" button creates LineupAssignment (empty position case)
 *   - Modal dismissal:
 *     - Close button hides the modal
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------

const {
  mockCreateLineupAssignment,
  mockCreatePlayTimeRecord,
  mockShowWarning,
  mockTrackEvent,
  mockHandleApiError,
  mockConfirm,
  mockCalculatePlayerPlayTime,
  mockIsPlayerCurrentlyPlaying,
  mockIsPlayerInLineup,
  mockFormatMinutesSeconds,
  mockExecuteSubstitution,
  mockGetPlayerAvailability,
} = vi.hoisted(() => ({
  mockCreateLineupAssignment: vi.fn().mockResolvedValue({ data: { id: 'la-new' } }),
  mockCreatePlayTimeRecord: vi.fn().mockResolvedValue({}),
  mockShowWarning: vi.fn(),
  mockTrackEvent: vi.fn(),
  mockHandleApiError: vi.fn(),
  mockConfirm: vi.fn().mockResolvedValue(true),
  mockCalculatePlayerPlayTime: vi.fn().mockReturnValue(0),
  mockIsPlayerCurrentlyPlaying: vi.fn().mockReturnValue(false),
  mockIsPlayerInLineup: vi.fn().mockReturnValue(false),
  mockFormatMinutesSeconds: vi.fn().mockReturnValue('10:00'),
  mockExecuteSubstitution: vi.fn().mockResolvedValue(undefined),
  mockGetPlayerAvailability: vi.fn().mockReturnValue('available'),
}));

vi.mock('aws-amplify/data', () => ({
  generateClient: vi.fn(() => ({
    models: {
      LineupAssignment: {
        create: mockCreateLineupAssignment,
        delete: vi.fn().mockResolvedValue({}),
      },
      PlayTimeRecord: {
        create: mockCreatePlayTimeRecord,
      },
    },
  })),
}));

vi.mock('../../utils/toast', () => ({
  showWarning: (...args: unknown[]) => mockShowWarning(...args),
  showError: vi.fn(),
}));

vi.mock('../../utils/analytics', () => ({
  trackEvent: (...args: unknown[]) => mockTrackEvent(...args),
  AnalyticsEvents: {
    SUBSTITUTION_MADE: { category: 'game', action: 'substitution_made' },
    ALL_SUBSTITUTIONS_EXECUTED: { category: 'game', action: 'all_substitutions_executed' },
  },
}));

vi.mock('../../utils/errorHandler', () => ({
  handleApiError: (...args: unknown[]) => mockHandleApiError(...args),
  logError: vi.fn(),
}));

vi.mock('../ConfirmModal', () => ({
  useConfirm: vi.fn(() => mockConfirm),
}));

vi.mock('../../utils/playTimeCalculations', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/playTimeCalculations')>();
  return {
    ...actual,
    calculatePlayerPlayTime: (...args: unknown[]) => mockCalculatePlayerPlayTime(...args),
    isPlayerCurrentlyPlaying: (...args: unknown[]) => mockIsPlayerCurrentlyPlaying(...args),
  };
});

vi.mock('../../utils/lineupUtils', () => ({
  isPlayerInLineup: (...args: unknown[]) => mockIsPlayerInLineup(...args),
}));

vi.mock('../../utils/gameTimeUtils', () => ({
  formatMinutesSeconds: (...args: unknown[]) => mockFormatMinutesSeconds(...args),
}));

vi.mock('../../services/substitutionService', () => ({
  executeSubstitution: (...args: unknown[]) => mockExecuteSubstitution(...args),
}));

vi.mock('../../contexts/AvailabilityContext', () => ({
  useAvailability: vi.fn(() => ({
    getPlayerAvailability: mockGetPlayerAvailability,
    availabilities: [],
  })),
}));

// ---------------------------------------------------------------------------
// Component under test
// ---------------------------------------------------------------------------

import { SubstitutionPanel } from './SubstitutionPanel';
import type {
  Game,
  Team,
  PlayerWithRoster,
  FormationPosition,
  LineupAssignment,
  PlayTimeRecord,
  SubQueue,
} from './types';

// ---------------------------------------------------------------------------
// Fixture helpers
// ---------------------------------------------------------------------------

function makeGame(status: string): Game {
  return {
    id: 'game-1',
    status,
    currentHalf: 1,
    elapsedSeconds: 600,
    lastStartTime: null,
    halfLengthMinutes: 30,
    teamId: 'team-1',
  } as unknown as Game;
}

const team: Team = {
  id: 'team-1',
  name: 'Test Team',
  maxPlayersOnField: 7,
  coaches: ['user-1'],
} as unknown as Team;

const pos1: FormationPosition = {
  id: 'pos-1',
  positionName: 'Goalkeeper',
  abbreviation: 'GK',
  x: 50,
  y: 10,
} as unknown as FormationPosition;

const pos2: FormationPosition = {
  id: 'pos-2',
  positionName: 'Defender',
  abbreviation: 'DEF',
  x: 30,
  y: 40,
} as unknown as FormationPosition;

const player1: PlayerWithRoster = {
  id: 'player-1',
  firstName: 'Alice',
  lastName: 'Smith',
  playerNumber: 1,
  isActive: true,
  preferredPositions: '',  // stored as comma-separated string in the data model
} as unknown as PlayerWithRoster;

const player2: PlayerWithRoster = {
  id: 'player-2',
  firstName: 'Bob',
  lastName: 'Jones',
  playerNumber: 9,
  isActive: true,
  preferredPositions: '',  // stored as comma-separated string in the data model
} as unknown as PlayerWithRoster;

const lineupAlice: LineupAssignment = {
  id: 'la-1',
  positionId: 'pos-1',
  playerId: 'player-1',
  gameId: 'game-1',
  isStarter: true,
} as unknown as LineupAssignment;

const lineupBob: LineupAssignment = {
  id: 'la-2',
  positionId: 'pos-2',
  playerId: 'player-2',
  gameId: 'game-1',
  isStarter: true,
} as unknown as LineupAssignment;

const defaultProps = {
  gameState: makeGame('in-progress'),
  game: makeGame('in-progress'),
  team,
  players: [player1, player2],
  positions: [pos1, pos2],
  lineup: [lineupAlice],
  playTimeRecords: [] as PlayTimeRecord[],
  currentTime: 600,
  substitutionQueue: [] as SubQueue[],
  onQueueAdd: vi.fn(),
  onQueueRemove: vi.fn(),
  substitutionRequest: null as FormationPosition | null,
  onSubstitutionRequestHandled: vi.fn(),
  benchPlayerRequest: null as string | null,
  onBenchPlayerRequestHandled: vi.fn(),
  mutations: {
    createLineupAssignment: vi.fn(),
    createPlayTimeRecord: vi.fn(),
    updatePlayTimeRecord: vi.fn(),
    createSubstitution: vi.fn(),
    deleteLineupAssignment: vi.fn(),
    updateLineupAssignment: vi.fn(),
    updateGame: vi.fn(),
    createGoal: vi.fn(),
    updateGoal: vi.fn(),
    deleteGoal: vi.fn(),
    createGameNote: vi.fn(),
    updateGameNote: vi.fn(),
    deleteGameNote: vi.fn(),
    createPlayerAvailability: vi.fn(),
    updatePlayerAvailability: vi.fn(),
    createQueuedSubstitution: vi.fn(),
    deleteQueuedSubstitution: vi.fn(),
  },
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('SubstitutionPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfirm.mockResolvedValue(true);
    mockIsPlayerInLineup.mockReturnValue(false);
    mockIsPlayerCurrentlyPlaying.mockReturnValue(false);
    mockGetPlayerAvailability.mockReturnValue('available');
    mockExecuteSubstitution.mockResolvedValue(undefined);
  });

  // ── Substitution queue section ------------------------------------------

  it('queue section is hidden when substitutionQueue is empty', () => {
    render(<SubstitutionPanel {...defaultProps} substitutionQueue={[]} />);
    expect(screen.queryByText(/sub all now/i)).not.toBeInTheDocument();
  });

  it('queue section is hidden when status is not in-progress', () => {
    render(
      <SubstitutionPanel
        {...defaultProps}
        gameState={makeGame('halftime')}
        game={makeGame('halftime')}
        substitutionQueue={[{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }]}
      />,
    );
    expect(screen.queryByText(/sub all now/i)).not.toBeInTheDocument();
  });

  it('queue section shows count when queue has items in-progress', () => {
    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionQueue={[{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }]}
      />,
    );
    // Section heading should show queue count
    expect(screen.getByRole('heading', { name: /substitution queue/i })).toBeInTheDocument();
  });

  it('remove from queue (✕) calls onQueueRemove with the removed queue id', async () => {
    const user = userEvent.setup();
    const onQueueRemove = vi.fn();
    const queue: SubQueue[] = [{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }];
    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionQueue={queue}
        onQueueRemove={onQueueRemove}
      />,
    );

    await user.click(screen.getByTitle('Remove from queue'));
    expect(onQueueRemove).toHaveBeenCalledWith('q-1');
  });

  it('"Sub All Now" → confirm → executeSubstitution called for queued item', async () => {
    const user = userEvent.setup();
    const queue: SubQueue[] = [{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }];
    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionQueue={queue}
      />,
    );

    await user.click(screen.getByTitle('Execute all queued substitutions at once'));
    expect(mockConfirm).toHaveBeenCalled();
    await waitFor(() => expect(mockExecuteSubstitution).toHaveBeenCalled());
  });

  it('"Sub All Now" cancel → executeSubstitution NOT called', async () => {
    mockConfirm.mockResolvedValue(false);
    const user = userEvent.setup();
    const queue: SubQueue[] = [{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }];
    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionQueue={queue}
      />,
    );

    await user.click(screen.getByTitle('Execute all queued substitutions at once'));
    await waitFor(() => expect(mockConfirm).toHaveBeenCalled());
    expect(mockExecuteSubstitution).not.toHaveBeenCalled();
  });

  // ── Modal opening --------------------------------------------------------

  it('modal is hidden on initial render (no substitutionRequest)', () => {
    render(<SubstitutionPanel {...defaultProps} substitutionRequest={null} />);
    expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument();
  });

  it('modal opens when substitutionRequest prop is non-null', async () => {
    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /close/i })).toBeInTheDocument(),
    );
  });

  it('onSubstitutionRequestHandled is called when modal opens via substitutionRequest', async () => {
    const onSubstitutionRequestHandled = vi.fn();
    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionRequest={pos1}
        onSubstitutionRequestHandled={onSubstitutionRequestHandled}
      />,
    );
    await waitFor(() => expect(onSubstitutionRequestHandled).toHaveBeenCalled());
  });

  // ── Modal content --------------------------------------------------------

  it('occupied position shows "Substitution" title in modal', async () => {
    // pos1 has alice assigned (isStarter: true) in lineupAlice
    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /substitution/i })).toBeInTheDocument(),
    );
  });

  it('empty position shows "Assign Player to Position" title in modal', async () => {
    // pos2 has no player assigned
    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionRequest={pos2}
        lineup={[]}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: /assign player to position/i }),
      ).toBeInTheDocument(),
    );
  });

  // ── Bench-tap flow (benchPlayerRequest) ----------------------------------

  it('modal opens scoped to the tapped bench player, not a default position, when benchPlayerRequest is set', async () => {
    // pos1 (Goalkeeper) is occupied by Alice, pos2 (Defender) is empty.
    // Tapping bench player Bob must not default to the Goalkeeper position.
    render(<SubstitutionPanel {...defaultProps} benchPlayerRequest="player-2" />);

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /substitute in/i })).toBeInTheDocument(),
    );
    expect(screen.getByText(/Bob Jones/)).toBeInTheDocument();
    // Both the occupied position (pos1) and the empty one (pos2) are offered
    // as targets -- the modal is no longer locked to a single guessed position.
    expect(screen.getByText(/GK - Goalkeeper/)).toBeInTheDocument();
    expect(screen.getByText(/DEF - Defender/)).toBeInTheDocument();
  });

  it('onBenchPlayerRequestHandled is called when modal opens via benchPlayerRequest', async () => {
    const onBenchPlayerRequestHandled = vi.fn();
    render(
      <SubstitutionPanel
        {...defaultProps}
        benchPlayerRequest="player-2"
        onBenchPlayerRequestHandled={onBenchPlayerRequestHandled}
      />,
    );
    await waitFor(() => expect(onBenchPlayerRequestHandled).toHaveBeenCalled());
  });

  it('"Sub Now" on an occupied position row substitutes the tapped bench player in for that position', async () => {
    const user = userEvent.setup();
    render(<SubstitutionPanel {...defaultProps} benchPlayerRequest="player-2" />);

    await waitFor(() => expect(screen.getByText(/GK - Goalkeeper/)).toBeInTheDocument());
    const gkRow = screen.getByText(/GK - Goalkeeper/).closest('.sub-player-item') as HTMLElement;
    await user.click(within(gkRow).getByText('Sub Now'));

    expect(mockExecuteSubstitution).toHaveBeenCalledWith(
      'game-1',
      'player-1',
      'player-2',
      'pos-1',
      600,
      1,
      [],
      'la-1',
      ['user-1'],
      expect.anything(),
    );
  });

  it('"Assign" on an empty position row assigns the tapped bench player to that position', async () => {
    const user = userEvent.setup();
    const createLineupAssignment = vi.fn().mockResolvedValue({ data: { id: 'la-new' } });
    render(
      <SubstitutionPanel
        {...defaultProps}
        benchPlayerRequest="player-2"
        mutations={{ ...defaultProps.mutations, createLineupAssignment }}
      />,
    );

    await waitFor(() => expect(screen.getByText(/DEF - Defender/)).toBeInTheDocument());
    const defRow = screen.getByText(/DEF - Defender/).closest('.sub-player-item') as HTMLElement;
    await user.click(within(defRow).getByText('Assign'));

    expect(createLineupAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ gameId: 'game-1', playerId: 'player-2', positionId: 'pos-2', isStarter: true }),
    );
  });

  // ── Learned Player Positions (Items 8/Finding B, E6/E9) ------------------

  it('(Finding B) recommended-list row renders a hand-set badge for a hand-set player and a learned badge for a learned-only player, within the same single list', async () => {
    const bob = { ...player2, preferredPositions: 'pos-1' };
    const carol = {
      id: 'player-3',
      firstName: 'Carol',
      lastName: 'Lee',
      playerNumber: 5,
      isActive: true,
      preferredPositions: '',
      learnedPositionIds: ['pos-1'],
    } as unknown as PlayerWithRoster;

    render(
      <SubstitutionPanel
        {...defaultProps}
        players={[player1, bob, carol]}
        substitutionRequest={pos1}
      />,
    );

    await waitFor(() => expect(screen.getByText(/Recommended Players/)).toBeInTheDocument());
    const bobRow = screen.getByText(/Bob Jones/).closest('.sub-player-item');
    const carolRow = screen.getByText(/Carol Lee/).closest('.sub-player-item');

    const bobBadge = within(bobRow as HTMLElement).getByText('(GK)').closest('.preferred-position-badge');
    expect(bobBadge).toHaveClass('preferred-position-badge--hand-set');

    const carolBadge = within(carolRow as HTMLElement).getByText('(usual GK)').closest('.preferred-position-badge');
    expect(carolBadge).toHaveClass('preferred-position-badge--learned');

    // Both rows live in the same single list -- no sub-section split.
    expect(bobRow?.parentElement).toBe(carolRow?.parentElement);
  });

  it('(E6) a hand-set preference stored as a legacy abbreviation token (not a current FormationPosition id) still appears in recommendedPlayers', async () => {
    const dana = {
      id: 'player-4',
      firstName: 'Dana',
      lastName: 'Park',
      playerNumber: 6,
      isActive: true,
      preferredPositions: 'GK', // legacy abbreviation token, not pos-1's id
    } as unknown as PlayerWithRoster;

    render(
      <SubstitutionPanel
        {...defaultProps}
        players={[player1, dana]}
        substitutionRequest={pos1}
      />,
    );

    await waitFor(() => expect(screen.getByText(/Recommended Players/)).toBeInTheDocument());
    expect(screen.getByText(/Dana Park/).closest('.sub-player-item')).toHaveClass('recommended');
  });

  it("(E9) a hand-set preference stored with no space after the comma ('a,b') now matches correctly (benign parse-equivalence fix)", async () => {
    const eve = {
      id: 'player-5',
      firstName: 'Eve',
      lastName: 'Chan',
      playerNumber: 2,
      isActive: true,
      preferredPositions: 'pos-9,pos-1', // no space after the comma
    } as unknown as PlayerWithRoster;

    render(
      <SubstitutionPanel
        {...defaultProps}
        players={[player1, eve]}
        substitutionRequest={pos1}
      />,
    );

    await waitFor(() => expect(screen.getByText(/Recommended Players/)).toBeInTheDocument());
    expect(screen.getByText(/Eve Chan/).closest('.sub-player-item')).toHaveClass('recommended');
  });

  // ── Player actions in modal ---------------------------------------------

  it('"Queue" button adds player to queue via onQueueAdd', async () => {
    const user = userEvent.setup();
    const onQueueAdd = vi.fn();
    // Alice is in the lineup (pos-1), so only Bob appears as available
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');
    render(
      <SubstitutionPanel
        {...defaultProps}
        onQueueAdd={onQueueAdd}
        substitutionRequest={pos1}
      />,
    );

    await waitFor(() => expect(screen.getAllByTitle('Add to substitution queue')).toHaveLength(1));
    await user.click(screen.getByTitle('Add to substitution queue'));

    expect(onQueueAdd).toHaveBeenCalledWith('player-2', 'pos-1');
  });

  it('prevents queueing a player who is already on the field in another position', async () => {
    const user = userEvent.setup();
    const onQueueAdd = vi.fn();
    mockIsPlayerCurrentlyPlaying.mockReturnValue(false);

    render(
      <SubstitutionPanel
        {...defaultProps}
        onQueueAdd={onQueueAdd}
        lineup={[lineupAlice, lineupBob]}
        substitutionRequest={pos1}
      />,
    );

    await waitFor(() => expect(screen.getAllByTitle('Add to substitution queue')).toHaveLength(2));
    await user.click(screen.getAllByTitle('Add to substitution queue')[1]);

    expect(onQueueAdd).not.toHaveBeenCalled();
    expect(mockShowWarning).toHaveBeenCalledWith('This player is already on the field in another position');
  });

  it('"Sub Now" button in modal calls executeSubstitution', async () => {
    const user = userEvent.setup();
    // Alice is in the lineup (pos-1), so only Bob appears as available
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');
    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    await waitFor(() => expect(screen.getAllByTitle('Substitute immediately')).toHaveLength(1));
    await user.click(screen.getByTitle('Substitute immediately'));

    await waitFor(() => expect(mockExecuteSubstitution).toHaveBeenCalled());
  });

  it('"Sub All Now" removes queued item when incoming player is already on the field elsewhere', async () => {
    const user = userEvent.setup();
    const onQueueRemove = vi.fn();
    const queue: SubQueue[] = [{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }];

    render(
      <SubstitutionPanel
        {...defaultProps}
        lineup={[lineupAlice, lineupBob]}
        substitutionQueue={queue}
        onQueueRemove={onQueueRemove}
      />,
    );

    await user.click(screen.getByTitle('Execute all queued substitutions at once'));

    await waitFor(() => {
      expect(mockExecuteSubstitution).not.toHaveBeenCalled();
      expect(onQueueRemove).toHaveBeenCalledWith('q-1');
      expect(mockShowWarning).toHaveBeenCalledWith(
        'Queued substitution removed: player is already on the field in another position.',
      );
    });
  });

  it('"Sub All Now" never puts two queued players into the same position', async () => {
    // Regression: the Sub All loop reads the `lineup` prop captured at click
    // time, which doesn't update between iterations. With two players queued
    // for the same position, both saw Alice as the occupant, so both got a new
    // LineupAssignment (and an open PlayTimeRecord) at pos-1.
    const user = userEvent.setup();
    const onQueueRemove = vi.fn();
    const player3 = { ...player2, id: 'player-3', firstName: 'Cara', playerNumber: 3 } as PlayerWithRoster;
    const queue: SubQueue[] = [
      { id: 'q-1', playerId: 'player-2', positionId: 'pos-1' },
      { id: 'q-2', playerId: 'player-3', positionId: 'pos-1' },
    ];

    render(
      <SubstitutionPanel
        {...defaultProps}
        players={[player1, player2, player3]}
        substitutionQueue={queue}
        onQueueRemove={onQueueRemove}
      />,
    );

    await user.click(screen.getByTitle('Execute all queued substitutions at once'));

    await waitFor(() => expect(mockExecuteSubstitution).toHaveBeenCalledTimes(1));
    expect(mockExecuteSubstitution.mock.calls[0][2]).toBe('player-2');
    expect(onQueueRemove).toHaveBeenCalledWith('q-1');
    // The second item stays queued so the coach can run it against the fresh lineup.
    expect(onQueueRemove).not.toHaveBeenCalledWith('q-2');
    expect(mockShowWarning).toHaveBeenCalled();
  });

  it('"Sub All Now" keeps an item queued when its player was subbed off earlier in the same batch', async () => {
    const user = userEvent.setup();
    const onQueueRemove = vi.fn();
    const player3 = { ...player2, id: 'player-3', firstName: 'Cara', playerNumber: 3 } as PlayerWithRoster;
    const queue: SubQueue[] = [
      { id: 'q-1', playerId: 'player-3', positionId: 'pos-1' }, // Alice off
      { id: 'q-2', playerId: 'player-1', positionId: 'pos-2' }, // Alice back on at pos-2
    ];

    render(
      <SubstitutionPanel
        {...defaultProps}
        players={[player1, player2, player3]}
        lineup={[lineupAlice, lineupBob]}
        substitutionQueue={queue}
        onQueueRemove={onQueueRemove}
      />,
    );

    await user.click(screen.getByTitle('Execute all queued substitutions at once'));

    await waitFor(() => expect(onQueueRemove).toHaveBeenCalledWith('q-1'));
    expect(mockExecuteSubstitution).toHaveBeenCalledTimes(1);
    expect(onQueueRemove).not.toHaveBeenCalledWith('q-2');
  });

  it('shows bench player even when their PlayTimeRecord is still open (race-condition fix)', async () => {
    // Regression: before the fix, a bench player whose PlayTimeRecord had not yet
    // been closed (subscription lag after a substitution) would be excluded from the
    // substitution candidate list because isCurrentlyPlaying returned true.
    // The fix uses isInLineup instead, which relies on lineup assignments — the
    // reliable source of truth — so the player always appears correctly on the bench.
    //
    // Setup: Alice is in the lineup (pos-1); Bob is NOT in the lineup but his
    // PlayTimeRecord is still "open" (simulating stale subscription state).
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');
    mockIsPlayerCurrentlyPlaying.mockImplementation(() => true); // stale: both players appear "playing"

    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    // Bob should still appear as an available substitute despite the stale PTR
    await waitFor(() => expect(screen.getByText(/Bob Jones/)).toBeInTheDocument());
  });

  // ── Modal dismissal -----------------------------------------------------

  it('Close button hides the modal', async () => {
    const user = userEvent.setup();
    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    await waitFor(() => screen.getByRole('button', { name: /close/i }));
    await user.click(screen.getByRole('button', { name: /close/i }));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument(),
    );
  });

  it('filters injured players from substitution candidates', async () => {
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');
    mockGetPlayerAvailability.mockImplementation((playerId: string) =>
      playerId === 'player-2' ? 'injured' : 'available',
    );

    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    await waitFor(() => {
      expect(screen.queryByText(/Bob Jones/)).not.toBeInTheDocument();
      expect(screen.getByText(/No eligible substitutes\. All bench players are marked injured\./i)).toBeInTheDocument();
    });
  });

  // ── In-flight guard on Assign / Sub Now (issue #215: rapid double-tap) ---

  it('rapid double-click on "Assign" (empty position) creates exactly one lineup assignment', async () => {
    const user = userEvent.setup();
    let resolveCreate: (() => void) | undefined;
    const createLineupAssignment = vi.fn().mockReturnValueOnce(
      new Promise((resolve) => { resolveCreate = () => resolve({ data: { id: 'la-new' } }); }),
    );

    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionRequest={pos2}
        lineup={[]}
        mutations={{ ...defaultProps.mutations, createLineupAssignment }}
      />,
    );

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^assign$/i }).length).toBeGreaterThan(0));
    const assignButton = screen.getAllByRole('button', { name: /^assign$/i })[0];

    await user.click(assignButton);
    await user.click(assignButton);

    expect(createLineupAssignment).toHaveBeenCalledTimes(1);

    resolveCreate?.();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument(),
    );
  });

  it('disables Assign buttons while the create is pending', async () => {
    const user = userEvent.setup();
    let resolveCreate: (() => void) | undefined;
    const createLineupAssignment = vi.fn().mockReturnValueOnce(
      new Promise((resolve) => { resolveCreate = () => resolve({ data: { id: 'la-new' } }); }),
    );

    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionRequest={pos2}
        lineup={[]}
        mutations={{ ...defaultProps.mutations, createLineupAssignment }}
      />,
    );

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^assign$/i }).length).toBeGreaterThan(0));
    const assignButtons = screen.getAllByRole('button', { name: /^assign$/i });
    await user.click(assignButtons[0]);

    for (const button of screen.getAllByRole('button', { name: /^assign$/i })) {
      expect(button).toBeDisabled();
    }

    resolveCreate?.();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument(),
    );
  });

  it('clears the Assign guard after a rejected create (finally runs on failure too)', async () => {
    const user = userEvent.setup();
    const createLineupAssignment = vi.fn().mockRejectedValueOnce(new Error('network error'));

    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionRequest={pos2}
        lineup={[]}
        mutations={{ ...defaultProps.mutations, createLineupAssignment }}
      />,
    );

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^assign$/i }).length).toBeGreaterThan(0));
    const assignButton = screen.getAllByRole('button', { name: /^assign$/i })[0];
    await user.click(assignButton);

    await waitFor(() => expect(mockHandleApiError).toHaveBeenCalled());
    await waitFor(() => expect(assignButton).not.toBeDisabled());

    await user.click(assignButton);
    expect(createLineupAssignment).toHaveBeenCalledTimes(2);
  });

  it('rapid double-click on "Sub Now" (occupied position) executes exactly one substitution', async () => {
    const user = userEvent.setup();
    let resolveSub: (() => void) | undefined;
    mockExecuteSubstitution.mockReturnValueOnce(
      new Promise((resolve) => { resolveSub = () => resolve(undefined); }),
    );
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');

    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    await waitFor(() => expect(screen.getAllByTitle('Substitute immediately')).toHaveLength(1));
    const subNowButton = screen.getByTitle('Substitute immediately');

    await user.click(subNowButton);
    await user.click(subNowButton);

    expect(mockExecuteSubstitution).toHaveBeenCalledTimes(1);

    resolveSub?.();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument(),
    );
  });

  it('disables both Queue-modal action buttons while Sub Now is pending', async () => {
    const user = userEvent.setup();
    let resolveSub: (() => void) | undefined;
    mockExecuteSubstitution.mockReturnValueOnce(
      new Promise((resolve) => { resolveSub = () => resolve(undefined); }),
    );
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');

    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    await waitFor(() => expect(screen.getAllByTitle('Substitute immediately')).toHaveLength(1));
    const subNowButton = screen.getByTitle('Substitute immediately');
    await user.click(subNowButton);

    expect(subNowButton).toBeDisabled();

    resolveSub?.();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /close/i })).not.toBeInTheDocument(),
    );
  });

  it('clears the Sub Now guard after a rejected substitution (finally runs on failure too)', async () => {
    const user = userEvent.setup();
    mockExecuteSubstitution.mockRejectedValueOnce(new Error('network error'));
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1');

    render(<SubstitutionPanel {...defaultProps} substitutionRequest={pos1} />);

    await waitFor(() => expect(screen.getAllByTitle('Substitute immediately')).toHaveLength(1));
    const subNowButton = screen.getByTitle('Substitute immediately');
    await user.click(subNowButton);

    await waitFor(() => expect(mockHandleApiError).toHaveBeenCalled());
    await waitFor(() => expect(subNowButton).not.toBeDisabled());

    await user.click(subNowButton);
    expect(mockExecuteSubstitution).toHaveBeenCalledTimes(2);
  });

  it('a pending modal action does not block the separate queue "Sub Now" execution path (independent guards)', async () => {
    // executingIdsRef (queue-item path) and isSubmittingModalActionRef (modal
    // path) are separate guards — a pending modal Sub Now must not disable or
    // otherwise interfere with executing an already-queued item.
    const user = userEvent.setup();
    let resolveModalSub: (() => void) | undefined;
    mockExecuteSubstitution.mockImplementationOnce(
      () => new Promise((resolve) => { resolveModalSub = () => resolve(undefined); }),
    );
    mockIsPlayerInLineup.mockImplementation((playerId: string) => playerId === 'player-1' || playerId === 'player-2');

    // player-3 stands in as the modal's Sub Now target for pos-1 (Alice);
    // player-4 is queued to replace Bob (player-2) at pos-2 — a different
    // player than the current occupant, so the queue item actually executes
    // instead of being skipped as "already applied".
    const player3 = { ...player2, id: 'player-3', firstName: 'Cara', playerNumber: 3 } as PlayerWithRoster;
    const player4 = { ...player2, id: 'player-4', firstName: 'Dave', playerNumber: 4 } as PlayerWithRoster;
    const queue: SubQueue[] = [{ id: 'q-1', playerId: 'player-4', positionId: 'pos-2' }];

    render(
      <SubstitutionPanel
        {...defaultProps}
        players={[player1, player2, player3, player4]}
        lineup={[lineupAlice, lineupBob]}
        substitutionQueue={queue}
        substitutionRequest={pos1}
      />,
    );

    // Start (but don't resolve) a modal "Sub Now" for pos-1.
    await waitFor(() => expect(screen.getAllByTitle('Substitute immediately')).toHaveLength(1));
    await user.click(screen.getByTitle('Substitute immediately'));
    expect(mockExecuteSubstitution).toHaveBeenCalledTimes(1);

    // The separate queue "Sub Now" button (for the already-queued item) is
    // unaffected by the pending modal action and still executes.
    const queueSubButton = screen.getByLabelText(/execute sub now/i);
    expect(queueSubButton).not.toBeDisabled();
    await user.click(queueSubButton);

    expect(mockExecuteSubstitution).toHaveBeenCalledTimes(2);

    await act(async () => {
      resolveModalSub?.();
      await Promise.resolve();
    });
  });

  it('removes queued injured player and announces warning', async () => {
    mockGetPlayerAvailability.mockImplementation((playerId: string) =>
      playerId === 'player-2' ? 'injured' : 'available',
    );
    const onQueueRemove = vi.fn();

    render(
      <SubstitutionPanel
        {...defaultProps}
        substitutionQueue={[{ id: 'q-1', playerId: 'player-2', positionId: 'pos-1' }]}
        onQueueRemove={onQueueRemove}
      />,
    );

    await waitFor(() => {
      expect(onQueueRemove).toHaveBeenCalledWith('q-1');
      expect(mockShowWarning).toHaveBeenCalledWith('Removed from queue: player marked injured.');
    });
  });
});
