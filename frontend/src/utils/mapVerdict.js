import { eligibleRegions, pickTopEligibleRegion, verdictEligible } from './windowFirstCards.js';
import { resolveRegionDisplay } from './tierUtils.js';
import { compareNames } from './pickGeography.js';

/**
 * The Map tab's window verdict and its region tally — pure logic only
 * (`docs/engineering/map-landing-plan.md` §3 L1, `docs/design/map-landing/README.md` §1).
 *
 * <p>The map draws one window at a time and colours it by per-location score, so it can say
 * neither the verdict the Plan tab states on every card nor which region that verdict is true of.
 * This module answers both, for any window, over any scope.
 *
 * <h2>Nothing here derives a verdict — it selects one</h2>
 *
 * <p>Every tier this module returns is a served {@code BriefingRegion.displayVerdict}, read through
 * the app's own {@link resolveRegionDisplay}. There is <b>no threshold function</b>, and adding one
 * would be a defect rather than a fallback: the design bundle asks for a client rule of
 * {@code >= 3.7 Worth it / >= 2.8 Maybe} "so the fallback lands in the same place" as the API, and
 * it does not — {@code BriefingRatingStats} bands a region <em>mean</em> at {@code >= 3.5} and
 * {@code >= 2.5}, so a region averaging 3.6 would read Worth it on the Plan tab and Maybe on the
 * map. Since {@code displayVerdict} is never null on a served region, the fallback those thresholds
 * were meant to reconcile is unreachable anyway. See map-landing-plan.md §4 #1 and §5 D-1.
 *
 * <p>⚠️ {@code utils/verdictWord.js#verdictWord} (re-exported from `mapLabels.js` for its existing
 * importers) is <b>not</b> the function to reuse here, and this module deliberately does not import
 * it. Its 3.7/2.8 constants are correct for the quantity it serves — a per-location whole star,
 * where they collapse to {@code >= 4} / {@code >= 3} and match {@code DisplayVerdict.resolve}'s
 * per-location bands exactly. A region mean is a different quantity with different bands.
 *
 * <h2>Why the tally is computed in the browser at all</h2>
 *
 * <p>The count beside the verdict ("+2", "everywhere in your area") is taken over the regions
 * <em>in the reader's current scope</em>, and scope is per-user: it is the ≤3h planning area
 * measured from a home postcode, or a region base the reader is planning from. So "how many regions
 * in <em>your</em> area are Worth it" has no servable answer on the shared, ETag-revalidated
 * {@code GET /api/briefing} payload — the same reasoning that keeps reach on its own never-cached
 * contract (map-landing-plan.md §5 D-4; the exit is §6 Q4, a never-cached per-user endpoint).
 *
 * <p>✅ <b>It is a NAMED member of CLAUDE.md's licensed per-user-join class</b> — its sixth, the Map
 * tab's scope class, entry (a) — added at L7 (map-landing-plan.md §3 L7 step 2) together with
 * {@code mapLanding}'s {@code allPoor}/{@code nextWorthIt} and {@code mapDrilldown}'s counts. Until
 * that list grew, this comment claimed a case rather than a permission, because that bullet closes
 * each sub-list with "Members: those N, nothing else" and asserting a licence here before the list
 * granted it would have been the self-authorising move ⚠️ exists to stop.
 *
 * <p><b>What it actually folds over.</b> The tier and the tally are served
 * {@code displayVerdict}s — nothing here bands a number into a word. But the region whose tier is
 * taken is chosen by an argmax over served {@code meanRating}, so this is not a ratings-free
 * computation and must not be described as one: it is a <em>selection</em> among served verdicts,
 * ordered by a served rating, which is a different and cheaper thing than deriving either.
 */

/**
 * The EV row kind this module answers for. Mirrors {@code mapEvents.EVENT_KIND.SOLAR} rather than
 * importing it: `mapEvents.js` already imports from `windowFirstCards.js` as this module does, and
 * a shared literal is cheaper than widening either module's import graph for one string. Pinned by
 * a test that asserts the two agree.
 */
const SOLAR_KIND = 'solar';

/**
 * Composite key for the per-window region index — {@code date|targetType|regionName}, the same
 * shape and the same join key {@code utils/regionsJump.js#buildRegionBestIndex} and
 * {@code utils/mapCallout.js#buildRegionGlossIndex} already use for this arm's per-window region
 * lookups.
 *
 * <p>⚠️ <b>Same key SHAPE, deliberately NOT the same key SET.</b> This index is canopy-filtered
 * ({@link eligibleRegions}) and the other two are not, so a canopy-only region has a
 * {@code bestRating} entry and a gloss entry and no verdict entry. Joining the three on one key to
 * put a "ceiling" beside a ranked mean — which is exactly what the region panel wants to draw —
 * would print a ceiling for a region this index deliberately dropped, re-entering the rated-wood
 * defect from the other side. Look a region up in each index separately, and treat a miss here as
 * "no sky answer", never as "no data".
 *
 * @param {string} date
 * @param {string} targetType
 * @param {string} regionName
 * @returns {string}
 */
export function keyOf(date, targetType, regionName) {
  return `${date}|${targetType}|${regionName}`;
}

/**
 * Every eligible region's served record for every rendered window, keyed
 * {@code date|targetType|regionName}.
 *
 * <p><b>Folded over {@link eligibleRegions}, not over {@code summary.regions}.</b> That filter is
 * the canopy rule {@code PlanWindowProjector.rank} applies before it ranks anything — a region
 * holding no non-canopy slot is dropped, with an all-canopy <em>window</em> keeping its woods. It
 * has to run here, at index-build time, because it is a property of the whole window: applying it
 * after a scope narrowed the candidates would let a window that is all-canopy outside your area but
 * mixed inside it answer the canopy question differently on the two tabs. Without it a rated wood
 * could win the map's argmax on a misty dawn where the backend, the Plan strip and the heat field
 * had all already dropped it — canopy scores run on inverted polarity.
 *
 * <p><b>The values are the served records themselves, not copies.</b> A projection would be one
 * more place for a field to be mis-copied or to go stale, and {@link pickTopEligibleRegion} and
 * {@link resolveRegionDisplay} both read the record directly. Map values are references, so this
 * costs no memory beyond the index itself.
 *
 * <p>First-inserted wins on a repeated key, the same collision rule {@code buildRegionBestIndex}
 * applies. ⚠️ That makes the two indexes consistent in RULE, not in outcome: they fold different
 * region lists (see {@code keyOf} above), so on a duplicated key whose first row is canopy-only in
 * a mixed window they genuinely keep different rows. Neither is wrong; they are answering about
 * different populations.
 *
 * @param {Array<{date: string, eventSummaries: Array<object>}>} days {@code briefing.days}
 * @returns {Map<string, object>} composite key to that region's served record for that window
 */
export function buildRegionVerdictIndex(days) {
  const index = new Map();
  for (const day of Array.isArray(days) ? days : []) {
    if (!day?.date) continue;
    for (const summary of day.eventSummaries ?? []) {
      if (!summary?.targetType) continue;
      for (const region of eligibleRegions(summary)) {
        if (!region?.regionName) continue;
        const key = keyOf(day.date, summary.targetType, region.regionName);
        if (!index.has(key)) index.set(key, region);
      }
    }
  }
  return index;
}

/**
 * Every window's served {@code shapedLeadRegion}, keyed {@code date|targetType}. Present on a body the
 * server shaped by the reader's sub-region picks (and only then): the shaper strips every region
 * {@code meanRating}, which {@link pickTopEligibleRegion} ranks and skips by, so the lead region is
 * served instead, chosen by verdict tier alone (sub-regions-plan S5a). A selection among served names;
 * nothing is derived.
 *
 * @param {Array<{date: string, eventSummaries: Array<object>}>} days {@code briefing.days}
 * @returns {Map<string, string>} window key to the lead region's name; empty for an unshaped body
 */
export function buildShapedLeadIndex(days) {
  const index = new Map();
  for (const day of Array.isArray(days) ? days : []) {
    if (!day?.date) continue;
    for (const summary of day.eventSummaries ?? []) {
      const lead = summary?.shapedLeadRegion;
      if (summary?.targetType && typeof lead === 'string' && lead) {
        index.set(`${day.date}|${summary.targetType}`, lead);
      }
    }
  }
  return index;
}

/**
 * The reach answer's per-region verdicts for ONE drive tier, indexed the way {@link buildRegionVerdictIndex} indexes
 * the served ones (reach-scoped-card-plan R3, D9): {@code date|targetType|regionName} to a record.
 *
 * <p><b>The record is the server's, not a derivation.</b> Each is the served {@code regions[]} entry of the tier's
 * window ({@code regionName}, {@code displayVerdict}, {@code meanRating}), plus {@code reachRank}: its position in the
 * server's own best-first order. The served index ranks with the sample gate ({@code verdictEligible}), a flag
 * these entries do not carry; the order the server already ranked them in (the projector's, over the pruned tree, the
 * window-level canopy rule applied) is the ranking, and {@link windowVerdict} selects by it. No verdict is derived
 * here and no number is compared with a threshold.
 *
 * <p>{@code windowKeys} is the set of {@code date|targetType} the tier answered for at all, so a window the answer
 * does not name keeps today's served verdict (the card builder does the same: no entry, today's word).
 *
 * @param {?Array<object>} windows one tier's windows from {@code GET /api/user/settings/reach-verdicts}
 * @returns {{index: Map<string, object>, windowKeys: Set<string>}} the per-region records and the answered windows
 */
export function buildReachVerdictIndex(windows) {
  const index = new Map();
  const windowKeys = new Set();
  for (const window of Array.isArray(windows) ? windows : []) {
    if (!window?.date || !window?.targetType) continue;
    windowKeys.add(`${window.date}|${window.targetType}`);
    (Array.isArray(window.regions) ? window.regions : []).forEach((region, reachRank) => {
      if (!region?.regionName) return;
      const key = keyOf(window.date, window.targetType, region.regionName);
      if (!index.has(key)) index.set(key, { ...region, reachRank });
    });
  }
  return { index, windowKeys };
}

/** The served verdict tiers, best first: the order a shaped window's regions are ranked in without a mean. */
const TIER_ORDER = ['WORTH_IT', 'MAYBE', 'UNRATED', 'STAND_DOWN', 'AWAITING'];

/**
 * A verdict tier's place in a shaped window's order, best first; an unknown tier last. Shared by the pill's
 * lead pick and the window panel's rows, which must agree.
 *
 * @param {?string} tier a resolved verdict tier
 * @returns {number}
 */
export function shapedTierRank(tier) {
  const at = TIER_ORDER.indexOf(tier);
  return at < 0 ? TIER_ORDER.length : at;
}

/**
 * The region a SHAPED window's verdict is true of, over the in-scope records. The served
 * {@code shapedLeadRegion} when it is among them; otherwise (the lead lies outside the scope) the best
 * by the same order the server used — verdict-eligible first, then tier, then name — never a mean,
 * because a shaped body carries none. A record that was not scored ({@code scoredLocationCount} 0) has
 * no verdict to state, exactly as a region without a mean has none on an unshaped body.
 *
 * @param {Array<object>} records the in-scope served region records
 * @param {?string} leadName the window's served {@code shapedLeadRegion}
 * @returns {?object} the record, or null when none was scored
 */
function pickShapedTop(records, leadName) {
  const scored = records.filter((record) => record.scoredLocationCount > 0);
  const lead = scored.find((record) => record.regionName === leadName);
  if (lead) return lead;
  const rank = (record) => shapedTierRank(resolveRegionDisplay(record));
  return [...scored].sort((a, b) => (
    Number(verdictEligible(b)) - Number(verdictEligible(a))
    || rank(a) - rank(b)
    || compareNames(a.regionName, b.regionName)
  ))[0] ?? null;
}

/**
 * The top of a reach window's in-scope records, by the server's own best-first order ({@code reachRank}). A record with
 * no finite mean is skipped, exactly as {@link pickTopEligibleRegion} skips one, so an unrated window is still no
 * answer.
 *
 * @param {Array<object>} records in-scope records from {@link buildReachVerdictIndex}
 * @returns {?object} the best-ranked record carrying a finite mean, or null
 */
function pickTopServedOrder(records) {
  let best = null;
  for (const record of records) {
    if (!Number.isFinite(record?.meanRating)) continue;
    if (best === null || record.reachRank < best.reachRank) best = record;
  }
  return best;
}

/** The record the window's word is taken from: the shaped lead, the served reach order, or the best mean. */
function leadRecord(records, shapedLeads, windowLeadKey) {
  if (shapedLeads instanceof Map) return pickShapedTop(records, shapedLeads.get(windowLeadKey) ?? null);
  // A record carrying `reachRank` is the reach answer's (R3): ranked by the server's own order, not re-ranked here.
  const reachRanked = records.length > 0 && records.every((record) => Number.isInteger(record.reachRank));
  return reachRanked ? pickTopServedOrder(records) : pickTopEligibleRegion(records);
}

/** How many OTHER records carry the lead's tier. */
function sharingCountOf(records, top, tier) {
  let count = 0;
  for (const record of records) {
    if (record !== top && resolveRegionDisplay(record) === tier) count += 1;
  }
  return count;
}

/**
 * One window's verdict, the region it is true of, and how many other in-scope regions share it.
 *
 * <p><b>The three label cases the design specifies fall out of the return value</b>, and the third
 * is the one that regressed while the design was being made:
 * <ul>
 *   <li>{@code sharingCount === 0} → name the region alone ("WORTH IT · the Lakes")</li>
 *   <li>{@code sharingCount > 0 && !allInScope} → name it and count the rest
 *       ("WORTH IT · Northumberland +2")</li>
 *   <li>{@code allInScope} → name NO region ("POOR · everywhere in your area"). Naming the top one
 *       when they all share the tier presents the least-bad region as a destination, which is the
 *       overclaim of case 1 inverted.</li>
 * </ul>
 *
 * <p><b>What counts in the denominator.</b> {@code scopedRegionCount} is every distinct region name
 * in scope, including ones this index has no entry for. That is deliberate and it is the safe
 * direction: a region with no entry is not evidence that everywhere agrees, so its presence makes
 * {@code allInScope} false and the label falls back to naming a region and counting — which
 * understates agreement rather than asserting it. Above the one-region guard,
 * {@code allInScope === (sharingCount + 1 === scopedRegionCount)}.
 *
 * <p>⚠️ <b>The common cause of a missing entry is the canopy filter, not a thin payload.</b> A
 * woodland-only region inside the reader's area is dropped from the index on every mixed window
 * (see {@link buildRegionVerdictIndex}), so it sits in the denominator and never in
 * {@code sharingCount} — which makes the all-in-scope case rarer for that reader than the design
 * assumes. That is the honest answer as far as this module goes: a region with no sky answer cannot
 * be said to agree. Whether "everywhere in your area" should instead count only the regions this
 * window <em>could</em> answer for is a copy decision, and it belongs to the phase that renders the
 * words (map-landing-plan.md §6 Q8), not to the phase that counts.
 *
 * <p><b>A one-region scope never says "everywhere".</b> With a single region in scope the word
 * would be true and useless — it is the region, named. Hence the {@code > 1} guard, which is the
 * design's own {@code n > 1} condition.
 *
 * <p><b>Returns null when no in-scope region carries a finite mean</b> — an unrated window, where
 * the honest answer is to render nothing rather than a word. This is also why the returned
 * {@code tier} is almost never {@code AWAITING}: a finite {@code meanRating} means the region was
 * scored, and a scored region's {@code displayVerdict} is one of the three real bands — or
 * {@code UNRATED} (unrated-verdict-plan.md U2): a region with a finite mean whose sample the verdict
 * gate withheld a verdict from. {@code UNRATED} is a first-class tier here, not a degenerate one: it
 * is returned as itself, tallied like any other (so "Too few rated · Northumberland +2" counts the
 * regions sharing it), and renders through {@code VERDICT_LABEL.UNRATED} on the pill. The other
 * exception is a legacy cached payload carrying the triage {@code verdict} and no
 * {@code displayVerdict}, which {@link resolveRegionDisplay} maps rather than dropping.
 *
 * <p>⚠️ <b>{@code null} is overloaded and is NOT a "this is a night event" signal.</b> It means any
 * of: no index, no date, no target type, an empty scope, no scoped region present in the index, or
 * nothing scored. A caller that needs to tell a night window from an unrated solar one must read
 * the EV row's own {@code kind} ({@code EVENT_KIND.SOLAR}) — that is the discriminator, and it is
 * the one the region panel's four-way note will need. Do not lean on {@code undefined}-versus-
 * {@code null} anywhere for this; it is an artefact of which object a field was never set on.
 *
 * @param {object} args
 * @param {?Map<string, object>} args.index from {@link buildRegionVerdictIndex}
 * @param {?string} args.date the window's date
 * @param {?string} args.targetType SUNRISE or SUNSET — a night window has no per-region rollup and
 *        must never be passed one (map-tab-v2-plan.md O-16)
 * @param {Array<string>} args.regionsInScope region names currently in scope, deduplicated here
 * @param {?Map<string, string>} [args.shapedLeads] from {@link buildShapedLeadIndex}; present ONLY for a
 *        body the server shaped by the reader's picks, where it replaces the mean-ranked pick (a shaped
 *        region carries no mean, so {@link pickTopEligibleRegion} would find none and the pill would
 *        lose its verdict word). Null or absent leaves the pick exactly as it was.
 * @param {?number} [args.scopeTierMinutes] set when {@code index} is the reach answer's
 *        ({@link buildReachVerdictIndex}): stamped onto the result as {@code scope.tierMinutes}
 * @returns {?{tier: string, regionName: ?string, sharingCount: number, allInScope: boolean,
 *          scopedRegionCount: number, scope: ({tierMinutes: number}|undefined)}}
 */
export function windowVerdict({
  index, date, targetType, regionsInScope, shapedLeads = null, scopeTierMinutes = null,
}) {
  if (!index || !date || !targetType) return null;
  const names = [...new Set((Array.isArray(regionsInScope) ? regionsInScope : []).filter(Boolean))];
  if (names.length === 0) return null;

  const records = [];
  for (const name of names) {
    const record = index.get(keyOf(date, targetType, name));
    if (record) records.push(record);
  }

  const top = leadRecord(records, shapedLeads, `${date}|${targetType}`);
  if (!top) return null;

  // Through the app's shared helper, not `top.displayVerdict` raw: it prefers the served field and
  // falls back to mapping a legacy payload's triage `verdict` (GO/MARGINAL/STANDDOWN) rather than
  // reading it as AWAITING. ⚠️ `windowFirstCards` and `windowFirstRegions` both read the raw field
  // today, so on such a payload this surface and the region rows beneath it would disagree — noted
  // rather than silently diverged from, and the convergence belongs to the phase that renders both
  // (map-landing-plan.md §3 L5).
  const tier = resolveRegionDisplay(top);
  const sharingCount = sharingCountOf(records, top, tier);

  return {
    tier,
    regionName: top.regionName ?? null,
    sharingCount,
    allInScope: names.length > 1 && sharingCount + 1 === names.length,
    scopedRegionCount: names.length,
    // Present only on a verdict taken from the reach answer: the drive tier the word is true within. The pill,
    // the panel and the lists print and speak it (D6); its absence means the word is the scope's whole-region one.
    ...(scopeTierMinutes != null ? { scope: { tierMinutes: scopeTierMinutes } } : {}),
  };
}

/**
 * The distinct region names in a pool of heat spots — the scope-limited region set
 * {@link windowVerdict} takes.
 *
 * <p>Fed from {@code buildScopeCounts}' {@code scopeBasePool} ("My area" or "Everywhere", before every
 * OTHER filter), so the tally counts <b>exactly</b> the population the counts footer already reports
 * as "of K". That is what makes the design's first check meaningful: minimum rating, reach, subject
 * and dark-sky change what the map draws and never reach this list, while the scope segment does.
 *
 * <p>{@code regionName} rather than {@code rid} — {@code heatSpots.js} sets the two from one value
 * and they are the same string, but the named one says what it is. Non-sky subjects are <b>kept</b>:
 * {@code buildHeatSpots} withholds their scores from the field and keeps the spot, so a region
 * reachable only for woods or wildlife hides is still a region in your area, and the backend's own
 * ranking can name it.
 *
 * <p>⚠️ <b>This said "a waterfall's scores" and a waterfall is a SKY subject.</b>
 * {@code SKY_SUBJECT_TYPES} is LANDSCAPE, SEASCAPE and WATERFALL, so a waterfall keeps its scores
 * and is not an example of anything withheld; the withheld set is WILDLIFE-, WOODLAND- or
 * BLUEBELL-only sites, and an untagged location counts as a candidate. The error was copied forward
 * into {@code mapDrilldown.js} at L6 and from there into CLAUDE.md at L7, where a fact-check caught
 * it — corrected in all five places at once, this being the original.
 *
 * @param {Array<{regionName: ?string}>} spots
 * @returns {string[]} distinct region names, in first-seen order
 */
export function regionNamesOf(spots) {
  const names = [];
  const seen = new Set();
  for (const spot of Array.isArray(spots) ? spots : []) {
    const name = spot?.regionName;
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  return names;
}

/**
 * Every SOLAR EV row's verdict, keyed by row id — the map's whole verdict channel, in one pure
 * function.
 *
 * <p><b>Extracted from `MapView` rather than left inline</b>, on the doors series' own correction:
 * D2 shipped a no-caller-yet code path, review charged that its logic was untestable through any
 * UI that did not exist, and the fix was to lift the logic into a pure module and leave a thin
 * wrapper behind. This is that shape — the guards (missing index, night rows), the
 * suppression of a null verdict and the {@code row.id} keying are all here, where a test can reach
 * them, and the component keeps one call.
 *
 * <p><b>Night rows are skipped by KIND, not by target type.</b> Astro and aurora carry no
 * per-region rollup at all (map-tab-v2-plan.md O-16), and §6 Q1 decided their verdict cell renders
 * empty. Keying off {@code row.kind} rather than off a `windowVerdict` miss is what makes that a
 * stated rule instead of a coincidence of the index happening to hold no night keys.
 *
 * @param {object} args
 * @param {Array<{id: string, kind: string, date: string, eventType: string}>} args.events the EV list
 * @param {?Map<string, object>} args.index from {@link buildRegionVerdictIndex}
 * @param {Array<string>} args.regionsInScope region names currently in scope
 * @param {?Map<string, string>} [args.shapedLeads] the shaped body's lead regions
 *        ({@link buildShapedLeadIndex}); null for everyone else
 * @param {?{index: Map<string, object>, windowKeys: Set<string>, regionsInScope: Array<string>, tierMinutes: number}}
 *        [args.reach] the active drive tier's served per-region verdicts ({@link buildReachVerdictIndex}), with
 *        the regions in scope that have a place in reach; null leaves every row exactly as it was
 * @returns {Map<string, object>} row id to that window's verdict, omitting rows that have none
 */
export function buildEvVerdicts({
  events, index, regionsInScope, shapedLeads = null, reach = null,
}) {
  const out = new Map();
  if (!index) return out;
  for (const row of Array.isArray(events) ? events : []) {
    if (row?.kind !== SOLAR_KIND) continue;
    // ⚠️ **`served`, not just `kind`** — and `utils/mapEvents.js` states this rule three lines above
    // the branch that breaks it: "a caller wanting 'the next N windows' must gate on `served`, never
    // on list position alone". This function is older than the flag (L1 wrote it, L4 added
    // `served`), which is how it came to check one and not the other.
    //
    // A D-13 filler row is a date `forecastDates` carries that the briefing served no WINDOW for,
    // and its only gate is `date >= todayStr`. But `buildRegionVerdictIndex` is folded from the
    // whole `briefing.days` tree, which still holds that date's `eventSummary` — so the key hits and
    // the filler is handed a real verdict. The reachable case is not exotic: `PlanWindowProjector`
    // withdraws an ELAPSED window from the rendered set while `forecastDates` still carries today,
    // so every morning after sunrise the list leads with a filler for a window hours in the past,
    // and the pill would colour it, tint it and let a drilldown open on it — over a scope pool that
    // has no heat points for it, so its region rows would read `0 of N` beneath a served verdict.
    //
    // Found by the cross-vendor review on #792. `mapLanding.landingRows` already gated on this
    // (L4's own step 2); the pill and the drilldown did not.
    if (row.served === false) continue;
    // A window the reach answer names is answered from it, over the regions in scope AND in reach (R3); one it does
    // not name keeps today's served verdict, so an absent entry is never a different headline.
    const fromReach = reach != null
      && reach.windowKeys.has(`${row.date}|${row.eventType}`);
    const verdict = fromReach
      ? windowVerdict({
        index: reach.index,
        date: row.date,
        targetType: row.eventType,
        regionsInScope: reach.regionsInScope,
        scopeTierMinutes: reach.tierMinutes,
      })
      : windowVerdict({
        index, date: row.date, targetType: row.eventType, regionsInScope, shapedLeads,
      });
    if (verdict) out.set(row.id, verdict);
  }
  return out;
}

/**
 * The region line under the pill's verdict word — the design's three label cases, in one place
 * (`docs/design/map-landing/README.md` §1 "Naming the region", map-landing-plan.md §3 L2).
 *
 * <ul>
 *   <li>one region in the tier → the region's name</li>
 *   <li>several, not all → {@code "<name> +N"}, N being the OTHERS that share it</li>
 *   <li>every region in scope (n &gt; 1) → no name at all, the scope's own words</li>
 * </ul>
 *
 * <p><b>Both failures the third case exists to prevent were made during the design.</b> Naming only
 * the strongest overclaims — three regions Worth it reading as <em>only</em> the Lakes. Naming the
 * top one when they all share the tier presents the least-bad region as a destination, which is the
 * same overclaim inverted. The count is the more useful half either way: one region Worth it is a
 * <em>where</em> answer, three is a <em>pick on drive time</em> answer.
 *
 * <p>⚠️ <b>The "everywhere" wording follows the scope segment, and there are two forms, not the
 * three the plan first specified</b> (§4 #7). "My area" gets <em>everywhere in your area</em>;
 * "Everywhere" gets <em>everywhere</em>. The third form — <em>everywhere around &lt;base&gt;</em> —
 * cannot render: an away origin scopes to a single region, so {@code allInScope}'s {@code n > 1}
 * guard is never satisfied there.
 *
 * <p><b>Full served region names, truncated by CSS.</b> The design's curated short-name table
 * ({@code lakes -> the Lakes}) has no producer in this app — that is `map-tab-v2-plan.md` **O-4**,
 * still open — and inventing a client-side map would be a second source of truth for a region's
 * name. The pill ellipses instead.
 *
 * @param {?{regionName: ?string, sharingCount: number, allInScope: boolean}} verdict from
 *        {@link windowVerdict}; null yields an empty string
 * @param {object} [opts]
 * @param {boolean} [opts.scopeIsArea] true when the scope segment is "My area" rather than
 *        "Everywhere" — decides only the all-in-scope wording
 * @returns {string} the region line, or '' when there is nothing to name
 */
export function verdictRegionLabel(verdict, { scopeIsArea = true } = {}) {
  if (!verdict) return '';
  // A scoped verdict is qualified by its scope words on the same line ("everywhere · within 45m"), and the longer
  // "everywhere in your area" is always cut there, so it takes the short word.
  if (verdict.allInScope) return scopeIsArea && !verdict.scope ? 'everywhere in your area' : 'everywhere';
  if (!verdict.regionName) return '';
  return verdict.sharingCount > 0
    ? `${verdict.regionName} +${verdict.sharingCount}`
    : verdict.regionName;
}

/**
 * The drive-tier scope the verdicts of a list of windows are true within, or null unless EVERY verdict in the list was
 * taken from the reach answer. Every reach verdict on the tab is for the one active tier, so the first speaks for the
 * list: the dropdown and the phone's Windows section caption their rows with it (reach-scoped-card-plan D6, R3). A row
 * that fell back to the served word (a window the answer does not name) would sit under "Verdicts within 45m" and not
 * be, so one unscoped verdict withdraws the caption.
 *
 * @param {?Map<string, {scope: ?{tierMinutes: number}}>} verdicts row id to verdict ({@link buildEvVerdicts})
 * @returns {?{tierMinutes: number}} the scope, or null
 */
export function verdictsScope(verdicts) {
  if (!(verdicts instanceof Map)) return null;
  let scope = null;
  for (const verdict of verdicts.values()) {
    if (!verdict) continue;
    if (!verdict.scope) return null;
    scope = scope ?? verdict.scope;
  }
  return scope;
}
