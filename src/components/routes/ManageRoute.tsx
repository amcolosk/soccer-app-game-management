import { lazy } from 'react';
import { Navigate, useLocation, useParams } from 'react-router-dom';
import { useUIVersion } from '../../contexts/UIVersionContext';

const Management = lazy(() =>
  import('../Management').then((m) => ({ default: m.Management }))
);
const MyTeamHub = lazy(() =>
  import('../MyTeam/MyTeamHub').then((m) => ({ default: m.MyTeamHub }))
);

/**
 * Layout element for the `/manage` route tree (Phase 3 Item 2). The ONLY
 * place that reads `useUIVersion()` for this feature:
 * - `'classic'`: renders `<Management />` unchanged for the index route; a
 *   stale/shared `'new'`-authored URL (`:teamId`, `players`, `formations`)
 *   redirects to `'classic'`'s own real equivalent destination instead of
 *   erroring -- `/manage` for `:teamId` (no per-team deep-link concept
 *   exists under 'classic'), `/manage?section=players`/`?section=formations`
 *   for the other two (m4 -- real, already-reachable 'classic' destinations,
 *   not just a safe fallback).
 * - `'new'`: renders `<MyTeamHub />`, which itself fetches the shared data
 *   once and renders an `<Outlet>` for whichever child route matched
 *   (`TeamList`/`TeamPage`/`AllPlayersView`/`FormationsLibrary`).
 *
 * `'classic'` deliberately does NOT use the declared child routes' own
 * `<Outlet>` mechanism -- it inspects the matched URL itself and renders
 * `<Management />` directly, since none of the new 'new'-only components
 * are meant to ever render under `'classic'`.
 */
export function ManageRoute() {
  const { version } = useUIVersion();
  const location = useLocation();
  const params = useParams<{ teamId?: string }>();

  if (version === 'classic') {
    if (params.teamId) {
      return <Navigate to="/manage" replace />;
    }
    const relative = location.pathname.replace(/^\/manage\/?/, '');
    if (relative === 'players') {
      return <Navigate to="/manage?section=players" replace />;
    }
    if (relative === 'formations') {
      return <Navigate to="/manage?section=formations" replace />;
    }
    return <Management />;
  }

  return <MyTeamHub />;
}
