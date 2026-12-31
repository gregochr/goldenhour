/**
 * What the Night view reads off a served night ({@code GET /api/nights}): which places it ranks, the header's verdict
 * and best, the List's card and the lines under the chips. Served fields only; nothing here rates, ranks or words.
 *
 * <p>Imported only by lazy map code, so it costs the first paint nothing.
 */
import { isNightType } from './mapSequences.js';
import { VERDICT_LABEL } from './windowFirstCards.js';
import { isFarSpot } from './reachLens.js';
import { usableRating } from './windowFirstSpots.js';

/** The block of the layer on screen: the night's aurora, else its dark sky. Null with no night. */
export function nightBlock(night, eventType) {
  return (eventType === 'AURORA' ? night?.aurora : night?.darkSky) ?? null;
}

/**
 * What the map needs to know about the night on screen before it paints: {@code notScored} (a night is on screen
 * and its layer is served unscored), {@code empty} (Night with no night at all) and {@code hidden} (either: no heat,
 * no legend and no "not scored" line).
 *
 * @param {?object} night the served night on screen
 * @param {string} eventType
 * @param {?string} nightDate
 * @returns {{notScored: boolean, empty: boolean, hidden: boolean, auroraEventOnScreen: boolean}}
 */
export function nightFactsFor(night, eventType, nightDate) {
  const isNight = isNightType(eventType);
  const block = isNight ? nightBlock(night, eventType) : null;
  const notScored = Boolean(block) && !block.scored;
  const empty = isNight && !nightDate;
  // The Night view draws a Lite reader's aurora door on this night, so no second door beside it.
  const auroraEventOnScreen = isNight && night?.nightEvent?.kind === 'AURORA';
  return {
    notScored, empty, hidden: notScored || empty, auroraEventOnScreen,
  };
}

/** Whether a dark-sky block lets a row through: a gated row, one with no id, or a place the latest run ranked. */
function rankedBy(block) {
  const ranked = new Set(block.scored ? block.order : []);
  return (row) => row?.gated === true || row?.locationId == null || ranked.has(row.locationId);
}

/**
 * The night's astro rows (name to row) narrowed to the places the served night ranks: an older row of a place the
 * latest run did not rank is not a rating, and an unscored night has none. A gated row stays (it is the reader's
 * "outside your sub-regions", not a rating). With no served night the rows are as they arrived.
 *
 * @param {Object<string, object>} rows
 * @param {?object} night
 * @returns {Object<string, object>}
 */
export function rankedAstroRows(rows, night) {
  const block = night?.darkSky;
  if (!block) return rows;
  const keep = rankedBy(block);
  return Object.fromEntries(Object.entries(rows).filter(([, row]) => keep(row)));
}

/** {@link rankedAstroRows} over the preview map (date to row list), for every served night it holds. */
export function rankedAstroPreview(byDate, nights) {
  if (!nights?.length) return byDate;
  const next = new Map(byDate);
  for (const night of nights) {
    const rows = byDate.get(night.date);
    if (!Array.isArray(rows) || !night.darkSky) continue;
    next.set(night.date, rows.filter(rankedBy(night.darkSky)));
  }
  return next;
}

/** A block's verdict and best at the reader's drive tier, and whether that tier's entry was the one read. */
function tierPick(block, tierId) {
  const entry = block.byTier?.[tierId];
  return { pick: entry ?? block, tiered: Boolean(entry) };
}

/**
 * The window rows with each scored night's {@code verdict}, {@code best} and {@code bestRating} read from the drive
 * tier, as the header reads them, so a list, a pill and a header never disagree about one night.
 *
 * @param {Array<object>} rows
 * @param {?string} tierId
 * @returns {Array<object>}
 */
export function tierNightRows(rows, tierId) {
  return rows.map((row) => {
    const block = row.night ? nightBlock(row.night, row.eventType) : null;
    const { pick, tiered } = block?.scored ? tierPick(block, tierId) : {};
    if (!tiered) return row;
    return {
      ...row, verdict: pick.verdict ?? null, best: pick.best ?? null, bestRating: pick.best?.rating ?? null,
    };
  });
}

/**
 * The header's facts for a night row: the block's verdict and best read together from the reader's drive tier, else
 * the top level (Any, unmeasured and LITE have no tier entry). A night not scored says so: an aurora layer "not rated
 * yet" (a live alert has just come in), the dark sky "not scored yet".
 *
 * <p>{@code withinMinutes} is the tier's limit where its entry was read.
 *
 * @param {object} row a night row
 * @param {?string} tierId the active drive tier's id
 * @returns {{verdictLabel: ?string, best: ?{rating: number, name: string}, unscored: boolean, withinMinutes: ?number}}
 */
export function nightHeadline(row, tierId) {
  const block = nightBlock(row.night, row.eventType);
  if (!block?.scored) {
    const verdictLabel = row.eventType === 'AURORA' ? 'Not rated yet' : 'Not scored yet';
    return {
      verdictLabel, best: null, unscored: true, withinMinutes: null,
    };
  }
  const { pick, tiered } = tierPick(block, tierId);
  return {
    withinMinutes: tiered ? Number(tierId) : null,
    verdictLabel: pick.verdict ? VERDICT_LABEL[pick.verdict] ?? null : null,
    best: pick.best ? { rating: pick.best.rating, name: pick.best.name, locationId: pick.best.locationId } : null,
    unscored: false,
  };
}

/** One place of a night's list. */
function nightSpot(location, {
  row, rating, reach, rank,
}) {
  const driveMinutes = reach?.driveMinutes ?? null;
  return {
    key: String(location.id),
    locationId: location.id,
    locationName: location.name,
    regionName: location.regionName ?? null,
    eventType: row.eventType,
    rating,
    driveMinutes,
    driveStatus: reach?.driveStatus ?? null,
    walkMinutes: reach?.walkMinutes ?? null,
    distanceMiles: reach?.distanceMiles ?? null,
    far: isFarSpot(driveMinutes),
    solarEventTime: null,
    ...(rank == null ? { gated: true } : { serverRank: rank }),
  };
}

/**
 * An aurora night's rows by location name: stored first, the live rating only where nothing is stored and the night is
 * the one in progress (the field's rule, {@code auroraPointsFor}).
 */
export function mergeAuroraRows(stored, live, liveOnScreen) {
  const rows = liveOnScreen ? { ...live } : {};
  Object.entries(stored ?? {}).forEach(([name, row]) => {
    if (usableRating(row?.stars) || !rows[name]) rows[name] = row;
  });
  return rows;
}

/**
 * A scored night's spot list card, or null. It is: the served {@code order} is the roster and its order, the rating
 * comes from the night's rows, and the drive from the reach map in force. A LITE reader's rows outside their picks
 * stay as gated places after the ranked ones.
 *
 * @param {object} args
 * @param {?object} args.row the active map row
 * @param {Object<string, object>} args.astroScores the dark-sky rows by location name
 * @param {Object<string, object>} [args.storedAuroraResults] the stored aurora rows by location name
 * @param {Object<string, object>} [args.auroraScores] the live aurora ratings by location name
 * @param {boolean} [args.liveAuroraOnScreen] whether the night on screen is the one the live ratings are of
 * @param {Array<object>} args.locations the roster ({@code id}, {@code name}, {@code regionName})
 * @param {?Map<number, object>} args.reachMap location id to drive, the one the map gates on
 * @param {boolean} args.reachMeasured
 * @returns {?object} {@code {isNight, key, eventType, when, kicker, time, reachMeasured, allSpots}}
 */
export function nightListCard({
  row, astroScores, storedAuroraResults, auroraScores, liveAuroraOnScreen = false, locations, reachMap, reachMeasured,
}) {
  if (!row?.night) return null;
  const block = nightBlock(row.night, row.eventType);
  if (!block?.scored) return null;
  const rows = row.eventType === 'AURORA'
    ? mergeAuroraRows(storedAuroraResults, auroraScores, liveAuroraOnScreen) : astroScores;
  // No rows yet (loading, or the request failed): no card, so the List says why instead of opening empty.
  if (Object.keys(rows ?? {}).length === 0) return null;
  const byId = new Map(locations.map((loc) => [loc.id, loc]));
  const reachOf = (id) => reachMap?.get(Number(id)) ?? null;
  const ranked = block.order.map((id, rank) => ({ location: byId.get(id), rank })).filter((e) => e.location)
    .map(({ location, rank }) => nightSpot(location, {
      row, rank, reach: reachOf(location.id), rating: usableRating(rows[location.name]?.stars) ? rows[location.name].stars : null,
    }));
  const gated = locations.filter((loc) => rows[loc.name]?.gated === true)
    .map((loc) => nightSpot(loc, { row, rank: null, reach: reachOf(loc.id), rating: null }));
  return {
    isNight: true,
    key: row.id,
    eventType: row.eventType,
    when: row.label,
    kicker: row.eventType === 'AURORA' ? 'Aurora' : 'Dark sky',
    time: row.time || undefined,
    reachMeasured,
    allSpots: [...ranked, ...gated],
  };
}

/** A night's served NIGHT topic of a type, or null. */
function topicOf(hotTopics, type, date) {
  return (hotTopics ?? []).find((t) => t.type === type && t.date === date) ?? null;
}

/**
 * The lines under the chips, from the night's served topics: the shower (its name and served short line) on either
 * layer, and the aurora's on the Aurora layer only, saying so when the cloud is assumed. No served short line, no line.
 *
 * @param {object} args {@code night} (served), {@code eventType} and {@code hotTopics}
 * @returns {Array<{key: string, type: string, text: string}>}
 */
export function nightLines({ night, eventType, hotTopics }) {
  if (!night) return [];
  const lines = [];
  const meteor = topicOf(hotTopics, 'METEOR', night.date);
  if (meteor?.showerName && meteor.glance?.value) {
    lines.push({ key: 'meteor', type: 'METEOR', text: `${meteor.showerName} · ${meteor.glance.value}` });
  }
  const aurora = eventType === 'AURORA' ? topicOf(hotTopics, 'AURORA', night.date) : null;
  if (aurora?.glance?.value) {
    const assumed = night.aurora?.cloudAssumed ? ' · cloud not forecast yet, rated as half cloud' : '';
    lines.push({ key: 'aurora', type: 'AURORA', text: `Aurora · ${aurora.glance.value}${assumed}` });
  }
  return lines;
}
