/**
 * The one hot-topic palette — colour and names per HotTopic {@code type}
 * (hot-topics-by-day-plan §1.7, Q9).
 *
 * <p>Presentation only, not a derivation: it maps a served {@code type} to how that type looks.
 * Before this module the app had four private maps (a swatch map in {@code comingUpHandoff.js}, the
 * almanac's glyph maps, the Map's badge-channel icons and the {@code --color-topic-*}
 * family tokens), none keyed by HotTopic type, and the two design mocks disagreed with each other
 * about aurora. The colours here are the app's live {@code SWATCH_COLOR} values moved verbatim —
 * the mocks' hexes are not used.
 *
 * <p>An unknown type gets {@link DEFAULT_SWATCH_COLOR} and the served label, so a topic
 * the client has never heard of is visible rather than dropped.
 */

// The swatch colours and the fallback live in {@code palette.js} (Fell F2c: the one module that holds a raw colour),
// per theme (F4a): `paletteFor(theme).topicSwatch` and `.topicFallback`. Tide and the night-glow violet deliberately do
// NOT follow the CSS tokens (`--color-tide`, `--color-topic-night-sky`) yet: moving them breaks the colour-blind
// separation check in `topicPalette.test.js` (ΔE under 10 against the frost-mist swatch). That is F3's to resolve.

/**
 * Full name for each of the backend's twenty-one types
 * ({@code TopicRarity.RANK_BY_TYPE}). {@code placeNoun} marks the types that live on the coast.
 */
const TOPIC_META = {
  KING_TIDE: { name: 'King tide', placeNoun: 'coastal' },
  SPRING_TIDE: { name: 'Spring tide', placeNoun: 'coastal' },
  STORM_SURGE: { name: 'Storm surge', placeNoun: 'coastal' },
  INVERSION: { name: 'Inversion' },
  MIST: { name: 'Mist' },
  // Sea mist (coastal-mist-plan Phase 2). No placeNoun: 'coastal' is reserved for the tide types (a test pins
  // it), and the topic's own copy already says "sea".
  SEA_MIST: { name: 'Sea mist' },
  // Frost and mist (frost-mist-plan).
  FROST_MIST: { name: 'Frost and mist' },
  DUST: { name: 'Dust' },
  SNOW_TOPS: { name: 'Snow on the tops' },
  SNOW_MIST: { name: 'Snow and mist' },
  SNOW_FRESH: { name: 'Snow lying' },
  // Snow still to fall (snow-possible-plan).
  SNOW_POSSIBLE: { name: 'Snow possible' },
  CLEARANCE: { name: 'Clearance' },
  BLUEBELL: { name: 'Bluebells' },
  AURORA: { name: 'Aurora' },
  NLC: { name: 'NLC' },
  METEOR: { name: 'Meteors' },
  // Client-only: This week's card for a night whose best place is Worth it.
  DARK_SKY: { name: 'Dark sky' },
  SUPERMOON: { name: 'Supermoon' },
  EQUINOX: { name: 'Equinox' },
  ECLIPSE: { name: 'Eclipse' },
  LUNAR_ECLIPSE: { name: 'Lunar eclipse' },
};

/**
 * How one topic type is drawn.
 *
 * @param {?string} type  the served {@code HotTopic.type}
 * @param {?string} label the served {@code label}, used as the name of an unknown type
 * @param {{topicSwatch: object, topicFallback: string}} palette the theme's palette (`paletteFor(theme)`); the colours
 *        are not a module default, so a caller that did not thread the theme fails loudly
 * @returns {{colour: string, name: string, placeNoun?: string}}
 *          the topic's style; never null
 */
export function topicStyle(type, label, palette) {
  const key = String(type || '').toUpperCase();
  const meta = TOPIC_META[key];
  if (!meta) {
    const name = label || type || 'Topic';
    return { colour: palette.topicFallback, name };
  }
  return {
    colour: palette.topicSwatch[key] ?? palette.topicFallback,
    ...meta,
  };
}
