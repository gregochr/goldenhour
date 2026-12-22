import { useCallback, useState } from 'react';

/**
 * The order of an Ask PhotoCast choice against the reader's other presses on the map: whichever was pressed later wins
 * (`docs/engineering/reference/ask-photocast.md`, "Ask — the client"). It returns the newest Ask choice nonce that a
 * later press has overtaken; a choice at or below it is neither followed nor flown to.
 *
 * <p>Call it in something that is always mounted (the shell): the map pane is lazy and can be withdrawn, and a
 * `MapView` that mounts later cannot tell which came first. At each new map-handoff nonce, the first one seen
 * included, it remembers the latest Ask nonce issued by then. The rewind's seed handoff (a negative nonce) is not a
 * press and is ignored. `overtake` is a press on the map itself: a window picked there, the ‹ load, or a place, region
 * or area picked in Find over the map (a Find pick on This week is not one).
 *
 * @param {?number} doorNonce the latest map handoff's nonce, or null
 * @param {number} latestNonce the latest Ask choice nonce issued, readable while a follow-up is in flight
 * @returns {{overtakenNonce: ?number, overtake: function(): void}} `overtakenNonce` is null before any press
 */
export default function useAskChoiceSuperseded(doorNonce, latestNonce) {
  const [seen, setSeen] = useState({ door: null, nonce: null });
  // Set during render (the `planDoor` pattern in `MapView`), so no effect can act on the stale answer.
  if (doorNonce !== null && doorNonce >= 0 && doorNonce !== seen.door) setSeen({ door: doorNonce, nonce: latestNonce });
  const overtake = useCallback(() => setSeen((s) => ({ ...s, nonce: latestNonce })), [latestNonce]);
  return { overtakenNonce: seen.nonce, overtake };
}
