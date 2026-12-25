/**
 * The pure parts of Ask PhotoCast's place on the map: a pick's place name, the camera's choice and what the phone's
 * sheets cover, and the place panel's "Pick n of N".
 */
import { NO_INSET } from './askCamera.js';

/**
 * The name a pick's place is selected under: the location with the pick's id (the name `MapCallout` and every chip key
 * on), else the pick's own name.
 *
 * @param {Array<object>} locations the roster
 * @param {?number} locationId the pick's place id
 * @param {?string} fallbackName the pick's own name
 * @returns {?string}
 */
export function askPlaceName(locations, locationId, fallbackName) {
  const loc = locationId != null ? locations.find((l) => l.id === locationId) : null;
  return loc?.name ?? fallbackName ?? null;
}

/**
 * The chosen pick as the camera flies to it, or null. {@code askWindow.nonce} is new on every choice.
 *
 * @param {object} args the choice, whether it has been overtaken, the pick spots and whether a pick may open a place
 * @returns {?{lat: number, lng: number, nonce: number, still: boolean}}
 */
export function askSelectionFor({ askWindow, askSuperseded, askPickSpots, askMayOpenPlace }) {
  const spot = askPickSpots.find((s) => s.askPick.selected) ?? null;
  if (!askWindow || askSuperseded || !spot) return null;
  return {
    lat: spot.lat,
    lng: spot.lng,
    nonce: askWindow.nonce,
    // A phone chip choice (the one that opens the pick's callout): the chip was on screen to be tapped,
    // so the camera stays where the reader has it — flying would only move a point already on screen.
    // `MapCallout`'s own one-shot pan keeps it above the place sheet, as for an ordinary chip.
    still: askWindow.callout === true && askMayOpenPlace,
  };
}

/**
 * What the phone's peek sheet covers of the frame, for the camera (F4, plan §2.7): the sheet's TARGET height — 470
 * with the Ask section open, 356 under another section, 74 at rest (the minimised line included) — as a bottom inset,
 * so the picks are fitted into what the reader can see. The camera clamps it to 60% of the frame
 * (`utils/askCamera.js`), and re-applies its last move when it changes, which is how the map re-fits when the answer
 * is minimised. Only while picks are on the map and the sheet is a phone's: everywhere else it is no inset at all.
 *
 * @param {object} args the width, whether picks are on the map, and the height the sheet is heading for
 * @returns {object} the camera's inset
 */
export function askInsetFor({ isMobile, askActive, peekTarget }) {
  return isMobile && askActive ? { ...NO_INSET, bottom: peekTarget } : NO_INSET;
}

/**
 * The place sheet's cover, which a move of Ask's camera pads by too (read when it moves, never a re-apply of its own).
 *
 * @param {object} args the width, the open place, its sheet's height and the peek's resting height
 * @returns {number} pixels, 0 when there is no place sheet
 */
export function askPlaceCoverFor({ isMobile, selectedLocationName, placeSheetHeight, peekResting }) {
  return isMobile && selectedLocationName != null && placeSheetHeight > 0 ? peekResting + placeSheetHeight : 0;
}

/**
 * "Pick n of N" for the panel's bar: set when the place on screen is one of the current answer's picks and a card may
 * open a place (K5). The picks are taken in rank order and the arrows stop at the ends. A place that two picks share
 * (one chip, two windows) reads as the pick the answer has chosen, else its first.
 *
 * @param {object} args the two gates, the picks and places, the open place, the chosen rank and what a step does
 * @returns {?{n: number, total: number, canPrev: boolean, canNext: boolean, onStep: function(number): void}}
 */
export function panelPickNavFor({
  placePanelAny, dockPickOn, askPicks, locations, selectedLocationName, askSelectedRank, onStep,
}) {
  if (!placePanelAny || !dockPickOn || askPicks.length === 0) return null;
  const sorted = [...askPicks].sort((a, b) => a.rank - b.rank);
  const here = sorted.filter((p) => askPlaceName(locations, p.locationId, p.name) === selectedLocationName);
  if (here.length === 0) return null;
  const current = here.find((p) => p.rank === askSelectedRank) ?? here[0];
  const at = sorted.indexOf(current);
  return {
    n: at + 1,
    total: sorted.length,
    canPrev: at > 0,
    canNext: at < sorted.length - 1,
    onStep: (delta) => {
      const next = sorted[at + delta];
      if (next) onStep(next.rank);
    },
  };
}
