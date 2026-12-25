import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const mockSkipVerification = vi.fn();
const mockFetchAuthSession = vi.fn();
let mockAuth: { authStatus: string; route: string };
let latestLocationState: unknown;

function LocationProbe() {
  const location = useLocation();
  latestLocationState = location.state;
  return null;
}

function renderAppRoot(initialEntries: Array<string | { pathname: string; state?: unknown }> = ['/']) {
  latestLocationState = undefined;
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <LocationProbe />
      <AppRoot />
    </MemoryRouter>,
  );
}

vi.mock('@aws-amplify/ui-react', () => {
  const Authenticator = Object.assign(() => <div>authenticator-form</div>, {
    Provider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  });
  return {
    Authenticator,
    useAuthenticator: () => ({ ...mockAuth, skipVerification: mockSkipVerification }),
  };
});
vi.mock('@aws-amplify/ui-react/styles.css', () => ({}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: (...args: unknown[]) => mockFetchAuthSession(...args),
}));
vi.mock('./App', () => ({ default: () => <div>app-shell</div> }));
vi.mock('./components/LandingPage', () => ({ LandingPage: () => <div>landing-page</div> }));
vi.mock('./components/UpdatePrompt', () => ({ UpdatePrompt: () => null }));

import AppRoot from './AppRoot';

describe('AppRoot', () => {
  beforeEach(() => {
    mockSkipVerification.mockClear();
    mockFetchAuthSession.mockReset();
    mockFetchAuthSession.mockResolvedValue({});
  });

  it('skips the Authenticator verifyUser step once authenticated so SIGN_OUT is not ignored', () => {
    mockAuth = { authStatus: 'authenticated', route: 'verifyUser' };
    renderAppRoot();

    expect(screen.getByText('app-shell')).toBeInTheDocument();
    expect(mockSkipVerification).toHaveBeenCalledTimes(1);
  });

  it('does not skip anything for a normally authenticated user', () => {
    mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
    renderAppRoot();

    expect(mockSkipVerification).not.toHaveBeenCalled();
  });

  it('does not skip while signed out, even if the machine is on verifyUser', () => {
    mockAuth = { authStatus: 'unauthenticated', route: 'verifyUser' };
    renderAppRoot();

    expect(screen.getByText('landing-page')).toBeInTheDocument();
    expect(mockSkipVerification).not.toHaveBeenCalled();
  });

  it('clears a stale Profile slide-over backgroundLocation once signed out, so it does not silently reopen on the next sign-in', () => {
    // Regression test: BrowserRouter lives above AppRoot (in AppRouter.tsx)
    // and persists across <App /> unmounting on sign-out, so a
    // `state.backgroundLocation` left over from the Profile slide-over
    // being open at sign-out time would otherwise still be there the next
    // time someone signs in on the same tab -- reopening the slide-over
    // with its backdrop blocking clicks on whatever page loads underneath.
    // One persistent MemoryRouter across the authStatus change mirrors how
    // BrowserRouter actually behaves in the app (it does not remount when
    // AppRoot's authStatus branch flips).
    mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
    const { rerender } = renderAppRoot([
      { pathname: '/profile', state: { backgroundLocation: { pathname: '/manage' } } },
    ]);
    expect(latestLocationState).toEqual({ backgroundLocation: { pathname: '/manage' } });

    // `initialEntries` only seeds history on first mount; re-rendering the
    // same `<MemoryRouter>` element keeps the existing history (still
    // `/profile` with the stale state) while letting `mockAuth`'s change
    // flow through to `AppRoot`'s `useAuthenticator()` read.
    mockAuth = { authStatus: 'unauthenticated', route: 'signOut' };
    rerender(
      <MemoryRouter initialEntries={['/profile']}>
        <LocationProbe />
        <AppRoot />
      </MemoryRouter>,
    );

    expect(screen.getByText('landing-page')).toBeInTheDocument();
    expect(latestLocationState).toBeNull();
  });

  // Issue #164: a fast sign-out -> sign-in cycle on the same tab can leave
  // Amplify's token cache resolving the outgoing coach's identity for a
  // brief window after `authStatus` already reads 'authenticated' for the
  // incoming one. The tests below cover the resulting session-refresh gate.
  describe('post-sign-in session refresh gate (issue #164)', () => {
    it('does not force a session refresh on an ordinary cold-start sign-in', () => {
      mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
      renderAppRoot();

      expect(screen.getByText('app-shell')).toBeInTheDocument();
      expect(mockFetchAuthSession).not.toHaveBeenCalled();
    });

    it('forces a fresh token before rendering the app after a sign-out/sign-in cycle on the same tab', async () => {
      let resolveSession: (value: unknown) => void = () => {};
      mockFetchAuthSession.mockReturnValueOnce(new Promise((resolve) => { resolveSession = resolve; }));

      mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
      const { rerender } = renderAppRoot(['/']);
      expect(screen.getByText('app-shell')).toBeInTheDocument();

      mockAuth = { authStatus: 'unauthenticated', route: 'signOut' };
      rerender(
        <MemoryRouter initialEntries={['/']}>
          <LocationProbe />
          <AppRoot />
        </MemoryRouter>,
      );
      expect(screen.getByText('landing-page')).toBeInTheDocument();

      // A different coach signs in on the same tab. The app must not render
      // until the forced refresh settles (closing the #164 race window).
      mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
      rerender(
        <MemoryRouter initialEntries={['/']}>
          <LocationProbe />
          <AppRoot />
        </MemoryRouter>,
      );
      expect(screen.queryByText('app-shell')).not.toBeInTheDocument();
      expect(mockFetchAuthSession).toHaveBeenCalledWith({ forceRefresh: true });

      resolveSession({});
      await waitFor(() => expect(screen.getByText('app-shell')).toBeInTheDocument());
    });

    it('still renders the app if the forced refresh is slow or fails, so a coach with poor/no signal is never stuck', async () => {
      vi.useFakeTimers();
      try {
        // Never resolves -- simulates no signal at the field.
        mockFetchAuthSession.mockReturnValueOnce(new Promise(() => {}));

        mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
        const { rerender } = renderAppRoot(['/']);

        mockAuth = { authStatus: 'unauthenticated', route: 'signOut' };
        rerender(
          <MemoryRouter initialEntries={['/']}>
            <LocationProbe />
            <AppRoot />
          </MemoryRouter>,
        );

        mockAuth = { authStatus: 'authenticated', route: 'authenticated' };
        rerender(
          <MemoryRouter initialEntries={['/']}>
            <LocationProbe />
            <AppRoot />
          </MemoryRouter>,
        );
        expect(screen.queryByText('app-shell')).not.toBeInTheDocument();

        await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
        expect(screen.getByText('app-shell')).toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
