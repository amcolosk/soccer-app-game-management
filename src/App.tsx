import { lazy } from "react";
import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useSearchParams,
  type Location,
} from "react-router-dom";
import { AppLayout } from "./components/AppLayout";
import { Home } from "./components/Home";
import { GameManagementRoute } from "./components/routes/GameManagementRoute";
import { GamePlanRedirect } from "./components/routes/GamePlanRedirect";
import { InvitationRoute } from "./components/routes/InvitationRoute";
import { LazyUserProfile } from "./components/lazyUserProfile";
import "./App.css";

// Lazy-loaded routes (large components, only loaded when navigated to)
const SeasonReportRoute = lazy(() =>
  import("./components/routes/SeasonReportRoute").then((m) => ({
    default: m.SeasonReportRoute,
  }))
);
const MyTeamHub = lazy(() =>
  import("./components/MyTeam/MyTeamHub").then((m) => ({ default: m.MyTeamHub }))
);
const TeamList = lazy(() =>
  import("./components/MyTeam/TeamList").then((m) => ({ default: m.TeamList }))
);
const TeamPage = lazy(() =>
  import("./components/MyTeam/TeamPage").then((m) => ({ default: m.TeamPage }))
);
const AllPlayersView = lazy(() =>
  import("./components/MyTeam/AllPlayersView").then((m) => ({ default: m.AllPlayersView }))
);
const FormationsLibrary = lazy(() =>
  import("./components/MyTeam/FormationsLibrary").then((m) => ({ default: m.FormationsLibrary }))
);

function App() {
  // `App.tsx` sits outside its own <Routes>, so this `useLocation()` call
  // always sees the real browser URL, never an overridden one — this is
  // what makes it the one reliable place to compute both
  // `backgroundLocation` and `isProfileOverlayOpen` below (per Revision 3).
  const location = useLocation();

  // Route-driven "background location" pattern for the Profile slide-over
  // (per M1/Revision 3). A direct deep link / fresh page load to `/profile`
  // with no `state.backgroundLocation` always falls through to the ordinary
  // full-page `/profile` route.
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)
    ?.backgroundLocation;

  const isProfileOverlayOpen = location.pathname === "/profile" && Boolean(backgroundLocation);

  return (
    <Routes location={backgroundLocation ?? location}>
      {/* Invitation flow — full-screen, outside AppLayout */}
      <Route path="/invite/:invitationId" element={<InvitationRoute />} />

      {/* Main app shell with bottom nav */}
      <Route element={<AppLayout profileOverlayOpen={isProfileOverlayOpen} />}>
        <Route index element={<HomeOrLegacyRedirect />} />
        <Route path="game/:gameId" element={<GameManagementRoute />} />
        <Route path="game/:gameId/plan" element={<GamePlanRedirect />} />
        <Route path="reports" element={<SeasonReportRoute />} />
        <Route path="reports/:teamId" element={<SeasonReportRoute />} />
        <Route path="manage" element={<MyTeamHub />}>
          <Route index element={<TeamList />} />
          <Route path="players" element={<AllPlayersView />} />
          <Route path="formations" element={<FormationsLibrary />} />
          <Route path=":teamId" element={<TeamPage />} />
        </Route>
        <Route path="profile" element={<LazyUserProfile />} />
      </Route>

      {/* Catch-all redirect to home. Only ever reached for paths that already
          fell through AppRouter's own "*" -> AppRootLazy match (which only
          triggers when /watch/:token didn't match), so this is unaffected by
          the routing restructure. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/**
 * Handles the legacy /?invitationId=xxx URL pattern by redirecting
 * to /invite/:invitationId. Otherwise renders Home.
 */
function HomeOrLegacyRedirect() {
  const [searchParams] = useSearchParams();
  const invitationId = searchParams.get("invitationId");

  if (invitationId) {
    return <Navigate to={`/invite/${invitationId}`} replace />;
  }

  return <Home />;
}

export default App;
