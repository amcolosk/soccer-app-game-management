import { Suspense, useState } from "react";
import { Outlet, NavLink, useLocation, useNavigate } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import { OnboardingProvider } from "../contexts/OnboardingContext";
import { ConfirmProvider } from "./ConfirmModal";
import { HelpFabProvider } from "../contexts/HelpFabContext";
import { GameChromeProvider } from "../contexts/GameChromeContext";
import { HelpFab } from "./HelpFab";
import { useEffect, useCallback, useMemo } from "react";
import { trackPageView } from "../utils/analytics";
import { useOfflineMutations } from "../hooks/useOfflineMutations";
import { useOfflineQueueDrain } from "../hooks/useOfflineQueueDrain";
import { useUIVersion } from "../contexts/UIVersionContext";
import { ProfileSlideOver } from "./ProfileSlideOver";
import { LiveGameBanner } from "./LiveGameBanner";

interface AppLayoutProps {
  /**
   * Computed in `App.tsx` from its own, un-overridden `useLocation()` call
   * (see Revision 3) and forwarded straight through to `ProfileSlideOver`.
   * `AppLayout` must NOT derive this itself via `useLocation()` — once
   * `App.tsx` renders `<Routes location={backgroundLocation ?? location}>`,
   * every `useLocation()` call inside `AppLayout` (including inside any
   * child it renders) sees the *background* location, never the real
   * `/profile` URL.
   */
  profileOverlayOpen?: boolean;
}

export function AppLayout({ profileOverlayOpen = false }: AppLayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { version } = useUIVersion();

  // Owned here, not read back via useGameChrome() — this component is the
  // provider, not a consumer, of this value (see GameChromeContext.tsx's own
  // comment: a component can't read a context it provides itself).
  // Descendants (e.g. GameManagement.tsx) call setHideChrome through the
  // context to push one boolean up to this ancestor.
  const [hideChrome, setHideChromeState] = useState(false);
  const setHideChrome = useCallback((value: boolean) => setHideChromeState(value), []);
  const gameChromeValue = useMemo(
    () => ({ hideChrome, setHideChrome }),
    [hideChrome, setHideChrome],
  );

  // Track page views on every route change
  useEffect(() => {
    trackPageView(location.pathname);
  }, [location.pathname]);

  // Trigger startup drain of any pending offline mutations (e.g., game status
  // changes queued while offline). Runs once on mount; safe alongside the
  // instance used in GameManagement/GamePlanner — dequeueAll() is atomic.
  useOfflineMutations();

  // Drain the offline queue on startup and reconnect for all model types
  // except GameNote, even when GameManagement is not mounted.
  useOfflineQueueDrain();

  return (
    <OnboardingProvider>
      <ConfirmProvider>
        <HelpFabProvider>
          <GameChromeProvider value={gameChromeValue}>
          <main className={`app-container${hideChrome ? " app-container--chrome-hidden" : ""}`}>
        <Toaster
          position="top-center"
          containerStyle={{
            top: hideChrome ? "env(safe-area-inset-top, 0px)" : undefined,
          }}
          toastOptions={{
            style: { fontSize: "0.95rem", maxWidth: "90vw" },
            success: { duration: 2500 },
            error: { duration: 4000 },
          }}
        />
        {!hideChrome && (
          <header className="app-header">
            <div className="app-branding">
              <span className="app-logo">⚽</span>
              <h1>TeamTrack</h1>
            </div>
            {version === "new" && (
              <button
                type="button"
                className="nav-avatar-button"
                aria-label="Profile"
                onClick={() => navigate("/profile", { state: { backgroundLocation: location } })}
              >
                <span aria-hidden="true">👤</span>
              </button>
            )}
          </header>
        )}

        <Suspense
          fallback={
            <div style={{ padding: "2rem", textAlign: "center" }}>
              <p>Loading...</p>
            </div>
          }
        >
          <Outlet />
        </Suspense>

        {!hideChrome && (
          <nav className="bottom-nav">
            {version === "classic" ? (
              <>
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) =>
                    `nav-item ${isActive ? "active" : ""}`
                  }
                  aria-label="Games"
                >
                  <span className="nav-icon">⚽</span>
                  <span className="nav-label">Games</span>
                </NavLink>
                <NavLink
                  to="/reports"
                  className={() =>
                    `nav-item ${location.pathname.startsWith("/reports") ? "active" : ""}`
                  }
                  aria-label="Reports"
                >
                  <span className="nav-icon">📊</span>
                  <span className="nav-label">Reports</span>
                </NavLink>
                <NavLink
                  to="/manage"
                  className={({ isActive }) =>
                    `nav-item ${isActive ? "active" : ""}`
                  }
                  aria-label="Manage"
                >
                  <span className="nav-icon">⚙️</span>
                  <span className="nav-label">Manage</span>
                </NavLink>
                <NavLink
                  to="/profile"
                  className={({ isActive }) =>
                    `nav-item ${isActive ? "active" : ""}`
                  }
                  aria-label="Profile"
                >
                  <span className="nav-icon">👤</span>
                  <span className="nav-label">Profile</span>
                </NavLink>
              </>
            ) : (
              <>
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) =>
                    `nav-item ${isActive ? "active" : ""}`
                  }
                  aria-label="Today"
                >
                  <span className="nav-icon">⚽</span>
                  <span className="nav-label">Today</span>
                </NavLink>
                <NavLink
                  to="/manage"
                  className={({ isActive }) =>
                    `nav-item ${isActive ? "active" : ""}`
                  }
                  aria-label="My Team"
                >
                  <span className="nav-icon">🛡</span>
                  <span className="nav-label">My Team</span>
                </NavLink>
                <NavLink
                  to="/reports"
                  className={() =>
                    `nav-item ${location.pathname.startsWith("/reports") ? "active" : ""}`
                  }
                  aria-label="Stats"
                >
                  <span className="nav-icon">📊</span>
                  <span className="nav-label">Stats</span>
                </NavLink>
              </>
            )}
          </nav>
        )}
          <HelpFab />
          {version === "new" && <LiveGameBanner />}
        </main>
          <ProfileSlideOver isOpen={profileOverlayOpen} />
          </GameChromeProvider>
        </HelpFabProvider>
      </ConfirmProvider>
    </OnboardingProvider>
  );
}
