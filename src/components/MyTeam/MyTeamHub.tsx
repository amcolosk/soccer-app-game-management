import { useState } from 'react';
import { Navigate, Outlet, useSearchParams } from 'react-router-dom';
import { useTeamManagementData, type TeamManagementData } from '../../hooks/useTeamManagementData';
import { useTeamLifecycleActions } from '../../hooks/useTeamLifecycleActions';
import { OnboardingNudge } from '../Onboarding/OnboardingNudge';

export interface MyTeamOutletContext extends TeamManagementData {
  lifecycle: ReturnType<typeof useTeamLifecycleActions>;
  /** The `focus` query param (`'roster' | 'formation' | 'sharing'`), passed through for `TeamPage`'s scroll-and-highlight. */
  focusParam: string | null;
}

/**
 * 'new'-only container, rendered by `ManageRoute` for `version === 'new'`.
 * Calls `useTeamManagementData()` and `useTeamLifecycleActions()` exactly
 * once (M1/structural guarantee from the plan's Step B item 7) and provides
 * both via outlet context to whichever child route matched
 * (`TeamList`/`TeamPage`/`AllPlayersView`/`FormationsLibrary`).
 */
export function MyTeamHub() {
  const data = useTeamManagementData();
  const [searchParams] = useSearchParams();
  const [nudgeDismissed, setNudgeDismissed] = useState(false);

  const lifecycle = useTeamLifecycleActions({
    applyLifecycleOverride: data.applyLifecycleOverride,
    bumpTeamRefreshKey: () => data.setTeamRefreshKey((k) => k + 1),
  });

  // M3 -- the legacy onboarding `?section=players` link now redirects
  // unconditionally to `/manage/players` (AllPlayersView), not a
  // team-count-dependent roster focus (today's roster-add modal has no
  // create-a-player flow, so a zero-player coach would otherwise dead-end).
  const section = searchParams.get('section');
  if (section === 'players') {
    return <Navigate to="/manage/players" replace />;
  }

  const focusParam = searchParams.get('focus');
  const outletContext: MyTeamOutletContext = { ...data, lifecycle, focusParam };

  return (
    <div className="my-team-hub">
      <h1>My Team</h1>
      <OnboardingNudge dismissed={nudgeDismissed} onDismiss={() => setNudgeDismissed(true)} />
      <Outlet context={outletContext} />
    </div>
  );
}
