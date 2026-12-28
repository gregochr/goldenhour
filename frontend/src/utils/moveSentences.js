/**
 * How a change of rating is told, for the two that tell one: "How it's changed" ({@code movedWords.js}) and Plan a shoot
 * ({@code tripPlanWords.js}). Apart from {@code verdictSentences.js} because the trip plan is in the first load.
 */
import { STANDOUT_WORD } from './verdictWords.js';

/** A move of two stars or more may be worded plainly; one star is usually the rating wobbling (R8). */
export function isFar({ from, to }) {
  return Math.abs(to - from) >= 2;
}

/** The place card's first line after a one-star change of word: "slipped slightly since last night". */
export function movedSlightlyLine(up, since) {
  return `${up ? 'improved' : 'slipped'} slightly since ${since}`;
}

/** The same change told in full: "Maybe, slipped slightly since last night." */
export function movedSlightlySentence(word, up, since) {
  return `${word}, ${movedSlightlyLine(up, since)}.`;
}

/** "Down from Worth it to Poor last night.", for a change of two stars or more. */
export function movedFarSentence(up, from, to, day) {
  return `${up ? 'Up' : 'Down'} from ${from} to ${to} ${day}.`;
}

/** A Standout gained or lost while the word stays. */
export function standoutMovedSentence(word, gained) {
  return gained ? `${word}, now a ${STANDOUT_WORD}.` : `still ${word}, no longer a ${STANDOUT_WORD}.`;
}
