/**
 * The forecast-detail facts the Plan-tab map overlay's popup showed and the location sheet did not
 * (overlay convergence C2, `docs/engineering/overlay-convergence-plan.md` §3 C2, owner decision D3).
 *
 * <p><b>Nothing here derives a verdict, a rating or a score.</b> Every figure is a field already
 * served by the forecast row (`GET /api/forecast`, slim), its detail row (`GET /api/forecast/{id}`)
 * or, for the comfort rows' weather, the briefing slot (`GET /api/briefing`; {@code comfortReading}
 * chooses slot or row), formatted for display; the badges are filter/map/select over those fields, the already
 * licensed class (CLAUDE.md, *Backend-heavy*). Two thresholds were carried over UNCHANGED from the
 * since-deleted `MarkerPopupContent.jsx` because the popup applied them client-side before this
 * module existed: the dust test (`isDustEnhanced`) and the rising-tide window (`risingTideOf`). They
 * are MOVED, not invented, and this module is their ONE home. They are a debt with a name, not a
 * precedent: the exit for both is a served boolean on the detail DTO.
 *
 * <p>Role gating mirrors the popup's, section by section: a LITE reader gets the plain "High
 * aerosols" wording, no inversion badge, and a greyed, locked bluebell badge; surge, sea state and
 * rising tide carry no gate (the API serves them to every role).
 */
import { formatEventTimeUk, formatGeneratedAtFull } from './conversions.js';
import { formatCompass, formatTemperature, formatWind } from './hourlyComfort.js';
import { modelLabel } from './modelLabels.js';

/** The rising-tide window, minutes either side of the solar event — the popup's own constant. */
const RISING_TIDE_WINDOW_MINUTES = 90;
/** AOD above which dust is "elevated" — the popup's own constant. */
const DUST_AOD = 0.3;
/** Dust concentration (µg/m³) above which dust is "elevated" — the popup's own constant. */
const DUST_UGM3 = 50;
/** PM2.5 (µg/m³) at or above which a dusty sky reads as smoke, not warm-tone dust. */
const DUST_PM25_CEILING = 35;
/** Bluebell score from which the badge appears. */
const BLUEBELL_MIN_SCORE = 2;
/** Bluebell score from which the badge is emphasised. */
const BLUEBELL_STRONG_SCORE = 4;

/** User-facing label for each TriageReason enum value - the one table the sheet and the popup share. */
const TRIAGE_REASON_LABELS = {
  HIGH_CLOUD: 'heavy low cloud at the solar horizon',
  PRECIPITATION: 'active precipitation forecast at event time',
  LOW_VISIBILITY: 'visibility too low (fog or heavy haze)',
  TIDE_MISALIGNED: 'tide not aligned with location preference',
  GENERIC: 'regional conditions predicted poor',
};

/**
 * Minutes from one ISO datetime to another.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number} positive when {@code b} is after {@code a}
 */
function minutesBetween(a, b) {
  return (new Date(b) - new Date(a)) / 60000;
}

/**
 * The rising-tide warning: a high tide within 90 minutes either side of the solar event.
 *
 * @param {?object} detail the detail row ({@code solarEventTime}, {@code nextHighTideTime})
 * @returns {?{minutesAway: number, highTideTime: string}} null when none applies
 */
export function risingTideOf(detail) {
  if (!detail || !detail.solarEventTime || !detail.nextHighTideTime) return null;
  const diff = minutesBetween(detail.solarEventTime, detail.nextHighTideTime);
  if (Number.isNaN(diff) || diff < -RISING_TIDE_WINDOW_MINUTES || diff > RISING_TIDE_WINDOW_MINUTES) {
    return null;
  }
  return { minutesAway: Math.round(diff), highTideTime: detail.nextHighTideTime };
}

/**
 * Whether aerosols suggest mineral dust likely to enhance warm tones (high AOD or dust, with PM2.5
 * low enough to rule out smoke).
 *
 * @param {?object} detail the detail row
 * @returns {boolean}
 */
export function isDustEnhanced(detail) {
  if (!detail) return false;
  const aodHigh = detail.aerosolOpticalDepth != null && detail.aerosolOpticalDepth > DUST_AOD;
  const dustHigh = detail.dust != null && detail.dust > DUST_UGM3;
  const pm25Low = detail.pm25 == null || detail.pm25 < DUST_PM25_CEILING;
  return (aodHigh || dustHigh) && pm25Low;
}

/**
 * The words after the rising-tide clock time.
 *
 * @param {number} minutesAway signed minutes from the event to high water
 * @param {string} eventWord 'sunrise' or 'sunset'
 * @returns {string}
 */
function risingTideOffset(minutesAway, eventWord) {
  if (minutesAway > 0) return ` (${minutesAway} min after ${eventWord})`;
  if (minutesAway < 0) return ` (${Math.abs(minutesAway)} min before ${eventWord})`;
  return ` (at ${eventWord})`;
}

/**
 * Claude's valley mist reading as a badge, or null. Only the two readings worth a word draw one:
 * LIKELY ("Valley mist likely") and FOGBOUND ("Fogbound", a white frame, not mist with a view
 * through it). POSSIBLE, NONE and an absent field draw nothing. A lookup of a served band, the
 * inversion badge's twin, shared by the popup and the sheet so the two cannot word it apart
 * (valley-mist-plan M2).
 *
 * @param {?object} detail the detail row, or null
 * @returns {?{tone: string, text: string}}
 */
export function mistBadgeOf(detail) {
  switch (detail?.mistPotential) {
    case 'LIKELY': return { tone: 'sea', text: 'Valley mist likely' };
    case 'FOGBOUND': return { tone: 'amber', text: 'Fogbound' };
    default: return null;
  }
}

/**
 * The detail-derived badges for one window, in the popup's order: dust, inversion, valley mist,
 * bluebell, rising tide, sea state, surge. Each is {@code {key, tone, icon?, glyph?, text, locked?}}: a topic
 * badge carries {@code icon}, its {@code TopicIcon} type (Fell F5k); the rising-tide hazard keeps a {@code glyph}
 * character. Both are decorative and the text is the whole accessible reading.
 *
 * @param {?object} detail the detail row, or null while it loads / after a failed fetch
 * @param {{eventType: string, isPro: boolean}} ctx the window's event and the reader's tier
 * @returns {Array<{key: string, tone: string, icon?: string, glyph?: string, text: string, locked?: boolean}>}
 */
export function detailBadges(detail, { eventType, isPro }) {
  if (!detail) return [];
  const badges = [];
  if (isDustEnhanced(detail)) {
    badges.push(isPro
      ? {
        key: 'dust', tone: 'amber', icon: 'DUST',
        text: 'Elevated dust (e.g. Saharan dust) — expect unusually vivid warm tones',
      }
      : { key: 'dust', tone: 'amber', icon: 'DUST', text: 'High aerosols' });
  }
  if (isPro && detail.inversionPotential && detail.inversionPotential !== 'NONE') {
    const strong = detail.inversionPotential === 'STRONG';
    badges.push({
      key: 'inversion',
      tone: strong ? 'violet' : 'blue',
      icon: 'INVERSION',
      text: strong
        ? 'Strong cloud inversion — dramatic sea of clouds likely'
        : 'Moderate cloud inversion — cloud blanket below viewpoint possible',
    });
  }
  const mist = mistBadgeOf(detail);
  if (isPro && mist) {
    badges.push({ key: 'mist', tone: mist.tone, icon: 'MIST', text: mist.text });
  }
  if (detail.bluebellScore != null && detail.bluebellScore >= BLUEBELL_MIN_SCORE) {
    badges.push(isPro
      ? {
        key: 'bluebell',
        tone: detail.bluebellScore >= BLUEBELL_STRONG_SCORE ? 'indigo-strong' : 'indigo',
        icon: 'BLUEBELL',
        text: `Bluebell: ${detail.bluebellSummary ?? `${detail.bluebellScore}/5`}`,
      }
      : {
        key: 'bluebell', tone: 'indigo', icon: 'BLUEBELL', locked: true,
        text: 'Bluebell conditions — Upgrade to Pro',
      });
  }
  // Pro and Admin only (tide-light-pro-plan.md A7): the offset to the light is Pro.
  const tide = isPro ? risingTideOf(detail) : null;
  if (tide) {
    const eventWord = eventType === 'SUNRISE' ? 'sunrise' : 'sunset';
    badges.push({
      key: 'rising-tide',
      tone: 'amber',
      glyph: '⚠️',
      text: `Rising tide — high at ${formatEventTimeUk(tide.highTideTime)}`
        + `${risingTideOffset(tide.minutesAway, eventWord)}`,
    });
  }
  if (detail.seaState) {
    badges.push({
      key: 'sea-state',
      tone: 'sea',
      icon: 'BIG_SEAS',
      text: `Seas ${Number(detail.significantWaveHeightMetres).toFixed(1)} m · ${detail.seaState}`,
    });
  }
  if (detail.surgeTotalMetres != null
    && (detail.surgeRiskLevel === 'HIGH' || detail.surgeRiskLevel === 'MODERATE')) {
    badges.push({
      key: 'surge',
      tone: 'amber',
      icon: 'STORM_SURGE',
      text: `Surge ${Number(detail.surgeTotalMetres).toFixed(1)} m above normal`,
    });
  }
  return badges;
}

/** A served figure as a number, or null when it is absent (a missing figure is never read as 0). */
function figure(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * The weather one window's comfort rows print, taken from ONE of two served sets and never a mix (ux-findings-plan.md
 * F7). The briefing slot, which is rebuilt with every briefing and is what the map panel prints, is used when it has
 * both a temperature and a wind speed; otherwise the slim forecast row, which can keep its nightly fetch's weather.
 * A figure the chosen set does not carry stays null: the other set is never asked for it.
 *
 * @param {?object} forecast the slim forecast row
 * @param {?object} [slot] the {@code buildSlotIndex} entry for this place and window
 * @returns {?{source: ('slot'|'row'), temperatureCelsius: number, apparentTemperatureCelsius: ?number,
 *   windSpeedMs: ?number, windDirectionDegrees: ?number, rainProbabilityPercent: ?number,
 *   precipitationMm: ?number}} null when the chosen set has no temperature
 */
export function comfortReading(forecast, slot = null) {
  const fromSlot = figure(slot?.temperatureCelsius) != null && figure(slot?.windSpeedMs) != null;
  const set = fromSlot ? {
    temperatureCelsius: slot.temperatureCelsius,
    apparentTemperatureCelsius: slot.apparentTemperatureCelsius,
    windSpeedMs: slot.windSpeedMs,
    windDirectionDegrees: slot.windDirectionDegrees,
    rainProbabilityPercent: slot.precipitationProbabilityPercent,
    precipitationMm: slot.precipitationMm,
  } : {
    temperatureCelsius: forecast?.temperatureCelsius,
    apparentTemperatureCelsius: forecast?.apparentTemperatureCelsius,
    windSpeedMs: forecast?.windSpeed,
    windDirectionDegrees: forecast?.windDirection,
    rainProbabilityPercent: forecast?.precipitationProbabilityPercent,
    precipitationMm: forecast?.precipitation,
  };
  if (figure(set.temperatureCelsius) == null) return null;
  return {
    source: fromSlot ? 'slot' : 'row',
    ...Object.fromEntries(Object.entries(set).map(([key, value]) => [key, figure(value)])),
  };
}

/**
 * The temperature, wind, rain chance and precipitation rows for one window, from the one reading
 * {@link comfortReading} chose. They need no detail fetch. A row is drawn only for a figure the reading carries:
 * no feels-like figure means no "feels like" text, no rain chance no rain row, no direction the speed alone.
 *
 * @param {?object} reading {@link comfortReading}'s result
 * @returns {Array<{key: string, icon: string, strong: string, rest: string}>}
 */
export function comfortRows(reading) {
  if (!reading) return [];
  const feels = formatTemperature(reading.apparentTemperatureCelsius);
  const rows = [{
    key: 'temperature', icon: 'temperature',
    strong: formatTemperature(reading.temperatureCelsius),
    rest: feels ? ` · feels like ${feels}` : '',
  }];
  const wind = formatWind(reading.windSpeedMs, null);
  if (wind) {
    const compass = formatCompass(reading.windDirectionDegrees);
    rows.push({ key: 'wind', icon: 'wind', strong: wind, rest: compass ? ` ${compass}` : '' });
  }
  if (reading.rainProbabilityPercent != null) {
    rows.push({ key: 'rain', icon: 'rain', strong: `${reading.rainProbabilityPercent}%`, rest: ' rain chance' });
  }
  const mm = reading.precipitationMm ?? 0;
  if (mm > 0) rows.push({ key: 'precip', icon: 'precip', strong: `${mm.toFixed(1)} mm`, rest: ' precip' });
  return rows;
}

/**
 * The "Forecast generated" footer: when, by which model, and — for a triaged row that no live
 * evaluation outranks — that Claude was not invoked. Null without a run time.
 *
 * <p><b>When the briefing slot supplied the weather</b> the row's time would date figures it did not produce, and
 * it does not reliably date the star either (that can come from {@code cached_evaluation}, a different run; see
 * {@code docs/engineering/reference/ratings-stores.md}). It does date the row's own stand-down (the run that wrote
 * the reason onto that row), so a stand-down names that run, with no model, so that its reason is not read as a
 * statement about the slot's newer figures. Every other row has no footer.
 *
 * @param {?object} forecast the slim forecast row ({@code forecastRunAt}, {@code triageReason})
 * @param {?object} detail the detail row ({@code evaluationModel}), or null
 * @param {boolean} triageSuperseded true when a live rating outranks this row's triage verdict, so
 *   the "not evaluated by Claude" clause would contradict the rating shown
 * @param {boolean} [isPro] false for a Lite reader, who gets the generic reason for a tide stand-down
 * @param {boolean} [weatherFromSlot] true when the figures above the footer are the briefing slot's
 * @returns {?string}
 */
export function generatedFooter(forecast, detail, triageSuperseded = false, isPro = true,
  weatherFromSlot = false) {
  if (!forecast?.forecastRunAt) return null;
  const base = formatGeneratedAtFull(forecast.forecastRunAt);
  if (!base) return null;
  const evaluationModel = detail?.evaluationModel;
  const model = evaluationModel && evaluationModel !== 'WILDLIFE' ? modelLabel(evaluationModel) : null;
  if (forecast.triageReason && !triageSuperseded) {
    // A Lite reader is not told the tide missed the location's light (tide-light-pro-plan.md A9):
    // the stand-down stays, the tide wording goes.
    const reasonKey = !isPro && forecast.triageReason === 'TIDE_MISALIGNED'
      ? 'GENERIC' : forecast.triageReason;
    const reason = TRIAGE_REASON_LABELS[reasonKey] ?? TRIAGE_REASON_LABELS.GENERIC;
    if (weatherFromSlot) return `Not evaluated by Claude in the ${base} forecast run, due to ${reason}`;
    return model
      ? `Forecast generated: ${base} (${model} run, but not evaluated by Claude due to ${reason})`
      : `Forecast generated: ${base} (not evaluated by Claude due to ${reason})`;
  }
  if (weatherFromSlot) return null;
  return model ? `Forecast generated: ${base} by ${model}` : `Forecast generated: ${base}`;
}
