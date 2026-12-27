import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import PropTypes from 'prop-types';
import { useMap } from 'react-leaflet';
import L from 'leaflet';

/**
 * "⌂" — a Leaflet control, because it is a map action.
 *
 * <p>Bottom-right (map-tab-v2-plan.md §3 P7's chrome enumeration: "zoom + ⌂ bottom-right"),
 * directly above the zoom box in that same corner stack, in its OWN control container rather than
 * as a third button in the zoom bar: this is not a zoom step, and putting it in that bar would make
 * it read as one. Leaflet's corner container handles the stacking and the gap, so nothing here
 * hardcodes an offset. There is no position to parameterise here.
 *
 * <h2>Reconciled with map-tab-v2-plan.md §3 P11's own line: "resets scope to My area and refits"</h2>
 *
 * <p>Before P11 this button flew to the home COORDINATE at a zoom derived from the reader's
 * Close-to-home radius (`homeRadiusMiles`) — a narrower, single-purpose gesture from before the
 * Filters popover's "My area / Everywhere" scope segment (P7) existed at all. The design
 * bundle's own `zhome` never centred on a point: it reset {@code S.area} and refit to the scoped
 * spot set's bounds, and P11 states the same for this control in as many words. The two are not
 * additive — refitting to a fixed-radius disc around the coordinate AND to the (generally larger,
 * differently-shaped) planning-area bounds in one click would leave the SECOND fit as the only one
 * the reader ever sees, making the radius-framing dead weight — so the old behaviour is retired
 * rather than layered under the new one. What survives is the button's OTHER identity, which this
 * phase treats as the more general form of "take me home": resetting to My area already centres
 * near home, because My area is itself drive-time-scoped from it. The old {@code zoomForHomeRadius}
 * maths (and the {@code homeRadiusMiles} prop that fed it) are retired with it — nothing else in
 * this component read either.
 *
 * <p><b>Only when a home coordinate exists.</b> With no postcode, {@code heatArea} already reads
 * the same box either way (`FiltersPopover`'s own scope row is withheld entirely for the identical
 * reason: "a control whose every press does nothing is banned outright"), so a reset would be a
 * genuine no-op — the pre-P11 "open Settings on the postcode field" fallback stays exactly as it
 * was, because THAT still does something.
 *
 * <p>The refit goes through the SAME `onResetScope` path `FiltersPopover`'s own "My area" segment
 * button uses (`useMapScope`'s `resetToMyArea`), so the two controls can never disagree about what
 * resetting scope means, and both inherit {@code animate: false} from the identical reasoning: a
 * heavy field repaint in the same frame as an animated `fitBounds` strands Leaflet at the old view
 * (`HeatBoundsController`'s own class doc; map-tab-v2-plan.md §3 P7's recorded Leaflet-strand trap).
 *
 * <p>Home coordinates are NOT geocoded here. The postcode was resolved once, on the server, when
 * the user saved it — `GET /api/user/settings` returns the stored lat/lon.
 *
 * <p>With no postcode saved AND no origin in force, the button stays visible and disabled rather
 * than disappearing: a control that is absent explains nothing, and this one's whole job when unset
 * is to say where the missing setting lives. Clicking it opens Settings on the postcode field.
 *
 * <p><b>"No postcode" is {@code null}, and only {@code null}.</b> {@code undefined} means the home
 * is not known — `App`'s one read of the settings has not answered yet, or it failed and the
 * settings dialog has not answered since (`useReaderSettings`) — and that is no evidence the reader
 * has not saved one, so with no origin in force the control makes no claim at all: it renders
 * nothing, and `index.css` keeps its empty container's box without painting it, until an answer
 * arrives. The prompt used to show to a reader who reached the Map tab before the read answered,
 * and after a read that failed, until the settings dialog was next closed or the page reloaded.
 * Nothing on the way down may default the prop to {@code null} — `WindowFirstMapPane` and
 * `MapView` both take it bare for that reason. Under an
 * origin the control is actionable either way (below), so an unknown home changes nothing there.
 *
 * <p><b>O-D5 (D1, plan-to-map-doors-plan.md §3/§6):</b> unlike the HOME marker and the reach rings,
 * this control deliberately keeps reading the RAW {@code homeCoords} prop, never the origin-gated
 * {@code homeGeo} `MapView` derives for the drawn geography — but it also takes `origin` directly,
 * because {@code onResetScope} (`resetToMyArea`) needs no home coordinate at ALL: it refits to
 * whichever area is currently framed, and `heat.areaBounds` is already ORIGIN-scoped whenever an
 * origin is set (never home-framed while away). So the button is {@code actionable} — enabled,
 * labelled "Reset to My area", `onClick` calling {@code onResetScope} — whenever EITHER a home
 * coordinate exists OR an origin is in force, regardless of which. ⚠️ The first cut of this gate
 * read `homeCoords` alone even here, so a reader planning from a base who had NEVER saved a home
 * postcode saw the disabled "Set your home postcode in Settings" prompt and a click opened Settings
 * — for a control whose actual action (refit to the origin's own region) needed no postcode at all.
 * That is precisely the failure the plan's own task 2 names ("do not surface a 'set your postcode'
 * prompt from it while away") — caught by adversarial review before this phase's commit, fixed here
 * rather than left as a known gap.
 *
 * @param {Object}    props
 * @param {?Object}   [props.homeCoords]  `{ lat, lon }`, null when no postcode is saved, or
 *        `undefined` while that is not known (see above) — the RAW value, not gated on origin (see
 *        O-D5 above). Deliberately no default.
 * @param {?Object}   props.origin `{id, name, baseName}` of the origin in force, or null at home —
 *        makes the control actionable while away even with no home coordinate (see O-D5 above)
 * @param {?Function} props.onResetScope resets scope to My area and refits (animate:false) — called
 *        whenever the control is {@code actionable} (a home coordinate exists, OR an origin is in
 *        force — never only the former, since D1)
 * @param {?Function} props.onOpenSettings opens the settings dialog focused on the postcode field
 */
export default function CentreOnHomeControl({
  homeCoords, origin = null, onResetScope = null, onOpenSettings = null,
}) {
  const map = useMap();
  // The container is made once, in a state initialiser rather than in the effect, so it exists on
  // the first render and the portal has somewhere to go without a second render pass. Leaflet's
  // `Control.addTo` adds `leaflet-control` itself, which is what earns the corner spacing.
  const [container] = useState(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.className = 'leaflet-bar map-home-control';
    return el;
  });

  useEffect(() => {
    // Guarded rather than assumed: the JSDOM test harness stubs `leaflet` down to the two icon
    // factories. Unattached, the portal's contents simply never reach the page.
    if (!container || !map?.addControl || !L?.Control || !L?.DomEvent) return undefined;
    // Leaflet listens natively on the map container, so a React `stopPropagation` would fire too
    // late — a click would recentre AND start a map drag.
    L.DomEvent.disableClickPropagation(container);
    L.DomEvent.disableScrollPropagation(container);
    const control = new L.Control({ position: 'bottomright' });
    control.onAdd = () => container;
    control.addTo(map);
    return () => control.remove();
  }, [container, map]);

  // Home not known and no origin to reset to: no claim either way (see the doc above). The portal
  // renders nothing, and `index.css` keeps the `:empty` container's box without painting it, so the
  // zoom bar above it never moves and a press there reaches the map: collapsed, the bar dropped
  // 50px and rose again when the ⌂ came back, putting the ⌂ where "−" had just been. It stays
  // attached rather than being taken off and re-added for the same reason: Leaflet puts a re-added
  // bottom-corner control ABOVE the zoom bar, not below it.
  const unknown = homeCoords === undefined && !origin;
  if (!container || unknown) return null;

  const hasHome = homeCoords?.lat != null && homeCoords?.lon != null;
  // O-D5 (D1): actionable while EITHER a home coordinate exists OR an origin is in force — never
  // `hasHome` alone, which would show "Set your home postcode in Settings" (and open Settings on
  // click) to a reader who is away and has simply never saved a postcode, for a reset action that
  // needs no postcode at all. See this component's own doc block for the finding.
  const actionable = hasHome || Boolean(origin);
  return createPortal(
    <button
      type="button"
      data-testid="centre-on-home"
      // ⚠️ State-truthful, mirroring `title` exactly — the same accname-drift bug class this phase
      // fixed on `MastheadToday`'s own origin control (adversarial review finding, live browser
      // pass): the name must describe what a click NOW does (reset scope to My area and refit, or
      // open Settings), not what the pre-P11 `flyTo` used to do. A stale "Centre on home" here would
      // have been pinned by a green test forever, exactly like the masthead's own near-miss.
      aria-label={actionable ? 'Reset to My area' : 'Set your home postcode in Settings'}
      title={actionable ? 'Reset to My area' : 'Set your home postcode in Settings'}
      onClick={() => {
        if (!actionable) {
          onOpenSettings?.();
          return;
        }
        onResetScope?.();
      }}
      data-disabled={actionable ? undefined : 'true'}
    >
      <span aria-hidden="true">⌂</span>
    </button>,
    container,
  );
}

CentreOnHomeControl.propTypes = {
  homeCoords: PropTypes.shape({ lat: PropTypes.number, lon: PropTypes.number }),
  origin: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    name: PropTypes.string,
    baseName: PropTypes.string,
  }),
  onResetScope: PropTypes.func,
  onOpenSettings: PropTypes.func,
};
