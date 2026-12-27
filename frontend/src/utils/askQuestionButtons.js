import { ukDateStr, ukDateStrOffset } from './mapDates.js';

/**
 * Ask PhotoCast's question buttons (`docs/engineering/ask-question-buttons-plan.md`): the window words, the
 * sentences each button sends, and which buttons are offered. Pure, no React.
 *
 * <p>A licensed client derivation: it words a question and filters on served facts (a home, the reader's own
 * bookmarks, the last opened place). Nothing here ranks, scores or derives a verdict.
 */

/** The window id of a solar window ({@code askMapContext.askWindowId}'s encoding). */
export const SOLAR_ID = /^(\d{4}-\d{2}-\d{2})_(sunrise|sunset)$/;

/** What the sentences say when the next question carries no window. */
const NEXT_DAYS = Object.freeze({ about: 'the next few days', when: 'over the next few days' });

/** The server's cap on a typed question, in code points (`AskQuestionSanitiser.MAX_LENGTH`). */
const MAX_QUESTION_CODE_POINTS = 200;

/**
 * What the server's typed-question rule accepts (`AskQuestionSanitiser.allowed`): letters, digits, spaces and a
 * short list of punctuation. Anything else in a place's name would have the whole question refused.
 */
const ACCEPTED_NAME = /^[\p{L}\p{Nd}\p{Zs}\t\n\r?!'’,.\-:/&()*★☆]*$/u;

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });

/** "this morning's", "this evening's", "tomorrow's" or "Tuesday's" — by the UK civil date. */
function dayWords(date, sunrise, now) {
  if (date === ukDateStr(now)) return sunrise ? "this morning's" : "this evening's";
  if (date === ukDateStrOffset(1, now)) return "tomorrow's";
  return `${WEEKDAY.format(new Date(`${date}T12:00:00Z`))}'s`;
}

/**
 * The words for the window the next question carries.
 *
 * @param {?string} windowId the window id, or null when the question carries none
 * @param {Date} [now] the instant "today" is read from
 * @returns {?{about: string, when: string}} {@code about} ends the heading, {@code when} ends a sentence; null when
 *   no buttons are offered at all (a night window, a past date, an id this cannot read)
 */
export function windowWords(windowId, now) {
  if (windowId == null) return NEXT_DAYS;
  const match = SOLAR_ID.exec(windowId);
  if (!match) return null;
  const [, date, event] = match;
  // A past date has no honest weekday word ("Tuesday's sunset" would read as the coming one).
  if (date < ukDateStr(now)) return null;
  const about = `${dayWords(date, event === 'sunrise', now)} ${event}`;
  return { about, when: `for ${about}` };
}

/**
 * Whether the server would take a question about a place: the name's characters and the sentence's length.
 *
 * @param {string} name a place's name, as the sentence holds it
 * @param {string} question the whole sentence
 * @returns {boolean}
 */
export function acceptable(name, question) {
  const collapsed = question.normalize('NFC').replace(/\s+/g, ' ').trim();
  return ACCEPTED_NAME.test(name.normalize('NFC')) && [...collapsed].length <= MAX_QUESTION_CODE_POINTS;
}

/**
 * The home question, as both the opening row and the follow-ups word it.
 *
 * @param {string} when {@link windowWords}'s {@code when}
 * @returns {string}
 */
export function nearHomeQuestion(when) {
  return `Where is best near home ${when}?`;
}

/** The question "Worth going out?" asks when the next question carries no window. */
const WORTH_NEXT_DAYS = 'Is it worth going out in the next few days?';

/**
 * "Worth going out?", on the opening view only (ask-follow-ups-plan.md §3): about the window the next question
 * carries, or about the next few days when it carries none. No region.
 *
 * @param {?string} windowId the window the next question carries, or null
 * @param {{when: string}} words {@link windowWords}'s answer for it
 * @returns {{kind: 'worth', label: string, question: string}}
 */
export function worthGoingOut(windowId, words) {
  return { kind: 'worth', label: 'Worth going out?', question: windowId ? `Is it worth going out ${words.when}?` : WORTH_NEXT_DAYS };
}

/**
 * The buttons on offer, in the order they are drawn.
 *
 * @param {object} facts
 * @param {{when: string}} facts.words {@link windowWords}'s answer
 * @param {?string} [facts.homePlace] the reader's home place; absent or blank offers no home button
 * @param {{status: string, locationIds: Set<number>}} facts.favourites {@code useFavourites()}
 * @param {?string} [facts.placeName] the last opened place with a slot in the window
 * @param {Set<string>} [facts.asked] the questions asked this session, none of which is offered again
 * @returns {Array<{kind: 'home'|'places'|'place', label: string, question: string}>}
 */
export function questionButtons({
  words, homePlace, favourites, placeName, asked = new Set(),
}) {
  const offered = [];
  if (homePlace?.trim()) {
    offered.push({ kind: 'home', label: 'Best near home?', question: nearHomeQuestion(words.when) });
  }
  if (favourites.status === 'ready' && favourites.locationIds.size > 0) {
    offered.push({
      kind: 'places', label: 'Best of my places?', question: `Which of my places is best ${words.when}?`,
    });
  }
  if (placeName?.trim()) {
    const question = `How is ${placeName} ${words.when}?`;
    if (acceptable(placeName, question)) {
      offered.push({ kind: 'place', label: `How is ${placeName}?`, question });
    }
  }
  return offered.filter((offer) => !asked.has(offer.question));
}
