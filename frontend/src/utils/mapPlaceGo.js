import { calloutFacts } from './mapCallout.js';
import { eventInstantOf, lookupForWindow } from './locationSheet.js';
import { formatDriveDuration } from './briefingDisplay.js';

/**
 * The place panel's one "go" action (Fell F5g, `docs/engineering/screen-spec.md` C4): "Leave by 06:13" with the drive
 * and the arrival under it, or "Directions" when there is no leave-by to give. Pure; no React.
 *
 * <p>Nothing here is derived afresh: the leave-by, its midnight day word, the arrival detail and the past suppression
 * are {@link calloutFacts}' own (the facts row's source, which reads {@code leaveBy.js}); this only words them as a
 * button and builds the link.
 */

/** The maps link every "go" button opens: a destination and nothing else (no origin, no postcode). */
const DIRECTIONS_BASE = 'https://www.google.com/maps/dir/?api=1&destination=';

/**
 * A maps URL that carries ONLY a pair of coordinates. The reader's maps app supplies the start (their own position),
 * so neither the home postcode nor the planning origin can leave the app through this link.
 *
 * @param {number} lat the destination's latitude
 * @param {number} lon the destination's longitude
 * @returns {string} the URL
 */
export function directionsUrl(lat, lon) {
  return `${DIRECTIONS_BASE}${lat},${lon}`;
}

/**
 * The coordinates "go" navigates to: the place's drive point when its drive minutes are measured to one (so the link
 * agrees with the minutes beside it), else the place's own.
 *
 * @param {object} location the place ({@code lat}, {@code lon}, optional {@code drivePointLat}/{@code drivePointLon})
 * @param {?number} driveMinutes the measured drive, or null
 * @param {?string} driveTo the drive point's name when the minutes are measured to one
 * @returns {{lat: number, lon: number}} the destination
 */
export function goDestination(location, driveMinutes, driveTo) {
  const toPoint = Number.isFinite(driveMinutes) && driveTo
    && Number.isFinite(location.drivePointLat) && Number.isFinite(location.drivePointLon);
  return toPoint
    ? { lat: location.drivePointLat, lon: location.drivePointLon }
    : { lat: location.lat, lon: location.lon };
}

/**
 * What the "go" button says and where it goes.
 *
 * @param {object} args
 * @param {object} args.location the selected place
 * @param {?object} args.event the active EV row (a solar row gives the leave-by its event instant)
 * @param {?object} args.scoreIndex the score index the event instant is read from
 * @param {?number} args.driveMinutes the reader's measured drive (the active origin's), or null
 * @param {?string} args.driveTo the drive point's name when the minutes are measured to one
 * @param {?number} [args.distanceMiles] the served straight-line miles (home origin only); printed after the drive unless
 *        the minutes are to a drive point
 * @returns {{label: string, sub: ?string, href: string}} the button's label ("Leave by 06:13 (Sat)" or "Directions"),
 *          its sub-line ("1h 48min drive, arrive 08:01, 20 min before sunrise", or null) and its link
 */
export function placeGo({
  location, event, scoreIndex, driveMinutes, driveTo, distanceMiles = null,
}) {
  const solar = event?.kind === 'solar';
  const score = solar
    ? lookupForWindow(scoreIndex, location.id, location.name, event.date, event.eventType)
    : null;
  const facts = calloutFacts({
    driveMinutes,
    distanceMiles,
    driveTo,
    eventTimeIso: eventInstantOf(score, event?.eventType),
    past: Boolean(event?.past),
    eventType: solar ? event.eventType : null,
  });
  const leave = facts.find((fact) => fact.key === 'leave') ?? null;
  const driven = facts.some((fact) => fact.key === 'drive');
  // The facts' own rule: minutes to a drive point name it and print no miles; otherwise the served miles, when it has them.
  const miles = !driveTo && Number.isFinite(distanceMiles) ? ` · ${distanceMiles} mi` : '';
  const driveText = driven
    ? `${formatDriveDuration(driveMinutes)} drive${driveTo ? ` to ${driveTo}` : miles}`
    : null;
  const sub = [driveText, leave?.detail].filter(Boolean).join(', ') || null;
  const { lat, lon } = goDestination(location, driveMinutes, driveTo);
  return {
    label: leave ? `Leave by ${leave.value}` : 'Directions',
    sub,
    href: directionsUrl(lat, lon),
  };
}
