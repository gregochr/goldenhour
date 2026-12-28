/** What the map view's header says about the window on screen (mapview-split-plan.md M4). Served figures only. */
import { ratingFace, saysBest, speaksWords } from './ratingFace.js';
import { STANDOUT_WORD } from './verdictWords.js';
import { EVENT_KIND } from './mapEvents.js';
import { titleDateOf } from './dayNames.js';
import { lightWindows, lookupForWindow } from './locationSheet.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { bestReachLine } from './bestReachLine.js';

/** Whose light the header prints: the selected place, else the header card's best reachable place, else nobody's. */
function lightPlaceFor(selectedLoc, headerCard) {
  if (selectedLoc) return { id: selectedLoc.id, name: selectedLoc.name };
  const best = headerCard?.bestReach;
  return best ? { id: best.locationId ?? null, name: best.locationName } : null;
}

/**
 * The light is at the best place when it is the best place's own score row (id, else name when an id is missing);
 * otherwise the header names the light's place, so "best" and "blue/golden" never read as one place by accident.
 * With no place selected the light always names its place: the header's time is the base's, not this place's, so
 * an unnamed light would read as if it were the base's too (ux-findings-plan.md F1).
 */
function lightIsAtBest({ selectedLoc, headerLightNow, headerLightWho, bestReachPick }) {
  return selectedLoc != null && headerLightNow != null && bestReachPick != null
    && headerLightWho != null
    && (headerLightWho.id != null && bestReachPick.locationId != null
      ? headerLightWho.id === bestReachPick.locationId
      : headerLightWho.name === bestReachPick.locationName);
}

/**
 * The window's blue and golden hour for the header (screen-spec.md D4): {@code lightWindows} over THIS pane's own
 * {@code scoreIndex} row, for the selected place, else for the header card's best reachable place. Served score rows
 * only, never a calculation and never the masthead's endpoint (that one is today at home). Null for a night (no
 * light clause) and when the place has no score row.
 */
function lightFacts({ activeMapEvent, headerCard, selectedLoc, scoreIndex }) {
  const headerLightWho = lightPlaceFor(selectedLoc, headerCard);
  const headerLightEvent = activeMapEvent?.kind === EVENT_KIND.SOLAR ? activeMapEvent : null;
  const headerLightNow = headerLightWho && headerLightEvent
    ? lightWindows(
      lookupForWindow(scoreIndex, headerLightWho.id, headerLightWho.name, headerLightEvent.date, headerLightEvent.eventType),
      headerLightEvent.eventType,
    )
    : null;
  // `lightWindows` builds a new array every render, so the published object is memoised on a stable primitive key of its
  // content (two windows at most; labels and ranges are plain words and times).
  const [firstWindow, secondWindow] = headerLightNow ?? [];
  const headerLightKey = `${firstWindow?.label}|${firstWindow?.range}|${secondWindow?.label}|${secondWindow?.range}`;
  const headerLightPlace = headerLightNow ? headerLightWho?.name ?? null : null;
  const headerLightAtBest = lightIsAtBest({
    selectedLoc, headerLightNow, headerLightWho, bestReachPick: headerCard?.bestReach ?? null,
  });
  return {
    headerLightNow, headerLightKey, headerLightPlace, headerLightAtBest,
  };
}

/**
 * The words of the header's Best fact, printed and spoken. A night or past window leads with the stars. Where the
 * window speaks words, a Standout is named as one and any other word is said only where it is not the verdict's own,
 * after the name: the line is cut from its end on a narrow screen, and the name is the part to keep.
 *
 * <p>Rewritten here, at the map's edge: {@code bestReachLine} also serves This week, which still speaks stars.
 */
function bestHead({ rating, value, spoken }, words, rowWord) {
  // No rating is the withheld pick, whose value says as much.
  if (rating == null) return { bestText: `best: ${value}`, bestSpoken: spoken };
  const stars = ratingFace(rating, false);
  if (!words) return { bestText: `best ${stars.text} ${value}`, bestSpoken: spoken };
  const { word, standout } = ratingFace(rating, true);
  let bestText = `best: ${value}`;
  if (standout) bestText = `${STANDOUT_WORD}: ${value}`;
  else if (saysBest(rating, rowWord)) bestText = `${bestText}, ${word}`;
  return { bestText, bestSpoken: spoken.replace(`best ${value}, ${stars.spoken}`, bestText) };
}

/**
 * The header's best fact: the Plan card's own Best line (`bestReachLine`, the licensed `bestReach` pick), named place
 * and rating, or "no clear pick" where the guard withheld one; nothing for every other outcome. The reach clause is
 * spec D4's `within 45 min`, only with a measured drive and a finite tier. Never the window-wide `bestRating`.
 */
function bestFacts(headerCard, words) {
  const bestLine = headerCard && (headerCard.bestReach || headerCard.bestReachWithheld === true)
    ? bestReachLine(headerCard)
    : null;
  const bestWithin = headerCard?.reachMeasured && headerCard.reachLimitMinutes != null
    ? formatDriveDuration(headerCard.reachLimitMinutes)
    : null;
  const bestWithheld = bestLine != null && !headerCard.bestReach;
  const head = bestLine
    ? bestHead(bestLine, words, headerCard.verdictLabel ?? null)
    : { bestText: null, bestSpoken: null };
  return { bestWithheld, bestWithin, ...head };
}

/**
 * Every value the header hook memoises or publishes, read off this render.
 *
 * @returns {object} the title, verdict and confidence, the best fact's parts, and the light's parts
 */
export function buildHeaderFacts({
  activeMapEvent, headerCard, mapTodayStr, selectedLoc, scoreIndex,
}) {
  const headerTitle = activeMapEvent?.label ?? null;
  const headerTitleDate = titleDateOf(activeMapEvent, mapTodayStr);
  const headerVerdict = headerCard?.verdictLabel ?? null;
  const headerConfidence = headerCard?.confidence ?? null;
  return {
    headerTitle,
    headerTitleDate,
    headerVerdict,
    headerConfidence,
    ...lightFacts({
      activeMapEvent, headerCard, selectedLoc, scoreIndex,
    }),
    ...bestFacts(headerCard, speaksWords({ eventType: activeMapEvent?.eventType, past: activeMapEvent?.past })),
  };
}
