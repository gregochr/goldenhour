import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchForecastHistory } from '../api/forecastHistoryApi.js';
import { agreesWithCard } from '../utils/movedWords.js';

/**
 * Whether the held answer disagrees with the card, whether a read is wanted, and which card value it is read for: a
 * disagreement is re-read once per value the card shows.
 */
function readState(key, entry, cardStars, cardKnown) {
  const disagrees = Boolean(entry?.history) && cardKnown && !agreesWithCard(entry.history, cardStars);
  const reread = disagrees && entry.rereadFor !== String(cardStars);
  return {
    disagrees,
    need: key != null && (!entry || reread),
    marker: reread ? String(cardStars) : (entry?.rereadFor ?? null),
  };
}

/** What the card may draw: a failure says so; an answer the card cannot vouch for is not drawn. */
function statusOf(entry, cardKnown, disagrees) {
  if (!entry) return 'loading';
  if (entry.failed) return 'failed';
  return !cardKnown || disagrees ? 'hidden' : 'loaded';
}

/**
 * How the forecast for the window on screen has moved, one read per place and window while the card is on that place
 * (docs/engineering/forecast-moved-plan.md §4). Held across window steps; a new place starts afresh.
 *
 * <p>The pill's star comes from the map's own ratings, refreshed separately, so an answer whose last point disagrees with
 * it is read once more; if it still disagrees it is not drawn. While the card's own rating is not known yet nothing is
 * drawn and nothing is re-read.
 *
 * @param {object} args
 * @param {boolean} args.wanted the card may show history (Pro or Admin, a live or past sunrise or sunset of a sky place)
 * @param {?number} args.locationId
 * @param {?string} args.date
 * @param {?string} args.type 'SUNRISE' or 'SUNSET'
 * @param {?number} args.cardStars the rating the card prints, or null when it prints none
 * @param {boolean} args.cardKnown whether that answer has arrived
 * @returns {?{status: 'loading'|'loaded'|'failed'|'hidden', history: ?object, retry: () => void}} null when not wanted
 */
export default function useForecastHistory({
  wanted, locationId, date, type, cardStars, cardKnown,
}) {
  const [entries, setEntries] = useState(() => new Map());
  const inFlight = useRef(new Set());
  const key = wanted ? `${locationId}|${date}|${type}` : null;
  const [place, setPlace] = useState(locationId);
  if (place !== locationId) {
    setPlace(locationId);
    setEntries(new Map());
  }

  const entry = key ? entries.get(key) : undefined;
  const { disagrees, need, marker } = readState(key, entry, cardStars, cardKnown);

  // `entry` is a dependency so that a card value that changed again while a read was in flight is still read for once
  // the answer lands; `rereadFor` stops that becoming a loop.
  useEffect(() => {
    if (!need || inFlight.current.has(key)) return;
    inFlight.current.add(key);
    const hold = (next) => {
      inFlight.current.delete(key);
      setEntries((held) => new Map(held).set(key, { ...next, rereadFor: marker }));
    };
    fetchForecastHistory(locationId, date, type).then(
      // An answer without its points is no answer: the card says it could not load rather than drawing nothing silently.
      (history) => hold(Array.isArray(history?.points) ? { history, failed: false } : { history: null, failed: true }),
      () => hold({ history: null, failed: true }),
    );
  }, [need, key, marker, entry, locationId, date, type]);

  const retry = useCallback(() => {
    setEntries((held) => {
      const next = new Map(held);
      next.delete(key);
      return next;
    });
  }, [key]);

  if (!key) return null;
  const status = statusOf(entry, cardKnown, disagrees);
  return { status, history: status === 'loaded' ? entry.history : null, retry };
}
