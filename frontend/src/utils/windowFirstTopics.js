import { windowKey } from './windowKeys.js';
import { compareText } from './compareText.js';

/**
 * The window ↔ hot-topic join, and the one filter the client is allowed to apply to it.
 *
 * <h2>Two rules, one util (plan-matrix §4 A8)</h2>
 *
 * <p>The v3 card names every topic landing on its night, and the topic rows add each topic's
 * science note and scope line. Both need the same two things, so both read this module — a second
 * copy of either rule is how one surface silently disagrees with the other.
 *
 * <h3>Rule 1 — the join replicates {@code PlanWindowProjector.keysFor} exactly</h3>
 *
 * <p>A badge on window {@code (date, targetType)} matches a {@code hotTopics} entry whose served
 * {@code eventType} + {@code date} bucket onto that window: {@code SUNRISE} → {@code (date,
 * SUNRISE)}, {@code SUNSET} → {@code (date, SUNSET)}, and {@code NIGHT} → <b>both</b>
 * {@code (date, SUNSET)} and {@code (date + 1, SUNRISE)}.
 *
 * <p>⚠️ <b>That last case is the one an obvious implementation loses.</b> A naive
 * {@code topic.date === card.date} equality drops every NIGHT topic — aurora, NLC, meteor,
 * supermoon — from the morning card it also belongs to, and every naive test passes because the
 * evening card still joins. The key is the served {@code eventType} field, never a client list of
 * which types are nocturnal: the backend decides that per topic and can change its mind.
 *
 * <p>⚠️ <b>The tide types are bucketed by TYPE, before {@code eventType} is consulted at all</b>
 * ({@link DAY_SCOPED_TOPIC_TYPES}) — they land on both of the date's windows. If this mirror is
 * left keyed on {@code eventType} while the backend spans them, the sunset badge finds no topic,
 * {@code topicForBadge} returns null, and a null topic is <b>kept unfiltered</b> — so the region
 * scope filter quietly stops applying to every one of the new windows, with every test still
 * green. The two implementations have to move together.
 *
 * <h3>Rule 2 — the scope filter is exempt BY TYPE, not by whether {@code regions} is populated</h3>
 *
 * <p>{@code HotTopic.regions} is not a uniform eligibility roster; its meaning differs per
 * strategy. For a tide, an inversion, dust or snow it names where the conditions are — so
 * intersecting it with the plan's current scope is the right question, and an empty intersection
 * means the topic is not about anywhere the reader is planning from. For aurora it is Bortle
 * enrichment coverage, and for NLC it is where the sky happens to be clear tonight — both
 * <em>populated</em> lists that mean something else, so the same intersection test would delete
 * aurora from every away plan while every naive test passed.
 *
 * <p>So {@link WHOLE_SKY_TOPIC_TYPES} is a type map, following the precedent of the now-deleted
 * {@code topicCertainty} module (P6, `docs/engineering/coming-up-plan.md` D7). An
 * <b>unrecognised</b> type is exempt too, which is the {@code badgeChannel} rule
 * applied to a filter rather than to a colour: a new topic kind fails quietly and additively,
 * because showing a topic the scope might not want is a mild over-claim while deleting one
 * outright is a silent loss. A region-scoped topic that serves an <b>empty</b> {@code regions}
 * list is likewise kept — empty is "not stated", not "nowhere".
 *
 * <p>Region names are compared <b>byte-identically, never normalised</b> — the rule
 * {@code heatSpots.js} records for the same two payloads.
 *
 * <h3>Two consequences worth knowing rather than rediscovering</h3>
 *
 * <p><b>The filter runs at HOME too, and that is the spec.</b> The scope is
 * {@code planOrigin.scopeRegions}, which at home is the planning area — every region within
 * {@code GLANCE_MINUTES}, plus every region whose drive is not known. The bundle defines its own
 * origin as {@code HOME = "every region in your area"} with the same 180-minute rule, and A8 says
 * "the current scope" rather than "the origin". It is also the SAME call that frames every card's
 * field, so the topic list and the picture it sits on agree by construction. The side-effect is
 * real and accepted: an account with drive times can see one topic fewer than an account without
 * them, because an unmeasured region is kept (that is {@code areaRegions}' documented degrade).
 *
 * <p><b>A dropped topic is silent this phase.</b> A8's scope note — "<n> region(s) in scope" — arrives
 * with M2, and the Hot Topics door below the matrix renders
 * {@code briefing.hotTopics} unfiltered, so a topic the card dropped is still listed there. That
 * divergence is the design's own ("Topics re-filter, so the topic list changes without any
 * per-region table") — the door answers "what is happening" and the card answers "what is happening
 * on this window, in the area you are planning from".
 */

/**
 * The topic types whose {@code regions} list is not an eligibility roster.
 *
 * <p>At this latitude the whole planning area sees an aurora, an NLC display, a meteor peak, a
 * supermoon, an equinox alignment or an eclipse, or none of it does — so none of them may be
 * scoped away by a region intersection. See the class comment for what their {@code regions}
 * actually carries.
 *
 * <p>{@code LUNAR_ECLIPSE} is a member for the same reason as {@code ECLIPSE}: the shadow's depth
 * is the same everywhere, so its {@code regions} names visibility coverage, not an eligibility
 * roster (lunar-eclipse-plan.md §2.1).
 */
export const WHOLE_SKY_TOPIC_TYPES = new Set([
  'AURORA', 'NLC', 'METEOR', 'SUPERMOON', 'EQUINOX', 'ECLIPSE', 'LUNAR_ECLIPSE',
]);

/**
 * The topic types whose {@code regions} names where the conditions are, and which the scope
 * intersection therefore governs.
 *
 * <p>Exported for its own test rather than because the filter reads it: the filter asks
 * {@link isWholeSkyTopic}, which is <b>fail-open</b> — an unrecognised type is exempt by falling
 * through rather than by being absent from a list, the {@code badgeChannel} rule applied to a filter
 * instead of to a colour.
 *
 * <p>⚠️ <b>Fail-open makes an INCOMPLETE list silent, so the two sets must together cover the
 * backend's whole roster</b> ({@code TopicRarity.RANK_BY_TYPE}, twenty-one types). An earlier cut
 * listed eight and omitted {@code SNOW_TOPS} — a live strategy whose {@code regions} is a genuine
 * eligibility roster ({@code PerDateHotTopicBuilder} dates each day's topic "carrying only its
 * regions") — so "Snow on the tops" was exempt from the intersection while its sibling
 * {@code SNOW_FRESH}, on the same window with the same regions, was filtered. Two members of one
 * phenomenon treated oppositely, from a set that had lost a name.
 *
 * <p>The mirror is checked by {@code windowFirstTopics.test.js}, which holds its own literal copy of
 * the twenty-one and asserts the union — so adding a name to one of these sets cannot satisfy the test
 * on its own, and neither can adding it to the test's list.
 */
export const REGION_SCOPED_TOPIC_TYPES = new Set([
  'KING_TIDE', 'SPRING_TIDE', 'STORM_SURGE', 'INVERSION', 'MIST', 'SEA_MIST', 'FROST_MIST', 'DUST',
  'SNOW_TOPS', 'SNOW_MIST', 'SNOW_FRESH', 'SNOW_POSSIBLE', 'CLEARANCE', 'BLUEBELL',
]);

/** The three event anchors a topic can carry, as the backend spells them. */
const EVENT_SUNRISE = 'SUNRISE';
const EVENT_SUNSET = 'SUNSET';
const EVENT_NIGHT = 'NIGHT';

/**
 * The topic types whose claim is about a DAY rather than about one window of it — mirroring
 * {@code PlanWindowProjector.isDayScoped}.
 *
 * <p>A spring or king tide is a fact about the moon and the water, and neither cares which end of
 * the day you stand at, so its badge lands on both of the date's windows. Every other type names a
 * window: an inversion burns off, an aurora needs the dark.
 *
 * <p>⚠️ <b>This is a THIRD type map, and it is not either of the two above it.</b>
 * {@link WHOLE_SKY_TOPIC_TYPES} asks whether {@code regions} is an eligibility roster;
 * this asks how many windows the topic covers. The tide types are members here and of
 * {@link REGION_SCOPED_TOPIC_TYPES} — a tide is scoped by geography and unscoped by time of day,
 * which is exactly why one set could not answer both questions.
 */
export const DAY_SCOPED_TOPIC_TYPES = new Set(['KING_TIDE', 'SPRING_TIDE']);

/**
 * The topic types whose badge carries a clock time for a DIFFERENT event from the window's own
 * (lunar-eclipse-plan.md §2.6). A window's header already states its own solar event time; these
 * two types anchor their badge's {@code eventTime} to the eclipse's own maximum instead, which can
 * differ from the window's time by hours, so the chip states it rather than leaving it to the
 * `Badge` javadoc's "never both side by side" rule — that rule is scoped to a badge whose clock IS
 * the window's own event, which neither eclipse type's is.
 */
export const CLOCKED_TOPIC_TYPES = new Set(['ECLIPSE', 'LUNAR_ECLIPSE']);

/**
 * The clock to print on a topic chip, or null.
 *
 * <p>Only a {@link CLOCKED_TOPIC_TYPES} member with a served {@code eventTime} prints one — every
 * other badge's chip carries its label alone, exactly as before this pair existed.
 *
 * @param {?{type?: string, eventTime?: ?string}} badge a served {@code Badge}
 * @returns {?string} the badge's own `HH:mm`, or null
 */
export function chipClock(badge) {
  const type = String(badge?.type || '').toUpperCase();
  if (!CLOCKED_TOPIC_TYPES.has(type)) return null;
  return badge?.eventTime ?? null;
}

/** Whether a topic type is exempt from the scope intersection — see the class comment. */
export function isWholeSkyTopic(type) {
  const t = String(type || '').toUpperCase();
  return WHOLE_SKY_TOPIC_TYPES.has(t) || !REGION_SCOPED_TOPIC_TYPES.has(t);
}

/** The next calendar day, in the same `YYYY-MM-DD` form. Noon UTC, so no timezone can move it. */
function nextDay(dateStr) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * The window keys a served topic buckets onto — {@code PlanWindowProjector.keysFor}, replicated.
 *
 * @param {?{date: string, eventType: ?string}} topic a served {@code HotTopic}
 * @returns {string[]} `date:targetType` keys; empty when the topic has no solar anchor
 */
export function topicWindowKeys(topic) {
  const date = topic?.date;
  if (!date) return [];
  // ⚠️ BEFORE the eventType switch, and independent of it. A tide topic's eventType is null
  // whenever its alignment has already passed or no water reached the light, and reading that as
  // "anchored nowhere" is the defect this mirrors the fix for — see `PlanWindowProjector.keysFor`.
  if (DAY_SCOPED_TOPIC_TYPES.has(String(topic.type || '').toUpperCase())) {
    return [windowKey(date, EVENT_SUNRISE), windowKey(date, EVENT_SUNSET)];
  }
  switch (topic.eventType) {
    case EVENT_SUNRISE: return [windowKey(date, EVENT_SUNRISE)];
    case EVENT_SUNSET: return [windowKey(date, EVENT_SUNSET)];
    case EVENT_NIGHT: return [
      windowKey(date, EVENT_SUNSET),
      windowKey(nextDay(date), EVENT_SUNRISE),
    ];
    default: return [];
  }
}

/**
 * The civil dates a served topic's windows fall on — {@link topicWindowKeys}' dates, de-duped, or
 * the topic's own date when it has no solar anchor (storm surge, a clearance: dated, bucketed
 * nowhere, but still a claim about that day).
 *
 * <p>⚠️ <b>A {@code NIGHT} topic covers TWO dates.</b> The aurora strategy dates its alert topic by
 * the poller's night, which before dawn is YESTERDAY's — so a "dated before today" test on
 * {@code topic.date} alone drops a topic whose remaining half, this morning's sunrise, the Plan
 * card is badging at that very moment (a Codex review of #1056). Every date test over a topic must
 * read this list, never {@code topic.date}.
 *
 * @param {?{date: string, type?: string, eventType: ?string}} topic a served {@code HotTopic}
 * @returns {string[]} the `YYYY-MM-DD` dates covered, ascending; empty for an undated topic
 */
export function topicCoveredDates(topic) {
  if (!topic?.date) return [];
  const dates = [...new Set(topicWindowKeys(topic).map((key) => key.slice(0, key.indexOf(':'))))];
  return dates.length > 0 ? dates.sort(compareText) : [topic.date];
}

/**
 * Indexes the served hot topics by the window keys they bucket onto.
 *
 * <p>Built once per render rather than per card: the join is O(topics) and the lookup O(1), where
 * a per-card scan would be O(cards × topics) over the same list six times.
 *
 * @param {Array<object>} hotTopics the served {@code briefing.hotTopics}
 * @returns {Map<string, Array<object>>} window key → the topics anchored to it, in served order
 */
export function buildTopicIndex(hotTopics) {
  const index = new Map();
  for (const topic of Array.isArray(hotTopics) ? hotTopics : []) {
    for (const key of topicWindowKeys(topic)) {
      const list = index.get(key);
      if (list) list.push(topic);
      else index.set(key, [topic]);
    }
  }
  return index;
}

/**
 * The topic a badge came from, or null.
 *
 * <p>{@code PlanWindowProjector} builds a badge from a topic's own {@code type} and {@code label}
 * ({@code bucketTopics}), so the pair is the exact key and an exact match is the only match.
 *
 * <p>⚠️ <b>There is deliberately NO type-only fallback, and one was written and removed.</b> The
 * argument for it was that a label edited between the two halves of one response should still find
 * the science note — but the joined topic is not only a note, it is where {@code regions} comes
 * from, and {@code regions} decides whether the badge is <em>dropped</em>. With two topics of one
 * type on one window (a snow day carrying two snow kinds is the ordinary case) a type-only fallback
 * resolves badge B to topic A's regions, so a badge whose own regions ARE in scope is deleted. It
 * turned a "lose the note" degrade into a "lose the topic" one, silently. A miss now yields null,
 * and a null topic is <b>kept unfiltered</b> — the honest answer when the client has no scope
 * information to judge by.
 */
function topicForBadge(badge, candidates) {
  if (!badge || !candidates) return null;
  return candidates.find((t) => t?.type === badge.type && t?.label === badge.label) ?? null;
}

/**
 * The scope rule, once (Rule 2 above): whether a topic survives the region intersection, and the
 * count and names that survived it.
 *
 * <p>⚠️ <b>The NAMES as well as the count, and they are the same array.</b> The scope note
 * states the count and offers the list as its tooltip; publishing the un-intersected
 * {@code topic.regions} there put a nine-region list under a label reading "1 region in scope" —
 * the intersection stated in the text and the roster stated in the tooltip, from one element. One
 * filter, one answer, and the caller cannot re-derive it differently because it is handed both.
 *
 * @param {?object} topic the joined {@code HotTopic}, or null when the join found none (kept)
 * @param {?string} type  the type to test for the whole-sky exemption — the badge's own for a
 *                        badge row, the topic's for a direct caller
 * @param {Set<string>} scope the scope names; empty means "not known yet" and nothing is filtered
 * @returns {{keep: boolean, regionsInScope: ?number, scopedRegions: string[]}} the verdict
 */
function scopeVerdict(topic, type, scope) {
  let regionsInScope = null;
  let scopedRegions = [];
  if (!isWholeSkyTopic(type) && scope.size > 0) {
    const regions = Array.isArray(topic?.regions) ? topic.regions : [];
    // Byte-identical membership, never normalised — `heatSpots.js` records why.
    if (regions.length > 0) {
      scopedRegions = regions.filter((name) => scope.has(name));
      regionsInScope = scopedRegions.length;
      if (regionsInScope === 0) return { keep: false, regionsInScope, scopedRegions };
    }
  }
  return { keep: true, regionsInScope, scopedRegions };
}

/**
 * Whether a served topic is in the reader's region scope — the filter {@link windowTopics} applies,
 * factored out so the Map's chips can call the same rule (hot-topics-by-day-plan §1.4).
 *
 * <p>⚠️ <b>Its first DIRECT caller arrives with the Map chips (phase M1).</b> Nothing in C1 calls it
 * outside this module's own tests: the shell's tap-through check ("is the tapped topic in the
 * window's topics?") goes through {@link windowTopics}, which shares the one {@code scopeVerdict} underneath,
 * so both routes still answer from one rule.
 *
 * <p>Exempt by type through {@link isWholeSkyTopic} (fail-open); an empty {@code regions} is kept;
 * an empty or non-array {@code scopeNames} filters nothing; names are compared byte-identically.
 *
 * @param {?{type?: string, regions?: string[]}} topic a served {@code HotTopic}
 * @param {?Array<string>} scopeNames the region names the page is scoped to
 * @returns {boolean} true when the topic should be shown
 */
export function topicInScope(topic, scopeNames) {
  if (!topic) return true;
  return scopeVerdict(topic, topic.type, new Set(Array.isArray(scopeNames) ? scopeNames : [])).keep;
}

/**
 * The badges a card may show for one window, joined to their topics, scope-filtered, rarest first.
 *
 * <p>A badge with no matching topic is <b>kept</b> and carries {@code topic: null}: the backend put
 * it on this window, and the client has no scope information to judge it by, so dropping it would
 * be a filter applied on the strength of a missing join. A topic row renders such a badge from the
 * badge's own fields with no science note.
 *
 * <p>An empty {@code scopeNames} means the scope is not known yet — the locations payload has not
 * landed — and nothing is filtered. The alternative would blank every region-scoped topic on a
 * cold mount and then quietly restore them, which reads as a bug rather than as loading.
 *
 * @param {string} key       the window's `date:targetType` key
 * @param {Array<object>} badges    the window's badges ({@code card.allBadges} — before any row
 *                                  promotion, so the matrix names every topic on the night)
 * @param {Map<string, Array<object>>} topicIndex from {@link buildTopicIndex}
 * @param {Array<string>} scopeNames the region names the page is scoped to
 * @returns {Array<{badge: object, topic: ?object, wholeSky: boolean, regionsInScope: ?number,
 *          scopedRegions: string[]}>} the topics to render, rarest first
 */
export function windowTopics(key, badges, topicIndex, scopeNames) {
  const candidates = topicIndex?.get?.(key) ?? [];
  const scope = new Set(Array.isArray(scopeNames) ? scopeNames : []);
  const rows = [];
  for (const badge of Array.isArray(badges) ? badges : []) {
    if (!badge) continue;
    const topic = topicForBadge(badge, candidates);
    const wholeSky = isWholeSkyTopic(badge.type);
    const verdict = scopeVerdict(topic, badge.type, scope);
    if (!verdict.keep) continue;
    rows.push({
      badge, topic, wholeSky,
      regionsInScope: verdict.regionsInScope, scopedRegions: verdict.scopedRegions,
    });
  }
  // Rarest first — the payload's own `rarityRank` (1 = rarest), an absent rank sorting last.
  //
  // ⚠️ NO further tiebreak, and that is deliberate: `Array.prototype.sort`'s stability (spec-guaranteed since ES2019)
  // holds the payload's order for a tie, and a label tiebreak would order two equal-rarity topics differently from
  // every other surface that ranks the same badges on the same one key.
  return rows.sort((a, b) => (a.badge.rarityRank ?? Number.MAX_SAFE_INTEGER)
    - (b.badge.rarityRank ?? Number.MAX_SAFE_INTEGER));
}

/**
 * Topic tags filtered to a LOCATION: the place card's "hot topics here" (plan §3 P9, extended by place).
 *
 * <p>Per badge, in order:
 * <ol>
 *   <li>A tide type ({@link DAY_SCOPED_TOPIC_TYPES}) shows only at a coastal-tidal place.</li>
 *   <li>A whole-sky type ({@link isWholeSkyTopic}, fail-open for unknown types) is always kept.</li>
 *   <li>Any other type is joined to the window's served topics by exact type and label, over ALL matches (two topics
 *       of one type and label can share a window). It is kept when some match names this place byte-identically in
 *       {@code locationNames}, and also when there is no match or a match states no places (null, non-array or
 *       empty): no information never hides a badge.</li>
 * </ol>
 *
 * <p>By place, not region: Cheviot shares Low Hauxley's region, and only Cheviot has the snow. The backend narrows
 * inversion (the strongest tier of the day) and bluebell (the top two regions) lists, so a lesser qualifying place
 * loses that topic on its card, as it does in the map's topic marks.
 *
 * <p>Reads {@link DAY_SCOPED_TOPIC_TYPES} rather than authoring a second "which types are tide
 * types" list — this module's own warning against a fork applies here as much as it does to the
 * window-scoped filter it was written for.
 *
 * <p>Lives here rather than in `mapCallout.js`, where it was written: the card applies it, and `locationSheet.js` importing
 * `mapCallout.js` would close a cycle. `mapCallout` re-exports it under its original name.
 *
 * @param {Array<{type: ?string, label: ?string}>} badges the window's served badges
 * @param {boolean} coastalTidal whether the location is coastal-and-tidal
 *        ({@code mapCallout.isCoastalTidalLocation}, or the sheet's own local copy)
 * @param {?Array<object>} [topics] the window's served topics ({@link buildTopicIndex}'s entry)
 * @param {?string} [placeName] the place's name; without it, or without topics, nothing is filtered by place
 * @returns {Array<object>} the badges to show
 */
export function filterCalloutTopics(badges, coastalTidal, topics, placeName) {
  return (Array.isArray(badges) ? badges : []).filter((badge) => {
    const type = String(badge?.type || '').toUpperCase();
    if (DAY_SCOPED_TOPIC_TYPES.has(type)) return coastalTidal;
    if (isWholeSkyTopic(type) || !placeName) return true;
    return badgeNamesPlace(badge, topics, placeName);
  });
}

/** Whether a badge's topics leave room for this place: one names it, one names nobody, or none was found. */
function badgeNamesPlace(badge, topics, placeName) {
  const matches = (topics ?? []).filter((t) => t?.type === badge.type && t?.label === badge.label);
  if (matches.length === 0) return true;
  return matches.some((t) => !Array.isArray(t.locationNames) || t.locationNames.length === 0
    || t.locationNames.includes(placeName));
}
