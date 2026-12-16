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
 * together. F4 makes this module read the active theme.
 *
 * <p>Not here: `scoreRamp.js`'s stops (F3 moves them) and `warnings.js`'s Met Office colours (a published scale).
 */

// ── The masthead light rule ────────────────────────────────────────────────────────────────────────

/**
 * The golden-hour amber, as a literal rather than a token, and deliberately: `#E0A542` is
 * `--color-verdict-marginal`, a *verdict* semantic, and golden hour is not a verdict.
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
 * Tide teal. The CSS tide token is `#6CC3E0` since F2b; this swatch is still the old `#6FA8B0`, deliberately: the
 * swatch palette is held apart by colour-blind separation (`topicPalette.test.js`, 10 delta-E from FROST_MIST), so
 * retuning it is a palette decision for F3, not a literal move.
 */
const TOPIC_TIDE = '#6FA8B0';
/** The night-glow violet. The CSS token is `#B8A4F0` since F2b; this is still `#8E86D6` for the reason above. */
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

/** The Big seas chip: the old `--color-tide-light`; the token is `#92D6EC` since F2b (see {@link TOPIC_SWATCH}). */
export const TOPIC_BIG_SEAS = '#8FC0C7';

// ── The heat field's canvas (heatFieldDraw / Masks / Contours / Kernel, MapHeatLayer) ──────────────

/** The ground under the land plate: `--color-heat-sea`. */
export const HEAT_SEA = '#0B1016';
/** The land plate: `--color-surface`. */
export const HEAT_PLATE = '#172029';
/** The coastline stroke: `--color-ink` at .30. */
export const HEAT_COAST_STROKE = 'rgba(237, 242, 247,.30)';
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
 * The aurora ramp's five stops, lowest score first, each `[score, [r, g, b]]`: `#384262`, `#2C5470`, `#1F7F78`,
 * `#3AC884` (`--color-aurora`) and `#76FFA0` (`--color-aurora-strong`). Stop 3 is `#1F7F78`, not the spec's `#22867E`
 * (white ink on that teal is 4.39:1; this one clears AA).
 */
export const AURORA_RAMP_STOPS = [
  [1, [56, 66, 98]],
  [2, [44, 84, 112]],
  [3, [31, 127, 120]],
  [4, [58, 200, 132]],
  [5, [118, 255, 160]],
];
/** The bloom the aurora field asks the kernel for: the glow colour, and the gate and strength. */
export const AURORA_BLOOM_RGB = [120, 255, 170];
/** The ramp as the spec's exact CSS gradient (the same five colours, evenly spaced). */
export const AURORA_RAMP_GRADIENT = 'linear-gradient(90deg,#384262,#2C5470 25%,#1F7F78 50%,#3AC884 75%,#76FFA0)';
/** The aurora banner's fill and ink for a strong alert (`--color-aurora-strong`, `--color-aurora-strong-bright`). */
export const AURORA_STRONG = { acc: '#76FFA0', ink: '#A8FFC4' };
/** The aurora banner's fill and ink for a moderate alert (`--color-aurora`, `--color-aurora-bright`). */
export const AURORA_MODERATE = { acc: '#3AC884', ink: '#8CE6B6' };
/** The live viewline: pale cream (not green, which is the field's own colour); `--color-ink`. */
export const VIEWLINE_LIVE = '#EDF2F7';
/** The forecast viewline: amber. */
export const VIEWLINE_FORECAST = '#ff9900';
/** The viewline stroke on the aurora field thumbnail (`--color-verdict-marginal`). */
export const VIEWLINE_THUMB = '#E0A542';

// ── Leaflet lines and badge ink ────────────────────────────────────────────────────────────────────

/** The sunrise direction line on the map. */
export const MAP_SUNRISE_LINE = '#f97316';
/** The sunset direction line on the map. */
export const MAP_SUNSET_LINE = '#a855f7';

/** The badge ink on a dark score-ramp fill: white. */
export const BADGE_INK_LIGHT = '#FFFFFF';
/** The badge ink on a light score-ramp fill: near-black slate. */
export const BADGE_INK_DARK = '#0F172A';
