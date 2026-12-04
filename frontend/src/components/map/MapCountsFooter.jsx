import PropTypes from 'prop-types';
import { isHighWaterRow } from '../../utils/mapEvents.js';

/**
 * The map's counts footer ("N of M shown"), bottom-centre. Moved verbatim out of {@code MapView}
 * (code-quality-plan.md §4.1, Phase 2f-1); {@code countsSecondLine} stays in {@code MapView} and arrives
 * as {@code secondLine}.
 *
 * @param {object} props
 * @param {boolean} props.heatOffered whether a field is offered (a catalogue exists)
 * @param {?number} props.footerLift px lift above the bottom edge, or null for the CSS default
 * @param {?object} props.activeMapEvent the EV row on screen
 * @param {number} props.bigSeasCount how many big-seas chips the High-water row draws
 * @param {number} props.filterActiveCount how many filters are active
 * @param {object} props.counts {@code noPicks}, {@code scopedOwnCount}, {@code scopeOwnCount},
 *   {@code scopedRatedCount}, {@code standFooterCount}
 * @param {?string} props.secondLine the optional second line
 * @returns {JSX.Element|null} the footer, or null without a catalogue
 */
export default function MapCountsFooter({
  heatOffered, footerLift, activeMapEvent, bigSeasCount, filterActiveCount, counts, secondLine,
}) {
  const { noPicks, scopedOwnCount, scopeOwnCount, scopedRatedCount, standFooterCount } = counts;
  if (!heatOffered) return null;
  /* Counts footer (README "§9 Count footer") — bottom-centre, the one thing on this
      chrome that reports on the CATALOGUE rather than controlling it. Withheld entirely
      without a catalogue at all (`heatOffered` false), so a fresh install with nothing
      scored yet shows no footer rather than "0 of 0 shown". The rated clause beside it
      is conditional — see its own note. */
  return (
    <div
      data-testid="wf-map-counts-footer"
      className="wf-map-counts-footer"
      style={footerLift != null ? { bottom: `${footerLift}px` } : undefined}
    >
      {isHighWaterRow(activeMapEvent) ? (
        // The daylight High-water row rates nothing, so "0 of N shown" would read as a failure and the
        // rated and stood-down clauses have nothing to count: say what IS drawn, and why no score.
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
        {/* ⚠️ Only when it DIFFERS, which is this codebase's own rule for a second
            number: with nothing trimmed, "138 of 138" is a count dressed as a comparison. In the default map every
            drawn location is rated by construction — the rating filter hides the
            unrated — so an unconditional figure would repeat the one beside it on
            almost every view. It earns its place exactly where something drawn has no
            rating: pure wildlife (no sky rating by design) and, for an admin, the
            unrated and stand-down locations the two debug toggles reveal. */}
        {scopedRatedCount < scopedOwnCount && (
          <span data-testid="wf-map-counts-rated">
            {` · ${scopedRatedCount} rated`}
          </span>
        )}
        {/* Big-seas plan F3: the weather stand-downs among the pool, omitted at 0. */}
        {standFooterCount > 0 && (
          <span data-testid="wf-map-counts-standdown" className="wf-map-counts-standdown">
            {` · ${standFooterCount} stood down`}
          </span>
        )}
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

MapCountsFooter.propTypes = {
  heatOffered: PropTypes.bool,
  footerLift: PropTypes.number,
  activeMapEvent: PropTypes.object,
  bigSeasCount: PropTypes.number,
  filterActiveCount: PropTypes.number,
  counts: PropTypes.shape({
    noPicks: PropTypes.bool,
    scopedOwnCount: PropTypes.number,
    scopeOwnCount: PropTypes.number,
    scopedRatedCount: PropTypes.number,
    standFooterCount: PropTypes.number,
  }).isRequired,
  secondLine: PropTypes.string,
};
