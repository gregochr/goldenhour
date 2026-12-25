import { useMemo } from 'react';
import { isShaped } from '../utils/pickScope.js';
import { stripBriefingScores, stripTideLight } from '../utils/liteBriefing.js';

/**
 * The fetched briefing as this reader is served it, and the shaped body's list of places.
 *
 * @param {?object} rawBriefing the fetched briefing, unstripped
 * @param {boolean} scoresLocked a Lite reader: the Pro fields are removed
 * @returns {{briefing: ?object, allowedIdSet: ?Set, allowedLocationIds: ?Array<number>}}
 */
export default function useServedBriefing(rawBriefing, scoresLocked) {
  // The briefing the page is drawn from. Unlocked it is THE fetched object (identity kept, so every PRO
  // memo chain below runs exactly as before); locked it is a copy whose slots lack the scores and the
  // written why. Region prose is untouched. `rawBriefing` is only ever read here and by the SWR write.
  const briefing = useMemo(
    () => (scoresLocked ? stripTideLight(stripBriefingScores(rawBriefing)) : rawBriefing),
    [rawBriefing, scoresLocked],
  );

  // The served `allowedLocationIds` as a Set, on a body the server SHAPED by the reader's sub-region picks only.
  // The window cards (S5b-1, B2) and the heat spots (S5a) both ask it who is outside the picks.
  const servedAllowedIds = briefing?.allowedLocationIds;
  const allowedIdSet = useMemo(
    () => (isShaped(servedAllowedIds) ? new Set(servedAllowedIds) : null),
    [servedAllowedIds],
  );

  /**
   * The briefing's served {@code allowedLocationIds}: an array (possibly empty) on a response the server
   * SHAPED by this reader's sub-region picks, {@code null} on every other (Pro, Admin, enforcement off,
   * or no briefing yet). <b>"Shaped" is {@code Array.isArray} of this and nothing else</b> — never the
   * role, never a membership test against the list: an empty array is a shaped body with zero picks.
   * Memoised on the list itself so a re-render that changes nothing keeps the identity.
   */
  const rawAllowedIds = briefing?.allowedLocationIds;
  const allowedLocationIds = useMemo(
    () => (isShaped(rawAllowedIds) ? rawAllowedIds : null),
    [rawAllowedIds],
  );

  return { briefing, allowedIdSet, allowedLocationIds };
}
