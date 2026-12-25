/**
 * Sky symbols (docs/engineering/sky-symbols-plan.md, SK2): the client's small share of the sky feature.
 *
 * <p>The sky of a slot is SERVED ({@code slot.sky}, the server's {@code SkyCondition} name): nothing here derives a
 * sky from cloud figures. What lives here is the reach-scoped aggregation the card prints over its own pool (the most
 * common sky and its share, licensed beside {@code bestReachOf} in architecture-decisions.md "Backend-heavy") and the
 * one friendly line's predicate.
 */

/**
 * The 14 sky names in the SERVER's precedence order ({@code SkyCondition}'s declaration order: wet before dry, then
 * fog and mist, then the cloud ladder). A twin of the server's enum, like {@code NAMED_FLOOR}'s twin of the named
 * floor; {@code skyCondition.test.js} pins it. A tie in {@link commonSky} goes to the earlier entry, so it never hides
 * rain.
 */
export const SKY_ORDER = [
  'THUNDER',
  'SNOW',
  'SLEET',
  'RAIN',
  'SHOWERS',
  'DRIZZLE',
  'FOG',
  'MIST',
  'HIGH_CLOUD',
  'CLEAR',
  'MOSTLY_CLEAR',
  'PARTLY_CLOUDY',
  'CLOUDY',
  'OVERCAST',
];

/** The word for each sky, as the symbol's label, the card's sky row and the sheet's screen-reader word print it. */
export const SKY_LABEL = {
  THUNDER: 'Thunder',
  SNOW: 'Snow',
  SLEET: 'Sleet',
  RAIN: 'Rain',
  SHOWERS: 'Showers',
  DRIZZLE: 'Drizzle',
  FOG: 'Fog',
  MIST: 'Mist',
  HIGH_CLOUD: 'High cloud',
  CLEAR: 'Clear',
  MOSTLY_CLEAR: 'Mostly clear',
  PARTLY_CLOUDY: 'Partly cloudy',
  CLOUDY: 'Cloudy',
  OVERCAST: 'Overcast',
};

/** The skies with something falling: the friendly clear-morning line never shows beside any of them. */
export const WET_SKIES = ['DRIZZLE', 'SHOWERS', 'RAIN', 'SLEET', 'SNOW', 'THUNDER'];

/** From this many places with a sky the share reads in tenths ("9 in 10 places"); below it, "2 of 3 places". */
const MIN_PLACES_FOR_TENTHS = 10;

/** The sky with the highest count, a tie going to the earliest in {@link SKY_ORDER}. */
function mostCommon(counts) {
  let best = null;
  for (const sky of SKY_ORDER) {
    const count = counts.get(sky) ?? 0;
    if (count > 0 && (best === null || count > best.count)) best = { sky, count };
  }
  return best;
}

/**
 * The most common sky across a card's pool and its share.
 *
 * <p>Over the pool the card already counts (the spread's reach-gated, sub-region-shaped places). A tie goes to the sky
 * earliest in {@link SKY_ORDER}. The share is of the places that HAVE a sky, rounded to tenths from ten places up
 * ({@code 9 in 10 places}) and spelt as a plain count below that ({@code 2 of 3 places}: a tenth of three places
 * would overstate). Null when no place has a sky.
 *
 * @param {Array<{sky?: ?string}>} pool the card's spots
 * @returns {?{sky: string, count: number, total: number, share: string, short: string}} the answer, or null; `share`
 *          is spoken ("9 in 10 places"), `short` printed ("9 in 10")
 */
export function commonSky(pool) {
  const counts = new Map();
  let total = 0;
  for (const spot of pool || []) {
    const sky = spot?.sky;
    if (typeof sky !== 'string' || !SKY_ORDER.includes(sky)) continue;
    counts.set(sky, (counts.get(sky) ?? 0) + 1);
    total += 1;
  }
  if (total === 0) return null;
  const best = mostCommon(counts);
  // "10 in 10" is a claim of every place, so a single odd one out (19 clear and 1 rain) caps at 9.
  const tenths = best.count === total ? 10 : Math.min(9, Math.round((best.count / total) * 10));
  const short = total >= MIN_PLACES_FOR_TENTHS ? `${tenths} in 10` : `${best.count} of ${total}`;
  const noun = total >= MIN_PLACES_FOR_TENTHS || total !== 1 ? 'places' : 'place';
  // `share` is the spoken form, `short` the visible one (the card has no room for the noun).
  return { sky: best.sky, count: best.count, total, share: `${short} ${noun}`, short };
}

/**
 * Whether the card closes with "Not one for the camera, but a lovely clear morning."
 *
 * <p>Only a rated Poor ({@code STAND_DOWN}) card: a blanked card says "unsettled" or "fog" instead, and an away day
 * has no forecast. The common sky must be clear or mostly clear, and no place of the pool may have a wet sky.
 *
 * @param {object} card a heat-strip card ({@code verdict}, {@code away}, {@code blankedReason})
 * @param {?{sky: string}} common the card's {@link commonSky}
 * @param {Array<{sky?: ?string}>} pool the card's spots
 * @returns {boolean} true to print the line
 */
export function showsClearLine(card, common, pool) {
  if (card?.verdict !== 'STAND_DOWN' || card.away || card.blankedReason != null) return false;
  if (common?.sky !== 'CLEAR' && common?.sky !== 'MOSTLY_CLEAR') return false;
  return !(pool || []).some((spot) => WET_SKIES.includes(spot?.sky));
}

/**
 * The closing line's words, as printed.
 *
 * @param {boolean} sunrise true for a sunrise card
 * @returns {string} the sentence
 */
export function clearLineText(sunrise) {
  return `Not one for the camera, but a lovely clear ${sunrise ? 'morning' : 'evening'}.`;
}

/** The clear-to-overcast skies read "clear sky"; the rest (high cloud, rain, fog, mist...) are their own word. */
const SKY_SUFFIXED = ['CLEAR', 'MOSTLY_CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'OVERCAST'];

/**
 * A sky as a spoken noun phrase: "clear sky", "rain", "partly cloudy sky".
 *
 * @param {string} sky a served sky name
 * @returns {string} lower-case words
 */
export function skyPhrase(sky) {
  const word = (SKY_LABEL[sky] ?? '').toLowerCase();
  return SKY_SUFFIXED.includes(sky) ? `${word} sky` : word;
}

/**
 * The closing line as the card's spoken sentence carries it: lower-case, no full stop, so it reads as one more clause.
 *
 * @param {boolean} sunrise true for a sunrise card
 * @returns {string} the clause
 */
export function clearLineSpoken(sunrise) {
  return clearLineText(sunrise).replace(/^N/, 'n').replace(/\.$/, '');
}
