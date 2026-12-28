import { acceptable, nearHomeQuestion, windowWords } from './askQuestionButtons.js';
import { buildPickCards } from './askModel.js';
import { AFTERGLOW_MS, getEventTime, isEventPast } from './briefingDisplay.js';
import { ukDateStr, ukDateStrOffset } from './mapDates.js';
import { eventName } from './dayNames.js';
import { eventWord } from './windowFirstCards.js';
import { appNow } from './rewind.js';
import { ratingFace } from './ratingFace.js';
import { ratedPhrase } from './verdictWords.js';

/**
 * Ask PhotoCast's follow-ups (`docs/engineering/ask-follow-ups-plan.md` part A): the pick an answer's buttons are
 * about, and the buttons it offers. Pure, no React.
 *
 * <p>A licensed client derivation: it words a question from the picks of this session, joined to the served
 * briefing, and filters on served facts. Nothing here ranks, scores, compares or derives a verdict: the picks
 * are taken in the order the server gave them.
 */

/** The most follow-ups drawn under one answer (A6). */
export const MAX_FOLLOW_UPS = 3;

const SOLAR_TYPES = new Set(['SUNRISE', 'SUNSET']);

/** The picks a follow-up button carried ({@code {locationId, windowId}}), as {@code buildPickCards} takes them. */
function exchangePicks(offeredFrom) {
  return offeredFrom.map((pick, index) => {
    const [date, event] = String(pick.windowId).split('_');
    return {
      rank: index + 1, locationId: pick.locationId, date, targetType: String(event).toUpperCase(), windowId: pick.windowId,
    };
  });
}

/** The day summary of one window in the briefing, or undefined. */
function summaryOf(days, date, targetType) {
  return days?.find((day) => day?.date === date)?.eventSummaries?.find((s) => s?.targetType === targetType);
}

/**
 * The picks that may be a subject, as cards joined to the live briefing: a sunrise or sunset whose slot is still
 * briefed, whose window has not passed and whose day is not a travel day (A2, A7).
 */
function eligibleCards(picks, { days, reachById, travelDayDates, now }) {
  const solar = picks.filter((pick) => SOLAR_TYPES.has(pick?.targetType));
  return buildPickCards(solar, days, reachById)
    .filter((card) => !travelDayDates.has(card.date)
      // A date before today has no weekday word, even where its slot's time says it is still to come.
      && card.date >= ukDateStr(now)
      && !isEventPast(summaryOf(days, card.date, card.targetType), card.date, now));
}

/**
 * The cards the follow-ups are built from, the subject first. The answer on screen's own picks, when it has any;
 * with none at all, and only for an answer to a follow-up button, the picks that button was offered from, joined to
 * the live briefing. Anything else (a typed question's answer with no pick, or only night picks) has none.
 */
function sourceCards(answerPicks, offeredFrom, selectedPick, facts) {
  if (answerPicks.length === 0) return eligibleCards(exchangePicks(offeredFrom), facts);
  const cards = eligibleCards(answerPicks, facts);
  const chosen = cards.find((card) => card.rank === selectedPick);
  return chosen ? [chosen, ...cards.filter((card) => card !== chosen)] : cards;
}

/**
 * The next day's window of the same event, or null: drawn, not a travel day, not passed, and with a rated slot for
 * the place.
 */
function nextDayOf(subject, {
  days, upcomingEvents, travelDayDates, reachById, now,
}) {
  const date = ukDateStrOffset(1, new Date(`${subject.date}T12:00:00Z`));
  const offered = upcomingEvents.some((e) => e.date === date && e.targetType === subject.targetType);
  if (!offered) return null;
  const probe = {
    rank: 1, locationId: subject.locationId, date, targetType: subject.targetType,
  };
  const [card] = eligibleCards([probe], {
    days, reachById, travelDayDates, now,
  });
  return card && card.rating != null ? date : null;
}

/** A window's day as a button says it: "tomorrow", "this evening", "on Tuesday". */
function dayOf(words) {
  const day = words.about.replace(/'s \w+$/, '');
  return day.startsWith('this ') || day === 'tomorrow' ? day : `on ${day}`;
}

/** Every follow-up that could apply to the subject, in the table's order, before any is left out. */
function candidates(subject, cards, facts) {
  const { homePlace, now } = facts;
  const windowId = `${subject.date}_${subject.targetType.toLowerCase()}`;
  const words = windowWords(windowId, now);
  const windowLabel = eventName(subject.date, eventWord(subject.targetType), ukDateStr(now));
  const about = { windowId, windowLabel };
  const list = [];
  if (subject.rating != null) {
    const { word, standout } = ratingFace(subject.rating, true);
    list.push({
      kind: 'why',
      label: `Why ${subject.name}?`,
      names: [subject.name],
      question: `Why is ${subject.name} rated ${ratedPhrase(word, standout)} ${words.when}?`,
      ...about,
    });
  }
  const other = cards.find((card) => card.locationId !== subject.locationId && card.date === subject.date
    && card.targetType === subject.targetType);
  if (other) {
    list.push({
      kind: 'compare',
      label: `${subject.name} or ${other.name}?`,
      names: [subject.name, other.name],
      question: `Which is better ${words.when}, ${subject.name} or ${other.name}?`,
      // The same question the other way round: asked already, it is not offered again.
      sameAs: `Which is better ${words.when}, ${other.name} or ${subject.name}?`,
      ...about,
    });
  }
  const nextDate = nextDayOf(subject, facts);
  if (nextDate) {
    const next = windowWords(`${nextDate}_${subject.targetType.toLowerCase()}`, now);
    const day = next.about.replace(/'s \w+$/, '');
    list.push({
      kind: 'day',
      label: `${day.charAt(0).toUpperCase()}${day.slice(1)} instead?`,
      names: [subject.name],
      question: `Is ${subject.name} better ${next.when} than ${words.about}?`,
      // About two windows, so the request names neither (A8).
      windowId: null,
      windowLabel: null,
    });
  }
  if (homePlace?.trim()) {
    list.push({
      kind: 'near', label: `Best near home ${dayOf(words)}?`, names: [], question: nearHomeQuestion(words.when), ...about,
    });
  }
  return list;
}

/** When the subject's window passes (epoch ms), or null when the briefing gives its event no time. */
function expiryOf(days, subject) {
  const time = getEventTime(summaryOf(days, subject.date, subject.targetType));
  return time ? new Date(`${time}Z`).getTime() + AFTERGLOW_MS : null;
}

/**
 * The follow-ups for the answer on screen.
 *
 * @param {object} facts
 * @param {Array<object>} [facts.answerPicks] the answer's own picks
 * @param {Array<{locationId: number, windowId: string}>} [facts.offeredFrom] the picks the follow-up button that
 *   asked this answer was offered from, subject first; absent for any other question
 * @param {?number} [facts.selectedPick] the highlighted pick's rank; the subject when it is eligible
 * @param {Array<object>} [facts.days] {@code briefing.days}
 * @param {Array<{date: string, targetType: string}>} [facts.upcomingEvents] the windows the screen draws
 * @param {Set<string>} [facts.travelDayDates] the drawn dates the operator is away
 * @param {?Map} [facts.reachById] the reader's home drives, as the pick cards take them
 * @param {?string} [facts.homePlace] absent or blank offers no home follow-up
 * @param {Set<string>} [facts.asked] the questions asked this session, none of which is offered again
 * @param {boolean} [facts.rewound] an admin is viewing a past instant: the answer would come from the live forecast
 * @param {Date} [facts.now] the instant "today" and "passed" are read from
 * @returns {?{subject: {name: string, about: string}, offers: Array<{kind: 'why'|'compare'|'day'|'near',
 *   label: string, question: string, windowId: ?string, windowLabel: ?string}>,
 *   offeredFrom: Array<{locationId: number, windowId: string}>, expiresAt: ?number}} null when there is no subject
 *   (the opening row stands); else the subject, at most {@link MAX_FOLLOW_UPS} offers (possibly none), what a press
 *   carries and when the subject's window passes
 */
export function followUps({
  answerPicks = [], offeredFrom = [], selectedPick = null, days = [], upcomingEvents = [],
  travelDayDates = new Set(), reachById = null, homePlace = null, asked = new Set(), rewound = false, now = appNow(),
}) {
  if (rewound) return null;
  const facts = {
    days, upcomingEvents, travelDayDates, reachById, homePlace, now,
  };
  const cards = sourceCards(answerPicks, offeredFrom, selectedPick, facts);
  if (cards.length === 0) return null;
  const subject = cards[0];
  const offers = candidates(subject, cards, facts)
    .filter((offer) => offer.names.every((name) => acceptable(name, offer.question))
      && !asked.has(offer.question) && !asked.has(offer.sameAs))
    .slice(0, MAX_FOLLOW_UPS)
    .map(({
      kind, label, question, windowId, windowLabel,
    }) => ({
      kind, label, question, windowId, windowLabel,
    }));
  const windowId = `${subject.date}_${subject.targetType.toLowerCase()}`;
  return {
    subject: { name: subject.name, about: windowWords(windowId, now).about },
    offers,
    offeredFrom: cards.map((card) => ({
      locationId: card.locationId, windowId: `${card.date}_${card.targetType.toLowerCase()}`,
    })),
    expiresAt: expiryOf(days, subject),
  };
}
