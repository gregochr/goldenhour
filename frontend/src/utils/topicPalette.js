/**
 * The one hot-topic palette — colour, glyph and names per HotTopic {@code type}
 * (hot-topics-by-day-plan §1.7, Q9).
 *
 * <p>Presentation only, not a derivation: it maps a served {@code type} to how that type looks.
 * Before this module the app had four private maps (a swatch map in {@code comingUpHandoff.js}, the
 * almanac's {@code comingUpGlyphs.js}, the Map's badge-channel icons and the {@code --color-topic-*}
 * family tokens), none keyed by HotTopic type, and the two design mocks disagreed with each other
 * about aurora. The colours here are the app's live {@code SWATCH_COLOR} values moved verbatim —
 * the mocks' hexes are not used.
 *
 * <p>An unknown type gets {@link DEFAULT_SWATCH_COLOR}, a bullet and the served label, so a topic
 * the client has never heard of is visible rather than dropped.
 */

// The swatch colours and the fallback live in {@code palette.js} (Fell F2c: the one module that holds a raw colour),
// per theme (F4a): `paletteFor(theme).topicSwatch` and `.topicFallback`. Tide and the night-glow violet deliberately do
// NOT follow the CSS tokens (`--color-tide`, `--color-topic-night-sky`) yet: moving them breaks the colour-blind
// separation check in `topicPalette.test.js` (ΔE under 10 against the frost-mist swatch). That is F3's to resolve.

/**
 * Glyph and full name for each of the backend's twenty types
 * ({@code TopicRarity.RANK_BY_TYPE}). {@code placeNoun} marks the types that live on the coast.
 */
const TOPIC_META = {
  KING_TIDE: { glyph: '🌊', name: 'King tide', placeNoun: 'coastal' },
  SPRING_TIDE: { glyph: '🌊', name: 'Spring tide', placeNoun: 'coastal' },
  STORM_SURGE: { glyph: '🌊', name: 'Storm surge', placeNoun: 'coastal' },
  INVERSION: { glyph: '☁️', name: 'Inversion' },
  MIST: { glyph: '🌫️', name: 'Mist' },
  // Sea mist (coastal-mist-plan Phase 2). No placeNoun: 'coastal' is reserved for the tide types (a test pins
  // it), and the topic's own copy already says "sea".
  SEA_MIST: { glyph: '🌁', name: 'Sea mist' },
  // Frost and mist (frost-mist-plan). Not 🌫️, which is MIST's.
  FROST_MIST: { glyph: '🧊', name: 'Frost and mist' },
  DUST: { glyph: '🏜️', name: 'Dust' },
  SNOW_TOPS: { glyph: '🏔️', name: 'Snow on the tops' },
  SNOW_MIST: { glyph: '❄️', name: 'Snow and mist' },
  SNOW_FRESH: { glyph: '❄️', name: 'Fresh snow' },
  CLEARANCE: { glyph: '🌤️', name: 'Clearance' },
  BLUEBELL: { glyph: '🌸', name: 'Bluebells' },
  AURORA: { glyph: '🌌', name: 'Aurora' },
  NLC: { glyph: '✦', name: 'NLC' },
  METEOR: { glyph: '☄️', name: 'Meteors' },
  SUPERMOON: { glyph: '🌙', name: 'Supermoon' },
  EQUINOX: { glyph: '☀️', name: 'Equinox' },
  ECLIPSE: { glyph: '◐', name: 'Eclipse' },
  LUNAR_ECLIPSE: { glyph: '🌘', name: 'Lunar eclipse' },
};

/**
 * How one topic type is drawn.
 *
 * @param {?string} type  the served {@code HotTopic.type}
 * @param {?string} label the served {@code label}, used as the name of an unknown type
 * @param {{topicSwatch: object, topicFallback: string}} palette the theme's palette (`paletteFor(theme)`); the colours
 *        are not a module default, so a caller that did not thread the theme fails loudly
 * @returns {{colour: string, glyph: string, name: string, placeNoun?: string}}
 *          the topic's style; never null
 */
export function topicStyle(type, label, palette) {
  const key = String(type || '').toUpperCase();
  const meta = TOPIC_META[key];
  if (!meta) {
    const name = label || type || 'Topic';
    return { colour: palette.topicFallback, glyph: '•', name };
  }
  return {
    colour: palette.topicSwatch[key] ?? palette.topicFallback,
    ...meta,
  };
}
