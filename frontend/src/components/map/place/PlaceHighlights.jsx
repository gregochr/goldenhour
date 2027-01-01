import { useId } from 'react';
import PropTypes from 'prop-types';
import SeasonIcon from '../../shared/SeasonIcon.jsx';
import { useSeasons } from '../../../context/SeasonsContext.jsx';
import { ukDateStr } from '../../../utils/mapDates.js';
import { seasonsOn } from '../../../utils/seasons.js';
import ProUpsellDoor, {
  HIGHLIGHTS_UPSELL_BODY, HIGHLIGHTS_UPSELL_HEADING, HIGHLIGHTS_UPSELL_LABEL,
} from '../../shared/ProUpsell.jsx';

/** One season on at the place: its name, its dates in words and the admin's note about the place. */
function Highlight({ season, note }) {
  return (
    <li className="wf-place-highlight" data-testid="map-callout-highlight">
      <SeasonIcon icon={season.icon} className="wf-season-ic" />
      <div className="wf-place-park-words">
        <p className="wf-place-park-name">{season.label}</p>
        <p className="wf-place-park-note">{season.when}</p>
        {season.reported && <p className="wf-place-park-note">{season.reported}</p>}
        {note && <p className="wf-place-park-note">{note}</p>}
      </div>
    </li>
  );
}

Highlight.propTypes = {
  season: PropTypes.shape({
    label: PropTypes.string.isRequired, icon: PropTypes.string, when: PropTypes.string, reported: PropTypes.string,
  }).isRequired,
  note: PropTypes.string,
};

/** What a Lite reader gets where the place has highlights: one door under the same rule, never a blur. */
function HighlightsDoor() {
  return (
    <div className="wf-place-park" data-testid="map-callout-highlights-door">
      <ProUpsellDoor
        label={HIGHLIGHTS_UPSELL_LABEL}
        heading={HIGHLIGHTS_UPSELL_HEADING}
        body={HIGHLIGHTS_UPSELL_BODY}
        testIdPrefix="wf-highlights-upsell"
      />
    </div>
  );
}

/** The block itself: the seasons on at the date, then what the place is known for; nothing when neither. */
function HighlightsBlock({ location, date = null, now = undefined }) {
  const headingId = useId();
  const { seasons } = useSeasons();
  const notes = new Map((location.seasons ?? []).map((tick) => [tick.code, tick.note]));
  const on = seasonsOn(seasons, notes.keys(), date ?? ukDateStr(now));
  const knownFor = location.knownFor?.trim();
  if (on.length === 0 && !knownFor) return null;
  return (
    <section className="wf-place-park" aria-labelledby={headingId} data-testid="map-callout-highlights">
      <h3 id={headingId} className="wf-place-park-head">Highlights</h3>
      {on.length > 0 && (
        <ul className="wf-place-park-list">
          {on.map((season) => <Highlight key={season.code} season={season} note={notes.get(season.code)} />)}
        </ul>
      )}
      {knownFor && (
        <p className="wf-place-known" data-testid="map-callout-known-for">{`Known for: ${knownFor}`}</p>
      )}
    </section>
  );
}

HighlightsBlock.propTypes = {
  location: PropTypes.shape({
    seasons: PropTypes.arrayOf(PropTypes.shape({ code: PropTypes.string.isRequired, note: PropTypes.string })),
    knownFor: PropTypes.string,
  }).isRequired,
  date: PropTypes.string,
  now: PropTypes.instanceOf(Date),
};

/**
 * "Highlights" on the place card (place-highlights-plan.md S3), Pro and Admin: the seasons the place has that are on
 * at the window's date, then what it is known for, all plain served text. The server withholds both from anyone else
 * and marks the place {@code highlightsLocked}, which draws the Pro door instead; the client never reads the role
 * here. Nothing on a past window (no trip left to make) or an aurora night, and no block when there is nothing to say.
 * A day card with no window uses today.
 *
 * @param {object} props
 * @param {{seasons: ?Array<{code: string, note: ?string}>, knownFor: ?string, highlightsLocked: ?boolean}}
 *   props.location the place
 * @param {?{past: ?boolean, kind: ?string, date: ?string}} [props.event] the active window
 * @param {Date} [props.now] the clock the card reads
 */
export default function PlaceHighlights({ location, event = null, now = undefined }) {
  if (event?.past || event?.kind === 'aur') return null;
  if (location.highlightsLocked) return <HighlightsDoor />;
  return <HighlightsBlock location={location} date={event?.date} now={now} />;
}

PlaceHighlights.propTypes = {
  location: PropTypes.shape({
    seasons: PropTypes.arrayOf(PropTypes.shape({ code: PropTypes.string.isRequired, note: PropTypes.string })),
    knownFor: PropTypes.string,
    highlightsLocked: PropTypes.bool,
  }).isRequired,
  event: PropTypes.shape({ past: PropTypes.bool, kind: PropTypes.string, date: PropTypes.string }),
  now: PropTypes.instanceOf(Date),
};
