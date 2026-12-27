import PropTypes from 'prop-types';
import { DEFAULT_RADIUS_MILES } from '../../hooks/useLocalRadius.js';

/** The keys that move a range slider. Releasing any other key on it (Tab arriving on it, Shift) chose nothing. */
const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/**
 * The local radius slider, directly beneath the postcode it is measured from, and still Pro.
 * Nothing on the page reads it now: the map's ⌂ used to frame this radius, until map-tab-v2 P11
 * made the ⌂ a scope reset; Ask's nearHome still does. It carries its own greying now that the
 * section around it is open, per the role-gating pattern.
 */
export default function LocalRadiusControl({
  isPro, hasHome, radius, saving, failed, setRadius, onCommit, saveOnLeave,
}) {
  return (
    <div
      className={`mt-4${!isPro ? ' opacity-45 pointer-events-none' : ''}`}
      data-testid="settings-local-radius"
    >
      {/* The label names the slider and the hint describes it. Named by the whole label,
          the slider read "Local radiusHow far counts as close to home." (measured in
          Chromium), so the two are split by id.

          The label's own text needs a real space between them too. What reads that text
          rather than the slider's name — copy, `innerText`, and the accessibility tree a
          screen reader's reading mode walks — got the same glued words, because the gap a
          sighted reader sees used to be the hint's margin, and a margin is not text. A bare space would widen that gap by its own width, so the
          space sits in a fixed 0.5rem box that replaces the 0.5rem margin. Measured in
          Chromium, WebKit and Firefox with the web font loaded: every box identical at
          64 widths from 240 to 1440px, and each engine's `innerText` separated.
          ⚠️ `whitespace-pre` is load-bearing: without it the lone space collapses, and
          the text stays glued in all three. */}
      <label
        htmlFor="local-radius"
        className="block text-sm text-ink mb-1"
      >
        <span id="local-radius-label">Local radius</span>
        <span className="inline-block w-2 whitespace-pre" data-testid="settings-radius-label-gap">
          {' '}
        </span>
        <span id="local-radius-hint" className="text-ink-3 text-xs">
          How far counts as close to home.
        </span>
      </label>
      <div className="flex items-center gap-3">
        <input
          id="local-radius"
          aria-labelledby="local-radius-label"
          aria-describedby="local-radius-hint"
          type="range"
          min="10"
          max="50"
          step="2"
          value={radius ?? DEFAULT_RADIUS_MILES}
          // NOT disabled while saving: toggling disabled mid-interaction blurs the
          // slider and drops the keyboard focus a user is still arrow-keying with.
          disabled={!isPro || !hasHome}
          onChange={(e) => setRadius(Number(e.target.value))}
          // Commit on release, not on every drag frame: the slider spans 21 stops and
          // a PUT per stop would hammer the endpoint for one decision.
          onMouseUp={(e) => onCommit(Number(e.target.value))}
          onTouchEnd={(e) => onCommit(Number(e.target.value))}
          onBlur={(e) => onCommit(Number(e.target.value), saveOnLeave)}
          onKeyUp={(e) => { if (SLIDER_KEYS.has(e.key)) void onCommit(Number(e.target.value)); }}
          className="flex-1"
          data-testid="settings-radius-slider"
        />
        <span
          className="tabular-nums text-sm text-ink w-16 text-right max-[639px]:w-[5.5rem] max-[639px]:whitespace-nowrap"
          data-testid="settings-radius-value"
        >
          {radius ?? DEFAULT_RADIUS_MILES} miles
        </span>
        {/* Feedback WITHOUT disabling the slider: toggling `disabled` mid-interaction
            blurs the control and drops the focus of a user still arrow-keying it. */}
        <span
          className="tabular-nums text-xs text-ink-3 w-12"
          aria-live="polite"
          data-testid="settings-radius-status"
        >
          {saving ? 'Saving…' : ''}
        </span>
      </div>
      {!hasHome && (
        <p className="text-xs text-ink-3 mt-1">
          Set a home postcode first — the radius is measured from it.
        </p>
      )}
      {failed && (
        <p className="text-xs text-danger mt-1" data-testid="settings-radius-error">
          Could not save the radius. Try again.
        </p>
      )}
    </div>
  );
}

LocalRadiusControl.propTypes = {
  isPro: PropTypes.bool.isRequired,
  hasHome: PropTypes.bool.isRequired,
  radius: PropTypes.number,
  saving: PropTypes.bool.isRequired,
  failed: PropTypes.bool.isRequired,
  setRadius: PropTypes.func.isRequired,
  onCommit: PropTypes.func.isRequired,
  saveOnLeave: PropTypes.func.isRequired,
};
