import { lazy } from "react";

/**
 * Shared `lazy()` definition for `UserProfile`, used independently by
 * `App.tsx`'s `/profile` route and `ProfileSlideOver.tsx`. Exists in its
 * own leaf module (rather than a single `lazy()` call shared from
 * `App.tsx`) to avoid a circular import path: `App.tsx` -> `AppLayout` ->
 * `ProfileSlideOver` -> back to `App.tsx` for the lazy import. It would
 * have worked (the import is only read at render time), but is fragile.
 */
export const LazyUserProfile = lazy(() =>
  import("./UserProfile").then((m) => ({ default: m.UserProfile }))
);
