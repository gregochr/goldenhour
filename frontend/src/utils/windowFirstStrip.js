import { formatTime, getEventTime } from './briefingDisplay.js';
import { eventWord } from './windowFirstCards.js';
import { eventName } from './dayNames.js';
import { formatDate } from './intlFormat.js';

/**
 * The heat strip's thumbnail descriptors — one per rendered solar window, in the payload's own
 * chronological order.
 *
 * <h2>It is a fold over two lists, not a third derivation of the forecast</h2>
 *
 * <p>Everything a card says about a window — its verdict word, its time, which of the forecast's
 * two picks it carries, its spot pool — is already on {@code buildWindowCards}' descriptor for it,
 * and re-deriving any of it here would give the strip and the card it opens two chances to
 * disagree about the same night. So the fold is over {@code upcomingEvents} (which is the list the
 * strip must show, travel days included) with the cards looked up by key, and the only thing this
 * module computes that no card carries is the calendar abbreviation — which since M1 is drawn once
 * per COLUMN, in the matrix's day header, rather than once per card.
 *
 * <p><b>Away days keep their slot.</b> {@code buildWindowCards} drops them — a travel day's slots
 * are collected but never evaluated, so a card would read "Poor" about a day nothing was forecast
 * for — but the strip is a picture of the <em>week</em>, and a missing thumbnail would silently
 * renumber the shape of it. The away thumbnail therefore renders with no verdict and the arm's own
 * word for the state ("Not forecast", from {@code windowFirstAway.js}) rather than a verdict word
 * the payload never produced.
 *
 * <p><b>The sun times survive an away day, and that is deliberate</b> — the same call P4c made for
 * the rail tile this strip replaces. Sunrise and sunset are almanac, true whether or not a forecast
 * ran, so they come from the event summary directly when there is no card to read them off.
 */

/**
 * Three-letter weekday for the matrix's day header ("Sat"). Upper-cased by the stylesheet.
 *
 * <p>Exported so any date tile draws the same abbreviation from the same
 * function — a dialog naming a different day from the card that opened it is exactly the class of
 * defect a second spelling produces.
 */
export function calDow(dateStr) {
  return formatDate(new Date(`${dateStr}T12:00:00Z`), 'en-GB', { weekday: 'short', timeZone: 'UTC' });
}

/**
 * The arm's word for a window on a day nobody forecast.
 *
 * <p>Not invented here — §6 bans new vocabulary — but not imported either, and the difference is
 * worth stating because an earlier version of this comment claimed it was. {@code windowFirstAway.js}
 * exports no such constant; it uses the phrase in prose, and the retired away ROW built its own
 * literal ("n windows not forecast"). This is the only site that names it, so another should
 * import THIS rather than write a new string.
 */
export const AWAY_STATE_LABEL = 'Not forecast';

/** Stands in for a missing card, so each group below reads {@code card.x} with no guard of its own. */
const NO_CARD = Object.freeze({});

/**
 * The event summary a window with no card takes its sun time from.
 *
 * <p>Only reached when there is no card — i.e. on an away day — so the lookup costs nothing on
 * the ordinary path. The card's own time is the window projection's answer and is preferred
 * for exactly the reason `buildWindowCards` prefers it.
 */
function awayEventSummary(card, briefingDays, date, targetType) {
  if (card) return null;
  return ((briefingDays || []).find((d) => d.date === date)?.eventSummaries || [])
    .find((e) => e.targetType === targetType);
}

/**
 * The window's name and time. Takes the REAL card (or null), never {@link NO_CARD}.
 *
 * <p>A kicker leads with the event in lower case ("Tonight sunset"), the one-formatter form (Fell F5a);
 * otherwise `when` already is "Tomorrow sunrise". The strip and the card name one window with one string. Without a
 * card ("Tomorrow sunrise") is built the same way `buildWindowCards` builds its non-lead form — an away day is never
 * the lead.
 */
function windowName(card, es, date, targetType, todayStr) {
  if (!card) {
    return {
      label: eventName(date, eventWord(targetType), todayStr),
      time: formatTime(es ? getEventTime(es) : null) || '',
    };
  }
  return { label: card.kicker ? `${card.kicker} ${eventWord(targetType)}` : card.when, time: card.time };
}

/** The verdict word and the figures beside it, blanked where an away day needs it. */
function verdictFields(card, away) {
  return {
    // Null verdict is the away state, and it is what stops the thumbnail taking a verdict
    // colour. A live window with no card cannot happen — `buildWindowCards` builds one for every
    // non-travel event — so the fallback is defensive rather than a branch the payload reaches.
    verdict: away ? null : (card.verdict ?? 'AWAITING'),
    verdictLabel: away ? AWAY_STATE_LABEL : (card.verdictLabel ?? 'Not scored'),
    // The payload's own answer to "is anything in this window rated" — null means nothing is,
    // which is why the card header omits its star rather than printing a placeholder. Carried
    // here because the thumbnail's unscored mark asks exactly that question, and this fold's
    // rule is that a thumbnail says nothing its card does not already say.
    //
    // ⚠️ It is the WINDOW's served best, never re-derived from a gated set — `windowFirstCards`
    // records why at length. So the mark cannot move when the reader touches the reach tier or
    // the rating floor, which would be a quality control silently relabelling the forecast.
    bestRating: card.bestRating ?? null,
    // The served mean of the region whose verdict WORD this card wears, which gates the face's count beside it
    // (plan-card-verdict-honesty-plan.md H1). Folded from the card — which
    // already selected the region in the projector's order and re-pointed it when away — never
    // re-picked here, so the word and the figure cannot name two regions. Null is silence.
    topMeanRating: card.topMeanRating ?? null,
    // The part of that mean the card may PRINT: null unless the top region is verdict-eligible
    // (review F1) — a triage-fallback word has no mean behind it, and the face, the spoken
    // sentence and the H2 "beyond the tier" line all read THIS, never `topMeanRating`.
    verdictMean: card.verdictMean ?? null,
    // The served "k of n places worth it" of the same record.
    worthItCount: card.worthItCount ?? null,
    placeCount: card.placeCount ?? null,
    countRegion: card.countRegion ?? null,
    // Why the window was not scored (H4, unscored-reason-card-plan.md): the face prints the reason's short word
    // where the mean would sit. Folded from the card, never re-derived. Away cells print no note.
    blankedReason: away ? null : (card.blankedReason ?? null),
    // The served sky behind a weather stand-down (rest-line-plan.md), nulled when away as the reason is.
    blankedSky: away ? null : (card.blankedSky ?? null),
  };
}

/** The forecast's own pick, and the thin-sample promise that only stands in where there is none. */
function pickFields(card, away) {
  return {
    // The forecast's own pick, served on the window projection — never a client-side "which of
    // these six looks best" (plan §2.12). At most two picks exist across the whole forecast, and
    // the matrix rides BOTH on the card's border as legends, so the kind is carried rather than
    // a boolean for the Best one alone.
    //
    // ⚠️ It is withheld when an away origin has scoped the pick's region out — `buildWindowCards`
    // does that, and this fold must not reconstruct one. An away plan showing no legend at all is
    // the accepted deviation (plan-matrix D-5).
    pickKind: card.pick?.kind ?? null,
    // A rated-highly-but-thin "Worth it" (served per region, folded from the card). Never a pick: it takes the
    // notch only where `pickKind` is null. An away cell has no card and says nothing.
    earlyPromise: !away && card.earlyPromise === true,
    // ⚠️ **The pick's own REGION, carried since map-landing-plan.md §3 L6.** The kind alone is all
    // a WINDOW-subject medallion needs, which is what this fold's own comment used to say and why
    // the region was dropped — but the map's region panel puts the same medallion in a header
    // whose subject is a REGION, and there `◎ Best bet` beside a region the pick does not name is
    // a false claim about that region. `buildWindowCards` already withholds the whole pick when an
    // away origin has scoped its region out, so this is null in exactly the cases the kind is.
    pickRegion: card.pick?.regionName ?? null,
    // The pick's PLACE, folded for the This week bar's "best Fri sunrise, Crimdon Beach, Worth it" (screen-spec D3): the
    // served location, and the rating of that place's own slot, never the card's `bestRating` and never a lookup in
    // the detail index. Null when the pick names no place or its slot carries no rating.
    pickLocationId: card.pick?.locationId ?? null,
    pickLocationName: card.pick?.locationName ?? null,
    pickRating: card.pick?.rating ?? null,
  };
}

/**
 * The reach-scoped headline's facts (reach-scoped-card-plan R2), folded like everything else here and present
 * ONLY when the card wears one, so a card without it is the object it always was. `verdictScope` is what the
 * scope line, the spoken sentence and the search row print; `regionVerdict`/`regionVerdictMean` are the served
 * region-wide word and mean that H2's "beyond the tier" line needs;
 * The Map's window control reads `confidence` and `pickKind`, which follow the tier too (R3).
 */
function scopeFields(card) {
  if (!card.verdictScope) return {};
  return {
    verdictScope: card.verdictScope,
    regionVerdict: card.regionVerdict ?? null,
    regionVerdictMean: card.regionVerdictMean ?? null,
    regionHotRegionName: card.regionHotRegionName ?? null,
  };
}

/**
 * Met Office weather warnings (weather-warnings-plan.md W3), folded from the card only when there is one (none on
 * an away day, where nothing is matched): the window's event instant, the served overlay ids and the ids of the
 * window's own places. The strip's lanes and marker match these against the polled list; a rating never reads them.
 * An away cell has no card: its served instant rides beside instead, for a last-resort
 * clock (its `time` may become the base's, `withBaseTimes`). Never `eventIso`, which warnings match on.
 *
 * <p>Takes the REAL card (or null), never {@link NO_CARD}.
 */
function warningFields(card, es) {
  if (!card) return { awayEventIso: es ? getEventTime(es) : null };
  return {
    eventIso: card.eventIso ?? null,
    warningIds: card.warningIds ?? [],
    placeIds: card.placeIds ?? [],
  };
}

/**
 * A shaped (Lite) body's facts about the reader's picks, folded from the card and present only there (S5b-1): the
 * Best row asks `picksScoped` to tell a pool emptied by the picks from one emptied by the reach tier, `emptyPicksRow`
 * whether that emptied pool may be spoken for, and the thumbnail names how many places lie outside. Never on a
 * Pro, Admin or flag-off card.
 */
function picksFields(card) {
  if (card.picksScoped !== true) return {};
  return {
    picksScoped: true,
    emptyPicksRow: card.emptyPicksRow === true,
    outsideCount: card.outsideCount ?? 0,
  };
}

/** What the reach tier measured and removed, and the best place it left. */
function reachFields(card) {
  return {
    // Whether a drive time exists for the reach tier to have gated on — one boolean, folded like
    // everything else here rather than re-derived from a second copy of `allSpots`. It decides
    // whether this card's own empty-pool words may say "in reach" at all; see
    // `buildWindowCards` for the rule. False on an away day, which has no card and so no scope.
    reachMeasured: Boolean(card.reachMeasured),
    // The active tier's minutes (null under "Any" and on an away day) — folded like
    // `reachMeasured`, for the H2 "region · beyond 45 min" line (plan-card-verdict-honesty-plan.md).
    reachLimitMinutes: card.reachLimitMinutes ?? null,
    // The two unroutable-aware counts and the base name, folded like `reachMeasured` (reach-scoped-card-plan
    // D1): the Best row's "beyond" line reads them. Zero/null on an away day (no card).
    reachUnroutableRemoved: card.reachUnroutableRemoved ?? 0,
    reachFarRemoved: card.reachFarRemoved ?? 0,
    // How many places the lens chose from, folded for `reachActed`: the empty-pool "in reach" words need a
    // finite tier to have been over something.
    reachTotal: card.reachTotal ?? 0,
    reachOriginName: card.reachOriginName ?? null,
    bestReach: card.bestReach ?? null,
    // Folded beside `bestReach` (the fold passes no unknown field through): a neighbour outlier
    // was skipped and nothing clears the named floor, so the line says "no clear pick".
    bestReachWithheld: card.bestReachWithheld === true,
  };
}

/** The night's topics, the card's leading region and its served tide. */
function topicFields(card) {
  return {
    // The payload's own list, unfiltered, so the matrix names every topic on the night — the
    // design's "nothing is collapsed behind a +2". ⚠️ There WAS a post-promotion `card.badges`
    // beside it, and this comment used to point at it; the snow-row promotion and that remainder
    // list both died at M2, so nothing carries one now and a reader sent looking for it finds
    // nothing.
    badges: card.allBadges ?? [],
    // Folded like everything else here, never a fresh argmax (field-geography plan §2.3). The
    // strip never sees `buildWindowCards`' output directly — this fold is the only place a field
    // added there reaches the thumbnail, and a field-geography-specific test pins that this one
    // survives the fold, because the component tests hand fixture cards straight in and cannot
    // see one dropped here.
    hotRegionName: card.hotRegionName ?? null,
    // Folded like everything else here (tide-window-plan.md T6) — the strip never sees
    // `buildWindowCards`' output directly, so this is the one place the raw served
    // `BriefingWindowTide` on the card can reach `WindowFirstMapPane`'s own `heat.windows`
    // mapper, which is where `mapEvents.js#solarRow` reads it from in turn. Null, never absent,
    // on an away day (no card) exactly like every other folded field above.
    tide: card.tide ?? null,
  };
}

/**
 * Builds one descriptor per rendered window.
 *
 * @param {Array}  upcomingEvents [{date, targetType}] — the rendered windows, in order
 * @param {Array}  windowCards    descriptors from {@code buildWindowCards} (away days absent)
 * @param {?Set}   travelDayDates dates the operator is away
 * @param {Array}  briefingDays   {@code briefing.days}, for an away window's own sun time
 * @param {string} todayStr       today's ISO date in Europe/London
 * @returns {Array<{key: string, date: string, targetType: string, dow: string, sunrise: boolean,
 *   label: string, time: string, verdict: ?string, verdictLabel: string, bestRating: ?number,
 *   pickKind: ?string, away: boolean, confidence: ?string, movement: ?object, pool: Array,
 *   reachMeasured: boolean, reachUnroutableRemoved: number,
 *   reachFarRemoved: number, reachTotal: number, reachOriginName: ?string, bestReach: ?object, badges: Array,
 *   hotRegionName: ?string, tide: ?object}>} descriptors
 */
export function buildHeatStripCards(
  upcomingEvents, windowCards, travelDayDates, briefingDays, todayStr,
) {
  const byKey = new Map((windowCards || []).map((card) => [card.key, card]));
  return (upcomingEvents || []).map(({ date, targetType }) => {
    const card = byKey.get(`${date}:${targetType}`) || null;
    const fields = card ?? NO_CARD;
    const away = Boolean(travelDayDates?.has(date));
    const es = awayEventSummary(card, briefingDays, date, targetType);
    return {
      key: `${date}:${targetType}`,
      date,
      targetType,
      dow: calDow(date),
      // The arrow is a direction, not an event name: the accessible name spells the event out, so
      // this is free to be the glyph the design draws.
      sunrise: targetType === 'SUNRISE',
      ...windowName(card, es, date, targetType, todayStr),
      ...verdictFields(fields, away),
      ...pickFields(fields, away),
      away,
      ...scopeFields(fields),
      // Feeds the kernel's haze through `confidenceScalar`, so the picture and the card's badge
      // decay by the same number (plan D3).
      confidence: fields.confidence ?? null,
      // Folded from the card like everything else here, never re-derived: the card already picked
      // this window's leading region to rank it, and picking one again would give the thumbnail's
      // chip and the card's own order two chances to name different regions.
      //
      // Suppressed on an away day — the pipeline skips evaluation there, so a build that wrote a
      // snapshot for it wrote nothing to move, and a chip would state a change on a night nobody
      // forecast. This is the same rule the verdict and the Best-bet flag already follow, and it is
      // not merely defensive: `buildWindowCards` drops away days, so `card` is null
      // and the fold would resolve to null anyway — stating it keeps the reason where a future
      // away-day card would land.
      movement: away ? null : (fields.movement ?? null),
      // The card's reach-gated, pre-floor pool and its head, folded like everything else here.
      // The matrix's spread histogram and its best-reachable line are both measured over this ONE
      // list, which is the design's own requirement that the picture, the line and the list below
      // share a pool — and `buildWindowCards` is the single place it is built.
      //
      // Empty on an away day: there is no card, so there is no pool, and the away cell draws
      // neither element rather than an empty histogram claiming nothing is in reach.
      pool: fields.pool ?? [],
      ...warningFields(card, es),
      ...picksFields(fields),
      ...reachFields(fields),
      ...topicFields(fields),
    };
  });
}
