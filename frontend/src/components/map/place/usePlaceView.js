import { isCoastalTidalLocation, filterCalloutTopics, regionGlossFor } from '../../../utils/mapCallout.js';
import { oneLightWord } from '../../../utils/locationTypes.js';
import { lookupForWindow } from '../../../utils/locationSheet.js';
import {
  buildPlaceCells, hasProWords, scoresClash, tideReason, unratedFaceOf, unratedWordFor, windowState,
} from '../../../utils/placeCard.js';
import { windowKey } from '../../../utils/windowKeys.js';
import { appNow } from '../../../utils/rewind.js';
import { firstViewLine } from '../../../utils/movedWords.js';
import { standDownSentence } from '../../../utils/standDown.js';
import { SLOT_VERDICT_LABEL } from '../../../utils/windowFirstCards.js';

const NO_REASONS = { ownReason: null, regionReason: null, region: null };

/** What the card says under "Not rated" when the weather was too changeable to rate (owner, 2026-12-29). */
const TOO_CHANGEABLE_SENTENCE = "The weather is too changeable to call this far ahead. We'll look again nearer the time.";

/** Places under a canopy or carpet: overcast suits them, so triage's sky reason is not said of them. */
const NO_SENTENCE_TYPES = ['WOODLAND', 'BLUEBELL'];

/** `pendingNightRowIds`' default: one shared empty set rather than a fresh one per render. */
const NO_PENDING_ROWS = new Set();

/** The served score row and briefing slot of the window on screen; a travel day has no score. */
function windowEntries({ event, location, scoreIndex, slotIndex }, away) {
  if (event?.kind !== 'solar') return { scoreEntry: null, slotEntry: null };
  const find = (index) => lookupForWindow(index, location.id, location.name, event.date, event.eventType);
  return { scoreEntry: away ? null : find(scoreIndex), slotEntry: find(slotIndex) };
}

/** A sunrise or sunset this place is never forecast for, and shows nothing of an earlier forecast. */
function isOneLight({ event, location }, verdict) {
  return event?.kind === 'solar' && oneLightWord(location, event.eventType) != null
    && verdict?.state !== 'rating' && !verdict?.ruledOut;
}

/** The written why: this place's own summary, else the region's gloss (solar windows only, not a one-light one). */
function reasons({ event, location, regionGlossIndex }, scoreEntry, oneLight) {
  const ownReason = scoreEntry?.summary ?? null;
  const regionReason = ownReason != null || event?.kind !== 'solar' || oneLight
    ? null
    : regionGlossFor(regionGlossIndex, event.date, event.eventType, location.regionName);
  return { ownReason, regionReason, region: regionReason != null ? (location.regionName ?? null) : null };
}

/** The served pick when it names this place, else null. Nothing here picks or re-picks. */
function pickHere(pick, location) {
  if (pick == null) return null;
  const here = pick.locationId != null
    ? String(pick.locationId) === String(location.id)
    : pick.locationName != null && pick.locationName === location.name;
  return here ? pick : null;
}

/** Which of the Pro block, the Lite door and the breakdown this window may show. */
function proGates({ userRole, event, outsidePicks }, { isHide, away, oneLight }) {
  const solar = event?.kind === 'solar' && !event.past && !isHide;
  const isPro = userRole === 'ADMIN' || userRole === 'PRO_USER';
  return {
    isPro,
    locked: userRole === 'LITE_USER' && solar && !outsidePicks && !away && !oneLight,
    scores: isPro && solar && !away,
  };
}

/** The window on screen's state, as the verdict line prints it and its own cell restates. */
function headline(props, { isHide, away, scoreEntry, slotEntry }) {
  const { event } = props;
  return windowState({
    isHighWater: event.kind === 'hw',
    away,
    rating: props.rating,
    comfort: isHide && event.kind === 'solar',
    outsidePicks: props.outsidePicks,
    known: props.ratingKnown,
    retrying: props.ratingRetrying,
    ...(event.kind === 'solar'
      ? unratedFaceOf(event, props.location, scoreEntry, slotEntry)
      : { unratedWord: unratedWordFor(event, scoreEntry, slotEntry) }),
  });
}

/**
 * Why the weather check ruled this place out, in a sentence: only where the SCORE row itself says {@code STAND_DOWN} and the card's
 * verdict is that unrated word, on a solar window still to come. A travel day has no score row; a rated, hide, outside
 * or unanswered window is not the {@code word} state.
 */
function standDownWhy({ event, location }, verdict, scoreEntry) {
  if (event?.kind !== 'solar' || event.past || verdict?.state !== 'word' || isOneLight({ event, location }, verdict)) return null;
  if (scoreEntry?.displayVerdict !== 'STAND_DOWN') return null;
  if ([location.locationType ?? []].flat().some((t) => NO_SENTENCE_TYPES.includes(t))) return null;
  return standDownSentence(scoreEntry.triageReason);
}

/**
 * The headline's own words for the "Not rated" of a window whose answer is in: the cell keeps the short word.
 */
function headlineWords(verdict, { ratingKnown }) {
  return verdict?.state === 'word' && ratingKnown && verdict.word === SLOT_VERDICT_LABEL.UNRATED
    ? { ...verdict, word: 'Not rated in this window' }
    : verdict;
}

/**
 * Why a place reads "Not rated", where the served history says changeable weather is why (the one served reason the card
 * may give; stood-down-is-poor-plan.md §3 C1). A sunrise or sunset still ahead only, never a hide, and only beside the
 * words "Not rated": a Lite reader has no history, so sees none.
 */
function tooChangeableWhy({ event, state }, verdict, isHide) {
  if (isHide || event?.kind !== 'solar' || event.past) return null;
  if (verdict?.state !== 'word' || !verdict.word?.startsWith(SLOT_VERDICT_LABEL.UNRATED)) return null;
  return state.moved?.history?.tooChangeable ? TOO_CHANGEABLE_SENTENCE : null;
}

/** The row's cells; none in day mode, which has no window. */
function cellsFor(props, verdict, isHide) {
  const {
    event, evRows, location, scoreIndex, slotIndex, scoresKnown, travelRanges, outsidePicks, pendingNightRowIds,
    astroConditionsByDate, auroraResultsByDate, ratingFor,
  } = props;
  return buildPlaceCells({
    event,
    evRows,
    location,
    current: verdict,
    scoreIndex,
    slotIndex,
    scoresKnown,
    travelRanges,
    outsidePicks,
    isHide,
    pendingNightRowIds,
    astroConditionsByDate,
    auroraResultsByDate,
    ratingFor,
  });
}

/** The Pro figures of a window: the two sky scores and the tide fact, and the tide's cost when it is provably true. */
function proFigures(props, gates, { scoreEntry, verdict, coastal }) {
  const locationType = props.location.locationType ?? [];
  const tide = gates.scores ? props.tideOnLight : null;
  return {
    tide,
    fiery: gates.scores ? (scoreEntry?.fierySky ?? null) : null,
    golden: gates.scores ? (scoreEntry?.goldenHour ?? null) : null,
    tideCost: gates.scores && verdict?.state === 'rating'
      ? tideReason({
        rating: verdict.rating, fact: tide, coastal, locationType,
      })
      : null,
  };
}

/** Which blocks a window draws: a hide's comfort, the conditions box and the light times. */
function blocksShown({ event, isDay }, { isHide, away }) {
  const solar = event?.kind === 'solar';
  const slot = solar && !away;
  return {
    comfortDay: isHide && (solar || Boolean(isDay)),
    comfortNight: isHide && event != null && !solar && event.kind !== 'hw',
    showSky: slot && !isDay,
    showLight: slot && !isHide && !event.past,
  };
}

/** The window's served badges that apply at this place: the tide rule, then the topic's own list of places. */
function badgesHere({ event, location, topicIndex }, coastal) {
  const topics = event ? topicIndex?.get(windowKey(event.date, event.eventType)) : null;
  return filterCalloutTopics(event?.badges, coastal, topics, location.name);
}

/** The defaults a parent may leave out. */
function withDefaults(props) {
  return {
    ...props,
    event: props.event ?? null,
    rating: props.rating ?? null,
    outsidePicks: props.outsidePicks ?? false,
    pendingNightRowIds: props.pendingNightRowIds ?? NO_PENDING_ROWS,
    travelRanges: props.travelRanges ?? [],
    evRows: props.evRows ?? [],
  };
}

/**
 * Everything the place card's blocks read, derived from the card's props and served data (no state).
 *
 * @param {object} rawProps {@code MapPlaceBody}'s props
 * @returns {object} the view
 */
export function placeView(rawProps) {
  const props = withDefaults(rawProps);
  const { event, location, isDay } = props;
  const isHide = props.state.isHide;
  const away = Boolean(props.travelDay) && event?.kind === 'solar';
  const entries = windowEntries(props, away);
  const verdict = event ? headline(props, { isHide, away, ...entries }) : null;
  const oneLight = isOneLight(props, verdict);
  const gates = proGates(props, { isHide, away, oneLight });
  const coastal = isCoastalTidalLocation(location);
  const why = isHide ? NO_REASONS : reasons(props, entries.scoreEntry, oneLight);
  const figures = proFigures(props, gates, { scoreEntry: entries.scoreEntry, verdict, coastal });
  const now = props.now ?? appNow();
  return {
    ...entries,
    ...why,
    ...figures,
    hasWords: hasProWords(figures),
    // Only the place's own summary moves up: a region's gloss says nothing about this place's clash.
    reasonLeads: why.ownReason != null && scoresClash({ ...figures, rating: verdict?.rating }),
    now,
    movedLine: firstViewLine(props.state.moved?.history, { past: Boolean(event?.past), now }),
    isHide,
    away,
    verdict: headlineWords(verdict, props),
    tooChangeableWhy: tooChangeableWhy(props, verdict, isHide),
    standDownWhy: standDownWhy(props, verdict, entries.scoreEntry),
    isPro: gates.isPro,
    scoresLocked: gates.locked,
    cells: event && !isDay ? cellsFor(props, verdict, isHide) : [],
    pick: isHide ? null : pickHere(props.pick, location),
    badges: badgesHere(props, coastal),
    ...blocksShown({ event, isDay }, { isHide, away }),
  };
}
