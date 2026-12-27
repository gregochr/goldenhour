import { acceptable, nearHomeQuestion, windowWords } from './askQuestionButtons.js';
import { buildPickCards } from './askModel.js';
import { isEventPast } from './briefingDisplay.js';
import { ukDateStr, ukDateStrOffset } from './mapDates.js';
import { eventName } from './dayNames.js';
import { eventWord } from './windowFirstCards.js';
import { appNow } from './rewind.js';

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

/** An exchange's picks ({@code {locationId, windowId}}) as {@code buildPickCards} takes them. */
function exchangePicks(exchange) {
  return (exchange.picks ?? []).map((pick, index) => {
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
      && !isEventPast(summaryOf(days, card.date, card.targetType), card.date, now)
      && card.date >= ukDateStr(now));
}

/**
 * The cards the follow-ups are built from: the answer on screen's, or — when it has no pick at all — those of the
 * newest earlier exchange of the session that had an eligible one. Empty when neither has one.
 */
function sourceCards(answerPicks, earlier, facts) {
  if (answerPicks.length > 0) return eligibleCards(answerPicks, facts);
  for (let i = earlier.length - 1; i >= 0; i -= 1) {
    const cards = eligibleCards(exchangePicks(earlier[i]), facts);
    if (cards.length > 0) return cards;
  }
  return [];
}

/** The next day's window of the same event, or null: briefed, drawn, not a travel day, and holding the place. */
function nextDayOf(subject, { days, upcomingEvents, travelDayDates, reachById }) {
  const date = ukDateStrOffset(1, new Date(`${subject.date}T12:00:00Z`));
  const offered = upcomingEvents.some((e) => e.date === date && e.targetType === subject.targetType);
  if (!offered || travelDayDates.has(date)) return null;
  const probe = {
    rank: 1, locationId: subject.locationId, date, targetType: subject.targetType,
  };
  return buildPickCards([probe], days, reachById).length > 0 ? date : null;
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
    list.push({
      kind: 'why',
      label: `Why ${subject.name}?`,
      names: [subject.name],
      question: `Why is ${subject.name} rated ${subject.rating}★ ${words.when}?`,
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
      kind: 'closer', label: 'Closer to home?', names: [], question: nearHomeQuestion(words.when), ...about,
    });
  }
  return list;
}

/**
 * The follow-ups for the answer on screen.
 *
 * @param {object} facts
 * @param {Array<object>} [facts.answerPicks] the answer's own picks
 * @param {?number} [facts.selectedPick] the highlighted pick's rank; the subject when it is eligible
 * @param {Array<object>} [facts.history] the earlier exchanges, oldest first
 * @param {Array<object>} [facts.days] {@code briefing.days}
 * @param {Array<{date: string, targetType: string}>} [facts.upcomingEvents] the windows the screen draws
 * @param {Set<string>} [facts.travelDayDates] the drawn dates the operator is away
 * @param {?Map} [facts.reachById] the reader's home drives, as the pick cards take them
 * @param {?string} [facts.homePlace] absent or blank offers no "Closer to home?"
 * @param {Set<string>} [facts.asked] the questions asked this session, none of which is offered again
 * @param {Date} [facts.now] the instant "today" and "passed" are read from
 * @returns {?Array<{kind: 'why'|'compare'|'day'|'closer', label: string, question: string, windowId: ?string,
 *   windowLabel: ?string}>} null when there is no subject (the opening buttons stay); else at most
 *   {@link MAX_FOLLOW_UPS}, possibly none
 */
export function followUps({
  answerPicks = [], selectedPick = null, history = [], days = [], upcomingEvents = [],
  travelDayDates = new Set(), reachById = null, homePlace = null, asked = new Set(), now = appNow(),
}) {
  const facts = {
    days, upcomingEvents, travelDayDates, reachById, homePlace, now,
  };
  const cards = sourceCards(answerPicks, history, facts);
  if (cards.length === 0) return null;
  const subject = cards.find((card) => card.rank === selectedPick) ?? cards[0];
  return candidates(subject, cards, facts)
    .filter((offer) => offer.names.every((name) => acceptable(name, offer.question)) && !asked.has(offer.question))
    .slice(0, MAX_FOLLOW_UPS)
    .map(({
      kind, label, question, windowId, windowLabel,
    }) => ({
      kind, label, question, windowId, windowLabel,
    }));
}
