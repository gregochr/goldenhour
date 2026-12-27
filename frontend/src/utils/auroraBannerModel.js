import { auroraRampHex } from './auroraRamp.js';
import { ALERT_WORTHY, isRealAlert } from './auroraBannerScores.js';
import { formatInstantUk, parseUtcInstant } from './conversions.js';
import { ukDateStr, ukDateStrOffset } from './mapDates.js';
import { AURORA_BANNER } from './palette.js';

/**
 * The aurora banner's pure presentation logic: every word, colour, count and gate the card and the strip
 * share, derived from the status payload and the reader's state with no React in sight. The component
 * files (`AuroraBanner.jsx`, `AuroraBannerCard.jsx`, `AuroraBannerStrip.jsx`) only render what this
 * module decides.
 */

/**
 * Severity presentation, keyed by the API's alert level — NEVER by `status.hexColour`, which is the
 * API's amber/red and means "marginal / stand down" everywhere else in PhotoCast. An aurora storm is
 * good news, so severity rides the aurora ramp (docs/design/aurora-banner/README.md, "Severity
 * scale"). `acc` is the fill/glow colour, `ink` the TEXT colour (a ramp colour is never text), `fill` the percentage of the glow strip's bottom edge that is lit, `breathes` whether
 * the row ever moves (the spec's Motion column: MODERATE none, STRONG `breathe` while live and Bz is
 * southward — plan §1 #10 equated the old pulse with `breathe` and missed that the old pulse had no
 * level term, the spec's table does).
 * SEVERE and EXTREME take STRONG's row: the API emits only MODERATE and STRONG today
 * ({@link ALERT_WORTHY}), but the mapping is one lookup if that ever changes
 * (docs/engineering/aurora-banner-plan.md §4 D13).
 */
const STRONG_ROW = { ...AURORA_BANNER.strong, fill: 92, curtain: 1, breathes: true };
export const SEVERITY = Object.freeze({
  MODERATE: Object.freeze({ ...AURORA_BANNER.moderate, fill: 62, curtain: 0.5, breathes: false }),
  STRONG: Object.freeze({ ...STRONG_ROW }),
  SEVERE: Object.freeze({ ...STRONG_ROW }),
  EXTREME: Object.freeze({ ...STRONG_ROW }),
});

export const LEVEL_WORDS = { MODERATE: 'Moderate', STRONG: 'Strong', SEVERE: 'Severe', EXTREME: 'Extreme' };

/** The Kp meter's nine bars, bottom-up: Kp 0..8 steps spread over the ramp's 1★..5★. */
export const METER_BARS = Array.from({ length: 9 }, (_, k) => k);
/** Bars at and above this index glow when lit — the top of the scale reads as a storm. */
export const METER_GLOW_FROM = 6;

/**
 * One custom property per bar, so the meter's colours come from the ramp module and reach the CSS
 * the way the severity colours do — as properties on the root, never as per-element inline styles.
 *
 * @returns {Object<string, string>} `--bar-0` .. `--bar-8` mapped to their ramp hex
 */
export function buildMeterVars() {
  return Object.fromEntries(
    METER_BARS.map((k) => [`--bar-${k}`, auroraRampHex(1 + (4 * k) / 8)]),
  );
}

/**
 * Formats the detection timestamp for the banner headline.
 *
 * - Same day: "21:34"
 * - Yesterday: "yesterday 21:34"
 * - Older: "3 Apr 21:34"
 *
 * <p>All three read the <b>UK</b> calendar and clock. `detectedAt` is a UTC `Instant` describing an
 * aurora over the UK, so the wall clock a reader wants is the one at the thing being described, not
 * the one on their own wrist — a 21:34 detection said "16:34" to the same person sitting in New
 * York.
 *
 * <p>⚠️ The day boundary moved with the clock, and had to. Rendering "21:34" in London while
 * deciding *which day* that was on the device's calendar is worse than either basis on its own: it
 * puts a UK time under a foreign day label, so a detection at 00:30 UK reads "yesterday 00:30".
 * Both questions now go to `mapDates`.
 *
 * @param {string} isoTimestamp - ISO 8601 instant from the API
 * @param {Date} [now] - the instant "today" is read from; injectable so tests can pin it
 * @returns {string|null} formatted detection label, or null if invalid/missing
 */
export function formatDetectedAt(isoTimestamp, now = new Date()) {
  const time = formatInstantUk(isoTimestamp, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  if (!time) return null;

  const detectedDay = ukDateStr(parseUtcInstant(isoTimestamp));
  if (detectedDay === ukDateStr(now)) return time;
  if (detectedDay === ukDateStrOffset(-1, now)) return `yesterday ${time}`;
  return `${formatInstantUk(isoTimestamp, { day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * Bz as a signed one-decimal figure with a true minus sign (U+2212), judged on the ROUNDED value so a
 * reading of −0.04 never prints "−0.0".
 *
 * @param {number} bz the IMF Bz in nT
 * @returns {string} e.g. "−9.2", "+3.2", "0.0"
 */
export function formatBz(bz) {
  const rounded = Number(bz.toFixed(1));
  const abs = Math.abs(rounded).toFixed(1);
  if (rounded < 0) return `−${abs}`;
  if (rounded > 0) return `+${abs}`;
  return abs;
}

/**
 * Whether triage found every dark-sky site overcast. An unknown clear count fails open: missing data
 * is not overcast.
 */
export function isAllOvercast(status) {
  const dark = status.darkSkyLocationCount;
  const clear = status.clearLocationCount;
  return dark > 0 && clear != null && clear === 0;
}

/**
 * Whether the overcast gate hides this banner: every dark-sky site is overcast, and the alert is not
 * a major storm. Telling a photographer "aurora tonight" when every dark-sky location is overcast is
 * noise in the most valuable slot on the screen — NLC gates the same way (active && clearTonight) —
 * unless it is a STRONG storm, which is rare and worth surfacing under cloud (gaps open, people
 * travel). Fails OPEN when the clear count is unknown (missing data is not overcast). A simulated
 * alert is an admin preview tool that must always render: the gate is about real alerts nobody can
 * act on, not synthetic ones. One definition for the render below and for the viewline request, so a
 * banner nobody sees never asks for a line.
 *
 * @param {object} status the aurora status payload
 * @returns {boolean} true when the banner renders nothing
 */
export function hiddenByOvercast(status) {
  const majorStorm = status.level === 'STRONG'; // extend if SEVERE/EXTREME join ALERT_WORTHY
  return isAllOvercast(status) && !majorStorm && status.simulated !== true;
}

/**
 * The word for an alert level: the table's word, else the level title-cased, else "Alert".
 *
 * @param {?string} level the API's alert level
 * @returns {string} e.g. "Strong"
 */
export function levelWordFor(level) {
  return LEVEL_WORDS[level]
    || (level ? level.charAt(0) + level.slice(1).toLowerCase() : 'Alert');
}

/**
 * The site count both layouts word: the clear count once triage has run, else the dark-sky total (and
 * then it is NOT "clear" — missing triage is not a clear sky). Null when there are no Bortle-enriched
 * locations to count.
 *
 * @param {object} status the aurora status payload
 * @returns {{siteCount: ?number, sitesClear: boolean}}
 */
export function siteFacts(status) {
  const dark = status.darkSkyLocationCount;
  const clear = status.clearLocationCount;
  return {
    siteCount: dark > 0 ? (clear ?? dark) : null,
    sitesClear: dark > 0 && clear != null,
  };
}

/**
 * Bz is a LIVE reading: a forecast alert has no current Bz and a simulation has no real one. The banner
 * breathes only in the one state that is live, southward and on a row that moves at all.
 *
 * @param {object} sev the severity row
 * @param {boolean} live whether the alert is live (not simulated, not a forecast)
 * @param {?number} bz the IMF Bz in nT
 * @returns {{bzText: ?string, breathing: boolean}}
 */
export function bzFacts(sev, live, bz) {
  return {
    bzText: live && bz != null ? formatBz(bz) : null,
    breathing: sev.breathes && live && bz != null && bz < -1,
  };
}

/**
 * Everything the two layouts need, derived once from the status so the card and the strip can never
 * disagree about a word, a count or a colour.
 *
 * @param {object} status the aurora status payload (alert-worthy)
 * @param {?{best: {name: string, stars: number}}} field the planning area's rated field once
 *   per-location scores exist ({@link areaField}), else null — a simulated alert never has one
 * @returns {object} the presentation model
 */
export function deriveModel(status, field) {
  const simulated = status.simulated === true;
  const forecast = !simulated && status.triggerType === 'forecast';
  const live = !simulated && !forecast;
  const sev = SEVERITY[status.level] ?? SEVERITY.MODERATE;
  const levelWord = levelWordFor(status.level);
  const sevLabel = status.gScale ? `${levelWord} · ${status.gScale}` : levelWord;
  const kp = status.forecastKp ?? status.kp;
  return {
    simulated,
    forecast,
    sev,
    levelWord,
    pillText: simulated ? `${sevLabel} · simulated` : sevLabel,
    kp: kp != null ? Math.round(kp) : null,
    allOvercast: isAllOvercast(status),
    ...siteFacts(status),
    ...bzFacts(sev, live, status.bzNanoTesla),
    description: status.description,
    detected: live ? formatDetectedAt(status.detectedAt) : null,
    // The best rated site in the reader's planning area; null while the slot is still pending.
    best: !simulated && field ? { name: field.best.name, stars: field.best.stars } : null,
  };
}

/**
 * The root's custom properties: the severity colours (and the strip's lit fraction) reach the
 * stylesheet here and nowhere else. The fraction travels twice: `--fill` as a percentage for the
 * lit edge's WIDTH, `--fill-ratio` as a bare number so the edge's background can be stretched back
 * to the whole strip (`background-size: calc(100% / var(--fill-ratio))` — a division by a number is
 * the one thing calc() allows, and a percentage cannot be one). `--curtain` is the curtain's strength.
 */
export function rootVars(m, extra) {
  return {
    '--acc': m.sev.acc,
    '--acc-ink': m.sev.ink,
    '--fill': `${m.sev.fill}%`,
    '--fill-ratio': String(m.sev.fill / 100),
    // The curtain along the plate's top edge (Fell F4c): full strength for a strong alert, half for a moderate one.
    '--curtain': String(m.sev.curtain),
    ...extra,
  };
}

/**
 * The viewline's one spoken sentence: the response's `summary` with one small, deliberate departure
 * from verbatim - a full stop is added when the server's sentence ends without terminal punctuation
 * (all of its summaries do), so a screen reader pauses before the call to action. Punctuation
 * followed by a closing quote or bracket still counts as terminal.
 */
export function spokenViewline(summary) {
  const text = summary.trim();
  // \x22 and \x27 are the straight quotes, escaped so no quote character sits in this source line.
  return /[.!?][)\]\x22\x27”’]*$/.test(text) ? text : `${text}.`;
}

/**
 * The call to action's words, or null when the banner has nowhere honest to go (overlay convergence
 * C4: a control that opens nothing is banned, so a banner with no door is a statement, not a button).
 * A real alert's door is the Map tab; a SIMULATED alert's is Operations for an admin, and a plain
 * "test alert" word for anyone else, because a simulation has no map and no scores to show.
 *
 * @param {object}    m             the presentation model
 * @param {?function} onActivate    the banner's door, or null
 * @param {string}    simulatedDoor the words when a simulated alert has a door
 * @param {string}    realDoor      the words when a real alert has a door
 * @param {string}    simulatedNoDoor the words for a simulated alert with none
 * @returns {?string}
 */
export function ctaText(m, onActivate, simulatedDoor, realDoor, simulatedNoDoor) {
  if (m.simulated) return onActivate ? simulatedDoor : simulatedNoDoor;
  return onActivate ? realDoor : null;
}

/**
 * Whether a key press on the root should activate the surface. The dismiss button sits inside the
 * root and its Enter/Space bubbles here — without the target check a keyboard dismiss ALSO opened
 * the Map tab.
 */
export function activates(e) {
  return e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ');
}

/**
 * The root's activation props: click and Enter/Space open the banner's door when it has one, and the
 * root is a tab stop only then. Without a door the banner is a statement: no press, no tab stop.
 *
 * @param {?function} onActivate the banner's door, or null
 * @returns {object} `onClick`, `onKeyDown`, `tabIndex` and `data-actionable`, in that order
 */
export function activationProps(onActivate) {
  return {
    onClick: onActivate ?? undefined,
    onKeyDown: onActivate ? (e) => {
      if (!activates(e)) return;
      e.preventDefault();
      onActivate();
    } : undefined,
    tabIndex: onActivate ? 0 : undefined,
    'data-actionable': onActivate ? 'true' : 'false',
  };
}

/** Noun for a site count: "1 site", "12 sites". */
export function siteNoun(n) {
  return n === 1 ? 'site' : 'sites';
}

/**
 * The root's class list: the layout's base class, the simulated marker and the breathing marker.
 *
 * @param {string} base `wf-aurora-card` or `wf-aurora-strip`
 * @param {object} m the presentation model
 * @returns {string} the space-joined class list
 */
export function rootClassName(base, m) {
  return [
    base,
    m.simulated && 'wf-aurora-simulated',
    m.breathing && 'wf-aurora-breathe',
  ].filter(Boolean).join(' ');
}

/**
 * The card's "when" word: simulated, forecast or live.
 *
 * @param {object} m the presentation model
 * @returns {string}
 */
export function cardWhenLabel(m) {
  return m.simulated ? 'Simulated' : m.forecast ? 'Forecast · tonight' : 'Active now';
}

/**
 * The strip's headline words after the level: simulated, forecast or live.
 *
 * @param {object} m the presentation model
 * @returns {string}
 */
export function stripHeadline(m) {
  return m.simulated ? 'Aurora simulated' : m.forecast ? 'Aurora tonight' : 'Aurora active now';
}

/**
 * The strip's second line: whether the best site gets its own markup (a name that ellipsises and a
 * rating that never does) and, for every other form, the one text run.
 *
 * @param {object} m the presentation model
 * @returns {{showBest: *, detail: ?string}} `showBest` is falsy or the model's best site
 */
export function stripDetail(m) {
  const showBest = !m.allOvercast && m.best;
  let detail = null;
  if (m.allOvercast) {
    detail = 'all sites overcast';
  } else if (!showBest && m.siteCount != null) {
    detail = `${m.siteCount} dark ${siteNoun(m.siteCount)}${m.sitesClear ? ' clear' : ''}`;
  }
  return { showBest, detail };
}

/**
 * Whether the banner draws anything: a status that is alert-worthy, not dismissed at this level and
 * not hidden by the overcast gate.
 *
 * @param {?object} status the aurora status payload
 * @param {boolean} dismissed whether the reader dismissed this level
 * @returns {boolean}
 */
export function isBannerRendering(status, dismissed) {
  return Boolean(status) && ALERT_WORTHY.has(status.level) && !dismissed
    && !hiddenByOvercast(status);
}

/**
 * The alert's identity for the reader's expand/collapse override, or null when nothing renders.
 *
 * @param {?object} status the aurora status payload
 * @param {boolean} rendering see {@link isBannerRendering}
 * @returns {?string}
 */
export function alertKeyFor(status, rendering) {
  return rendering ? `${status.level}|${status.simulated === true}` : null;
}

/**
 * Whether the wide card shows: never on a phone or while nothing renders; the reader's override when
 * it belongs to this alert, else the level's default (STRONG opens expanded).
 *
 * @param {object} p
 * @param {boolean} p.isMobile
 * @param {boolean} p.rendering
 * @param {?{key: string, expanded: boolean}} p.override the reader's choice
 * @param {?string} p.alertKey the alert's identity
 * @param {?object} p.status the aurora status payload
 * @returns {boolean}
 */
export function isExpanded({ isMobile, rendering, override, alertKey, status }) {
  return !isMobile && rendering
    && (override && override.key === alertKey ? override.expanded : status.level === 'STRONG');
}

/**
 * Whether the southern viewline is asked for: only when the field is actually on screen (a real alert,
 * not dismissed, the wide layout, the rated field present, not hidden by the overcast gate, expanded).
 *
 * @param {object} p
 * @param {?object} p.status the aurora status payload
 * @param {boolean} p.dismissed
 * @param {boolean} p.isMobile
 * @param {?object} p.field the planning area's rated field, or null
 * @param {boolean} p.expanded
 * @returns {boolean}
 */
export function isViewlineEnabled({ status, dismissed, isMobile, field, expanded }) {
  return isRealAlert(status) && !dismissed && !isMobile && field !== null
    && !hiddenByOvercast(status) && expanded;
}

/**
 * The line is spoken exactly when it is drawn: the thumbnail says a line is on its canvas, the
 * request's own gate still holds, the line is active, and there is a sentence to speak. Never the data
 * predicate alone.
 *
 * @param {boolean} lineDrawn whether the thumbnail reports the line on its canvas
 * @param {boolean} viewlineEnabled the request's own gate
 * @param {?object} viewline the viewline response
 * @returns {?string} the raw summary to speak, or null
 */
export function viewlineSummaryFor(lineDrawn, viewlineEnabled, viewline) {
  return lineDrawn && viewlineEnabled && viewline?.active === true
    && typeof viewline.summary === 'string' && viewline.summary.trim() !== ''
    ? viewline.summary
    : null;
}

/**
 * Which door the banner has: a SIMULATED alert's is the admin's Operations (`'simulated'`, only when a
 * handler is supplied); a real alert's is the Map tab (`'map'`, only with a handler and a night row to
 * land on). Otherwise none.
 *
 * @param {object} p
 * @param {boolean} p.simulated the model's simulated flag
 * @param {?function} p.onOpenSimulated
 * @param {?function} p.onViewOnMap
 * @param {boolean} p.nightRowAvailable whether the Map tab has a night row for a real alert
 * @returns {?string} `'simulated'`, `'map'` or null
 */
export function doorKind({ simulated, onOpenSimulated, onViewOnMap, nightRowAvailable }) {
  if (simulated) return onOpenSimulated ? 'simulated' : null;
  return onViewOnMap && nightRowAvailable ? 'map' : null;
}

/**
 * The Plan's live lens handed to `onViewOnMap`.
 *
 * @param {?{minRating: ?number}} ratingLens
 * @param {?{tier: ?{limitMinutes: ?number}}} reachLens
 * @returns {{minRating: ?number, limitMinutes: ?number}}
 */
export function mapLens(ratingLens, reachLens) {
  return {
    minRating: ratingLens?.minRating ?? null,
    limitMinutes: reachLens?.tier?.limitMinutes ?? null,
  };
}
