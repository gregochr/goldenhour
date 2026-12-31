import { useId } from 'react';
import PropTypes from 'prop-types';
import SeasonIcon from '../../shared/SeasonIcon.jsx';
import { useSeasons } from '../../../context/SeasonsContext.jsx';
import { ukDateStr } from '../../../utils/mapDates.js';
import { seasonsOn } from '../../../utils/seasons.js';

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

/**
 * "Highlights" on the place card (place-highlights-plan.md S3), for every signed-in role: the seasons the place has
 * that are on at the window's date, then what it is known for, all plain served text. Nothing on a past window (no trip
 * left to make) or an aurora night, and no block when there is nothing to say. A day card with no window uses today.
 *
 * @param {object} props
 * @param {{seasons: ?Array<{code: string, note: ?string}>, knownFor: ?string}} props.location the place
 * @param {?{past: ?boolean, kind: ?string, date: ?string}} [props.event] the active window
 * @param {Date} [props.now] the clock the card reads
 */
export default function PlaceHighlights({ location, event = null, now = undefined }) {
  const headingId = useId();
  const { seasons } = useSeasons();
  if (event?.past || event?.kind === 'aur') return null;
  const notes = new Map((location.seasons ?? []).map((tick) => [tick.code, tick.note]));
  const on = seasonsOn(seasons, notes.keys(), event?.date ?? ukDateStr(now));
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

PlaceHighlights.propTypes = {
  location: PropTypes.shape({
    seasons: PropTypes.arrayOf(PropTypes.shape({ code: PropTypes.string.isRequired, note: PropTypes.string })),
    knownFor: PropTypes.string,
  }).isRequired,
  event: PropTypes.shape({ past: PropTypes.bool, kind: PropTypes.string, date: PropTypes.string }),
  now: PropTypes.instanceOf(Date),
};
