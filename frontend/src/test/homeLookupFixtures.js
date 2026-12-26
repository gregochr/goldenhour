import { vi } from 'vitest';

/*
 * What the race suites of the two home-postcode forms share (PostcodeCaptureRaces,
 * UserSettingsModalHomeRaces). It imports nothing those files mock.
 */

export const MORPETH = {
  postcode: 'NE61 1AA', placeName: 'Morpeth, Northumberland', latitude: 55.17, longitude: -1.69,
};
export const DURHAM = {
  postcode: 'DH1 3SS', placeName: 'Durham, County Durham', latitude: 54.776, longitude: -1.575,
};
export const FIX = { coords: { latitude: 54.776, longitude: -1.575 } };

/** A request the test settles by hand. */
export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A browser whose every position request is kept, to be answered by hand. */
export function heldGeolocation() {
  const requests = [];
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition: vi.fn((ok, fail) => requests.push({ ok, fail })) },
  });
  return requests;
}
