import { calloutFacts } from './mapCallout.js';
import { eventInstantOf, lookupForWindow } from './locationSheet.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { deviceMapsApp, getMapsApp } from './mapsApp.js';

/**
 * The place panel's one "go" action (Fell F5g, `docs/engineering/screen-spec.md` C4): "Leave by 06:13" with the arrival,
 * the drive and where it goes under it, or "Directions" with the drive or the destination. Pure; no React.
 *
 * <p>Nothing here is derived afresh: the leave-by, its midnight day word, the arrival and the past suppression
 * are {@link calloutFacts}' own (the facts row's source, which reads {@code leaveBy.js}); this only words them as a
 * button and builds the link.
 */

/** The maps links a "go" button can open: a destination and nothing else (no origin, no postcode, no place name). */
const DIRECTIONS_URL = {
  apple: (at) => `https://maps.apple.com/?daddr=${at}&dirflg=d`,
  /** The Maps app itself, so that an Apple device does not load a web page that then asks about the app. */
  appleApp: (at) => `maps://?daddr=${at}&dirflg=d`,
  google: (at) => `https://www.google.com/maps/dir/?api=1&destination=${at}`,
};

/** Which of {@link DIRECTIONS_URL} the app in force and this device call for. */
function linkKind() {
  const app = getMapsApp();
  return app === 'apple' && deviceMapsApp(globalThis.navigator?.userAgent) === 'apple' ? 'appleApp' : app;
}

/**
 * A maps URL that carries ONLY a pair of coordinates, for the maps app in force ({@link getMapsApp}): a `maps://`
 * link for Apple Maps on an iPhone, iPad, iPod or Mac, else a web page. The reader's maps app supplies the start (their own position),
 * so neither the home postcode nor the planning origin can leave the app through this link.
 *
 * @param {number} lat the destination's latitude
 * @param {number} lon the destination's longitude
 * @returns {string} the URL
 */
export function directionsUrl(lat, lon) {
  return DIRECTIONS_URL[linkKind()](`${lat},${lon}`);
}

/**
 * {@link directionsUrl} with how a link to it is drawn and said, so that every directions link agrees. A web page opens
 * in a new tab. The app link has no {@code target}: it would leave a blank tab behind.
 *
 * @param {number} lat the destination's latitude
 * @param {number} lon the destination's longitude
 * @returns {{href: string, target: (string|undefined), rel: (string|undefined), opens: string}} the anchor's
 *          attributes, and the sentence that ends its accessible name
 */
export function directionsLink(lat, lon) {
  const href = directionsUrl(lat, lon);
  return href.startsWith('maps:')
    ? { href, opens: 'Opens the Maps app.' }
    : {
      href, target: '_blank', rel: 'noopener noreferrer', opens: 'Opens maps in a new tab.',
    };
}

/** The place's drive point, when it has one that can be navigated to and named; else null. */
function drivePointOf(location) {
  const { drivePointLat: lat, drivePointLon: lon, drivePointName: name } = location;
  return name && Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, name } : null;
}

/**
 * Where "go" navigates to and what that place is called: the drive point when the place has one, measured or not, else
 * the place's own. One answer, so the link and the words cannot disagree.
 *
 * @param {object} location the place ({@code name}, {@code lat}, {@code lon}, optional {@code drivePoint*})
 * @returns {{lat: number, lon: number, name: string}} the destination
 */
export function goDestination(location) {
  return drivePointOf(location) ?? { lat: location.lat, lon: location.lon, name: location.name };
}

/**
 * Whether the reader's drive minutes were measured to {@link goDestination}: to the drive point the place has, or to the
 * pin when it has none. Minutes that do not fit are shown nowhere, on the button or in the card's head.
 *
 * @param {object} location the place
 * @param {?string} driveTo the drive point's name when the minutes are measured to one
 * @returns {boolean}
 */
export function driveFits(location, driveTo) {
  return (driveTo || null) === (drivePointOf(location)?.name ?? null);
}

/**
 * "a 45 min walk", "an 11 min walk", "a 1h 15min walk": worded as the drive beside it is, and "an" before eight, eleven
 * and eighteen (the minutes under an hour, else the hours).
 */
function walkWords(minutes) {
  const spokenFirst = minutes < 60 ? minutes : Math.floor(minutes / 60);
  const an = [8, 11, 18].includes(spokenFirst);
  return `${an ? 'an' : 'a'} ${formatDriveDuration(minutes)} walk`;
}

/** The line under the label: the arrival first, so that a long name cannot cut it off. */
function subLine(leave, drive, destination) {
  if (!drive) return `To ${destination}`;
  if (!leave?.arrive) return drive;
  const walk = leave.walkMinutes == null ? '' : ` for ${walkWords(leave.walkMinutes)}`;
  return `Arrive ${leave.arrive}${walk}, ${drive}`;
}

/** How long before the event the arrival is, said only: "arriving 20 minutes before sunrise". */
function arrivalWords(leave) {
  return leave?.arrive ? `arriving ${leave.setupMinutes} minutes before ${leave.eventWord}` : null;
}

/**
 * What the "go" button says and where it goes.
 *
 * @param {object} args
 * @param {object} args.location the selected place
 * @param {?object} args.event the active EV row (a solar row gives the leave-by its event instant)
 * @param {?object} args.scoreIndex the score index the event instant is read from
 * @param {{driveMinutes: ?number, walkMinutes: ?number}} args.journey the reader's measured drive (the active
 *        origin's), or null, with the walk from the drive point it ends at ({@code leaveBy.js}); both are dropped
 *        when the minutes do not fit the destination
 * @param {?string} args.driveTo the drive point's name when the minutes are measured to one
 * @param {?number} [args.distanceMiles] the served straight-line miles (home origin only); said in the accessible name
 *        unless the minutes are to a drive point
 * @returns {{label: string, sub: string, name: string, href: string, target: (string|undefined),
 *          rel: (string|undefined), opens: string}} the button's label ("Leave by 06:13 (Sat)" or
 *          "Directions"), its sub-line ("Arrive 08:01, 1h 10min drive to X", "Arrive 07:26 for a 45 min walk, 1h 10min
 *          drive to X", "1h 10min drive to X" or "To X"), its
 *          accessible name and its link ({@link directionsLink})
 */
export function placeGo({
  location, event, scoreIndex, journey, driveTo, distanceMiles = null,
}) {
  const solar = event?.kind === 'solar';
  const score = solar
    ? lookupForWindow(scoreIndex, location.id, location.name, event.date, event.eventType)
    : null;
  // Minutes that were not measured to the destination are shown nowhere, and the walk goes with them.
  const measured = driveFits(location, driveTo) ? journey : null;
  const facts = calloutFacts({
    journey: measured,
    distanceMiles,
    driveTo,
    eventTimeIso: eventInstantOf(score, event?.eventType),
    past: Boolean(event?.past),
    eventType: solar ? event.eventType : null,
  });
  const leave = facts.find((fact) => fact.key === 'leave') ?? null;
  const driven = facts.some((fact) => fact.key === 'drive');
  const { lat, lon, name: destination } = goDestination(location);
  const drive = driven ? `${formatDriveDuration(journey.driveMinutes)} drive to ${destination}` : null;
  const label = leave ? `Leave by ${leave.value}` : 'Directions';
  // The facts' own rule: minutes to a drive point print no miles (those are measured to the pin).
  const miles = driven && !driveTo && Number.isFinite(distanceMiles) ? `${distanceMiles} mi` : null;
  const sub = subLine(leave, drive, destination);
  // The visible words come first, whole and in order (WCAG 2.5.3, label in name); what is only spoken follows.
  const said = [label, sub, miles, drive && arrivalWords(leave)].filter(Boolean).join(', ');
  const link = directionsLink(lat, lon);
  return {
    label, sub, name: `${said}. ${link.opens}`, ...link,
  };
}
