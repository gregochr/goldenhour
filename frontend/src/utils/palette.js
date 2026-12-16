/**
 * The one module that may hold a raw colour in JS (Fell F2c; docs/engineering/fell-restyle-plan.md, F2c).
 *
 * <p>A canvas, a Leaflet layer or a CSS gradient string built in JS cannot take a class, so the colours such code
 * paints with live here, named by role, and the consumers import them. Everything else reads a token: a
 * `var(--color-…)`, a Tailwind token utility or a `color-mix()` of tokens. The colour guard
 * (`test/controlsStandard.test.js`, rule `colour-literal`) exempts this file and no other whole file.
 *
 * <p>Several values here are byte copies of a token in `index.css` (the heat field's sea and plate, the masthead's
 * sunrise and noon stops, the aurora ramp's last two stops). A canvas takes no CSS, so the copy is real; keep the two
 * together.
 *
 * <p>Fell F4: the values that differ by theme are served through {@link paletteFor} (and the ramp through
 * `scoreRamp.js`'s `rampFor`): a painter calls `useTheme()` and puts the object in its effect or memo deps, so a
 * theme change repaints it. The named dark constants below stay exported as the dark values and as what the colour
 * tests pin; nothing outside this module and the ramp reads one by name (`themeConsumerGuard.test.js`).
 *
 * <p>Not here: `warnings.js`'s Met Office colours (a published scale).
 */

// ── The masthead light rule ────────────────────────────────────────────────────────────────────────

/**
 * The golden-hour amber, as a literal rather than a token, and deliberately: `#E0A542` was the retired verdict-marginal
 * amber and no token carries it now; F5 retunes the masthead's gold, so it stays a literal until then.
 */
export const LIGHT_GOLDEN = '#E0A542';

/**
 * Colours for the light rule, by the stop key the backend names. SUNRISE and SUNSET are `--color-sun` and SOLAR_NOON
 * is `--color-ink`; the rule is one `linear-gradient`, which is invalid in its entirety if any one colour in it fails
 * to resolve, so it stays literal (`mastheadColours.test.js` fails if a token moves away from the value here).
 */
export const LIGHT_RULE_COLOURS = {
  NIGHT_START: '#26313F',
  NAUTICAL_DAWN: '#4A3550',
  CIVIL_DAWN: '#B4553C',
  SUNRISE: '#F2A94B',
  GOLDEN_MORNING_END: LIGHT_GOLDEN,
  SOLAR_NOON: '#EDF2F7',
  GOLDEN_EVENING_START: LIGHT_GOLDEN,
  SUNSET: '#F2A94B',
  CIVIL_DUSK: '#7C4A56',
  NAUTICAL_DUSK: '#2E3446',
  NIGHT_END: '#26313F',
};

/** The rule with no day behind it: a flat, unlit bar (the `edge` slate fading out). */
export const LIGHT_RULE_DIM = 'linear-gradient(90deg,rgba(100,118,139,0.72),rgba(100,118,139,0.2))';

// ── Hot-topic swatches (topicPalette.js) ───────────────────────────────────────────────────────────

/**
 * Tide teal: `--color-tide` (`#6CC3E0`, F2b), moved off the old `#6FA8B0` in F3a now that the swatch palette's
 * colour-blind separation (`topicPalette.test.js`, 10 delta-E from FROST_MIST) was re-measured and still holds.
 */
const TOPIC_TIDE = '#6CC3E0';
/**
 * The night-glow violet. The CSS token `--color-topic-night-sky` is `#B8A4F0` since F2b, but this swatch stays
 * `#8E86D6`: at `#B8A4F0` it falls to 4.8 delta-E from FROST_MIST (`#38bdf8`) under protanopia and 8.3 under
 * deuteranopia, below the 10 the test demands, and every violet between the two fails somewhere on that line
 * (`#9088D7` is the furthest that passes). Moving FROST_MIST is a topic-palette decision, not a ramp one.
 */
const TOPIC_NIGHT_GLOW = '#8E86D6';

/** For a topic type the topic palette has never heard of: visible, but not claiming a family. */
export const TOPIC_FALLBACK = '#9CA3AF';

/** Accent colours keyed by topic type (colour-blind separation is pinned by `topicPalette.test.js`). */
export const TOPIC_SWATCH = {
  KING_TIDE: TOPIC_TIDE,
  SPRING_TIDE: TOPIC_TIDE,
  INVERSION: TOPIC_TIDE,
  MIST: '#8FA3B8',
  SEA_MIST: '#D5DCD6',
  FROST_MIST: '#38bdf8',
  STORM_SURGE: '#f59e0b',
  AURORA: TOPIC_NIGHT_GLOW,
  NLC: TOPIC_NIGHT_GLOW,
  METEOR: TOPIC_NIGHT_GLOW,
  DUST: '#f97316',
  SUPERMOON: '#fbbf24',
  EQUINOX: '#fcd34d',
  ECLIPSE: '#CC8088',
  LUNAR_ECLIPSE: '#CC8088',
  BLUEBELL: '#8b5cf6',
  CLEARANCE: '#fb923c',
  SNOW_FRESH: '#e0f2fe',
  SNOW_MIST: '#cbd5e1',
  SNOW_TOPS: '#bfdbfe',
};

/** The Big seas chip: `--color-tide-light` (`#92D6EC`), the lighter member of the tide family (see {@link TOPIC_SWATCH}). */
export const TOPIC_BIG_SEAS = '#92D6EC';

// ── The score ramp (scoreRamp.js) ──────────────────────────────────────────────────────────────────

/**
 * The dark theme's score ramp, lowest score first: eight stops from slate to peach (Fell F3a;
 * `docs/design/fell-restyle/DECISIONS.md`, D3). `scoreRamp.js` imports this and derives every
 * colour from it; the literals live here so there is one list. F4 adds the light theme's stops.
 *
 * <p>The uneven spacing is load-bearing and must not be regularised: regional means occupy roughly
 * 1.9 to 4.6, so evenly spaced stops would spend the ends on values that never survive the blur.
 * `3` is its own stop because `rating` is an integer and 3 is likely the commonest value. Luminance
 * rises steadily (0.040 to 0.650, so 5 is the brightest and the bloom adds light where the light is
 * best), nothing at or below 3 is warm, and every stop takes black or white text at 4.5:1 or better.
 */
export const STOPS_DARK = [
  { score: 1, hex: '#2B3A4B' },
  { score: 2.2, hex: '#34495F' },
  { score: 2.8, hex: '#4F6177' },
  { score: 3, hex: '#6F7276' },
  { score: 3.2, hex: '#8A8472' },
  { score: 3.9, hex: '#D98A3A' },
  { score: 4.3, hex: '#F0A656' },
  { score: 5, hex: '#FFC98E' },
];

/**
 * The light theme's score ramp (Fell F4; `docs/design/fell-restyle/DECISIONS.md`, D3): luminance falls from 0.810 to
 * 0.109, so a poor night fades into the pale map and the best is the deepest colour; nothing at or below 3 is warm and
 * every stop takes black or white text at 4.5:1 or better.
 */
export const STOPS_LIGHT = [
  { score: 1, hex: '#E4E9EF' },
  { score: 2.2, hex: '#D0D8E1' },
  { score: 2.8, hex: '#B8C2CC' },
  { score: 3, hex: '#A7A69E' },
  { score: 3.2, hex: '#A39A84' },
  { score: 3.9, hex: '#D9772A' },
  { score: 4.3, hex: '#BD501B' },
  { score: 5, hex: '#A33A17' },
];

/**
 * An [r, g, b] triple as a CSS colour string. Named for the triple it takes, not the function it
 * emits — it always emits `rgba()`, with alpha 1 when none is given.
 *
 * <p>It lives beside the ramp rather than in `heatField.js` (where the prototype kept it) because
 * it is a colour concern with no geometry in it, and because the DOM consumers that need it —
 * P3's region swatches, P5's `spotBadgeStyle` — would otherwise import the kernel and drag its
 * static `d3-geo` import into a module graph that only wanted a string template. `heatField.js`
 * re-exports it so the ported surface is unchanged.
 *
 * @param {number[]} c   [r, g, b]
 * @param {number} [a]   alpha 0–1; omitted means opaque
 * @returns {string} an `rgba(...)` string
 */
export function rgb(c, a) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a == null ? 1 : a})`;
}

// ── The heat field's canvas (heatFieldDraw / Masks / Contours / Kernel, MapHeatLayer) ──────────────

/** The ground under the land plate: `--color-heat-sea`. */
export const HEAT_SEA = '#0B1016';
/** The thumbnail's land plate (Fell F3a): a slate one step above the sea. The 1 and 2.2 stops measure only about 1.3 to 1.6:1 on it and fade into the land by design (D3): the low end of the ramp is quiet, the warm end is what reads. */
export const HEAT_PLATE = '#1C2631';
/** The thumbnail's coastline stroke (Fell F3a): a solid slate between the land and the ramp's lowest stops. */
export const HEAT_COAST_STROKE = '#3A4A5C';
/** The hatch ink over the land plate: `--color-ink` at .18, the coastline's own colour at a lower alpha. */
export const HEAT_HATCH_INK = 'rgba(237, 242, 247,.18)';
/** The stand-down fill, a dark veil under the rule so the hatch reads on any basemap (`--color-hatch-plate` at .66). */
export const HEAT_STAND_FILL = 'rgba(16,15,19,.66)';
/** The stand-down rule's ink: `--color-standdown-ink-2` at .5, a cool grey off the score ramp. */
export const HEAT_STAND_HATCH_INK = 'rgba(184,197,220,.5)';
/** The outside-the-picks veil: a neutral grey (R, G and B within 4) at .18, clear of `--color-topic-air`. */
export const HEAT_VEIL_FILL = 'rgba(156,158,160,.18)';
/** The allowed-region outline: `--color-picks-outline`. */
export const HEAT_OUTLINE_INK = 'rgba(237, 242, 247,.85)';
/** The bloom colour the temperature field asks the kernel for when a caller names none: an ember. */
export const HEAT_BLOOM_RGB = [255, 138, 66];
/**
 * The coastline stroke the Leaflet heat layer draws, at an alpha that fades with zoom (`--color-ink`).
 *
 * @param {number} alpha 0 to 1
 * @returns {string} an `rgba()` canvas colour
 */
export function mapCoastStroke(alpha) {
  return `rgba(237,242,247,${alpha.toFixed(3)})`;
}
/** The home-distance rings' stroke on the map: `--color-home` at .42. */
export const MAP_RING_STROKE = 'rgba(168, 188, 216,.42)';

// ── The aurora heat field and banner ───────────────────────────────────────────────────────────────

/**
 * The aurora ramp's five stops, lowest score first, each `[score, [r, g, b]]`: `#3A4670`, `#245E80`, `#14968A`,
 * `#23E3B2` (`--color-aurora`) and `#C2FFEC` (`--color-aurora-strong`). Fell F4c brightened the top end in both themes
 * (the aurora map is a night island, so the ramp has one set): luminance rises strictly, and 4 and 5 lean aqua so
 * they stay at least 16 delta-E from the score ramp's peach under colour-blind vision. Stop 3 takes dark ink.
 */
export const AURORA_RAMP_STOPS = [
  [1, [58, 70, 112]],
  [2, [36, 94, 128]],
  [3, [20, 150, 138]],
  [4, [35, 227, 178]],
  [5, [194, 255, 236]],
];
/** The bloom the aurora field asks the kernel for: the glow colour, and the gate and strength. */
export const AURORA_BLOOM_RGB = [60, 240, 190];
/** The ramp as the spec's exact CSS gradient (the same five colours, evenly spaced). */
export const AURORA_RAMP_GRADIENT = 'linear-gradient(90deg,#3A4670,#245E80 25%,#14968A 50%,#23E3B2 75%,#C2FFEC)';
/** The aurora banner's fill and ink for a strong alert (`--color-aurora-strong`, `--color-aurora-strong-bright`). */
export const AURORA_STRONG = { acc: '#C2FFEC', ink: '#A8FFC4' };
/** The aurora banner's fill and ink for a moderate alert (`--color-aurora`, `--color-aurora-bright`). */
export const AURORA_MODERATE = { acc: '#23E3B2', ink: '#8CE6B6' };
/**
 * The aurora banner's palette group. Theme-invariant on purpose (owner, 2026-12-16: "getting a notification that the
 * northern lights will be active is important"): the banner keeps its dark plate and these colours in both themes, so
 * the banner's model reads this group directly, never through `paletteFor`.
 */
export const AURORA_BANNER = Object.freeze({
  strong: Object.freeze(AURORA_STRONG), moderate: Object.freeze(AURORA_MODERATE),
});
/** The live viewline's core: pale cream (not green, which is the field's own colour); `--color-ink` in dark. */
export const VIEWLINE_LIVE = '#EDF2F7';
/** The forecast viewline's core (Fell F4c): the same cream, told from live by its 9/6 dash. Amber is reserved for "worth going". */
export const VIEWLINE_FORECAST = '#EDF2F7';
/** The viewline stroke on the aurora field thumbnail (Fell F4c): cream, dashed 4/3, like the map's forecast line. */
export const VIEWLINE_THUMB = '#EDF2F7';
/** The viewline's casing, drawn 6px wide under the 2.5px core so it reads on the brightest 5-star glow (`--color-bg` dark). */
export const VIEWLINE_CASING = '#0E141B';

// ── Leaflet lines and badge ink ────────────────────────────────────────────────────────────────────

/** The sunrise direction line on the map. */
export const MAP_SUNRISE_LINE = '#f97316';
/** The sunset direction line on the map. */
export const MAP_SUNSET_LINE = '#a855f7';

/** The badge ink on a dark score-ramp fill: white. */
export const BADGE_INK_LIGHT = '#FFFFFF';
/** The badge ink on a light score-ramp fill: near-black slate. */
export const BADGE_INK_DARK = '#0F172A';

// ── The themed set (Fell F4a) ──────────────────────────────────────────────────────────────────────

/** The `<meta name="theme-color">` colour per resolved theme (`--color-bg`); the store writes it on every change. */
export const THEME_COLOR_META = Object.freeze({ dark: '#0E141B', light: '#F2F5F8' });

/** Freezes {@code o} and the plain objects and arrays inside it. */
function deepFreeze(o) {
  Object.values(o).forEach((v) => {
    if (v && typeof v === 'object') deepFreeze(v);
  });
  return Object.freeze(o);
}

const DARK = deepFreeze({
  heat: {
    sea: HEAT_SEA,
    plate: HEAT_PLATE,
    coastStroke: HEAT_COAST_STROKE,
    hatchInk: HEAT_HATCH_INK,
    standFill: HEAT_STAND_FILL,
    standHatchInk: HEAT_STAND_HATCH_INK,
    veilFill: HEAT_VEIL_FILL,
    outlineInk: HEAT_OUTLINE_INK,
  },
  // The heat bloom's ember (D6: dark only). `null` means "no bloom"; a host blooms only when it is allowed to AND
  // the palette carries one.
  bloom: HEAT_BLOOM_RGB,
  // How the bloom layer composites onto the field: additive light, here. The light set's is subtractive ink (`multiply`).
  bloomComposite: 'lighter',
  // Dials a theme may override for the field itself; null / 0.92 are the kernel's and the host's own defaults, so dark is
  // exactly what it was before the light theme existed.
  bloomA: null,
  fieldAlpha: null,
  fieldOpacity: 0.92,
  mapCoastStroke,
  mapRingStroke: MAP_RING_STROKE,
  viewlineLive: VIEWLINE_LIVE,
  viewlineThumb: VIEWLINE_THUMB,
  lightGolden: LIGHT_GOLDEN,
  lightRuleColours: LIGHT_RULE_COLOURS,
  lightRuleDim: LIGHT_RULE_DIM,
  topicSwatch: TOPIC_SWATCH,
  topicBigSeas: TOPIC_BIG_SEAS,
  topicFallback: TOPIC_FALLBACK,
});

/**
 * The light twin of {@link DARK} (Fell F4b). The hexes are the light tokens' own where one exists (`--color-heat-sea`,
 * `--color-sun` and the rest, in `index.css`'s `:root[data-theme="light"]` block) and are measured in
 * `lightPalette.test.js`. Additive light is off: the bloom is a subtractive ink bloom (D6 revised, P1). The aurora entries
 * (`viewlineLive`, `viewlineThumb`) stay the dark values on purpose: an aurora window always renders on a night island
 * (the map's `mapSurfaceTheme`, the banner's dark plate), so no light page ever draws them.
 */
const LIGHT = deepFreeze({
  heat: {
    sea: '#DBE4EE',
    plate: '#B9C5D2',
    coastStroke: '#8A9BB0',
    hatchInk: 'rgba(19, 32, 48,.18)',
    standFill: 'rgba(233,238,243,.66)',
    standHatchInk: 'rgba(74,92,120,.5)',
    veilFill: 'rgba(110,112,114,.16)',
    outlineInk: 'rgba(19, 32, 48,.85)',
  },
  // The light "ink bloom" (F4b review P1, D6 revised): the subtractive twin of dark's additive ember. Additive light over a
  // pale map clips to white and adds nothing, so light darkens instead: the 5-star ramp stop's own rgb ([163, 58, 23],
  // `--color-heat-5`) multiplied in at ink alpha 255/255 (full) over the same gate, coverage and confidence as the ember.
  bloom: [163, 58, 23],
  bloomComposite: 'multiply',
  bloomA: 255,
  // A pale ground wants no 0.92 layer factor; the field alpha (120) keeps the 3-star core near 1.4:1 so the ink bloom, not the base ramp, carries the climb.
  fieldAlpha: 120,
  fieldOpacity: 1,
  mapCoastStroke: (alpha) => `rgba(19,32,48,${alpha.toFixed(3)})`,
  mapRingStroke: 'rgba(63,101,146,.5)',
  viewlineLive: VIEWLINE_LIVE,
  viewlineThumb: VIEWLINE_THUMB,
  lightGolden: '#9A5208',
  lightRuleColours: {
    NIGHT_START: '#C9D3DF',
    NAUTICAL_DAWN: '#B3A9C9',
    CIVIL_DAWN: '#D98A6C',
    SUNRISE: '#9A5500',
    GOLDEN_MORNING_END: '#9A5208',
    SOLAR_NOON: '#132030',
    GOLDEN_EVENING_START: '#9A5208',
    SUNSET: '#9A5500',
    CIVIL_DUSK: '#C99AA6',
    NAUTICAL_DUSK: '#B4BDD0',
    NIGHT_END: '#C9D3DF',
  },
  lightRuleDim: 'linear-gradient(90deg,rgba(111,128,149,0.72),rgba(111,128,149,0.2))',
  topicSwatch: {
    KING_TIDE: '#318CA8',
    SPRING_TIDE: '#318CA8',
    INVERSION: '#318CA8',
    MIST: '#718498',
    SEA_MIST: '#3F8F77',
    FROST_MIST: '#175798',
    STORM_SURGE: '#B67402',
    AURORA: '#8474E4',
    NLC: '#8474E4',
    METEOR: '#8474E4',
    DUST: '#D65F02',
    SUPERMOON: '#A67C04',
    EQUINOX: '#9E7F05',
    ECLIPSE: '#8B4B68',
    LUNAR_ECLIPSE: '#8B4B68',
    BLUEBELL: '#8B5CF6',
    CLEARANCE: '#C86903',
    SNOW_FRESH: '#74858F',
    SNOW_MIST: '#7A838E',
    SNOW_TOPS: '#6B84A4',
  },
  topicBigSeas: '#0A6584',
  topicFallback: '#6B7788',
});

/**
 * The themed colours by theme. `light` is the Fell light set ({@link LIGHT}); its bloom is subtractive ink (D6 revised:
 * additive light over a pale map clips), so a host blooms only when it is allowed to AND the palette carries one.
 */
export const PALETTE = Object.freeze({ dark: DARK, light: LIGHT });

/**
 * The palette of the aurora banner and its field thumbnail: the dark palette, in both themes. The banner is a dark
 * island by the owner's decision (2026-12-16, plan "F4b: aurora in light"), so it reads this constant and never
 * `useTheme()`; the viewline stroke on its thumbnail follows it.
 */
export const BANNER_PALETTE = PALETTE.dark;

/**
 * The colours a painter draws with under {@code theme}: one frozen object per theme, the same object every call, so
 * it is safe in an effect or memo dependency list. Anything but 'light' reads as dark.
 *
 * @param {'dark'|'light'} theme the resolved theme from `useTheme()`
 * @returns {object} the frozen palette
 */
export function paletteFor(theme) {
  return PALETTE[theme] ?? PALETTE.dark;
}
