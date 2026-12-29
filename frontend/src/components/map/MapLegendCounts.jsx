import PropTypes from 'prop-types';
import { isHighWaterRow } from '../../utils/mapEvents.js';

/** Rated Poor and ruled-out Poor together: what the cool ground with no names on it is. */
function HiddenPoor({ count = 0 }) {
  if (!(count > 0)) return null;
  return <span data-testid="wf-map-counts-hidden-poor">{` · ${count} Poor hidden by filter`}</span>;
}

HiddenPoor.propTypes = { count: PropTypes.number };

/**
 * The map's counts ("N of M shown"), the legend popover's footer (Fell F5f, design D7: the counts footer moved here
 * from the map's bottom-centre). While the popover is closed the same element stays in the page as a visually hidden
 * line, so the count is always in the accessibility tree (as the phone's clipped footer always was) and there is only
 * ever ONE element carrying the test id.
 *
 * @param {object} props
 * @param {boolean} [props.srOnly] visually hidden (the popover is closed, or the phone, which has no popover)
 * @param {?object} props.activeMapEvent the EV row on screen
 * @param {number} props.bigSeasCount how many big-seas chips the High-water row draws
 * @param {number} props.filterActiveCount how many filters are active
 * @param {object} props.counts {@code noPicks}, {@code scopedOwnCount}, {@code scopeOwnCount},
 *   {@code scopedRatedCount}, {@code hiddenPoorCount} (places reading Poor that the rating floor hides)
 * @param {?string} props.secondLine the optional second line
 * @returns {JSX.Element} the counts
 */
export default function MapLegendCounts({
  srOnly = false, activeMapEvent = null, bigSeasCount = 0, filterActiveCount = 0, counts, secondLine = null,
}) {
  const {
    noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount, hiddenPoorCount,
  } = counts;
  return (
    <div
      data-testid="wf-map-counts-footer"
      className={srOnly ? 'wf-legend-counts sr-only' : 'wf-legend-counts'}
    >
      {isHighWaterRow(activeMapEvent) ? (
        // The daylight High-water row rates nothing, so "0 of N shown" would read as a failure and the
        // rated clause has nothing to count: say what IS drawn, and why no score.
        <span data-testid="wf-map-counts-hw">
          <b>{bigSeasCount}</b>
          {` big-seas ${bigSeasCount === 1 ? 'structure' : 'structures'} · high water has no light score`}
          {filterActiveCount > 0 && (
            <span data-testid="wf-map-counts-filtered" className="wf-map-counts-flag"> filtered</span>
          )}
        </span>
      ) : noPicks ? null : (
        <span>
          <b>{scopedOwnCount}</b> of {scopeOwnCount} shown
          {/* ⚠️ Only when it DIFFERS, which is this codebase's own rule for a second number: with nothing trimmed,
              "138 of 138" is a count dressed as a comparison. It earns its place exactly where something drawn has no
              rating: pure wildlife (no sky rating by design) and, for an admin, the unrated locations
              the debug toggle reveals. */}
          {scopedRatedCount < scopedOwnCount && (
            <span data-testid="wf-map-counts-rated">
              {` · ${scopedRatedCount} rated`}
            </span>
          )}
          <HiddenPoor count={hiddenPoorCount} />
          {filterActiveCount > 0 && (
            <span data-testid="wf-map-counts-filtered" className="wf-map-counts-flag"> filtered</span>
          )}
        </span>
      )}
      {secondLine && (
        <span data-testid="wf-map-counts-second" className="wf-map-counts-second">{secondLine}</span>
      )}
    </div>
  );
}

MapLegendCounts.propTypes = {
  srOnly: PropTypes.bool,
  activeMapEvent: PropTypes.object,
  bigSeasCount: PropTypes.number,
  filterActiveCount: PropTypes.number,
  counts: PropTypes.shape({
    noPicks: PropTypes.bool,
    scopedOwnCount: PropTypes.number,
    scopeOwnCount: PropTypes.number,
    scopedRatedCount: PropTypes.number,
    hiddenPoorCount: PropTypes.number,
  }).isRequired,
  secondLine: PropTypes.string,
};
