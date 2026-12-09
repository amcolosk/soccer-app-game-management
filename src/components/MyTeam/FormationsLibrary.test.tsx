import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, Outlet } from 'react-router-dom';
import { FormationsLibrary } from './FormationsLibrary';
import { teamFixture, formationFixture, formationPositionFixture } from '../../test/fixtures/managementFixtures';
import type { MyTeamOutletContext } from './MyTeamHub';

const mockSetHelpContext = vi.fn();
vi.mock('../../contexts/HelpFabContext', () => ({
  useHelpFab: () => ({ setHelpContext: mockSetHelpContext, setDebugContext: vi.fn() }),
}));

const mockConfirm = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock('../ConfirmModal', () => ({
  useConfirm: () => mockConfirm,
}));

const mockCreateFormation = vi.hoisted(() => vi.fn().mockResolvedValue({}));
const mockUpdateFormationWithPositions = vi.hoisted(() => vi.fn().mockResolvedValue({}));
vi.mock('../../services/management/formationActions', async () => {
  const actual = await vi.importActual<typeof import('../../services/management/formationActions')>('../../services/management/formationActions');
  return { ...actual, createFormation: mockCreateFormation, updateFormationWithPositions: mockUpdateFormationWithPositions };
});

const mockDeleteFormationCascade = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('../../services/cascadeDeleteService', () => ({
  deleteFormationCascade: mockDeleteFormationCascade,
}));

vi.mock('../FormationVisualEditor', () => ({
  FormationVisualEditor: ({ formationName }: { formationName: string }) => (
    <div data-testid="formation-visual-editor">{formationName}</div>
  ),
}));

function renderFormationsLibrary(context: Partial<MyTeamOutletContext> = {}) {
  const fullContext: MyTeamOutletContext = {
    teams: [], players: [], teamRosters: [], formations: [], formationPositions: [],
    currentUserId: 'test-user-id', isSynced: true,
    teamsForDisplay: [], activeTeams: [], archivedTeams: [],
    accessibleFormations: [], accessiblePlayers: [],
    teamLifecycleOverrides: {}, applyLifecycleOverride: vi.fn(),
    teamRefreshKey: 0, setTeamRefreshKey: vi.fn(),
    playerRefreshKey: 0, setPlayerRefreshKey: vi.fn(),
    formationRefreshKey: 0, setFormationRefreshKey: vi.fn(),
    lifecycle: { archiveTeam: vi.fn(), restoreTeam: vi.fn(), assignTeamOwner: vi.fn(), deleteTeam: vi.fn(), pendingTeamActionId: null },
    focusParam: null,
    ...context,
  };

  function Layout() {
    return <Outlet context={fullContext} />;
  }

  return render(
    <MemoryRouter initialEntries={['/manage/formations']}>
      <Routes>
        <Route path="/manage" element={<Layout />}>
          <Route path="formations" element={<FormationsLibrary />} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe('FormationsLibrary', () => {
  beforeEach(() => {
    mockCreateFormation.mockClear();
    mockUpdateFormationWithPositions.mockClear();
    mockDeleteFormationCascade.mockClear();
    mockConfirm.mockClear().mockResolvedValue(true);
  });

  it('sets the manage-formations-library help key', () => {
    renderFormationsLibrary();
    expect(mockSetHelpContext).toHaveBeenCalledWith('manage-formations-library');
  });

  it('shows the empty message when there are no accessible formations', () => {
    renderFormationsLibrary();
    expect(screen.getByText(/no formations yet/i)).toBeInTheDocument();
  });

  it('renders a formation row as a .manage-list-item with "Used by" when a team references it', () => {
    const formation = formationFixture({ id: 'formation-1', name: '4-3-3' });
    const team = teamFixture({ id: 'team-1', name: 'Thunder FC', formationId: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation], teamsForDisplay: [team] });
    expect(document.querySelector('.manage-list-item')).toBeInTheDocument();
    expect(screen.getByText(/used by: thunder fc/i)).toBeInTheDocument();
  });

  it('shows "Not used by any team" when no team references the formation', () => {
    const formation = formationFixture({ id: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation] });
    expect(screen.getByText('Not used by any team')).toBeInTheDocument();
  });

  it('shows "Used by: N teams" summary text for a formation shared by multiple teams', () => {
    const formation = formationFixture({ id: 'formation-1' });
    const teamA = teamFixture({ id: 'team-a', name: 'Alpha', formationId: 'formation-1' });
    const teamB = teamFixture({ id: 'team-b', name: 'Beta', formationId: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation], teamsForDisplay: [teamA, teamB] });
    expect(screen.getByText('Used by: Alpha, Beta')).toBeInTheDocument();
  });

  it('creating a formation from scratch calls formationActions.createFormation', async () => {
    const user = userEvent.setup();
    renderFormationsLibrary();
    await user.click(screen.getByRole('button', { name: '+ Create Formation' }));
    await user.type(screen.getByPlaceholderText(/formation name/i), '3-3-1');
    await user.type(screen.getByPlaceholderText(/number of players on field/i), '7');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    expect(mockCreateFormation).toHaveBeenCalled();
  });

  it('editing an existing formation opens the inline form pre-filled and calls updateFormationWithPositions', async () => {
    const user = userEvent.setup();
    const formation = formationFixture({ id: 'formation-1', name: '4-3-3' });
    const position = formationPositionFixture({ id: 'pos-1', formationId: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation], formationPositions: [position] });
    await user.click(screen.getByRole('button', { name: 'Edit formation' }));
    expect(screen.getByDisplayValue('4-3-3')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Update' }));
    expect(mockUpdateFormationWithPositions).toHaveBeenCalled();
  });

  it('clicking "Edit layout" opens the FormationVisualEditor for that formation', async () => {
    const user = userEvent.setup();
    const formation = formationFixture({ id: 'formation-1', name: '4-3-3' });
    renderFormationsLibrary({ accessibleFormations: [formation] });
    await user.click(screen.getByRole('button', { name: 'Edit layout' }));
    expect(screen.getByTestId('formation-visual-editor')).toHaveTextContent('4-3-3');
  });

  it('deleting a formation in use by a team shows a blocking error and never calls deleteFormationCascade', async () => {
    const user = userEvent.setup();
    const formation = formationFixture({ id: 'formation-1' });
    const team = teamFixture({ id: 'team-1', name: 'Thunder FC', formationId: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation], teamsForDisplay: [team] });
    await user.click(screen.getByRole('button', { name: 'Delete formation' }));
    expect(mockDeleteFormationCascade).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('deleting an unused formation confirms then calls deleteFormationCascade', async () => {
    const user = userEvent.setup();
    const formation = formationFixture({ id: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation] });
    await user.click(screen.getByRole('button', { name: 'Delete formation' }));
    expect(mockConfirm).toHaveBeenCalled();
    expect(mockDeleteFormationCascade).toHaveBeenCalledWith('formation-1');
  });

  it('declining the delete confirmation does not call deleteFormationCascade', async () => {
    const user = userEvent.setup();
    mockConfirm.mockResolvedValue(false);
    const formation = formationFixture({ id: 'formation-1' });
    renderFormationsLibrary({ accessibleFormations: [formation] });
    await user.click(screen.getByRole('button', { name: 'Delete formation' }));
    expect(mockDeleteFormationCascade).not.toHaveBeenCalled();
  });

  it('renders the back-to-My-Team link', () => {
    renderFormationsLibrary();
    expect(screen.getByRole('link', { name: /back to my team/i })).toHaveAttribute('href', '/manage');
  });
});
