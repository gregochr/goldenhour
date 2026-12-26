import { useCallback, useEffect, useRef, useState } from 'react';
import { reverseLookupPostcode } from '../api/settingsApi.js';

/** The reader refused the browser's location prompt (GeolocationPositionError.PERMISSION_DENIED). */
export const LOCATION_DENIED = 'Location access is off. Enter your postcode instead.';
/** The device was located but the server found no UK postcode there (the reverse endpoint's 400). */
export const LOCATION_NOT_UK = "We couldn't find a UK postcode for your location.";
/** Everything else: position unavailable, a timeout, an unreachable lookup, a throwing browser. */
export const LOCATION_FAILED = "Couldn't get your location. Enter your postcode instead.";

/** `getCurrentPosition`'s options: a coarse, cached fix is plenty for a postcode. */
const POSITION_OPTIONS = { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 };

/** How long to wait for a browser that answers neither callback: past the request's 10 s timeout. */
const GIVE_UP_MS = 15000;

/** Whether this browser can be asked for a position at all. The "Use my location" link hides when not. */
export function isGeolocationAvailable() {
  return typeof navigator !== 'undefined' && navigator.geolocation != null;
}

/**
 * "Use my location": asks the browser for a position, then the server for the postcode there
 * (`POST /api/user/settings/home/reverse`), and answers the same result shape as a typed lookup so
 * the caller can land it in the same confirmation row.
 *
 * <p>The error strings are chosen by the browser's NUMERIC {@code GeolocationPositionError} codes
 * (1 permission denied; 2 unavailable and 3 timeout both read as the generic sentence), because jsdom
 * has neither {@code navigator.geolocation} nor the error class and a test hands over {@code {code: N}};
 * and by the reverse endpoint's status (400 = no UK postcode there; a 502 or anything else = the
 * generic sentence). The reader's own coordinates are never logged or kept: they go from the browser
 * to the one request and no further.
 *
 * @returns {{available: boolean, locate: function(): Promise<?Object>, locating: boolean,
 *            error: ?string, clearError: function(): void, cancel: function(): void}} {@code locate}
 *            resolves to the lookup result, or to null after setting {@code error}. {@code cancel} ends a
 *            request still out: it resolves to null with no error, and nothing it later hears counts.
 *            With nothing out it does nothing. Unmounting cancels too
 */
export default function useGeolocationPostcode() {
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState(null);

  const clearError = useCallback(() => setError(null), []);
  // Ends the request that is out; a no-op once it has finished.
  const endRef = useRef(null);
  const cancel = useCallback(() => endRef.current?.(), []);
  // Leaving the screen: a position that arrives afterwards must not be sent to the server.
  useEffect(() => cancel, [cancel]);

  const locate = useCallback(() => new Promise((resolve) => {
    cancel();
    setError(null);
    setLocating(true);
    let done = false;
    // Some browsers never call either callback (Firefox, when the permission prompt is dismissed
    // rather than answered, and the browser's own timeout only starts once permission is granted),
    // which would leave "Locating…" up for ever. Give up a little after the request's own timeout.
    const giveUp = setTimeout(() => finish(null, LOCATION_FAILED), GIVE_UP_MS);
    const finish = (result, message) => {
      if (done) return;
      done = true;
      clearTimeout(giveUp);
      setLocating(false);
      setError(message);
      resolve(result);
    };
    endRef.current = () => finish(null, null);
    try {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          // Cancelled or given up: the coordinates go nowhere.
          if (done) return;
          try {
            const result = await reverseLookupPostcode(
              position.coords.latitude, position.coords.longitude);
            finish(result, null);
          } catch (err) {
            finish(null, err?.response?.status === 400 ? LOCATION_NOT_UK : LOCATION_FAILED);
          }
        },
        (failure) => finish(null, failure?.code === 1 ? LOCATION_DENIED : LOCATION_FAILED),
        POSITION_OPTIONS,
      );
    } catch {
      finish(null, LOCATION_FAILED);
    }
  }), [cancel]);

  return { available: isGeolocationAvailable(), locate, locating, error, clearError, cancel };
}
