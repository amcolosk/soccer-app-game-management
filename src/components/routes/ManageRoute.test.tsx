import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Suspense } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ManageRoute } from './ManageRoute';

const mockUseUIVersion = vi.fn();
vi.mock('../../contexts/UIVersionContext', () => ({
  useUIVersion: () => mockUseUIVersion(),
}));

vi.mock('../Management', () => ({
  Management: () => <div data-testid="classic-management">Management</div>,
}));

vi.mock('../MyTeam/MyTeamHub', () => ({
  MyTeamHub: () => <div data-testid="my-team-hub">MyTeamHub</div>,
}));

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}{location.search}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <Suspense fallback="loading">
        <Routes>
          <Route path="manage" element={<ManageRoute />}>
            <Route index element={<div>index</div>} />
            <Route path="players" element={<div>players</div>} />
            <Route path="formations" element={<div>formations</div>} />
            <Route path=":teamId" element={<div>team</div>} />
          </Route>
        </Routes>
      </Suspense>
    </MemoryRouter>
  );
}

describe('ManageRoute', () => {
  it("'classic' + index -> renders Management unchanged", async () => {
    mockUseUIVersion.mockReturnValue({ version: 'classic' });
    renderAt('/manage');
    await waitFor(() => expect(screen.getByTestId('classic-management')).toBeInTheDocument());
  });

  it("'classic' + :teamId -> redirects to /manage", async () => {
    mockUseUIVersion.mockReturnValue({ version: 'classic' });
    renderAt('/manage/some-team-id');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/manage'));
    expect(screen.getByTestId('classic-management')).toBeInTheDocument();
  });

  it("'classic' + players -> redirects to /manage?section=players (m4)", async () => {
    mockUseUIVersion.mockReturnValue({ version: 'classic' });
    renderAt('/manage/players');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/manage?section=players'));
  });

  it("'classic' + formations -> redirects to /manage?section=formations (m4)", async () => {
    mockUseUIVersion.mockReturnValue({ version: 'classic' });
    renderAt('/manage/formations');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/manage?section=formations'));
  });

  it("'new' -> renders MyTeamHub with an Outlet for the matched child", async () => {
    mockUseUIVersion.mockReturnValue({ version: 'new' });
    renderAt('/manage');
    await waitFor(() => expect(screen.getByTestId('my-team-hub')).toBeInTheDocument());
  });
});
