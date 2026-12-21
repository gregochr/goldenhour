/**
 * The rest line: what a stood-down card's Best row says instead of "nothing to show" (rest-line-plan.md).
 *
 * <p>A COPY lookup, and licensed as one (architecture-decisions.md, "Backend-heavy"): keyed by a served sky
 * ({@code card.blankedSky}), a served reason ({@code card.blankedReason}) and the card's own date and event. It
 * decides no rating, verdict, pick or ranking, and reads no clock and no random source, so the same card shows the
 * same line on every reload and every device.
 */

/**
 * Each served sky name's group of lines. Every {@code SkyCondition} name has one.
 *
 * @type {Readonly<Record<string, string>>}
 */
export const REST_SKY_GROUP = Object.freeze({
  THUNDER: 'STORM',
  SNOW: 'WINTRY',
  SLEET: 'WINTRY',
  RAIN: 'WET',
  SHOWERS: 'WET',
  DRIZZLE: 'WET',
  FOG: 'MURK',
  MIST: 'MURK',
  HIGH_CLOUD: 'GREY',
  PARTLY_CLOUDY: 'GREY',
  CLOUDY: 'GREY',
  OVERCAST: 'GREY',
  CLEAR: 'CLEAR',
  MOSTLY_CLEAR: 'CLEAR',
});

/**
 * The lines, by group and event. British, dry and short: never a word against photographing, never a promise of
 * good light, and the CLEAR lines say nothing about the sun (a stand-down under a clear place is real).
 *
 * <p>Every line is at most {@link REST_LINE_MAX_LENGTH} characters, so the Best row stays one line at 320px; a
 * test enforces it. {@code ANY} is the group for a card with no served sky.
 *
 * @type {Readonly<Record<string, {SUNRISE: ReadonlyArray<string>, SUNSET: ReadonlyArray<string>}>>}
 */
export const REST_LINES = Object.freeze({
  WET: Object.freeze({
    SUNRISE: Object.freeze(['Kettle on', 'Back to sleep', 'Lie in', 'Toast and radio', 'Snooze, no guilt']),
    SUNSET: Object.freeze(['Takeaway night', 'Sofa and a film', 'Soup night', 'Dry the kit bag', 'Edit your shots']),
  }),
  STORM: Object.freeze({
    SUNRISE: Object.freeze(['Stay put', 'Hear it from bed', 'Stay dry indoors']),
    SUNSET: Object.freeze(['Order in', 'Stay in tonight']),
  }),
  WINTRY: Object.freeze({
    SUNRISE: Object.freeze(['Porridge first', 'Duvet day', 'Thermals, toast']),
    SUNSET: Object.freeze(['Hot chocolate', 'Stew night', 'Feet up']),
  }),
  MURK: Object.freeze({
    SUNRISE: Object.freeze(['Second cup', 'Slow breakfast']),
    SUNSET: Object.freeze(['Early night', 'Book and a brew', 'Back up photos']),
  }),
  GREY: Object.freeze({
    SUNRISE: Object.freeze(['Snooze till nine', 'Proper breakfast', 'Slow start']),
    SUNSET: Object.freeze(['Clean filters', 'Charge batteries', 'Edit your shots', 'Telly night']),
  }),
  CLEAR: Object.freeze({
    SUNRISE: Object.freeze(['Scout a new spot', 'Slow breakfast']),
    SUNSET: Object.freeze(['Plan a trip', 'Clean filters']),
  }),
  ANY: Object.freeze({
    SUNRISE: Object.freeze(['Lie in', 'Coffee instead']),
    SUNSET: Object.freeze(['Night off', 'Telly and a brew']),
  }),
});

/** The longest a line may be: the length of "nothing to show" plus one, so the row stays on one line. */
export const REST_LINE_MAX_LENGTH = 16;

/**
 * The topic types that do NOT suppress the line: the two day-scoped tide types fall on both windows of a spring-tide
 * day whatever the alignment, so they would otherwise suppress it for days every month. Any other type suppresses,
 * so a new topic type suppresses by default (fail closed).
 *
 * @type {ReadonlyArray<string>}
 */
export const REST_TOPIC_EXEMPT = Object.freeze(['SPRING_TIDE', 'KING_TIDE']);

/**
 * A small stable string hash (djb2, unsigned), so the pick is the same on every reload and device.
 *
 * @param {string} text the text to hash
 * @returns {number} a non-negative integer
 */
function stableHash(text) {
  let hash = 5381;
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash * 33) + text.charCodeAt(i)) >>> 0;
  }
  return hash;
}

/**
 * The group of lines a card draws from: a fog reason is always MURK (the note says "fog", and a GREY line under it
 * would disagree); otherwise the served sky's group, or ANY with no sky.
 *
 * @param {?object} card the card descriptor
 * @returns {string} a key of {@link REST_LINES}
 */
function groupOf(card) {
  if (card?.blankedReason === 'FOG') return 'MURK';
  return REST_SKY_GROUP[card?.blankedSky] ?? 'ANY';
}

/**
 * The rest line for a stood-down card.
 *
 * @param {object} card the card descriptor ({@code blankedReason}, {@code blankedSky}, {@code date},
 *        {@code targetType})
 * @returns {string} the line, chosen by a stable hash of the card's own date and event
 */
export function restLineFor(card) {
  const event = card?.targetType === 'SUNRISE' ? 'SUNRISE' : 'SUNSET';
  const list = REST_LINES[groupOf(card)][event];
  return list[stableHash(`${card?.date}|${card?.targetType}`) % list.length];
}

/**
 * Whether a window's visible topics leave the rest line free to show: only the exempt tide types may be present.
 *
 * <p>Hot topics are never silenced by a stand-down (the two-question rule): a fog stand-down can sit under a cloud
 * inversion, a wintry one under fresh snow, a night one under an aurora. Telling a photographer to stay in on
 * those mornings would be wrong, so any other topic suppresses the line. Fails closed: an unknown (non-array)
 * list suppresses.
 *
 * @param {?Array<{badge: ?{type: ?string}}>} topics the window's scope-filtered topic rows
 * @returns {boolean} true when the line may show
 */
export function topicsAllowRestLine(topics) {
  if (!Array.isArray(topics)) return false;
  return topics.every((row) => REST_TOPIC_EXEMPT.includes(row?.badge?.type));
}
