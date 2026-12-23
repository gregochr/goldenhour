import { windowTail } from './windowKeys.js';
import { formatDriveDuration, formatTime } from './briefingDisplay.js';
import { GLANCE_MINUTES } from './planningArea.js';
import { leaveByParts } from './leaveBy.js';
import { SLOT_VERDICT_LABEL } from './windowFirstCards.js';

/**
 * The per-place, per-window index builders the map's place card, Ask's "Plan this" and Find share. (The file is named
 * for the four-day location sheet they were first written for, deleted in one-place-card-plan.md §6.)
 *
 * <p>Nothing here derives a fact a payload already carries, and no fact is taken from two places: the rating and the
 * "why" come from ONE score row per window ({@link buildScoreIndex}), and the event time, sky and slot weather from the
 * briefing slot ({@link buildSlotIndex}).
 *
 * <h2>⚠️ Both indexes join id-first</h2>
 *
 * <p>Id first, name second, an id hit ends the lookup, first-inserted wins. A name is a display string a user can edit;
 * an id is not: joined by name alone, a renamed location reads "Not scored yet" under a heat field that still paints
 * its rating, and two places sharing a display name resolve to each other's stars.
 */

/** The projector's own rating bounds. A value outside them is discarded, never displayed. */
const MIN_RATING = 1;
const MAX_RATING = 5;

/** A score bar's own bounds — the model's 0–100 output range, integer, same discard rule as rating. */
const MIN_SCORE = 0;
const MAX_SCORE = 100;

/** Discards a score-bar value outside 0–100 or non-integer, mirroring the rating bound above. */
function boundedScore(value) {
  return Number.isInteger(value) && value >= MIN_SCORE && value <= MAX_SCORE ? value : null;
}

/**
 * A light-time boundary as served, or null. No shape check beyond "a non-blank string": the
 * formatter downstream is the one that knows what parses, and a second opinion here could only
 * disagree with it.
 */
function isoOrNull(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/**
 * One labelled light window as {@code {label, range}}, or null when either end is unprintable.
 *
 * <p>Both ends or neither. Half a window is a claim the reader cannot act on — "golden 20:47–"
 * says the light starts and never says it ends — and the rule everywhere else is that an
 * absent fact is silence rather than a partial one.
 */
function lightWindow(label, startIso, endIso) {
  const start = formatTime(startIso);
  const end = formatTime(endIso);
  return start && end ? { label, range: `${start}–${end}` } : null;
}

/**
 * The solar event's own instant, recovered from a score row's light boundaries.
 *
 * <p>Not a second source for the event time — a THIRD-choice fallback for it, and strictly closer
 * to the truth than the one it displaces. `SolarService.goldenBlueWindow` returns the event itself
 * as a shared boundary (sunrise IS `blueHourEnd` and `goldenHourStart`; sunset IS `goldenHourEnd`
 * and `blueHourStart`), so this row already carries this location's own sunrise or sunset whenever
 * it carries a light line at all.
 *
 * <p>⚠️ It exists because Phase 2 made an old gap visible. When the briefing carries no slot for a
 * window — which `BriefingHonestyFilter` produces deliberately, by emptying the slot list of a
 * region nothing has scored — the header time falls back to the window's roster-wide served
 * instant, i.e. some other location's. That was quietly wrong before; with a light line under
 * it built from THIS location's geometry, it becomes two sunrise times minutes apart on one row
 * with nothing explaining the gap. This is the same defect the header comment below records the
 * first cut having, arriving by a different route.
 *
 * <p>The twin is tried second so a midnight-sentinel null on one end (the backend drops those) does
 * not cost the event time, which the other end still carries.
 *
 * <p>Exported since map-tab-v2-plan.md §3 P9: the Map tab's callout recovers the same instant for
 * its own leave-by fact, from the same {@code buildScoreIndex} row this file already builds — a
 * second recovery would risk disagreeing with this one about which boundary is the event.
 *
 * @param {?object} score      the score-row entry, or null
 * @param {string}  targetType SUNRISE or SUNSET
 * @returns {?string} the event's UTC instant as served, or null
 */
export function eventInstantOf(score, targetType) {
  if (!score) return null;
  return targetType === 'SUNRISE'
    ? (score.blueHourEnd ?? score.goldenHourStart ?? null)
    : (score.goldenHourEnd ?? score.blueHourStart ?? null);
}

/**
 * This window's golden and blue hours, in the order they happen for its own event side.
 *
 * <p>Sunrise runs blue → golden (civil dawn, sunrise, then the sun climbing to +6°); sunset runs
 * golden → blue (the sun falling to the horizon, then civil dusk). The map popup already prints
 * them in exactly this order for exactly this reason, and a drill-down that reversed them would
 * have the same two facts telling two different stories about the same evening.
 *
 * <p>Exported for Ask PhotoCast's "Plan this" (F5): its "Best light" cell reads the identical
 * windows through this function rather than a copy, so the figure there and the row's light line
 * here cannot disagree about one window.
 *
 * @param {?object} score      the score-row entry, or null
 * @param {string}  targetType SUNRISE or SUNSET
 * @returns {?Array<{label: string, range: string}>} ordered windows, or null when neither prints
 */
export function lightWindows(score, targetType) {
  if (!score) return null;
  const golden = lightWindow('golden', score.goldenHourStart, score.goldenHourEnd);
  const blue = lightWindow('blue', score.blueHourStart, score.blueHourEnd);
  const ordered = (targetType === 'SUNRISE' ? [blue, golden] : [golden, blue]).filter(Boolean);
  return ordered.length > 0 ? ordered : null;
}

/**
 * Every slot in an event summary, regioned and unregioned alike — the since-deleted {@code solarEventTimes}' rule.
 *
 * <p>Exported for {@code utils/askModel.js}, whose pick join walks one window's slots rather than
 * building a second index; it must read the same population every index in this file reads.
 */
export function slotsOf(eventSummary) {
  const regioned = (eventSummary?.regions ?? []).flatMap(
    (region) => (region?.slots ?? []).map((slot) => ({ slot, region })),
  );
  return [...regioned, ...(eventSummary?.unregioned ?? []).map((slot) => ({ slot, region: null }))];
}

/** Puts a value under the id key and the name key, first-inserted winning in each. */
function index(byId, byName, locationId, locationName, tail, value) {
  if (locationId != null) {
    const key = `${locationId}|${tail}`;
    if (!byId.has(key)) byId.set(key, value);
  }
  if (locationName) {
    const key = `${locationName}|${tail}`;
    if (!byName.has(key)) byName.set(key, value);
  }
}

/**
 * Every served window of a briefing, in document order, as {@code {date, summary, tail}}.
 *
 * <p>The one walk all four per-location indexes share: a day with no date and a summary with no
 * {@code targetType} are skipped, and {@code tail} is the window half of every index key.
 *
 * @param {Array} days {@code briefing.days}
 * @returns {Array<{date: string, summary: object, tail: string}>}
 */
export function windowsOf(days) {
  const windows = [];
  for (const day of Array.isArray(days) ? days : []) {
    if (!day?.date) continue;
    for (const summary of day.eventSummaries ?? []) {
      if (!summary?.targetType) continue;
      windows.push({ date: day.date, summary, tail: windowTail(day.date, summary.targetType) });
    }
  }
  return windows;
}

/**
 * Builds the {@code {byId, byName}} pair every per-location, per-window index shares.
 *
 * <p>Keys are {@code `${locationId}|${tail}`} and {@code `${name}|${tail}`}, first entry winning in
 * each map ({@link index}'s rule), so a duplicate location in one window resolves to the first.
 *
 * @param {Array} days       {@code briefing.days}
 * @param {function({date: string, summary: object, tail: string}): Iterable<{locationId: *,
 *        locationName: ?string, value: *}>} entriesOf the entries one window contributes
 * @returns {{byId: Map<string, *>, byName: Map<string, *>}}
 */
export function indexByWindow(days, entriesOf) {
  const byId = new Map();
  const byName = new Map();
  for (const window of windowsOf(days)) {
    for (const { locationId, locationName, value } of entriesOf(window) ?? []) {
      index(byId, byName, locationId, locationName, window.tail, value);
    }
  }
  return { byId, byName };
}

/**
 * Each slot's own solar event time and its region's confidence, keyed by location and window.
 *
 * <p><b>Unregioned slots are indexed too</b>, unlike {@code buildWindowSpots}, which drops them.
 * That filter exists so the strip's badge population matches the header star's; this index answers
 * factual questions about one location and has no aggregate to protect. Such a slot carries a null
 * confidence, which is the honest answer — a region's confidence is a fact about a region.
 *
 * @param {Array} days {@code briefing.days}
 * @returns {{byId: Map<string, object>, byName: Map<string, object>}} the two indexes, each valued
 *          {@code {eventTime, confidence, displayVerdict}}
 */
export function buildSlotIndex(days) {
  return indexByWindow(days, ({ summary }) => slotsOf(summary)
    .filter(({ slot }) => slot?.solarEventTime)
    .map(({ slot, region }) => ({
      locationId: slot.locationId,
      locationName: slot.locationName,
      value: {
        eventTime: slot.solarEventTime,
        confidence: region?.confidence ?? null,
        // The BRIEFING slot's own served verdict (unrated-verdict-plan.md U2, Codex review of
        // #1140, round 2). It is carried here, beside the slot's event time, because it is the one
        // place the verdict of a slot the SCORES endpoint has no row for can be read: that endpoint
        // (`EvaluationViewService.buildViews`) drops a `Source.NONE` slot outright, and a weather
        // GO/MARGINAL slot with no Claude result is exactly that — yet the briefing serves it as
        // `UNRATED`. The place card reads it as the FALLBACK behind the
        // score row's own verdict ({@link slotVerdictOf} states the precedence). Fail-soft: a slot
        // with no field (a legacy payload) or a non-string is null.
        displayVerdict: typeof slot.displayVerdict === 'string' && slot.displayVerdict !== ''
          ? slot.displayVerdict
          : null,
        // The served sky and the weather numbers behind the place card's conditions box (sky-symbols-plan.md, SK2). The wire
        // names, each `?? null`: a slot with no weather draws no symbol and never a 0 bar.
        sky: slot.sky ?? null,
        precipitationMm: slot.precipitationMm ?? null,
        temperatureCelsius: slot.temperatureCelsius ?? null,
        apparentTemperatureCelsius: slot.apparentTemperatureCelsius ?? null,
        windSpeedMs: slot.windSpeedMs ?? null,
        // With the temperature and wind, the one weather set the place card prints from the slot
        // (ux-findings-plan.md F7). Absent on a slot cached before the two fields existed.
        windDirectionDegrees: slot.windDirectionDegrees ?? null,
        precipitationProbabilityPercent: slot.precipitationProbabilityPercent ?? null,
      },
    })));
}

/**
 * The tide fields that need more than the water: the Pro tide score (0-100) and, off the window's slot, its combined
 * rating and sky score, which the place card's breakdown checks against the printed star. A window the honesty filter
 * blanked has no slot, so both read as none.
 */
function ratedTideFields(fact, slot) {
  return {
    tideMatch: fact.tideMatch ?? null,
    slotRating: slot?.claudeRating ?? null,
    skyRating: slot?.skyRating ?? null,
  };
}

/**
 * Each coastal location's map-tab tide facts per window — BOTH axes CLAUDE.md's two-tide-axes rule
 * keeps apart, carried side by side rather than folded into one answer, keyed exactly like
 * {@link buildSlotIndex} so `MapView`/`MapCallout` read it through the same {@link lookupForWindow}.
 *
 * <p>⚠️ <b>Reads {@code window.tideFacts}, not slots</b>
 * (docs/engineering/window-tide-facts-plan.md). A slot exists only where Claude coverage does —
 * {@code BriefingHonestyFilter} empties a zero-coverage region's slot list, which is the designed
 * state of every unscored window — while tide comes from stored tide tables and has nothing to do
 * with Claude. Each served fact is flat ({@code tideState}, {@code tideAligned},
 * {@code tideOnTheLight}, {@code nearestSolarOffsetPhrase}, {@code tideLevel},
 * {@code tideDirection}, {@code tideHeight}, {@code tideShortfall}, {@code tideFitPhrase}). A payload
 * with no {@code tideFacts} gives an empty index and there is NO fallback to slots. The two
 * evaluation-side field, {@code skyRating}, lives on the slot, so it is
 * joined from the same window's slot (id first, then name) and reads as "no sky rating"
 * when the window has none. The two wire fields with no reader on any arm of
 * this increment ({@code nearestSolarOffsetMinutes}, {@code nearestExtremeKind}) stay unindexed —
 * the chip, tooltip, callout and strip only ever need the already-formatted phrase — so this INDEX
 * carries only what is read; the wire keeps serving both regardless.
 *
 * <p>⚠️ <b>The tide-window increment (T3) adds {@code aligned} to this index, and that does NOT
 * revive the conflation the two-axes rule forbids.</b> The rule bans answering the ON-THE-LIGHT
 * question ("does an extreme land on the light") WITH the PREFERENCE answer ("is it the water this
 * spot wants") — they disagree exactly where a HIGH-wanting spot has LOW water on the light, and
 * folding one into the other is the defect the rule exists to stop. This increment's readers WILL
 * be (the map chip's glyph/ring/tiebreak, the tooltip, the callout block, the card block, the tide
 * strip — none of them wired to this field yet; T3 is plumbing only, "no visible change") asking the
 * PREFERENCE question ON PURPOSE — "is the tide right for this spot" is what {@code tideAligned}
 * answers, so reading it here answers the axis it was built for, not the other one wearing its
 * clothes. {@code onTheLight}/{@code phrase} survive unchanged, for the offset clause inside
 * {@code fitPhrase} alone (tide-window-plan.md §1 #6) — no caller may read one axis's field to
 * answer the other's question.
 *
 * <p>Every coastal slot with a served {@code tideState} is indexed now, not only one with a
 * derivable on-the-light fact: a location whose nearest extreme is too far to name a landing still
 * has a preference answer, and the map's dimming feature (T4) needs that slot in the index even
 * when {@code onTheLight} is null — the case the old {@code tideOnTheLight}-gated skip dropped. A
 * slot with NO {@code tideState} at all (inland, or the location carries no stored extremes near
 * this event) is still SKIPPED rather than indexed as a miss: a missing entry and a served
 * {@code miss} are different claims, and only the deriver knows which is true.
 *
 * <p>⚠️ <b>{@code skyRating} rides this index too, added with the tide gate lift (2026-09-18,
 * tide-window-plan.md §6 Q1)</b> — the sky visitor's own component score, with no tide
 * contribution averaged into it (unlike the served, combined {@code claudeRating} every other
 * rating surface reads). It lives here rather than in {@link buildScoreIndex} because it is a
 * TIDE-FIT fact in the sense that matters to a reader: it exists to answer "was the light itself
 * good, whatever the water did", which is precisely the question the card's tide row asks. Folding it into the rating index would put a
 * tide-adjacent figure beside a scoreRows shape ({@code buildScoreIndex}) that search results also
 * populate from a different backend source with no {@code skyRating} of its own.
 *
 * @param {Array} days {@code briefing.days}
 * @returns {{byId: Map<string, object>, byName: Map<string, object>}} the two indexes, each valued
 *          {@code {aligned, state, onTheLight, phrase, level, direction, height, shortfall,
 *          fitPhrase, tideMatch, slotRating, skyRating}} — {@code state} is the served {@code tideState}
 *          (HIGH/MID/LOW), so a reader can ask WHICH want an alignment satisfied, not only that
 *          one did
 */
export function buildTideAlignmentIndex(days) {
  return indexByWindow(days, ({ summary }) => {
    // A payload with no `tideFacts` (a pre-deploy cache, an inland-only window) is an empty index,
    // never a fallback to slots: two sources would hide a missing-facts bug.
    const facts = summary?.window?.tideFacts;
    if (!Array.isArray(facts) || facts.length === 0) return [];
    // The slot join for the two evaluation-side fields, built once per window.
    const slotById = new Map();
    const slotByName = new Map();
    for (const { slot } of slotsOf(summary)) {
      if (slot?.locationId != null && !slotById.has(slot.locationId)) slotById.set(slot.locationId, slot);
      if (slot?.locationName && !slotByName.has(slot.locationName)) slotByName.set(slot.locationName, slot);
    }
    return facts
      .filter((fact) => fact?.tideState != null)
      .map((fact) => {
        const slot = (fact.locationId != null ? slotById.get(fact.locationId) : undefined)
          ?? (fact.locationName ? slotByName.get(fact.locationName) : undefined);
        return {
          locationId: fact.locationId,
          locationName: fact.locationName,
          value: {
            // Absent/null `tideAligned` is "unknown, no fit claim" (null), never a served miss (false).
            aligned: fact.tideAligned ?? null,
            // The served HIGH/MID/LOW state itself, beside the aggregate `aligned`: a spot wanting
            // {HIGH, LOW} is `aligned` in a LOW window too, so a scan for "the next HIGH window" has
            // to read WHICH water the alignment was to (a Codex P1 on #878).
            state: fact.tideState,
            // Nullable: a genuine `false` and "no nearby extreme to name" are different claims.
            onTheLight: fact.tideOnTheLight ?? null,
            phrase: fact.nearestSolarOffsetPhrase ?? null,
            level: fact.tideLevel ?? null,
            direction: fact.tideDirection ?? null,
            height: fact.tideHeight ?? null,
            shortfall: fact.tideShortfall ?? null,
            fitPhrase: fact.tideFitPhrase ?? null,
            ...ratedTideFields(fact, slot),
          },
        };
      });
  });
}

/**
 * Each location's lunar eclipse sight per window — the per-window eclipse source (L4,
 * `docs/engineering/lunar-eclipse-plan.md` §2.7), keyed exactly like {@link buildSlotIndex} so
 * a caller reads it through the same {@link lookupForWindow} every other
 * per-location, per-window fact in this file goes through.
 *
 * <p>Reads {@code BriefingSlot.eclipse} (the served {@code EclipseSight}, {@code NON_NULL} on the
 * wire) straight off each slot. A slot outside the eclipse's own window — or any night with no
 * catalogued or simulated eclipse at all — carries no field and is simply skipped, the same "a
 * missing entry means eligible-or-unknown, never a fabricated miss" rule.
 *
 * @param {Array} days {@code briefing.days}
 * @returns {{byId: Map<string, object>, byName: Map<string, object>}} the two indexes, each valued
 *          the served {@code EclipseSight} object verbatim
 */
export function buildEclipseIndex(days) {
  return indexByWindow(days, ({ summary }) => slotsOf(summary)
    .filter(({ slot }) => slot?.eclipse)
    .map(({ slot }) => ({
      locationId: slot.locationId,
      locationName: slot.locationName,
      value: slot.eclipse,
    })));
}

/**
 * The word a SLOT with no rating of its own prints once its ratings source HAS answered — the one
 * home of the three-way choice, read by the place card's window row and verdict
 * (unrated-verdict-plan.md U2; the Codex review of #1140, P1).
 *
 * <p>Why it exists: U2 gave the client a slot-level vocabulary ({@code SLOT_VERDICT_LABEL}) and
 * wired only Ask's pick card to it, so the two surfaces that looked at ONE place's windows (the since-deleted
 * sheet and the callout) still hardcoded "Not scored yet" for every unrated slot. For a slot the weather
 * screen passed and no rating called, that is a false statement ("nothing has looked yet" — the
 * pipeline did look, and the server now says UNRATED); for a weather stand-down it hid a decision
 * the place was never asked to rate. The server already serves the answer
 * per slot ({@code LocationEvaluationView.displayVerdict}); this reads it, deriving nothing.
 *
 * <ul>
 *   <li>{@code UNRATED} → "Not rated" (the weather passed it; no rating called it).</li>
 *   <li>{@code STAND_DOWN} → "Stood down" — for a slot with no rating the stand-down is the whole
 *       fact: the model was never asked, so it is not a 1-2 star "Poor". (Region and window levels
 *       still print "Poor" for a mix of low ratings; this is the single unrated slot.)</li>
 *   <li>Anything else — {@code AWAITING}, null, a legacy row with no field, a verdict this build
 *       does not know, even a rated verdict on a row whose rating was out of bounds — keeps
 *       "Not scored yet": unknown never claims more than it knew.</li>
 * </ul>
 *
 * @param {?string} displayVerdict the score row's served {@code displayVerdict}, or null
 * @returns {string} the word to print for an unrated slot
 */
export function unratedSlotWord(displayVerdict) {
  if (displayVerdict === 'STAND_DOWN') return 'Stood down';
  return displayVerdict === 'UNRATED' ? SLOT_VERDICT_LABEL[displayVerdict] : 'Not scored yet';
}

/**
 * Which served verdict a slot's unrated word is chosen from — the one home of the PRECEDENCE
 * (unrated-verdict-plan.md U2; the Codex review of #1140, round 2, P1).
 *
 * <p>A slot's verdict can come from two reads, and neither alone is complete:
 * <ol>
 *   <li><b>The score row's {@code displayVerdict}</b> ({@code GET /api/briefing/evaluate/scores}) —
 *       wins whenever the scores source HAS a row for the slot. It is the retraction-aware, more
 *       recent read: it can say {@code STAND_DOWN} for a triage row the briefing still shows
 *       otherwise, and a nightly stability skip's retraction has already been applied to it.</li>
 *   <li><b>The briefing slot's {@code displayVerdict}</b> ({@code GET /api/briefing}) — the
 *       fallback for the one case the scores endpoint cannot express: a weather GO/MARGINAL slot
 *       with no Claude result has NO score row at all ({@code EvaluationViewService.mergeToView}
 *       emits only rated verdicts, a triage {@code STAND_DOWN}, or {@code Source.NONE}, and
 *       {@code buildViews} drops NONE), so reading the score row alone could never print
 *       "Not rated" — the state the first cut of this fix was written for.</li>
 * </ol>
 * Neither: null, which {@link unratedSlotWord} reads as "Not scored yet" (unknown never claims more
 * than it knew). This only chooses WHICH verdict speaks once the ratings source has answered; the
 * callers' loading gates (`scoresKnown` / `ratingKnown`) still decide WHETHER anything is printed.
 *
 * @param {?object} score the slot's score-index entry ({@link buildScoreIndex}), or null
 * @param {?object} slot  the slot's briefing-index entry ({@link buildSlotIndex}), or null
 * @returns {?string} the verdict to feed {@link unratedSlotWord}
 */
export function slotVerdictOf(score, slot) {
  return score?.displayVerdict ?? slot?.displayVerdict ?? null;
}

/**
 * Each location's rating and "why" per window, from the RAW score rows.
 *
 * <p>Not the provider's {@code scoreIndex} — see the module comment for the defect that cost.
 * {@code rating} is bounded here rather than at the render, mirroring {@code buildWindowSpots}: a
 * value outside 1–5 would otherwise reach {@code spotBadgeStyle}, which clamps, and paint a badge
 * for a rating the pipeline never produced.
 *
 * <p>Also carries {@code fierySky}/{@code goldenHour} (location-sheet superset plan, Phase 1) —
 * the same two 0–100 model outputs, bounded here the same way
 * {@code rating} is: an out-of-range or non-integer value is discarded rather than reaching
 * {@link ScoreBar}, which clamps and would otherwise draw a bar for a number the pipeline never
 * produced.
 *
 * <p>And the four golden/blue hour boundaries (Phase 2), kept RAW here — UTC ISO strings exactly as
 * the backend serves them — because this index is the join and formatting is the render's job. They
 * are turned into UK clock times once, by {@link lightWindows}. Unlike the scores there is no range
 * to bound: an unparseable string produces no clock time and therefore no line, which is the same
 * discard by a different mechanism.
 *
 * @param {Array} scoreRows raw {@code LocationEvaluationView} rows
 * <p>And the slot's served {@code displayVerdict} (unrated-verdict-plan.md U2, Codex review of
 * #1140), kept beside the rating as the raw string: it is what lets a row with NO rating say
 * "Not rated" / "Stood down" / "Not scored yet" by the slot's own served word ({@link unratedSlotWord})
 * instead of one hardcoded phrase. Fail-soft: a legacy row with no field, or a non-string, is null,
 * which reads "Not scored yet" as before.
 *
 * @returns {{byId: Map<string, object>, byName: Map<string, object>}} valued
 *          {@code {rating, displayVerdict, summary, fierySky, goldenHour, goldenHourStart,
 *          goldenHourEnd, blueHourStart, blueHourEnd}}
 */
export function buildScoreIndex(scoreRows) {
  const byId = new Map();
  const byName = new Map();
  for (const row of Array.isArray(scoreRows) ? scoreRows : []) {
    if (!row?.date || !row?.targetType) continue;
    const rating = Number.isInteger(row.rating)
      && row.rating >= MIN_RATING && row.rating <= MAX_RATING
      ? row.rating
      : null;
    const summary = typeof row.summary === 'string' && row.summary.trim() !== ''
      ? row.summary.trim()
      : null;
    const fierySky = boundedScore(row.fierySkyPotential);
    const goldenHour = boundedScore(row.goldenHourPotential);
    index(byId, byName, row.locationId, row.locationName,
      windowTail(row.date, row.targetType), {
        rating,
        displayVerdict: typeof row.displayVerdict === 'string' && row.displayVerdict !== ''
          ? row.displayVerdict
          : null,
        summary,
        fierySky,
        goldenHour,
        // The place card's stamp (one-place-card-plan.md §5): when this score was made and by which model.
        evaluatedAt: isoOrNull(row.evaluatedAt),
        evaluationModel: typeof row.evaluationModel === 'string' ? row.evaluationModel : null,
        goldenHourStart: isoOrNull(row.goldenHourStart),
        goldenHourEnd: isoOrNull(row.goldenHourEnd),
        blueHourStart: isoOrNull(row.blueHourStart),
        blueHourEnd: isoOrNull(row.blueHourEnd),
      });
  }
  return { byId, byName };
}

/**
 * One location's entry in either index, or null.
 *
 * <p>Id first, and an id hit <b>ends</b> the lookup — {@code buildHeatSpots} states the same rule:
 * id-first only means anything if falling through is impossible once the authoritative key has
 * answered.
 *
 * @param {?object} idx        from {@link buildSlotIndex} or {@link buildScoreIndex}
 * @param {*}       locationId the location's id, or null
 * @param {?string} name       the location's display name
 * @param {string}  date       the window's date
 * @param {string}  targetType SUNRISE or SUNSET
 * @returns {?object} the entry, or null
 */
export function lookupForWindow(idx, locationId, name, date, targetType) {
  if (!idx) return null;
  const tail = windowTail(date, targetType);
  if (locationId != null) {
    const hit = idx.byId?.get(`${locationId}|${tail}`);
    if (hit !== undefined) return hit;
  }
  return (name ? idx.byName?.get(`${name}|${tail}`) : undefined) ?? null;
}

/**
 * What the Met Office warnings need to know about one place's solar window: its stored forecast row (when it has
 * one) and the fallback event instant for a place with no stored row, which is that place's own briefing slot's
 * {@code eventTime}, else the instant recovered from its own score row. The map callout and the map's warning chip
 * both call this, so the two can never match one place at different instants (weather-warnings-plan.md W2, W4).
 *
 * @param {?object} location the place ({@code id}, {@code name}, {@code forecastsByDate})
 * @param {{date: string, eventType: string}} event the solar window
 * @param {?object} slotIndex {@link buildSlotIndex}'s result, or null
 * @param {?object} scoreIndex {@link buildScoreIndex}'s result, or null
 * @returns {{row: ?object, eventIso: ?string}}
 */
export function warningInputsFor(location, event, slotIndex, scoreIndex) {
  if (!location || !event) return { row: null, eventIso: null };
  const row = location.forecastsByDate?.get?.(event.date)?.[String(event.eventType).toLowerCase()] ?? null;
  const slot = lookupForWindow(slotIndex, location.id, location.name, event.date, event.eventType);
  const score = lookupForWindow(scoreIndex, location.id, location.name, event.date, event.eventType);
  return { row, eventIso: slot?.eventTime ?? eventInstantOf(score, event.eventType) };
}

/**
 * Three-letter weekday for a date — the strip's own {@code calDow}, which is module-private there.
 *
 * <p>Noon UTC <b>and</b> {@code timeZone: 'UTC'}: the pair is what keeps the answer off the reader's
 * calendar. Noon alone survives every offset for the date's own day, and the explicit zone is what
 * stops {@code toLocaleDateString} reading the device's — east of UTC by more than twelve hours,
 * noon UTC is the following day, and the departure's day word would name the wrong night on the one
 * surface that exists to name it. Covered in {@code locationSheetAbroad.test.js}, which is pinned to
 * a zone east of the UK for exactly this.
 *
 * <p>Exported since map-tab-v2-plan.md §3 P9: the callout's own leave-by fact marks a midnight
 * crossing with the identical day word rather than authoring a second formatter for the same rule.
 */
export function shortDow(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`)
    .toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
}

/**
 * The departure for a spot, with the day marker named — {@code leaveByParts} plus the one word a
 * renderer needs to print it.
 *
 * <p>Named here rather than in the component so the ONE thing a renderer has to do with it is print
 * it. {@code dayWord} is null exactly when the departure shares the event's UK day. Exported because
 * Ask PhotoCast's "Plan this" (F5) shows the same departure in its "Leave home" cell: one function,
 * so the cell and the place card cannot answer differently for the same fixture.
 *
 * @param {string|Date|null} eventTimeUtc the slot's own {@code solarEventTime}
 * @param {?number} driveMinutes the drive to the spot (the caller chooses whose: the map's origin,
 *        Ask's home)
 * @returns {?{time: string, date: string, sameDay: boolean, dayWord: ?string}} or null on the terms
 *          {@code leaveByParts} answers null
 */
export function departureWithDay(eventTimeUtc, driveMinutes) {
  const parts = leaveByParts(eventTimeUtc, driveMinutes);
  return parts && { ...parts, dayWord: parts.sameDay ? null : shortDow(parts.date) };
}

/**
 * What the "outside" badge says, which is never just "outside your plan".
 *
 * <p>Exported since M3 because the search dropdown makes the same claim on the same rows, and the
 * bundle's own copy for it there ("outside your plan") is the vague form this function exists to
 * refuse — a reader who has moved the origin needs to know WHICH plan. One vocabulary, two
 * surfaces, so a place is never "outside your 3h area" on one and "outside your plan" on another.
 *
 * @param {?object} origin the origin descriptor, or null for home
 * @returns {string} the badge's words
 */
export function outsideLabel(origin) {
  return origin
    ? `outside ${origin.name}`
    : `outside your ${formatDriveDuration(GLANCE_MINUTES)} area`;
}
