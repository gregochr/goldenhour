import { useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { useMapsApp } from '../../hooks/useMapsApp.js';
import { focusAtTop } from '../../utils/focusAtTop.js';
import Chevron from '../shared/Chevron.jsx';
import { placeGo } from '../../utils/mapPlaceGo.js';
import ViewlineUpsellChip from './ViewlineUpsellChip.jsx';
import PlanButton from './PlanButton.jsx';

/**
 * The go action: a link to the Maps app or to an external maps page (a new tab), its label over its sub-line, ↗ at the
 * label's level.
 */
export function GoLink({ go, testId = 'map-callout-go' }) {
  return (
    <a
      className="wf-btn wf-btn--go wf-place-go"
      data-testid={testId}
      href={go.href}
      target={go.target}
      rel={go.rel}
      aria-label={go.name}
    >
      <span className="wf-place-go-text">
        <span className="wf-place-go-label" data-testid={`${testId}-label`}>{go.label}</span>
        {/* A real space: without it the two lines read as one word to a label-in-name check. */}
        {' '}
        <span className="wf-place-go-sub" data-testid={`${testId}-sub`}>{go.sub}</span>
      </span>
      <svg className="wf-place-go-icon" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
        <path d="M6 14 14 6M7 6h7v7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}

GoLink.propTypes = {
  go: PropTypes.shape({
    label: PropTypes.string.isRequired,
    sub: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    href: PropTypes.string.isRequired,
    target: PropTypes.string,
    rel: PropTypes.string,
  }).isRequired,
  testId: PropTypes.string,
};

/** Extends the scroller's observed area far upward, so a node above the view still counts as reached. */
const REACHED_MARGIN = '100000px 0px 0px 0px';

/**
 * Whether the reader has reached the node in the panel's scroller (it is in view, or already above it): null until the
 * observer first answers, and false where there is no {@code IntersectionObserver}.
 */
function useReached(node) {
  const supported = typeof IntersectionObserver === 'function';
  const [answer, setAnswer] = useState(null);
  useEffect(() => {
    if (!node || !supported) return undefined;
    const observer = new IntersectionObserver(
      (entries) => setAnswer({ node, reached: entries[entries.length - 1].isIntersecting }),
      { root: node.closest('.wf-place-scroll'), rootMargin: REACHED_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, supported]);
  if (!supported) return false;
  return answer && answer.node === node ? answer.reached : null;
}

/**
 * The panel's way down to the access note, directly above the go action. Hidden once the note's title has been reached,
 * except while it holds focus, so that scrolling cannot drop a keyboard reader.
 */
function SignpostButton({ words, title }) {
  const [focused, setFocused] = useState(false);
  const reached = useReached(title);
  if (!focused && reached !== false) return null;
  return (
    <button
      type="button"
      className="wf-btn wf-btn--quiet wf-place-signpost"
      data-testid="map-callout-signpost"
      aria-label={`${words}: open the access note`}
      onFocus={() => setFocused(true)}
      // A window blur (Alt-Tab) leaves the button the active element; unmounting it then would drop focus to the body.
      onBlur={(event) => { if (document.activeElement !== event.currentTarget) setFocused(false); }}
      onClick={() => focusAtTop(title)}
    >
      {words}
      <Chevron />
    </button>
  );
}

SignpostButton.propTypes = { words: PropTypes.string.isRequired, title: PropTypes.instanceOf(Element) };

/** Unmounts the button with its words, so one removed while focused cannot stay "focused" for the next place. */
function NoteSignpost({ words, title }) {
  return words ? <SignpostButton words={words} title={title} /> : null;
}

NoteSignpost.propTypes = { words: PropTypes.string, title: PropTypes.instanceOf(Element) };

/** "Zoom to it" on a past window. */
function ZoomAction({ onZoom }) {
  return (
    <button type="button" className="wf-btn wf-btn--secondary" data-testid="map-callout-zoom" onClick={onZoom}>
      Zoom to it
    </button>
  );
}

ZoomAction.propTypes = { onZoom: PropTypes.func.isRequired };

/** The Lite viewline offer above the panel's actions, when there is one to make. */
function ViewlineOffer({ offer }) {
  return offer?.show ? <ViewlineUpsellChip onDismiss={offer.onDismiss} mapPaneRef={offer.mapPaneRef} /> : null;
}

ViewlineOffer.propTypes = {
  offer: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }),
  }),
};

/**
 * The place card's one action, shared by the docked panel and the phone card (Fell F5g, `screen-spec.md` C4).
 *
 * <p>A LIVE window has the primary {@code go} action, "Leave by 06:13" with the arrival, drive and destination under it, or
 * "Directions" when there is no leave-by to give (no measured drive, a night, a Lite reader). It is a link carrying
 * only coordinates ({@link placeGo}): to the Maps app, or to a maps page in a new tab. A PAST window has no trip to make, so
 * "Zoom to it" stands in its place (and a live window has no "Zoom to it": the go action takes the map to the place).
 *
 * <p>On the panel the Lite viewline offer sits above the action ({@code viewlineUpsell}; the phone keeps it in its
 * corner), and so does an ADMIN's signpost to the access note ({@code signpost}; the phone's is in the sheet's toggle
 * row).
 *
 * @param {object} props
 * @param {object} props.location the selected place
 * @param {?object} props.event the active EV row
 * @param {?object} props.scoreIndex the score index the leave-by's event instant is read from
 * @param {?number} props.driveMinutes the reader's measured drive, or null
 * @param {?number} [props.distanceMiles] the served miles, home origin only
 * @param {?string} props.driveTo the drive point's name when the minutes are measured to one
 * @param {?number} [props.walkMinutes] the walk from the drive point, for the leave-by's allowance
 * @param {string} props.className the row's layout class
 * @param {?string} [props.testId] the row's test id
 * @param {function(): void} props.onZoom flies the map to the place (the past window's one action)
 * @param {?{show: boolean, onDismiss: function(): void, mapPaneRef: object}} [props.viewlineUpsell] the Lite offer
 * @param {?string} [props.signpost] the signpost's words, or null for none
 * @param {?HTMLElement} [props.noteTitle] the note's title, which the signpost goes to
 * @param {boolean} [props.travelDay] the window falls on a travel day: no Plan button
 */
export default function MapPlaceActions({
  location, event = null, scoreIndex = null, driveMinutes = null, distanceMiles = null, driveTo = null,
  walkMinutes, className,
  testId = undefined, onZoom, viewlineUpsell = null,
  signpost = null, noteTitle = null, travelDay,
}) {
  useMapsApp(); // redraws the link when the maps app changes
  const past = Boolean(event?.past);
  const go = past ? null : placeGo({
    location, event, scoreIndex, journey: { driveMinutes, walkMinutes }, driveTo, distanceMiles,
  });
  return (
    <div className={className} data-testid={testId}>
      <ViewlineOffer offer={viewlineUpsell} />
      {go && <NoteSignpost words={signpost} title={noteTitle} />}
      {go && (
        <PlanButton location={location} event={event} travelDay={travelDay}>
          <GoLink go={go} />
        </PlanButton>
      )}
      {past && <ZoomAction onZoom={onZoom} />}
    </div>
  );
}

MapPlaceActions.propTypes = {
  location: PropTypes.shape({
    id: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    name: PropTypes.string,
    lat: PropTypes.number.isRequired,
    lon: PropTypes.number.isRequired,
    drivePointLat: PropTypes.number,
    drivePointLon: PropTypes.number,
  }).isRequired,
  event: PropTypes.shape({ past: PropTypes.bool, kind: PropTypes.string }),
  scoreIndex: PropTypes.object,
  driveMinutes: PropTypes.number,
  distanceMiles: PropTypes.number,
  driveTo: PropTypes.string,
  walkMinutes: PropTypes.number,
  className: PropTypes.string.isRequired,
  testId: PropTypes.string,
  onZoom: PropTypes.func.isRequired,
  signpost: PropTypes.string,
  noteTitle: PropTypes.instanceOf(Element),
  travelDay: PropTypes.bool,
  viewlineUpsell: PropTypes.shape({
    show: PropTypes.bool,
    onDismiss: PropTypes.func,
    mapPaneRef: PropTypes.shape({ current: PropTypes.any }),
  }),
};
