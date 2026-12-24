import { Suspense, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { LazyUserProfile } from "./lazyUserProfile";

interface ProfileSlideOverProps {
  /**
   * Computed in `App.tsx` from its own, un-overridden `useLocation()` call
   * (the one component in this tree whose `useLocation()` reliably sees
   * the real, un-overridden URL) and forwarded down through `AppLayout`'s
   * `profileOverlayOpen` prop. `ProfileSlideOver` deliberately does not
   * call `useLocation()` itself to derive this — it renders inside
   * `App.tsx`'s `<Routes location={backgroundLocation ?? location}>`
   * override, so any `useLocation()` call made from inside this tree would
   * see the *background* location, never the real `/profile` URL,
   * whenever the override is active.
   */
  isOpen: boolean;
}

/**
 * A thin wrapper around `UserProfile.tsx`, mounted via the route-driven
 * "background location" pattern (avatar click pushes `/profile` with
 * `state.backgroundLocation` set; close pops it via `navigate(-1)`).
 */
export function ProfileSlideOver({ isOpen }: ProfileSlideOverProps) {
  const navigate = useNavigate();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  const onClose = () => {
    // Always safe: `isOpen` is only ever true after an in-app push that set
    // `state.backgroundLocation`, so there is always a prior history entry
    // to go back to.
    void navigate(-1);
  };

  useEffect(() => {
    if (!isOpen) {
      if (returnFocusRef.current) {
        returnFocusRef.current.focus({ preventScroll: true });
        returnFocusRef.current = null;
      }
      return;
    }

    returnFocusRef.current = document.activeElement as HTMLElement | null;

    // Deliberate, acknowledged deviation from Management.tsx's roster-add
    // modal precedent (which moves initial focus to the modal's heading):
    // initial focus here lands on the panel container itself. Focusing the
    // dialog container is also a legitimate, common ARIA-dialog pattern.
    panelRef.current?.focus();

    const panel = panelRef.current;
    if (!panel) {
      return;
    }

    const focusableSelectors = [
      "button:not(:disabled)",
      "[href]",
      "input:not(:disabled)",
      "select:not(:disabled)",
      "textarea:not(:disabled)",
      '[tabindex]:not([tabindex="-1"])',
    ].join(", ");

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key !== "Tab") {
        return;
      }

      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(focusableSelectors));
      if (focusable.length === 0) {
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }

      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    panel.addEventListener("keydown", onKeyDown);
    return () => {
      panel.removeEventListener("keydown", onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="profile-slideover-backdrop" onClick={onClose}>
      <div
        ref={panelRef}
        className="profile-slideover-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Profile"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="profile-slideover-header">
          <button
            type="button"
            className="profile-slideover-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <Suspense
          fallback={
            <div style={{ padding: "2rem", textAlign: "center" }}>
              <p>Loading...</p>
            </div>
          }
        >
          <LazyUserProfile />
        </Suspense>
      </div>
    </div>
  );
}
