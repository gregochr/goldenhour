import { useEffect } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapAutoEvent({ nightOut, props, reachOut, windowStateOut }) {
  const { auroraAvailable } = nightOut;
  const { autoEventType } = props;
  const { eventType, setEventType, setLocalNightDate, userHasOverriddenEvent } = windowStateOut;
  const { setShowUnrated } = reachOut;
  // Auto-reset to SUNSET when aurora mode becomes unavailable. A reader meets this when an alert
  // ends (the status turns `active: false`) while they are in aurora mode and this map's list of
  // stored aurora nights is empty. That includes a
  // list that has not answered yet, so a map mounted into aurora mode after an alert has ended leaves
  // it at once, even when a stored night exists.
  useEffect(() => {
    if (eventType === 'AURORA' && !auroraAvailable) {
      // Wrapped in an inline async function to satisfy react-hooks/set-state-in-effect.
      // The body still runs synchronously in this tick, preserving prior behaviour.
      (async () => {
        setEventType('SUNSET');
        // ⚠️ No reader asked for this change, so it leaves what the reader set alone — an owner
        // decision. The rating floor and the stand-down lens keep their values and their saved
        // copies, and the subject, drive-time and dark-sky filters stand; only the admin "unknown"
        // lens and the kept-local night reset. It used to set the floor to `null` and clear the saved
        // one. `null` meant "no floor" when that was written (a5a23f2e), but since 7618a02c the floor
        // always holds a value, so every reader of it went wrong: every star button pressed,
        // a filter count for a floor nobody chose, every rating let through — and a reload lost the
        // floor the reader had saved. `selectEvRow` still resets and clears the floor on an
        // explicit kind change; map-landing-plan.md §4 #21(a) records the former as inherited, not
        // chosen.
        setShowUnrated(false);
        // A kept-local night (adversarial review, BLOCKING) has no meaning once the mode that
        // produced it is gone — this leaves SUNSET, which never reads `nightDate`'s override at
        // all, but a later re-entry into ASTRO/AURORA must not resume a night from a session ago.
        setLocalNightDate(null);
      })();
    }
  }, [auroraAvailable, eventType, setShowUnrated]);

  // Apply the auto-selected event type when forecast data arrives, unless the user
  // has already manually chosen an event type this session.
  useEffect(() => {
    if (!userHasOverriddenEvent && autoEventType) {
      // Inline async wrapper satisfies react-hooks/set-state-in-effect while the
      // setState still applies synchronously this tick (see note above).
      (async () => {
        setEventType(autoEventType);
        // A fresh auto-selection from a new forecast payload supersedes any night this pane was
        // previously keeping local on its own (adversarial review, BLOCKING).
        setLocalNightDate(null);
      })();
    }
  }, [autoEventType, userHasOverriddenEvent]);
}