import PropTypes from 'prop-types';
import { appNow } from '../../utils/rewind.js';
import { bigSeasCopy, bigSeasFor } from '../../utils/bigSeas.js';
import BigSeasLine from './BigSeasLine.jsx';
import MapTideDetail from './MapTideDetail.jsx';
import MapTopicChips from './MapTopicChips.jsx';

/** The served light windows' words ("blue" and "golden" are the only labels `lightWindows` prints). */
const LIGHT_NAME = Object.freeze({ blue: 'Blue hour', golden: 'Golden hour' });

/**
 * What the map view's pull-down holds for the window on screen (Fell F5e, `docs/engineering/screen-spec.md` §6.4): its
 * blue and golden hour (the served score row, never a client calculation), "Also this window" (the hot-topic chips and
 * the big-seas line, with its High-water times) and, on the phone only, the origin the drive times are measured from.
 * It is one block with two homes: the top of the desktop window menu (outside its listbox) and the phone stepper's
 * pull-down popover. It owns no state and no layout rule beyond its own rows.
 *
 * @param {object} props
 * @param {?{place: ?string, atBest: boolean, windows: Array<{label: string, range: string}>}} props.light the
 *   window's served light, or null (a night)
 * @param {object} props.topics the {@code MapTopicChips} props
 * @param {object} props.bigSeas the {@code BigSeasLine} props, with the High-water ticks and their press
 * @param {?object} props.tideDetail the grid's tide-at-the-light line for this window (Pro and Admin; null for Lite)
 * @param {?import('react').ReactNode} props.origin the phone's origin buttons, or null
 * @param {?Function} props.onOriginPress called after a press inside the origin row (the pull-down closes)
 * @returns {JSX.Element|null} the block, or null when nothing is worth showing
 */
export default function MapPulldownBlock({
  light, topics, bigSeas, tideDetail = null, origin = null, onOriginPress = undefined,
}) {
  const windows = Array.isArray(light?.windows) ? light.windows : [];
  const seasShown = seasLineShown(bigSeas);
  const alsoShown = topics.chips.length > 0 || seasShown || tideDetail != null;
  if (windows.length === 0 && !alsoShown && !origin) return null;
  const { hwTicks, onSelectHw, ...lineProps } = bigSeas;
  return (
    <div className="wf-pulldown" data-testid="wf-pulldown">
      {windows.length > 0 && <LightFacts light={light} windows={windows} />}
      {alsoShown && (
        <section className="wf-pd-also" data-testid="wf-pulldown-also" aria-labelledby="wf-pd-also-h">
          <h3 id="wf-pd-also-h" className="wf-pd-k">Also this window</h3>
          <MapTopicChips {...topics} />
          {tideDetail && <MapTideDetail detail={tideDetail} />}
          <BigSeasLine {...lineProps} hwTicks={hwTicks} onSelectHw={onSelectHw} />
        </section>
      )}
      {origin && (
        // A press on either origin button ends the pull-down (Find opens, or the origin goes home); the buttons
        // keep their own behaviour, this only hears the press bubbling up.
        <div role="presentation" className="wf-pd-origin" data-testid="wf-pulldown-origin" onClick={onOriginPress}>
          {origin}
        </div>
      )}
    </div>
  );
}

/** The served blue and golden hour, with the `At <place>` line when the light is not at the best place. */
function LightFacts({ light, windows }) {
  return (
    <div className="wf-pd-light tabular-nums" data-testid="wf-pulldown-light">
      {light.place && light.atBest === false && (
        <p className="wf-pd-place" data-testid="wf-pulldown-light-place">{`At ${light.place}`}</p>
      )}
      <ul className="wf-pd-light-list">
        {windows.map((w) => (
          <li
            key={w.label}
            data-testid={`wf-pulldown-light-${w.label}`}
            className={w.label === 'golden' ? 'wf-pd-golden' : undefined}
          >
            <span className="wf-pd-light-name">{LIGHT_NAME[w.label] ?? w.label}</span>
            {' '}
            <span>{w.range}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

LightFacts.propTypes = {
  light: PropTypes.shape({ place: PropTypes.string, atBest: PropTypes.bool }).isRequired,
  windows: PropTypes.arrayOf(PropTypes.shape({ label: PropTypes.string, range: PropTypes.string })).isRequired,
};

MapPulldownBlock.propTypes = {
  light: PropTypes.shape({
    place: PropTypes.string,
    atBest: PropTypes.bool,
    windows: PropTypes.arrayOf(PropTypes.shape({ label: PropTypes.string, range: PropTypes.string })),
  }),
  topics: PropTypes.shape({ chips: PropTypes.array.isRequired }).isRequired,
  bigSeas: PropTypes.shape({
    bigSeas: PropTypes.arrayOf(PropTypes.object),
    evRow: PropTypes.object,
    events: PropTypes.arrayOf(PropTypes.object),
    onSelectEv: PropTypes.func,
    hwTicks: PropTypes.array,
    onSelectHw: PropTypes.func,
  }).isRequired,
  tideDetail: PropTypes.shape({}),
  origin: PropTypes.node,
  onOriginPress: PropTypes.func,
};

/** Whether the big-seas line has words for this window (the same two calls {@code BigSeasLine} draws from). */
function seasLineShown({ bigSeas, evRow, events }) {
  return bigSeasCopy(bigSeasFor(bigSeas, evRow, events, appNow())) != null;
}

/**
 * Whether a pull-down block would show anything, so a host can withhold its door (the phone's toggle) when it is empty.
 *
 * @param {{light: ?object, topics: object, bigSeas: object, tideDetail: ?object, origin: ?import('react').ReactNode}} parts the block's inputs
 * @returns {boolean} true when the block has a row
 */
export function pulldownHasContent({
  light, topics, bigSeas, origin, tideDetail = null,
}) {
  const windows = Array.isArray(light?.windows) ? light.windows : [];
  return windows.length > 0 || topics.chips.length > 0 || seasLineShown(bigSeas) || tideDetail != null || Boolean(origin);
}
