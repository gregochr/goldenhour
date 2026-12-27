/**
 * `MapView`'s module-level constants. Each is one value for the life of the module, so the empty defaults
 * (`components/map/mapViewDefaults.js`) keep their identity across renders.
 */
import { LOCATION_TYPE_META, DISPLAY_TYPES } from './locationTypes.js';

/** No stood-down place labels: one frozen identity, so an empty answer never repaints the label pass. */
export const NO_STOOD_PLACES = Object.freeze([]);

/** The Heat view's key-slot line for a window where every place stood down (big-seas plan F3). */
export const STOOD_DOWN_UNSCORED_LINE = 'Stood down by the weather — no place rated for this event';
/** The same line when the window still has places nobody has looked at. */
export const STOOD_DOWN_SOME_UNRATED_LINE = 'Some places stood down by the weather — none rated yet';
/** Stable empty rows — the window panel's fallback while it is closed (map-landing-plan.md §3 L5). */
export const EMPTY_ROWS = [];

/**
 * One empty date array, shared — the same reasoning as {@code EMPTY_POINTS} in `mapViewModel.js`, for the
 * `forecastDates` prop's own default (PR #731 review).
 *
 * <p>`forecastDates = []` as an ordinary destructuring default builds a FRESH array literal on
 * every call — i.e. every render — which is harmless where `forecastDates` is only ever read
 * inline, but became a genuine infinite loop the moment `horizonDates`/`bounded*AvailableDates`
 * in `MapView` started depending on it inside a `useMemo`: a new array reference every render forces
 * those memos to recompute every render, which produces new array references for the multi-date
 * fetch effects' OWN dependency arrays, which re-fires `Promise.all(...).then(setState(...))` on
 * every render, whose `setState` triggers the next render — forever. A caller that never passes
 * `forecastDates` at all (most of `MapView`'s own test fixtures) hit this every time; production's
 * one caller (`WindowFirstMapPane.jsx`) already forwards a `useMemo`'d `allDates`, so it likely
 * never surfaced there — but the fix belongs at the default, not at the one caller that happens to
 * dodge it.
 */
export const EMPTY_DATES = [];
/**
 * Stable empty map: no briefing scores lifted. The `briefingScores` prop's default. ⚠️ A `Map` cannot be frozen, so its
 * readers (`buildBriefingScoreIndex`, `MapScoredToast`) must only ever read it. The pane always passes its own.
 */
export const NO_BRIEFING_SCORES = new Map();
/** Stable empty list: no seasonal feature in force. The `seasonalFeatures` prop's default; the pane passes its own. */
export const NO_SEASONAL_FEATURES = Object.freeze([]);
/**
 * Stable empty list: no big-seas day served (big-seas plan F1). The {@code bigSeas} prop's default,
 * for the reason {@link EMPTY_DATES} gives: a fresh {@code []} per render would defeat the memo.
 */
export const NO_BIG_SEAS = [];
/**
 * Stable empty list: no hot topics served. The {@code hotTopics} prop's default, for the reason
 * {@link EMPTY_DATES} gives.
 */
export const NO_HOT_TOPICS = [];
/** No selected topic types (the marks' input while symbols cannot be drawn). */
export const NO_TOPIC_TYPES = [];
/** No whole-sky topic chips are on. */
export const NO_TOPIC_CHIPS = [];
/**
 * The topic types that are a Pro map view for a LITE reader (docs/engineering/tide-pro-gate-plan.md §6.2,
 * Q4): the two tide topics. Their doors open the tide upsell instead of selecting the topic.
 */
export const TIDE_TOPIC_TYPES = ['SPRING_TIDE', 'KING_TIDE'];
export const NO_LOCKED_TOPIC_TYPES = [];

/** The pull-down's High-water times when the grid has no Big seas row: one stable empty list. */
export const NO_HW_TICKS = [];
/** How long a topic announcement stays in the status region before it is cleared (one-shot). */
export const TOPIC_ANNOUNCE_MS = 6000;
/**
 * The longest a High-water row's deadline timer sleeps before it re-reads the clock. A wall-clock
 * deadline must not rest on one long `setTimeout`: a hidden tab throttles and can suspend it.
 */
export const HW_DEADLINE_SLICE_MS = 30000;
/** The pastness tick fires this long after the boundary, so the strict elapsed tests are true by then. */
export const PAST_TICK_EPSILON_MS = 50;
/** Stable empty list: no Ask answer on screen. A fresh `[]` per render would defeat `MapView`'s memo. */
export const NO_ASK_PICKS = [];
/**
 * Stable empty list: no past solar windows. The `pastSolarWindows` prop's default, for the same
 * reason as {@link EMPTY_DATES} — a fresh `[]` per render would bust the `solarRowExists` memo.
 */
export const NO_PAST_WINDOWS = [];

/**
 * Subject filter chips, in display order. BLUEBELL is excluded here because it gets its own
 * season-gated chip in `FiltersPopover` — see DISPLAY_TYPES for why that distinction is deliberate.
 */
export const MAP_FILTER_CHIPS = DISPLAY_TYPES.map((type) => [type, LOCATION_TYPE_META[type]]);
