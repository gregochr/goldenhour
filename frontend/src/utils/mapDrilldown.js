import { byMeanThenName } from './windowFirstRegions.js';
import { VERDICT_LABEL, verdictEligible } from './windowFirstCards.js';
import { resolveRegionDisplay } from './tierUtils.js';
import { regionDriveMinutes } from './planningArea.js';
import { formatDriveDuration } from './briefingDisplay.js';
import { eventInstantOf, lookupForWindow } from './locationSheet.js';
import { calloutLeaveBy } from './mapCallout.js';
import { journeyFrom } from './leaveBy.js';
import { tierOf } from './mapTideFit.js';
import { forecastFor } from './locationTypes.js';
import { shapedTierRank } from './mapVerdict.js';
import { compareNames } from './pickGeography.js';
import { everyRegionPoorSentence, NO_NIGHT_VERDICT_SENTENCE, regionsPoorSentence } from './verdictSentences.js';
import { worthItCount } from './verdictWords.js';
import { filterRankOf } from './standDown.js';

/**
 * The Map tab's drilldown — window → regions (map-landing-plan.md §3 L5,
 * `docs/design/map-landing/README.md` §5). Pure logic only.
 *
 * <p>The map draws one window at a time. The pill says which window and how good it is; this is the
 * level that says <em>where</em>, by naming every region in the reader's scope with the same served
 * figures the Plan tab ranks on. L6 adds the level below it (one region's own locations), which is
 * why this module is named for the drilldown rather than for one panel.
 *
 * <h2>Nothing here re-derives a served figure</h2>
 *
 * <p>Every rating on a row is served: the tier is {@code BriefingRegion.displayVerdict} through the
 * app's own {@link resolveRegionDisplay}, and the mean and the ceiling are
 * {@code BriefingRegion.meanRating}/{@code bestRating} copied through. ⚠️ <b>Do not take a client
 * max over the drawn spots instead</b> — `windowFirstRegions.js`'s module doc records why at length:
 * {@code bestRating}'s canopy fallback is computed on the backend over a population the client
 * cannot reconstruct.
 *
 * <p>⚠️ <b>The three per-window region indexes share a key SHAPE and not a key SET</b>, so a row's
 * ceiling must not be joined onto its verdict by key: {@code buildRegionVerdictIndex} is
 * canopy-filtered and {@code buildRegionBestIndex} is not, so a canopy-only region has a
 * {@code bestRating} and no verdict entry (plan §3 L5 step 7). This module makes that impossible
 * rather than merely avoiding it — it reads <b>one</b> index, and takes the mean, the ceiling and
 * the tier off the <em>same served record</em>. {@code buildRegionVerdictIndex} happens to store
 * whole records — for its OWN stated reason, that a projection is one more place for a field to go
 * stale, not for this one — which is what makes that possible; and its canopy filter has already
 * run at build time, where it belongs (a filter applied after a scope narrowed the candidates would let a window that is
 * all-canopy outside your area but mixed inside it answer the canopy question differently on the
 * two tabs).
 *
 * <h2>The one client aggregation, and it is licensed</h2>
 *
 * <p>{@link buildPanelRegionRows}' {@code atFourPlus}/{@code placeCount} pair is counted in the
 * browser, over the reader's own scope pool. That is the same per-user-join shape as
 * {@code mapVerdict}'s tally, and ✅ both are <b>named members</b> of CLAUDE.md's licensed class —
 * its sixth, the Map tab's scope class, entry (d) — added at L7 with the other three. ⚠️ That
 * bullet states the population explicitly, because L6 had to fix it: the places <b>this window
 * could rate</b>, never every place in scope. {@link buildRegionLocationRows} below is
 * deliberately NOT a member (plan §4 #32)
 *
 * <p>It is nonetheless the honest population: <b>scope only</b>, before every reader filter, exactly
 * as the pill's verdict is. A reader hiding 3★ locations must not change how many places a region
 * has at 4★+, any more than they can turn a Maybe into a Worth it.
 *
 * <h2>⚠️ A NIGHT window has no rows at all, and cannot have</h2>
 *
 * <p>{@link buildPanelRegionRows} keys on {@code date|targetType|regionName}, and the index is
 * folded from {@code eventSummaries}, whose {@code targetType} is SUNRISE/SUNSET only — so an ASTRO
 * or AURORA row misses every key and the panel renders its note and an empty line. That is not a
 * gap in the lookup: <b>nothing serves a per-region night rollup at all</b> (map-tab-v2-plan.md
 * <b>O-16</b>), the same fact that made §6 Q1 render the pill's night cell empty.
 *
 * <p>⚠️ So the spec's "verdict word (or an em dash for night events)" presumes rows that cannot
 * exist here. An earlier cut shipped an {@code isSolar} branch to draw that dash — reachable only by
 * handing this function a night flag with a SOLAR target type, which {@code MapView} never does, and
 * two review lenses found the branch dead with its test pinning an impossible input. It is gone
 * rather than left as scenery (map-landing-plan.md §4 #27). Building night rows from
 * {@code regionsJump.buildNightRegionBest} — the already-licensed per-region night max — is possible
 * and was deliberately not done: it has no mean to rank on, so it needs a ranking rule by CEILING
 * that contradicts step 3's "ranked by mean" and that the design never specified. An owner call.
 */

/**
 * The star a location must reach to be counted on a row. **Fixed, not the reader's rating floor** —
 * the spec's copy is the literal `N of M at 4 stars+`, and the figure is a claim about the region
 * rather than about the reader's lens. Gating it on `minStars` would make the same region read
 * `2 of 9` and `9 of 9` depending on a control that is about what the map DRAWS.
 */
export const PANEL_STAR_FLOOR = 4;

/** A number the payload actually carried, or null — never a coercion. */
function finite(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * One region row per in-scope region that has a sky answer, ranked best-mean first.
 *
 * <p><b>Read out of the pill's own index</b>, so the panel and the pill can never disagree about
 * which regions have an answer or what it is — the canopy rule already ran when the index was
 * built. Then narrowed to the reader's scope, so the rows describe the population the counts footer
 * already reports.
 *
 * @param {object} args
 * @param {?Map<string, object>} args.index from `mapVerdict.buildRegionVerdictIndex` — the served
 *        region records, already canopy-filtered
 * @param {?string} args.date the window's date
 * @param {?string} args.targetType SUNRISE or SUNSET
 * @param {Array<string>} args.regionsInScope region names in the reader's scope, from
 *        `mapVerdict.regionNamesOf` — the SAME list the pill's tally counts
 * @param {Array<{id: *, rid: ?string, r: Array<number>}>} args.points the window's served per-location
 *        scores (`heat.pointsByKey`), scope-narrowed by the caller
 * @param {?Map<*, {driveMinutes: ?number}>} args.driveMap the drive map in force — home reach OR the
 *        region-base matrix, never both (`MapView`'s `activeDriveMap`)
 * @param {Array<{id: *, regionName: ?string}>} args.spots the reader's scope pool — the drive map's
 *        join, AND the denominator: how many PLACES each region holds here
 * @param {?Map<string, {places: number, allowedPlaces: number}>} [args.regionPicks] from
 *        {@code pickGeography.regionPickSummaries}; present ONLY for a body the server shaped by the
 *        reader's picks (sub-regions S5a-2). It adds {@code hasPicks}, {@code outsideCount} and the
 *        served {@code picksBestRating} to each row and re-orders them: regions with a pick first, then
 *        verdict tier, then name (a shaped region carries no mean to rank by). Absent, nothing changes.
 * @returns {Array<object>} ranked rows — always empty for a night window, see the module doc
 */
export function buildPanelRegionRows({
  index, date, targetType, regionsInScope, points, driveMap, spots, regionPicks = null,
}) {
  const inScope = new Set((Array.isArray(regionsInScope) ? regionsInScope : []).filter(Boolean));

  // ⚠️ **The population of every figure on a row is the places this window COULD rate**, and two
  // adversarial-review lenses found it was not, independently.
  //
  // <p>The denominator counts PLACES, not rows we happen to hold a rating for — an earlier cut had
  // it the other way round, and counting points on both sides made the line literally "N of M
  // scored", which `window-first-redesign-plan.md` §6's fourth bullet and CLAUDE.md's licensed-class
  // bullet ban by name (⚠️ this comment cited `plan-matrix-plan.md` §5 clause 5, which does not
  // exist — §5 there is Data mapping, and its §3 rule 5 is where the ban is restated).
  // But the fix over-corrected: `buildHeatSpots` KEEPS a non-sky location as a spot and withholds
  // only its scores — `isSkyPromptCandidate` decides, and `skySubject` records it — so such a place
  // is in the denominator and can never, by construction, reach the numerator. A region with five
  // sky locations (three at 4★+) and four wildlife hides read `3 of 9`, understating every
  // wood-bearing region uniformly. That is the mirror image of the phrasing the rule bans: not a
  // denominator of rows-we-scored, but one containing places the question does not apply to.
  //
  // ⚠️ **A WATERFALL is a sky subject and is NOT withheld** — `SKY_SUBJECT_TYPES` is LANDSCAPE,
  // SEASCAPE and WATERFALL. The withheld set is WILDLIFE- or WOODLAND-only sites, and an
  // untagged location counts (`isSkyPromptCandidate` returns true for an empty list). The first cut
  // of this comment named a waterfall as an example and a fact-check caught it before the error
  // reached CLAUDE.md's own wording.
  //
  // <p>The same filter feeds the NEAREST drive, for the same reason: `nearest 12 min` over a hide,
  // printed above four rows starting at 1h 20min, describes a journey to somewhere a sky verdict
  // does not apply. ⚠️ A residual remains and is deliberate — "nearest" is the nearest place a sky
  // verdict applies to, not the nearest of the four the panel lists, because those four are chosen
  // by STAR (map-landing-plan.md §4 #33). ⚠️ And `skySubject` is a per-LOCATION flag, set once from
  // `locationType`: it does not vary by window, so neither figure may be described as "what THIS
  // window could rate" — a precision the flag has not got.
  //
  // <p>`=== false` rather than `!skySubject`: `skySubject` is set on every spot `buildHeatSpots`
  // emits, so an absent field means a shape this function has not seen, and counting it keeps the
  // pre-existing behaviour rather than silently emptying a region.
  //
  // A place never forecast for this event (sunset-only, in a sunrise window) is left out too: it can never be
  // worth it here, and the server's own place count leaves it out.
  const scoreable = (Array.isArray(spots) ? spots : []).filter(
    (s) => s?.skySubject !== false && forecastFor(s?.solarEventType, targetType),
  );

  // ⚠️ No pre-filter on region. A review lens measured that one was a dead guard: this map is keyed
  // by region name and read only at `minutes.get(name)` for names already in scope, so out-of-scope
  // keys are unreachable by construction. A guard no test can ever assert implies a protection that
  // is not there.
  const minutes = regionDriveMinutes(scoreable, driveMap);

  const places = countPlaces(scoreable, inScope);
  const strong = countStrong(points, inScope, new Set(scoreable.map((s) => s?.id)));

  const rows = [];
  if (!index || !date || !targetType) return rows;
  for (const name of inScope) {
    // ⚠️ A MISS is "no sky answer", never "no data". Two causes, neither rare: a window past the
    // briefing's rendered horizon misses on every key, and the canopy filter drops a woodland-only
    // region from this index on every mixed window. Such a region has a
    // served `bestRating` in a sibling index and no verdict here, and printing it with a ceiling and
    // no word would re-enter the rated-wood defect from the other side.
    const region = index.get(`${date}|${targetType}|${name}`);
    if (!region) continue;
    rows.push(panelRow(name, region, {
      minutes, places, strong, regionPicks,
    }));
  }
  return rows.sort(regionPicks ? byPicksTierName : byMeanThenName);
}

/** How many PLACES each in-scope region holds. */
function countPlaces(scoreable, inScope) {
  const places = new Map();
  for (const spot of scoreable) {
    const name = spot?.regionName;
    if (!name || !inScope.has(name)) continue;
    places.set(name, (places.get(name) ?? 0) + 1);
  }
  return places;
}

/**
 * The window's own scores at {@link PANEL_STAR_FLOOR} or better, bucketed by the region name the points already
 * carry ({@code rid} and {@code regionName} are set from one value in {@code heatSpots.js}; the points keep only
 * {@code rid}). Only places in {@code scoreableIds} count, so the figure never exceeds the places it is out of.
 */
function countStrong(points, inScope, scoreableIds) {
  const strong = new Map();
  for (const point of Array.isArray(points) ? points : []) {
    const name = point?.rid;
    if (!name || !inScope.has(name) || !scoreableIds.has(point.id)) continue;
    const score = finite(point.r?.[0]);
    if (score != null && score >= PANEL_STAR_FLOOR) strong.set(name, (strong.get(name) ?? 0) + 1);
  }
  return strong;
}

/** One window-panel row for a region with a sky answer. */
function panelRow(name, region, {
  minutes, places, strong, regionPicks,
}) {
  const tier = resolveRegionDisplay(region);
  const driveMinutes = minutes.has(name) ? minutes.get(name) : null;
  return {
    name,
    tier,
    verdictLabel: VERDICT_LABEL[tier] || VERDICT_LABEL.AWAITING,
    meanRating: finite(region.meanRating),
    bestRating: finite(region.bestRating),
    // Carried for {@code byMeanThenName}: eligible regions rank first, as the card's top region
    // does, so the panel's first row is the region the pill names (review F2). Not rendered.
    verdictEligible: verdictEligible(region),
    driveMinutes,
    driveLabel: driveMinutes == null ? null : formatDriveDuration(driveMinutes),
    placeCount: places.get(name) ?? 0,
    atFourPlus: strong.get(name) ?? 0,
    ...(regionPicks ? shapedRowFields(region, regionPicks.get(name)) : {}),
  };
}

/**
 * The extra fields of a window-panel row for a SHAPED body, all read off served facts: whether the reader
 * holds a pick in the region (the served {@code allowedLocationIds}, counted per region by
 * {@code pickGeography}), how many of its places lie outside the picks, and the region's served
 * {@code picksBestRating} as the best column (never a client max; the shaper strips {@code bestRating}).
 * A region with no pick carries no best at all: its column is the Pro pill, not "not scored".
 */
function shapedRowFields(region, summary) {
  const hasPicks = (summary?.allowedPlaces ?? 0) > 0;
  return {
    shaped: true,
    hasPicks,
    // A picked row's "· n more outside" counts the group its "k of m" does (the sky subjects); a row with no pick
    // counts every place it holds, which is what the region panel lists.
    outsideCount: Math.max(0, hasPicks
      ? (summary.skyOutside ?? (summary.places - summary.allowedPlaces))
      : ((summary?.places ?? 0) - (summary?.allowedPlaces ?? 0))),
    bestRating: hasPicks ? finite(region.picksBestRating) : null,
  };
}

/** A shaped body's row order: regions with a pick first, then verdict tier, then name (no drive for Lite). */
function byPicksTierName(a, b) {
  return (Number(b.hasPicks) - Number(a.hasPicks))
    || (shapedTierRank(a.tier) - shapedTierRank(b.tier))
    || compareNames(a.name, b.name);
}

/**
 * The window panel's one note for a SHAPED body (sub-regions S5a-2), or {@code ''} when there is none.
 *
 * <ul>
 *   <li>A reader with no pick in any region on the panel gets no note at all.</li>
 *   <li>When the window's lead region holds no pick of theirs: <b>Best in the {region}, outside your
 *       sub-regions.</b> and, naming the best region that does hold one (the rows' own order), <b>In your
 *       sub-regions, {region} is {verdict} too.</b> ("too" only when it is the same verdict; otherwise the
 *       sentence drops it, since it would be false).</li>
 *   <li>Otherwise one sentence on the order, because the unshaped note's "ranked on the average" is false
 *       of a body with no means.</li>
 * </ul>
 *
 * @param {object} args
 * @param {Array<{name: string, tier: string, verdictLabel: string, hasPicks: boolean}>} args.rows the
 *        shaped rows, in panel order
 * @param {?string} args.leadRegion the window's lead region (the pill's own, {@code evVerdicts})
 * @returns {string}
 */
export function shapedWindowPanelNote({ rows, leadRegion }) {
  const list = Array.isArray(rows) ? rows : [];
  const best = list.find((row) => row.hasPicks) ?? null;
  if (!best) return '';
  const lead = list.find((row) => row.name === leadRegion) ?? null;
  if (!lead || lead.hasPicks) {
    return 'Regions with places in your sub-regions come first, then by verdict.';
  }
  const word = best.verdictLabel;
  return `Best in ${inSentence(lead.name)}, outside your sub-regions. `
    + `In your sub-regions, ${inSentence(best.name)} is ${word}${best.tier === lead.tier ? ' too' : ''}.`;
}

/**
 * The bare name of the lead region to set in bold in {@link shapedWindowPanelNote}'s first sentence (design 03),
 * or null when the note has no such sentence.
 *
 * @param {object} args the same as {@link shapedWindowPanelNote}
 * @returns {?string}
 */
export function shapedNoteLead({ rows, leadRegion }) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.some((row) => row.hasPicks)) return null;
  const lead = list.find((row) => row.name === leadRegion);
  if (!lead || lead.hasPicks) return null;
  return inSentence(lead.name).replace(/^the /, '');
}

/**
 * A region's name inside a sentence: a leading "The" goes lower case ("Best in the Yorkshire Dales", "In your
 * sub-regions, the Lake District is Maybe"), and a name without one stands bare ("Best in Northumberland &
 * Tyneside"), where the handoff's literal "Best in the {region}" would double the article on the first and
 * misread the second.
 */
function inSentence(name) {
  const text = String(name ?? '');
  return /^the\s/i.test(text) ? `the ${text.slice(4)}` : text;
}

/**
 * The panel's one note, branched four ways — the spec's §5 table.
 *
 * <p>The base sentence is on every solar branch, because it answers the question the ranking itself
 * raises ("why is this region above that one when that one has the 5★?"). The several-regions
 * branch prefixes it; the all-in-scope-and-Poor branch <b>replaces</b> it, because there is no
 * choice to make between N write-offs and telling the reader the ranking rule would be answering a
 * question they no longer have.
 *
 * <p>⚠️ The scope wording follows §4 #7's two forms, not the spec's single string: "in your area"
 * only when the reader HAS an area to scope to. `MapView` passes the same `scopeIsArea` the pill's
 * region line takes, which already folds in `heat.hasHome` — a reader with no postcode is scoped to
 * the whole catalogue, and "all 9 regions in your area" over every region there is was the exact
 * defect L2 and L4 each fixed once.
 *
 * @param {object} args
 * @param {?{tier: string, sharingCount: number, allInScope: boolean, scopedRegionCount: number}}
 *        args.verdict from `mapVerdict.windowVerdict`; null on a night window or an unrated one
 * @param {boolean} args.isSolar
 * @param {boolean} [args.scopeIsArea]
 * @returns {string}
 */
export function windowPanelNote({
  verdict, isSolar, scopeIsArea = true, emptyScope = null,
}) {
  if (!isSolar) return NIGHT_NOTE;
  // A window the drive tier's answer names, with nothing in reach in the scope (reach-scoped-card-plan R3): its own
  // note, since RANKING_NOTE would describe a verdict the pill is not showing.
  if (!verdict && emptyScope) return `Nothing rated ${driveWords(emptyScope)}. ${WHOLE_REGION_ROWS}`;
  if (!verdict) return RANKING_NOTE;
  // A verdict taken from the drive tier's answer is about the places inside the tier, while the rows below are
  // regional by definition and show each region as a whole. Every branch below is qualified with the tier, and the
  // ranking sentence says the rows are whole regions (RANKING_NOTE's "the reach filter only decides what the map
  // draws" is false for a scoped verdict).
  const drive = verdict.scope ? ` ${driveWords(verdict.scope)}` : '';
  const ranking = verdict.scope
    ? `Verdict is the strongest region’s average over its places${drive}. ${WHOLE_REGION_ROWS}`
    : RANKING_NOTE;
  if (verdict.allInScope && verdict.tier === 'STAND_DOWN') {
    const area = scopeIsArea ? ' in your area' : '';
    return `${everyRegionPoorSentence(verdict.scopedRegionCount, `${area}${drive}`)} ${POOR_ROWS}`;
  }
  if (verdict.tier === 'UNRATED') return unratedNote(verdict, drive, scopeIsArea);
  const sharing = verdict.sharingCount + 1;
  if (sharing > 1) return sharedNote(verdict, sharing, drive, ranking);
  return ranking;
}

/**
 * The note for a window whose verdict is UNRATED.
 *
 * <p>⚠️ UNRATED gets its own sentence (unrated-verdict-plan.md U2). It must not fall to the
 * several-regions branch ({@link sharedNote}), whose template is "N regions are <word> for this window, so the
 * choice between them is drive time": "Too few rated" in that slot reads as nonsense, and worse,
 * "so the choice is drive time" advises picking between regions NO rating has called. Weather did
 * not rule these out and the sample is too thin to recommend them: say exactly that, once, and
 * keep the ranking rule. The all-in-scope wording follows the Poor branch's own scope phrase.
 */
function unratedNote(verdict, drive, scopeIsArea) {
  const area = scopeIsArea ? ' in your area' : '';
  let subject = null;
  if (verdict.allInScope) {
    subject = `No region${area} has enough ratings${drive} for a verdict on this window`;
  } else if (verdict.sharingCount > 0) {
    subject = `${verdict.sharingCount + 1} regions have too few ratings${drive} for a verdict on this window`;
  }
  if (subject) {
    return `${subject} — the weather does not rule them out, but nothing has called them. Rows `
      + 'are ranked by average, best first.';
  }
  // A LONE UNRATED region (the window's verdict is the top region's, and no other region shares
  // it): RANKING_NOTE opens "Verdict is the strongest region’s average", which is false here —
  // the word is "Too few rated", and the average it quotes is the very figure the sample gate
  // declined to turn into a verdict (review F8).
  return drive ? UNRATED_LONE_NOTE.replace('Too few rated to call:', `Too few rated to call${drive}:`) : UNRATED_LONE_NOTE;
}

/** The note for several regions sharing the window's verdict word. */
function sharedNote(verdict, sharing, drive, ranking) {
  // ⚠️ **The drive-time sentence is withheld under a Poor tier even when the all-in-scope branch did not
  // fire.** `allInScope` counts EVERY name in scope, including regions the verdict index has no
  // entry for — so one woodland-only region in the reader's area (dropped by the canopy filter) is
  // enough to make an all-Poor area fall through to here. It then printed "4 regions are poor for
  // this window, so the choice between them is drive time" — advice to pick between write-offs,
  // the exact sentence that branch exists to prevent. Two review lenses found it
  // independently. The design's condition was `all AND Poor`; its stated REASON is "there is no
  // choice to make between N write-offs", and the reason is the part to implement.
  if (verdict.tier === 'STAND_DOWN') {
    return `${regionsPoorSentence(sharing, drive)} ${POOR_ROWS}`;
  }
  const word = (VERDICT_LABEL[verdict.tier] || VERDICT_LABEL.AWAITING).toLowerCase();
  return `${sharing} regions are ${word} for this window${drive}, so the choice between them is drive `
    + `time. ${ranking}`;
}

/** The tier in words for a note: {@code within a 45 min drive}, {@code within a 1h 30min drive}. */
function driveWords(scope) {
  return `within a ${formatDriveDuration(scope.tierMinutes).toLowerCase()} drive`;
}

/** The scoped notes' closing sentence: the rows are NOT narrowed by the tier. */
const WHOLE_REGION_ROWS = 'The rows below show each region as a whole, ranked on its average, best first; a region '
  + 'too thinly rated for a verdict ranks last.';

/** The ranking rule as the two all-write-off notes state it. */
const POOR_ROWS = 'Rows are ranked by average, best first; a region too thinly rated for a verdict ranks last.';

/** Why the rows are in the order they are in — the answer the ranking itself provokes. */
const RANKING_NOTE = 'Verdict is the strongest region’s average. Regions rank on that average, '
  + 'not on their ceiling, and a region too thinly rated for a verdict ranks last — the reach '
  + 'filter only decides what the map draws.';

/** The note under a lone "Too few rated" window verdict — true of the state, unlike RANKING_NOTE. */
const UNRATED_LONE_NOTE = 'Too few rated to call: the regions here passed the weather screen but too '
  + 'few places are rated to say more. Rows are ranked by average, best first.';

/** A night window has no solar verdict of its own, and cannot be a pick. */
const NIGHT_NOTE = 'A night event, scored from darkness, clarity and Kp rather than the solar '
  + `forecast. ${NO_NIGHT_VERDICT_SENTENCE}`;

/**
 * How many locations the region panel names (map-landing-plan.md §3 L6 step 1, "top four
 * locations"). A shortlist, not a listing: the panel's job is to end in ONE place worth driving to,
 * and the sheet below it is where a reader who wants the whole region goes.
 */
export const REGION_PANEL_LOCATIONS = 4;

/** The tide fields of a region-panel row, read off the served tide entry for the window (null entry, no claim). */
function locationTideFields(tideFact) {
  return {
    // ⚠️ A MISSING entry (`tierOf` → null) and a served `miss` are different claims and only the
    // deriver knows which is true (`buildTideAlignmentIndex` skips rather than indexes an
    // underivable slot) — tide-window-plan.md §3 T4 item 6 moves this glyph onto the same
    // preference axis the chip and Pins dot now read, so `null` still means "not a coastal slot
    // with a served tide state" and never a drawn claim either way.
    tideTier: tierOf(tideFact),
    tideShortfall: tideFact?.shortfall ?? null,
    // The served state at the light this window (tide-window-plan.md §4 #21) — the row's glyph
    // letters a match with this, read only alongside `tideTier: 'match'`.
    tideState: tideFact?.state ?? null,
    tideTimed: tideFact?.aligned === true,
  };
}

/** One region-panel row for a location with a score this window. */
function locationRow(point, rating, {
  driveMap, scoreIndex, tideIndex, date, targetType,
}) {
  const name = point.name || '';
  const driveMinutes = finite(driveMap?.get?.(point.id)?.driveMinutes);
  const eventTimeIso = eventInstantOf(
    lookupForWindow(scoreIndex, point.id, name, date, targetType), targetType,
  );
  const leave = calloutLeaveBy(eventTimeIso, journeyFrom(driveMap?.get?.(point.id)));
  const tideFact = lookupForWindow(tideIndex, point.id, name, date, targetType);
  return {
    id: point.id ?? null,
    name,
    rating,
    driveMinutes,
    driveLabel: driveMinutes == null ? null : formatDriveDuration(driveMinutes),
    leaveTime: leave?.time ?? null,
    leaveDayWord: leave?.dayWord ?? null,
    ...locationTideFields(tideFact),
  };
}

/**
 * The region panel's top locations for one window — the second level of the drilldown
 * (map-landing-plan.md §3 L6, `docs/design/map-landing/README.md` §5).
 *
 * <h2>The population is the window's SCORED locations in that region, and nothing else</h2>
 *
 * <p>{@code heatPointsFor} emits a point only where the score is finite, so an unscored location has
 * no star to rank on and no place in a "top four" — the same population the region row's own
 * {@code atFourPlus} numerator counts, one level up. It is scope-only and pre-filter, like every
 * other figure on this drilldown: a reader hiding 3★ locations must not change which four places a
 * region's panel names, any more than they can turn a Maybe into a Worth it.
 *
 * <h2>⚠️ The two per-location facts are LOOKED UP, never re-derived</h2>
 *
 * <p><b>The tide glyph</b> read {@code BriefingSlot.TideInfo.tideOnTheLight} through
 * {@code locationSheet.buildTideAlignmentIndex} — served since #749, per location, per window —
 * until the tide-window increment (T4, tide-window-plan.md §3) moved it onto the served
 * <em>preference</em> axis instead ({@code tierOf}, over the SAME index's {@code good} field):
 * the map's one tide question is "is it the water this spot wants", not "does an extreme land on
 * the light" (CLAUDE.md's two-tide-axes rule — this glyph now answers the PREFERENCE question on
 * purpose, the same move T4 makes to the chip and Pins dot). {@code tideOnTheLight} is not read
 * here at all any more; the offset fact it once carried survives only inside the served
 * {@code tideFitPhrase} the callout/sheet block (T5) reads. CLAUDE.md's tide-axis rule is why a
 * served answer is the only acceptable one here regardless of which axis: the run row's extremes
 * belong to a separately-selected representative, and re-deriving anything from them for one
 * location's own row would answer a question this file has no business asking.
 *
 * <p><b>The leave-by time</b> comes from {@code mapCallout.calloutLeaveBy} over
 * {@code locationSheet.eventInstantOf} — the SAME recovery the callout already makes for its own
 * `Leave by` fact, from the same {@code buildScoreIndex} row. ⚠️ A second recovery would risk
 * disagreeing with that one about which boundary is the event ({@code eventInstantOf}'s own doc
 * records why it exists at all), and the callout and this panel can both be open over one map.
 * {@code heat.windows}' {@code time} is NOT usable for it: that is the window's roster-wide header
 * clock — some other location's sunrise, minutes away — and `leaveBy.js`'s own doc names per-location
 * event times as the reason it takes an instant rather than a window.
 *
 * <h2>Ranking: stars, then the shorter drive, then the name</h2>
 *
 * <p>The design's own rule ({@code map-tab-v4.js} `regionsFor`: {@code scoreOf(b)-scoreOf(a) ||
 * driveOf(a)-driveOf(b)}), plus a name tiebreak the prototype has no need of and this does — its
 * sort would otherwise leave two equally-rated, equally-far locations in whatever order the point
 * array happened to hold, so the panel could name a different four across two renders of one
 * window. An UNMEASURED drive sorts last rather than first: it is not a nearer journey, it is no
 * journey at all, and `regionDriveMinutes` draws the same distinction one level up.
 *
 * @param {object} args
 * @param {?string} args.regionName the region the panel is about
 * @param {Array<{id: *, name: string, rid: ?string, r: Array<number>}>} args.points the window's
 *        served per-location scores (`heat.pointsByKey`), un-narrowed — this filters by region
 * @param {?Map<*, {driveMinutes: ?number}>} args.driveMap the drive map in force
 *        (`MapView`'s `activeDriveMap`) — home reach OR the region-base matrix, never both
 * @param {?Array<object>} [args.ruledOut] the ruled-out places (label spots carrying {@code rid}), of any region
 * @param {?{byId: Map, byName: Map}} args.scoreIndex from `locationSheet.buildScoreIndex`
 * @param {?{byId: Map, byName: Map}} args.tideIndex from `locationSheet.buildTideAlignmentIndex`
 * @param {?string} args.date
 * @param {?string} args.targetType SUNRISE or SUNSET
 * @param {number} [args.limit]
 * @returns {Array<object>} at most `limit` rows, best first
 */
export function buildRegionLocationRows({
  regionName, points, ruledOut, driveMap, scoreIndex, tideIndex, date, targetType,
  limit = REGION_PANEL_LOCATIONS,
}) {
  if (!regionName) return [];
  const rows = [];
  for (const point of Array.isArray(points) ? points : []) {
    if (!point || point.rid !== regionName) continue;
    const rating = finite(point.r?.[0]);
    if (rating == null) continue;
    rows.push(locationRow(point, rating, {
      driveMap, scoreIndex, tideIndex, date, targetType,
    }));
  }
  // The places the weather ruled out in this region: no rating, listed with the Poor ones.
  for (const spot of Array.isArray(ruledOut) ? ruledOut : []) {
    if (spot.rid !== regionName) continue;
    rows.push({
      ...locationRow(spot, null, {
        driveMap, scoreIndex, tideIndex, date, targetType,
      }),
      ruledOut: true,
    });
  }
  rows.sort((a, b) => (filterRankOf(b.rating, b.ruledOut) - filterRankOf(a.rating, a.ruledOut))
    || ((a.driveMinutes ?? Infinity) - (b.driveMinutes ?? Infinity))
    || a.name.localeCompare(b.name));
  return rows.slice(0, Math.max(0, limit));
}

/**
 * The region panel's stats line, as segments — the count, then `nearest <drive>`. Where the window speaks words the
 * count is {@link worthItCount} and there is no average; a past window keeps `N of M at 4★+ · … · average N★`
 * (map-landing-plan.md §3 L6 step 1).
 *
 * <p><b>Segments rather than one string</b>, for two reasons that are both already this file's
 * rules. A `★` needs a hidden glyph and a spoken alternative beside it (NVDA at its default symbol
 * level does not speak U+2605, so `4 of 9 at 4★+` announces as "4 of 9 at 4 plus"), which a flat
 * string cannot carry. And an unmeasured drive must be OMITTED rather than dashed — CLAUDE.md's
 * reach-honesty rule — so the separators are the caller's to place between whatever survives.
 *
 * <p>⚠️ <b>Taken off the window panel's OWN row</b>, never recounted here. The row the reader
 * pressed carries `atFourPlus`, `placeCount`, `driveLabel` and `meanRating` already; a second count
 * over the same pool is a second chance to answer differently about a region whose figures are on
 * screen one press apart.
 *
 * <p>⚠️ <b>No "rated locations".</b> The prototype's copy is `N of M rated locations at 4★+`, which
 * is literally the "N of M scored" the licensed-class rule bans by name — and our M counts PLACES
 * in scope, not rows we hold a rating for, so the prototype's noun would be false about our own
 * number as well as forbidden (map-landing-plan.md §4 #25).
 *
 * @param {?object} row one row from {@link buildPanelRegionRows}
 * @param {boolean} words whether the window speaks words
 * @returns {Array<{key: string, text: string, glyph: ?string, spoken: ?string}>}
 */
export function regionStatSegments(row, words) {
  if (!row) return [];
  const count = row.atFourPlus ?? 0;
  const total = row.placeCount ?? 0;
  const segments = [words
    ? {
      key: 'hits',
      // Never "of N places": the region's word is not beside this line.
      text: worthItCount(count, total, false),
      glyph: null,
      spoken: null,
    }
    : { key: 'hits', text: `${count} of ${total} at ${PANEL_STAR_FLOOR}`, glyph: '★+', spoken: ' stars or better' }];
  if (row.driveLabel) segments.push({ key: 'near', text: `nearest ${row.driveLabel}`, glyph: null, spoken: null });
  const mean = words ? null : finite(row.meanRating);
  if (mean != null) {
    segments.push({
      key: 'mean',
      // One decimal, and the trailing `.0` trimmed: `average 4★` reads as the figure it is, where
      // `average 4.0★` implies a precision the roll-up does not have.
      text: `average ${Number(mean.toFixed(1))}`,
      glyph: '★',
      spoken: ' stars',
    });
  }
  return segments;
}
