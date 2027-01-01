import PropTypes from 'prop-types';

/**
 * The map's two centre-body empty-state pills ("No forecast to show." and "No places to draw on the map
 * yet"), never both at once. Moved verbatim out of {@code MapView} (code-quality-plan.md §4.1, Phase 2f-1).
 *
 * @param {object} props
 * @param {boolean} props.noForecastLineShown the window has no forecast line to show
 * @param {boolean} props.hideDayCard a day-mode card is up
 * @param {boolean} props.hidesOnlyForecast only wildlife hides remain (low, wrapped pill)
 * @param {boolean} props.heatOffered whether a field is offered
 * @param {number} props.placesCount how many locations are visible
 * @returns {JSX.Element} the pills (possibly none)
 */
export default function MapEmptyPills({
  noForecastLineShown, hideDayCard, hidesOnlyForecast, heatOffered, placesCount,
}) {
  return (
    <>
      {/* The tab's empty state, CENTRE-BODY (owner call) — see `noForecastLineShown` for
          why the pill alone stopped being enough, and `.wf-map-empty` for why it sits on
          this rung of the z-ladder and cannot swallow a map gesture. It began in the
          top-right key slot beside "This event is not scored yet"; on a map that is
          genuinely blank the corner is not where the eye goes, which is the whole reason
          this surface has to speak at all. */}
      {/* Not while a day-mode card is up (`hideDayCard`): the reader has the comfort forecast in
          front of them, the sentence is for the UNSELECTED state, and the card paints over a
          centred or low pill and leaves its two ends sticking out from behind it. It returns
          when the selection closes. No live region is involved either way — the pill is a plain
          div, and the one status region on this tab is `map-status` (`statusLine`), which this
          never touches — and it is a `MapLabels` obstacle only while it is in the DOM. */}
      {noForecastLineShown && !hideDayCard && (
        <div className={hidesOnlyForecast ? 'wf-map-empty wf-map-empty-low' : 'wf-map-empty'}>
          <div
            data-testid="wf-map-no-forecast"
            data-map-obstacle="box"
            className={hidesOnlyForecast ? 'wf-map-key wf-map-key-wrap' : 'wf-map-key'}
          >
            {hidesOnlyForecast
              ? 'No sunrise or sunset forecast to show. Wildlife hides still carry a comfort forecast.'
              : 'No forecast to show.'}
          </div>
        </div>
      )}

      {/* The zero-joinable state: locations exist but none joins a region, so no field is
          offered (`heatOffered` false) and — with the medallions gone — nothing would draw. The
          same centre pill as above, never stacked on it. */}
      {!heatOffered && placesCount > 0 && !noForecastLineShown && !hideDayCard && (
        <div className="wf-map-empty">
          <div data-testid="wf-map-no-places" data-map-obstacle="box" className="wf-map-key">
            No places to draw on the map yet
          </div>
        </div>
      )}
    </>
  );
}

MapEmptyPills.propTypes = {
  noForecastLineShown: PropTypes.bool,
  hideDayCard: PropTypes.bool,
  hidesOnlyForecast: PropTypes.bool,
  heatOffered: PropTypes.bool,
  placesCount: PropTypes.number,
};
