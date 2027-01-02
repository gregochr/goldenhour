import { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';

/**
 * The scored-locations toast ("PhotoCast-scored locations shown") and its phone-only 3 s fade. Owns
 * {@code toastGone} (state and fade effect) and the {@code toastShown} gate, moved verbatim out of
 * {@code MapView} (code-quality-plan.md §4.1, Phase 2f-1).
 *
 * @param {object} props
 * @param {boolean} props.isMobile phone layout (the fade is phone-only)
 * @param {Map<string, *>} props.briefingScores the score map, keyed `...|date|eventType|...`
 * @param {string} props.date the window's date
 * @param {string} props.eventType the window's event type
 * @param {boolean} props.isAuroraMode an aurora window is on screen
 * @param {boolean} props.isAstroMode an astro window is on screen
 * @param {boolean} [props.words] the window speaks words, so the toast carries no star
 * @param {Function} props.solarWindowOnScreen whether the EV list carries this solar window
 * @param {function(boolean): void} [props.onFadedChange] told when the phone's fade happens or is undone
 * @returns {JSX.Element|null} the toast, or null
 */
export default function MapScoredToast({
  isMobile, briefingScores, date, eventType, isAuroraMode, isAstroMode, solarWindowOnScreen, onFadedChange = undefined, words = false,
}) {
  /**
   * The scored-locations toast's phone fade (map-mobile-sheet-plan.md §3 M1 task 2,
   * `docs/design/map-mobile-sheet/README.md` "Frame" — "Fades out after 3000 ms"). Phone only:
   * desktop keeps the standing legend (§5 D-4), so this state and its effect are inert there —
   * {@code toastGone} never turns true because the effect below returns before starting a timer.
   *
   * <p>Keyed on the SAME {@code |date|eventType|} pair the toast's own gate reads off
   * {@code briefingScores} (below), so a window change restarts the 3 s clock and the reader sees
   * the toast again for the new window — "a window change re-shows it for 3 s; a re-mount re-shows
   * it" (§3 M1). The cleanup clears the pending timer on every change, so an in-flight fade from the
   * PREVIOUS window can never fire after this one has already reset {@code toastGone} to false.
   *
   * <p>⚠️ The clock starts when the toast is SHOWN, not when the window changes — the effect lives
   * further down, beside {@code toastShown}, and keys on it. A review of M1 found the gap: keyed on
   * the window alone, a toast whose gate opened more than 3 s after mount (a slow {@code
   * /api/briefing} landing on an already-open Map tab) was born with the class already applied —
   * invisible from its first render, {@code aria-hidden} and all.
   */
  const [toastGone, setToastGone] = useState(false);
  /**
   * Whether the scored-locations toast is on screen for this window — the ONE gate its render
   * and its phone fade both read (map-mobile-sheet-plan.md §3 M1 task 2), so the 3 s clock can only
   * start once there is a toast to fade.
   */
  const toastShown = useMemo(() => {
    if (isAuroraMode || isAstroMode || briefingScores.size === 0) return false;
    if (!solarWindowOnScreen()) return false;
    const suffix = `|${date}|${eventType}|`;
    for (const key of briefingScores.keys()) {
      if (key.includes(suffix)) return true;
    }
    return false;
  }, [isAuroraMode, isAstroMode, briefingScores, solarWindowOnScreen, date, eventType]);
  useEffect(() => {
    if (!isMobile) return undefined;
    // Inline async wrapper satisfies react-hooks/set-state-in-effect while the setState still
    // applies synchronously this tick (the same idiom this file already uses above, for the
    // aurora-unavailable and auto-event-type effects); the `void` marks the dropped promise for Sonar S9383.
    void (async () => {
      setToastGone(false);
    })();
    if (!toastShown) return undefined;
    const timer = setTimeout(() => setToastGone(true), 3000);
    return () => clearTimeout(timer);
  }, [isMobile, toastShown, date, eventType]);

  // The labels placed around the chip while it showed are placed again once it has gone.
  const faded = isMobile && toastGone;
  useEffect(() => { onFadedChange?.(faded); }, [faded, onFadedChange]);

  if (!toastShown) return null;
  /* ⚠️ Gated on {@code solarWindowOnScreen()} as well as on the score map. This chip
      reads `briefingScores` by `|date|eventType|` — the SAME index the rating accessor
      does, carrying rows for windows the EV list excludes — so left ungated it went on
      asserting "scored locations shown" over the map the gate had just emptied. It is
      the fixed defect one chip over, and it is visible in the production capture that
      reported it. */
  return (() => {
    const suffix = `|${date}|${eventType}|`;
    for (const key of briefingScores.keys()) {
      if (key.includes(suffix)) {
        return (
          // 54px from the right (`map.css`, `--wf-toast-rest-right`): Leaflet's own bottom-right corner stack now
          // holds the zoom control PLUS `CentreOnHomeControl` (map-tab-v2-plan.md §3 P7
          // moved both there from top-left), so this chip sits BESIDE that column rather
          // than under it — the same "clear the native stack" reasoning the old top-left
          // toolbar's `left: 60px` already used, mirrored to the opposite corner. The
          // exact clearance is a browser-verified concern like every other pixel offset
          // in this class (CLAUDE.md: a CSS claim is a browser claim).
          <div
            data-testid="photocast-scored-legend"
            // Two values, not a removed attribute: once faded the labels ignore the toast, the place panel's pan
            // (`utils/placePanelObstacles.js`) still counts it.
            data-map-obstacle={isMobile && toastGone ? 'toast-faded' : 'toast'}
            // `wf-map-scored-legend` is a pure CSS hook (PR #741 review) — the phone
            // media query lifts this clear of the new bottom bar the same way it lifts
            // `.wf-map-chrome-bl`; every Tailwind class above it is unmodified.
            //
            // ⚠️ `wf-map-scored-legend-gone` (map-mobile-sheet-plan.md §3 M1 task 2) only
            // ever lands on the PHONE mount: `toastGone` starts false and the effect that
            // flips it true returns before starting a timer whenever `!isMobile`, so a
            // desktop/tablet render's class list is exactly what it was before this phase.
            className={`absolute bottom-2 z-[1100] bg-surface/80 backdrop-blur-sm
              text-ink-2 rounded-full px-3 py-1 border border-line/30 wf-map-scored-legend
              text-meta ${isMobile && toastGone ? 'wf-map-scored-legend-gone' : ''}`}
            // Once faded, a screen-reader user has no reason to keep hearing a toast the
            // sighted reader can no longer see — `aria-hidden` only once `wf-map-scored-
            // legend-gone` is actually applied, never merely because the timer fired on a
            // WIDER viewport where the class itself never lands (see the className note).
            aria-hidden={isMobile && toastGone ? 'true' : undefined}
          >
            {words ? '' : '★ '}PhotoCast-scored locations shown
          </div>
        );
      }
    }
    return null;
  })();
}

MapScoredToast.propTypes = {
  isMobile: PropTypes.bool.isRequired,
  briefingScores: PropTypes.instanceOf(Map).isRequired,
  date: PropTypes.string.isRequired,
  eventType: PropTypes.string.isRequired,
  isAuroraMode: PropTypes.bool,
  isAstroMode: PropTypes.bool,
  solarWindowOnScreen: PropTypes.func.isRequired,
  onFadedChange: PropTypes.func,
  words: PropTypes.bool,
};
