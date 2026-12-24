import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Authenticator, useAuthenticator } from '@aws-amplify/ui-react';
import { fetchAuthSession } from 'aws-amplify/auth';
import App from "./App.tsx";
import { LandingPage } from "./components/LandingPage.tsx";
import { UpdatePrompt } from "./components/UpdatePrompt.tsx";
import { ThemeProvider } from "./contexts/ThemeContext.tsx";
import { UIVersionProvider } from "./contexts/UIVersionContext.tsx";
import '@aws-amplify/ui-react/styles.css';

// Extracted from main.tsx (routing restructure, Milestone B1 — Fan Mode):
// `main.tsx` now owns only Amplify.configure, the hoisted BrowserRouter/
// Suspense/Routes, and the public /watch/:token route. Everything the
// authenticated app shell needs — Authenticator.Provider, Root's
// configuring/landing/authenticator/app branches, UpdatePrompt, and the
// amplify-ui stylesheet — lives here so it can be lazy-loaded and kept out
// of the public route's bundle (this file is loaded via
// `React.lazy(() => import('./AppRoot'))`).

// Issue #164: a fast sign-out -> sign-in cycle by a *different* coach on the
// same tab can leave Amplify's token cache resolving the outgoing user's
// identity for a brief window after `authStatus` has already flipped to
// 'authenticated' for the new one -- so the first post-login GraphQL call can
// run under the wrong coach. Forcing a fresh token before the app's first
// render closes that window, but must never block or sign anyone out: coaches
// routinely open this app at fields with poor or no signal, so a slow/failed
// refresh has to fail open rather than get them stuck.
const SESSION_REFRESH_TIMEOUT_MS = 2000;

function Root() {
  const { authStatus, route, skipVerification } = useAuthenticator(context => [context.authStatus, context.route]);
  const [showLogin, setShowLogin] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  // Only gated on the *second and later* time this tab enters 'authenticated'
  // -- an ordinary cold-start sign-in (the common, latency-sensitive path) has
  // no stale identity to race against, since nothing else has been signed in
  // on this tab yet. The race is specific to re-entering 'authenticated'
  // after having left it, i.e. an actual sign-out happened first.
  const hasBeenAuthenticatedRef = useRef(false);
  const [sessionGateDone, setSessionGateDone] = useState(true);

  useEffect(() => {
    if (authStatus !== 'authenticated') {
      return;
    }

    if (!hasBeenAuthenticatedRef.current) {
      hasBeenAuthenticatedRef.current = true;
      return;
    }

    let cancelled = false;
    setSessionGateDone(false);

    const timeoutId = setTimeout(() => {
      if (!cancelled) {
        setSessionGateDone(true);
      }
    }, SESSION_REFRESH_TIMEOUT_MS);

    fetchAuthSession({ forceRefresh: true })
      .catch(() => {
        // No/poor signal, or the refresh genuinely failed -- proceed with
        // whatever token Amplify already has rather than leaving the coach
        // stuck on a loading screen.
      })
      .finally(() => {
        if (!cancelled) {
          clearTimeout(timeoutId);
          setSessionGateDone(true);
        }
      });

    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
    };
  }, [authStatus]);

  // `BrowserRouter` is mounted once in `AppRouter.tsx`, above this
  // component, so its location/history persists across `<App />` being
  // unmounted and remounted here as `authStatus` moves away from and back
  // to 'authenticated' (sign-out, then a later sign-in in the same tab).
  // Under UIVersionContext 'new', App.tsx's Profile slide-over is opened
  // by pushing `/profile` with `state.backgroundLocation` set; if sign-out
  // happens while that state is active (e.g. clicking Sign Out from
  // inside the open slide-over), it would otherwise still be sitting in
  // history the next time someone signs in on this tab — silently
  // reopening the slide-over, with its backdrop blocking clicks on
  // whatever page loads. Clearing just that state (keeping the current
  // pathname, so where a signed-out session lands after a later sign-in
  // is otherwise unchanged) removes the stale overlay without it.
  useEffect(() => {
    if (authStatus !== 'authenticated' && (location.state as { backgroundLocation?: unknown } | null)?.backgroundLocation) {
      void navigate(location.pathname, { replace: true, state: null });
    }
  }, [authStatus, location, navigate]);

  // After sign-in, Cognito can route a user with an unverified email attribute to the
  // Authenticator's `verifyUser` step. `authStatus` already reads 'authenticated' at that
  // point, so this component unmounts <Authenticator /> and the verify screen is never shown
  // -- but the state machine stays parked in `verifyUser`, which ignores SIGN_OUT. The result
  // was a Sign Out button that silently did nothing until a page reload. Skipping the step
  // (what happens today in effect, since the screen is never rendered) moves the machine to
  // `authenticated`, where SIGN_OUT works.
  useEffect(() => {
    if (authStatus === 'authenticated' && route === 'verifyUser') {
      skipVerification();
    }
  }, [authStatus, route, skipVerification]);

  if (authStatus === 'configuring') {
    return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>Loading...</div>;
  }

  if (authStatus === 'authenticated') {
    if (!sessionGateDone) {
      return <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>Loading...</div>;
    }
    return (
      <>
        <App />
        <UpdatePrompt />
      </>
    );
  }

  if (showLogin) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'var(--background)' }}>
        <button
          onClick={() => setShowLogin(false)}
          style={{
            alignSelf: 'flex-start',
            margin: '1rem',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: '1rem',
            color: 'var(--text-secondary)'
          }}
        >
          ← Back to Home
        </button>
        <Authenticator />
      </div>
    );
  }

  return (
    <>
      <LandingPage onLogin={() => setShowLogin(true)} />
      <UpdatePrompt />
    </>
  );
}

export default function AppRoot() {
  return (
    <ThemeProvider>
      <UIVersionProvider>
        <Authenticator.Provider>
          <Root />
        </Authenticator.Provider>
      </UIVersionProvider>
    </ThemeProvider>
  );
}
