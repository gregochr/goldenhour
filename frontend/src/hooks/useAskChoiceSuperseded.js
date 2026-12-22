import { useState } from 'react';

/**
 * Whether the waiting Ask PhotoCast choice is older than the latest door onto the map: whichever the reader pressed
 * later wins (`docs/engineering/reference/ask-photocast.md`, "Ask — the client").
 *
 * <p>At each new `planHandoff` nonce, the first one a mount sees included, it remembers the latest Ask choice nonce
 * issued by then; a choice at or below it was made before that door. The rewind's seed handoff (a negative nonce) is
 * not a press and is ignored.
 *
 * @param {?{nonce: number}} planHandoff the map's latest door, or null
 * @param {?{nonce: number}} askWindow the chosen pick's window, or null
 * @param {number} latestNonce the latest Ask choice nonce issued, readable while a follow-up is in flight
 * @returns {boolean} true when `askWindow` predates the latest door
 */
export default function useAskChoiceSuperseded(planHandoff, askWindow, latestNonce) {
  const [seen, setSeen] = useState({ door: null, nonce: 0 });
  const door = planHandoff?.nonce ?? null;
  // Set during render (the `planDoor` pattern in `MapView`), so no effect can act on the stale answer.
  if (door !== null && door >= 0 && door !== seen.door) setSeen({ door, nonce: latestNonce });
  return askWindow != null && askWindow.nonce <= seen.nonce;
}
